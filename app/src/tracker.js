// Futás követése – lezárt képernyőnél is fut (Android: előtér-szolgáltatás, iOS: háttér-helymeghatározás).
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import * as SQLite from 'expo-sqlite';
import Storage from 'expo-sqlite/kv-store';
import * as TaskManager from 'expo-task-manager';
import { Platform, Vibration } from 'react-native';
import { createTracker, GPS, thin } from './geo';
import { LANGS, pickLang, translate } from './i18n';

/** A weboldalon választott nyelv; addig a telefon nyelve. */
export const language = () => Storage.getItemSync('lang') || pickLang(Intl.DateTimeFormat().resolvedOptions().locale);
export const setLanguage = ({ lang }) => { if (LANGS.includes(lang)) Storage.setItemSync('lang', lang); };
export const say = (key, vars) => translate(language(), key, vars);

const km = (m) => (m / 1000).toFixed(2);
const clock = (ms) => {
  const t = Math.max(0, Math.round(ms / 1000)), pad = (n) => String(n).padStart(2, '0');
  return `${t >= 3600 ? `${Math.floor(t / 3600)}:` : ''}${pad(Math.floor(t / 60) % 60)}:${pad(t % 60)}`;
};

const TASK = 'runner-location', LIVE = 'runner-live', GOAL = 'runner-goal';
const db = SQLite.openDatabaseSync('runner.db');
db.execSync('CREATE TABLE IF NOT EXISTS points(t INTEGER PRIMARY KEY, lat REAL, lng REAL, acc REAL, spd REAL, mocked INTEGER)');

let run = null, tracker = null, lastNotify = 0, wasOff = false;
const save = () => Storage.setItemSync('run', JSON.stringify(run));

export const getPoints = () => db.getAllSync('SELECT * FROM points ORDER BY t')
  .map((r) => [r.t, r.lat, r.lng, r.acc, r.spd, r.mocked]);

/** Ha a rendszer újraindította az appot, a mentett pontokból visszaépítjük az állapotot. */
export function getRun() {
  if (!run) {
    const raw = Storage.getItemSync('run');
    if (!raw) return null;
    run = JSON.parse(raw);
    tracker = createTracker(run.plan);
    getPoints().forEach((p) => tracker.add(p));
  }
  return run;
}

export function snapshot() {
  if (!getRun()) return null;
  const s = tracker.state;
  if (!run.finishedAt && Date.now() >= run.quest.endAt) run.finishedAt = Date.now();
  return { run, ...tracker.summary(), track: thin(s.track, 4), position: s.position, offBy: s.offBy, accuracy: s.accuracy };
}

Notifications.setNotificationHandler({
  handleNotification: async (n) => {
    const goal = n.request.identifier === GOAL;
    return { shouldShowBanner: goal, shouldShowList: true, shouldPlaySound: goal, shouldSetBadge: false };
  },
});

async function liveNotification(force) {
  if (!force && Date.now() - lastNotify < 3000) return;
  lastNotify = Date.now();
  const s = tracker.summary(), left = Math.max(0, run.targetM - s.distance);
  const off = tracker.state.offBy > GPS.offRoute;
  const body = left > 0
    ? say('n.live', { left: km(left), now: s.speedKmh.toFixed(1), avg: s.avgKmh.toFixed(1) })
    : say('n.liveDone');
  await Notifications.scheduleNotificationAsync({
    identifier: LIVE,
    content: {
      title: `${km(s.distance)} / ${km(run.targetM)} km · ${clock(Date.now() - run.startedAt)}`,
      body: off ? say('n.off', { text: body }) : body,
      sticky: true, autoDismiss: false, color: '#FF6B00', sound: false, interruptionLevel: 'passive',
    },
    trigger: Platform.OS === 'android' ? { channelId: 'run-live' } : null,
  });
}

TaskManager.defineTask(TASK, async ({ data, error }) => {
  if (error || !data?.locations || !getRun() || run.finishedAt) return;
  for (const l of data.locations) {
    const c = l.coords;
    const p = [Math.round(l.timestamp), c.latitude, c.longitude, c.accuracy ?? 999, c.speed ?? -1, l.mocked ? 1 : 0];
    if (p[0] < run.startedAt - 30000 || p[0] > run.quest.endAt) continue;
    db.runSync('INSERT OR IGNORE INTO points(t,lat,lng,acc,spd,mocked) VALUES(?,?,?,?,?,?)', p);
    tracker.add(p);
  }
  const off = tracker.state.offBy > GPS.offRoute;
  if (off && !wasOff) Vibration.vibrate([0, 300, 150, 300]);
  wasOff = off;
  try {
    if (!run.reached && tracker.summary().distance >= run.targetM) {
      run.reached = true; save();
      Vibration.vibrate([0, 600, 200, 600]);
      await Notifications.scheduleNotificationAsync({
        identifier: GOAL,
        content: { title: say('n.goalTitle'), body: say('n.goalBody'), color: '#FF6B00' },
        trigger: Platform.OS === 'android' ? { channelId: 'run-goal' } : null,
      });
    }
    if (Date.now() >= run.quest.endAt) await finishRun();
    else await liveNotification();
  } catch (e) {
    console.warn('Runner notification:', e.message); // az értesítés hibája nem állíthatja le a mérést
  }
});

async function askPermissions() {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('run-live', {
      name: say('n.channelLive'), importance: Notifications.AndroidImportance.LOW,
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
    });
    await Notifications.setNotificationChannelAsync('run-goal', {
      name: say('n.channelGoal'), importance: Notifications.AndroidImportance.HIGH,
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
    });
  }
  await Notifications.requestPermissionsAsync();
  const fg = await Location.requestForegroundPermissionsAsync();
  if (fg.status !== 'granted') throw new Error(say('n.allow'));
  if (fg.android && fg.android.accuracy !== 'fine') throw new Error(say('n.precise'));
  // „Mindig” engedély nem kell: a mérést a látható értesítéssel futó előtér-szolgáltatás végzi
}

/** Jelenlegi helyzet a tervezőhöz és a rajt ellenőrzéséhez */
export async function locate() {
  const fg = await Location.requestForegroundPermissionsAsync();
  if (fg.status !== 'granted') throw new Error(say('n.allow'));
  const { coords: c } = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.BestForNavigation });
  return { lat: c.latitude, lng: c.longitude, acc: c.accuracy ?? 999 };
}

const startUpdates = () => Location.startLocationUpdatesAsync(TASK, {
  accuracy: Location.Accuracy.BestForNavigation,
  timeInterval: 1000,
  distanceInterval: 0,
  activityType: Location.ActivityType.Fitness,
  pausesUpdatesAutomatically: false,
  showsBackgroundLocationIndicator: true,
  foregroundService: {
    notificationTitle: say('n.serviceTitle'),
    notificationBody: say('n.serviceBody'),
    notificationColor: '#FF6B00',
    killServiceOnDestroy: false,
  },
});

export async function startRun({ quest, userId, plan, targetM }) {
  await askPermissions();
  await discardRun();
  run = { quest, userId, plan, targetM, startedAt: Date.now(), finishedAt: null, reached: false };
  tracker = createTracker(plan);
  wasOff = false;
  save();
  try { await startUpdates(); } catch (e) { await discardRun(); throw e; }
}

/** Appindításkor: ha futás közben bezáródott az app, folytatjuk a követést. */
export async function resumeRun() {
  if (getRun() && !run.finishedAt) {
    if (Date.now() >= run.quest.endAt) return finishRun();
    if (!(await Location.hasStartedLocationUpdatesAsync(TASK))) await startUpdates();
  }
}

async function stopUpdates() {
  if (await Location.hasStartedLocationUpdatesAsync(TASK)) await Location.stopLocationUpdatesAsync(TASK);
  await Notifications.dismissNotificationAsync(LIVE);
}

export async function finishRun() {
  if (!getRun()) return;
  run.finishedAt = run.finishedAt || Date.now();
  save();
  await stopUpdates();
}

export async function discardRun() {
  await stopUpdates();
  db.runSync('DELETE FROM points');
  Storage.removeItemSync('run');
  run = null; tracker = null;
}
