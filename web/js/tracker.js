// Futásmérés. Android appban a natív rész méri (lezárt képernyőnél is), böngészőben a lap.
import { createTracker } from '../geo.js';
import { native, store } from './api.js';
import { t } from './lang.js';

function nativeTracker() {
  let seq = 0;
  const waiting = new Map();
  window.__runnerReply = (m) => {
    const w = waiting.get(m.id);
    if (!w) return;
    waiting.delete(m.id);
    if (m.ok) w.resolve(m.data); else w.reject(new Error(m.error));
  };
  const call = (cmd, args) => new Promise((resolve, reject) => {
    const id = ++seq;
    waiting.set(id, { resolve, reject });
    setTimeout(() => { if (waiting.delete(id)) reject(new Error(t('app.noReply'))); }, 90000);
    window.ReactNativeWebView.postMessage(JSON.stringify({ id, cmd, args }));
  });
  return {
    locate: () => call('locate'), start: (o) => call('start', o), snapshot: () => call('snapshot'),
    points: () => call('points'), finish: () => call('finish'), discard: () => call('discard'),
    share: (text) => call('share', { text }),
    // a régi telepített app ezt még nem ismeri, ezért a hibát elnyeljük
    setLang: (code) => call('lang', { lang: code }).catch(() => {}),
  };
}

function browserTracker() {
  let run = null, live = null, points = [], watch = null, lock = null, saved = 0, error = null, wasReached = false;
  const geo = () => navigator.geolocation;
  const denied = (e) => (e.code === 1 ? 'geo.denied' : 'geo.failed');

  function load() {
    if (!run) {
      run = store.get('run');
      if (!run) return null;
      points = store.get('points') || [];
      live = createTracker(run.plan);
      points.forEach((p) => live.add(p));
      wasReached = live.summary().distance >= run.targetM;
    }
    return run;
  }
  function save(force) {
    if (!force && Date.now() - saved < 5000) return;
    saved = Date.now(); store.set('points', points); store.set('run', run);
  }
  async function keepAwake() {
    try { if (!lock || lock.released) lock = await navigator.wakeLock?.request('screen'); } catch { /* nem támogatott */ }
  }
  function stopWatch() {
    if (watch !== null) geo().clearWatch(watch);
    watch = null; lock?.release().catch(() => {}); lock = null;
  }
  function finish() {
    if (!load()) return;
    run.finishedAt = run.finishedAt || Date.now();
    save(true); stopWatch();
  }
  function onPosition({ coords: c, timestamp }) {
    if (!load() || run.finishedAt) return;
    error = null;
    const at = Math.round(timestamp);
    if (at < run.startedAt - 30000 || at > run.quest.endAt || (points.length && at <= points[points.length - 1][0])) return;
    const p = [at, c.latitude, c.longitude, c.accuracy ?? 999, Number.isFinite(c.speed) ? c.speed : -1, 0];
    points.push(p); live.add(p);
    if (!wasReached && live.summary().distance >= run.targetM) { wasReached = true; navigator.vibrate?.([600, 200, 600]); save(true); } else save();
  }
  function startWatch() {
    if (watch !== null) return;
    watch = geo().watchPosition(onPosition, (e) => { error = denied(e); }, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
    keepAwake();
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && watch !== null) keepAwake(); else if (run) save(true); });

  return {
    locate: () => new Promise((resolve, reject) => {
      if (!geo()) return reject(new Error(t('geo.unsupported')));
      geo().getCurrentPosition(({ coords: c }) => resolve({ lat: c.latitude, lng: c.longitude, acc: c.accuracy }),
        (e) => reject(new Error(t(denied(e)))), { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
    }),
    async start({ quest, userId, plan, targetM }) {
      stopWatch();
      run = { quest, userId, plan, targetM, startedAt: Date.now(), finishedAt: null };
      points = []; live = createTracker(plan); wasReached = false; error = null;
      save(true); startWatch();
    },
    async snapshot() {
      if (!load()) return null;
      if (!run.finishedAt) { if (Date.now() >= run.quest.endAt) finish(); else startWatch(); }
      const s = live.state;
      return { run, ...live.summary(), track: s.track, position: s.position, offBy: s.offBy, accuracy: s.accuracy, error: error && t(error) };
    },
    // igaz, ha a képernyőt sikerült ébren tartani
    awake: async () => { await keepAwake(); return !!lock && !lock.released; },
    setLang: () => {},
    points: async () => (load() ? points : []),
    finish: async () => finish(),
    async discard() { stopWatch(); store.del('run'); store.del('points'); run = null; live = null; points = []; },
    async share(text) {
      if (navigator.share) return navigator.share({ text }).catch(() => {});
      await navigator.clipboard.writeText(text);
      return 'copied';
    },
  };
}

export const tracker = native ? nativeTracker() : browserTracker();
