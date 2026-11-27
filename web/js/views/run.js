import { api, native, session } from '../api.js';
import { evaluateRun, GPS, inCluj, meters, pathLength, thin } from '../../geo.js';
import { createMap } from '../map.js';
import { placeInfo, placeName, PLACES } from '../places.js';
import { walkingRoute } from '../routing.js';
import { tracker } from '../tracker.js';
import { btn, card, clock, dateText, dialog, h, icon, km, pace, ring, stat, toast } from '../ui.js';
import { questLine } from './home.js';
import { t } from '../lang.js';

const round = (ic, label, onclick) => btn('', onclick, { kind: 'dark round', icon: ic, 'aria-label': label });
const screen = (map, ...panel) => h('div', { class: 'mapscreen' }, h('div', { class: 'mapwrap' }, map.el), h('div', { class: 'panel' }, panel));

export async function plan({ nav, params: [groupId, questId], user }) {
  const data = await api(`/groups/${groupId}`);
  const quest = data.quests.find((q) => q.id === questId);
  if (!quest || data.coach) throw new Error(t('plan.cannot'));
  const current = await tracker.snapshot().catch(() => null);
  if (current && current.run.userId === user.id) { nav.go(current.run.finishedAt ? 'result' : 'run', { replace: true }); return null; }

  let points = [], route = { path: [], straight: false }, legs = 1, me = null, routing = false, alive = true, planPath = [], job = 0;
  const map = createMap({ onTap: (p) => {
    if (!inCluj(...p)) return toast(t('plan.onlyCity'), 'err');
    if (points.length < 25) { points = [...points, p]; reroute(); }
    return undefined;
  } });
  const need = quest.distanceM || 200;
  const hint = h('p', { class: 'hint' }), summary = h('div', { class: 'plan-sum' }), legsBox = h('div', { class: 'legs' });
  const start = btn(t('run.start'), go, { kind: 'primary big wide', icon: 'play', 'data-testid': 'start-run' });
  const placesBox = h('div', { class: 'chips scroll' });

  function update() {
    // 1 hossz = A→B, 2 = oda-vissza …
    planPath = [];
    for (let i = 0; i < legs; i++) planPath = planPath.concat(i % 2 ? [...route.path].reverse() : route.path);
    const length = pathLength(planPath), enough = length >= need && points.length >= 2;
    map.set({ points, plan: planPath, me });
    hint.textContent = !points.length ? t('hint.start') : points.length === 1 ? t('hint.finish') : enough ? t('hint.ready') : t('hint.more', { m: Math.ceil(need - length) });
    summary.replaceChildren(stat(routing ? '…' : `${km(length)}`, t('plan.route'), enough ? 'good' : ''), stat(quest.distanceM ? km(need) : t('plan.youDecide'), t(quest.distanceM ? 'plan.minimum' : 'stat.distance')));
    legsBox.replaceChildren(...(points.length < 2 ? [] : [
      btn('', () => { legs = Math.max(1, legs - 1); update(); }, { kind: 'ghost round', icon: 'minus', disabled: legs <= 1, 'aria-label': t('legs.less') }),
      h('span', {}, legs === 1 ? t('legs.one') : legs === 2 ? t('legs.two') : t('legs.n', { n: legs })),
      btn('', () => { legs++; update(); }, { kind: 'ghost round', icon: 'plus', disabled: legs >= 30 || length > 45000, 'aria-label': t('legs.more'), 'data-testid': 'more-legs' })]),
      ...(route.straight ? [h('small', {}, t('plan.straight'))] : []));
    start.disabled = routing || !enough;
  }
  async function reroute() {
    const mine = ++job;
    if (points.length < 2) { route = { path: [], straight: false }; routing = false; return update(); }
    routing = true; update();
    const r = await walkingRoute(points);
    if (alive && mine === job) { route = r; routing = false; update(); }
    return undefined;
  }
  function drawPlaces() {
    const sorted = me ? [...PLACES].sort((a, b) => meters(...me, a.lat, a.lng) - meters(...me, b.lat, b.lng)) : PLACES;
    placesBox.replaceChildren(...sorted.map((p) => h('button', { type: 'button', class: 'chip', onclick: () => { map.goTo([p.lat, p.lng], 16); toast(placeInfo(p)); } },
      `${placeName(p)}${me ? ` · ${km(meters(...me, p.lat, p.lng))} km` : ''}`)));
  }
  async function locate(announce) {
    const p = await tracker.locate();
    if (!inCluj(p.lat, p.lng)) throw new Error(t('plan.notInCity'));
    me = [p.lat, p.lng]; drawPlaces(); update();
    if (announce) map.goTo(me, 16);
    return p;
  }
  async function go() {
    const ok = await dialog({ title: t('loc.title'), yes: t('loc.go'), text: t(native ? 'loc.native' : 'loc.web') });
    if (!ok) return;
    const p = await locate(false);
    if (!(p.acc <= GPS.maxAccuracy)) throw new Error(t('gps.weak'));
    const away = meters(p.lat, p.lng, planPath[0][0], planPath[0][1]);
    if (away > 150) throw new Error(t('plan.goToStart', { pin: t('pin.start'), m: Math.round(away) }));
    const length = pathLength(planPath);
    await tracker.start({ quest, userId: user.id, plan: thin(planPath, Math.max(4, length / 4000)), targetM: quest.distanceM || Math.floor(length) });
    nav.go('run', { replace: true });
  }

  const el = screen(map,
    h('div', { class: 'row' }, btn('', () => nav.back(`group/${groupId}`), { kind: 'ghost round', icon: 'back', 'aria-label': t('back') }),
      h('div', { class: 'grow' }, h('h2', {}, t('plan.title')), h('small', {}, `${quest.title} · ${questLine(quest)}`))),
    hint,
    h('div', { class: 'chips' },
      h('button', { type: 'button', class: 'chip', onclick: () => locate(true).then(() => { points = [me, ...points.slice(1)]; reroute(); }).catch((e) => toast(e.message, 'err')) }, t('chip.here')),
      h('button', { type: 'button', class: 'chip', onclick: () => { points = points.slice(0, -1); reroute(); } }, t('chip.undo')),
      h('button', { type: 'button', class: 'chip', onclick: () => { points = []; legs = 1; reroute(); } }, t('chip.clear'))),
    h('p', { class: 'kicker' }, t('places.suggest')), placesBox,
    summary, legsBox, start,
    h('small', { class: 'dim' }, t('route.credit')));
  drawPlaces(); update();
  return { el, full: true, mounted: () => { locate(true).catch((e) => toast(e.message, 'err')); }, cleanup: () => { alive = false; map.destroy(); } };
}

// Zseb mód: fekete „zárképernyő” nagy számokkal. A képernyő bekapcsolva marad (így a böngésző mér tovább), az érintések nem csinálnak semmit.
function pocketScreen(onClose) {
  const distance = h('b', { class: 'pk-km' }), target = h('small'), note = h('p', { class: 'pk-note', role: 'status' });
  const values = {};
  const cell = (key, label) => { values[key] = h('b'); return h('div', { class: 'stat' }, values[key], h('small', {}, label)); };
  const hold = h('button', { type: 'button', class: 'pk-hold', 'data-testid': 'unlock' }, h('i'), h('span', {}, t('pocket.hold')));
  let timer = null, asleep = false;
  const release = () => { clearTimeout(timer); timer = null; hold.classList.remove('on'); };
  const press = () => { if (timer) return; hold.classList.add('on'); timer = setTimeout(() => { el.remove(); onClose(); }, 1500); };
  hold.addEventListener('pointerdown', (e) => { e.preventDefault(); press(); });
  hold.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); press(); } });
  for (const name of ['pointerup', 'pointercancel', 'pointerleave', 'keyup', 'blur']) hold.addEventListener(name, release);
  hold.addEventListener('contextmenu', (e) => e.preventDefault());
  const el = h('div', { class: 'pocket' },
    h('p', { class: 'kicker' }, t('pocket.kicker')),
    h('div', { class: 'pk-main' }, distance, target),
    h('div', { class: 'stats-row' }, cell('time', t('time')), cell('left', t('leftKm')), cell('speed', 'km/h')),
    note, hold);
  tracker.awake?.().then((ok) => { asleep = !ok; if (asleep) note.textContent = t('pocket.sleep'); });
  return {
    el,
    set(data, message) {
      distance.textContent = data.distance; target.textContent = data.target;
      for (const key of Object.keys(values)) values[key].textContent = data[key];
      if (!asleep) note.textContent = message;
    },
  };
}

export async function running({ nav }) {
  let snap = await tracker.snapshot();
  if (!snap) { nav.go('home', { replace: true }); return null; }
  if (snap.run.finishedAt) { nav.go('result', { replace: true }); return null; }
  const { run } = snap;
  let follow = true, alive = true, busy = false, wasOff = false, fitted = false, pocket = null;
  const map = createMap({ onDrag: () => { follow = false; again.hidden = false; }, zoom: 17 });
  const again = round('locate', t('follow'), () => { follow = true; again.hidden = true; render(); });
  again.hidden = true; again.classList.add('follow');
  const dial = ring(190);
  const banner = h('div', { class: 'run-banner', role: 'status', hidden: true });
  const values = {};
  const cell = (key, label) => { values[key] = h('b', {}); return h('div', { class: 'stat' }, values[key], h('small', {}, label)); };
  const stop = btn(t('stop'), async () => {
    const done = snap.distance >= run.targetM;
    const ok = await dialog(done ? { title: t('finish.ask'), yes: t('finish'), no: t('keepGoing') }
      : { title: t('short.title'), text: t('short.text', { km: km(run.targetM - snap.distance) }), yes: t('giveUp'), no: t('keepGoing') });
    if (!ok) return;
    if (done) { await tracker.finish(); nav.go('result', { replace: true }); }
    else { await tracker.discard(); nav.go(`group/${run.quest.teamId}`, { replace: true }); }
  }, { kind: 'ghost big wide', icon: 'stop', 'data-testid': 'stop-run' });

  function render() {
    const left = Math.max(0, run.targetM - snap.distance), reached = left === 0;
    const off = snap.position && snap.offBy > GPS.offRoute, weak = snap.accuracy === null || snap.accuracy > GPS.maxAccuracy;
    dial.set(snap.distance / run.targetM, km(snap.distance), `/ ${km(run.targetM)} km`);
    values.time.textContent = clock(Date.now() - run.startedAt);
    values.left.textContent = km(left);
    values.speed.textContent = (snap.speedKmh || 0).toFixed(1);
    values.avg.textContent = (snap.avgKmh || 0).toFixed(1);
    values.pace.textContent = pace(snap.avgKmh).replace(' /km', '');
    values.gps.textContent = snap.accuracy === null ? '?' : `±${Math.round(snap.accuracy)} m`;
    const message = snap.error || (reached ? t('reached') : weak ? t('gps.search') : off ? t('offRoute', { m: Math.round(snap.offBy) }) : '');
    banner.hidden = !message; banner.textContent = message;
    pocket?.set({ distance: km(snap.distance), target: `/ ${km(run.targetM)} km`, time: values.time.textContent, left: values.left.textContent, speed: values.speed.textContent },
      reached ? t('reached.pocket') : message);
    banner.classList.toggle('alarm', !!off && !reached);
    if (off && !wasOff && !native) navigator.vibrate?.([300, 150, 300]);
    wasOff = off;
    stop.querySelector('span').textContent = t(reached ? 'finish' : 'stop');
    stop.classList.toggle('primary', reached); stop.classList.toggle('ghost', !reached);
    map.set({ plan: run.plan, track: snap.track, me: snap.position });
    if (!fitted) { fitted = true; if (!snap.position) map.fit(run.plan); }
    if (follow && snap.position) map.goTo(snap.position);
  }
  async function poll() {
    if (busy) return;
    busy = true;
    try {
      const next = await tracker.snapshot();
      if (!alive) return;
      if (!next) { nav.go('home', { replace: true }); return; }
      snap = next;
      if (next.run.finishedAt) { nav.go('result', { replace: true }); return; }
      render();
    } finally { busy = false; }
  }

  const pocketBtn = native ? null : btn(t('pocket'), () => {
    pocket = pocketScreen(() => { pocket = null; });
    el.append(pocket.el); render();
  }, { kind: 'primary wide', icon: 'lock', 'data-testid': 'pocket' });

  const el = screen(map,
    h('div', { class: 'row' }, btn('', () => nav.go('home'), { kind: 'ghost round', icon: 'back', 'aria-label': t('home.tracking') }),
      h('div', { class: 'grow' }, h('h2', {}, run.quest.title), h('small', {}, t(native ? 'lock.fine' : 'pocket.first'))), again),
    banner,
    h('div', { class: 'run-main' }, dial.el, h('div', { class: 'run-side' }, cell('time', t('time')), cell('left', t('leftKm')))),
    h('div', { class: 'stats-row tight' }, cell('speed', t('now.kmh')), cell('avg', t('avg.kmh')), cell('pace', t('pace.km')), cell('gps', 'GPS')),
    run.quest.minKmh ? h('small', { class: 'dim center' }, t('min.avg', { kmh: run.quest.minKmh })) : null,
    h('div', { class: 'run-actions' }, pocketBtn, stop));
  const timer = setInterval(() => poll().catch(() => {}), 1000);
  return { el, full: true, mounted: render, cleanup: () => { alive = false; clearInterval(timer); map.destroy(); } };
}

const numbers = (r) => card(
  h('div', { class: 'stats-row tight xl' }, stat(km(r.distance), 'km'), stat(clock(r.duration), t('time'))),
  h('div', { class: 'stats-row tight' }, stat(r.avgKmh.toFixed(1), t('avg.kmh')), stat(pace(r.avgKmh), t('pace')), stat(r.onRoutePct === null ? '–' : `${r.onRoutePct}%`, t('stat.onRoute'))));

function routeMap(planPath, track) {
  const map = createMap();
  map.set({ plan: planPath, track });
  return { el: h('div', { class: 'mapbox' }, map.el), map, mounted: () => map.fit([...planPath, ...track]) };
}

export async function result({ nav }) {
  const snap = await tracker.snapshot();
  if (!snap || snap.run.userId !== session.user.id) { nav.go('home', { replace: true }); return null; }
  const { run } = snap;
  if (!run.finishedAt) { nav.go('run', { replace: true }); return null; }
  const points = await tracker.points();
  // a határidőket a szerver órája ellenőrzi, ezért itt nem nézzük a telefon idejét
  const r = evaluateRun(points, run.quest, run.plan, Infinity);
  const view = routeMap(run.plan, thin(r.track, 3));
  const leave = () => nav.go(`group/${run.quest.teamId}`, { replace: true });
  return {
    tab: 'home',
    el: h('div', { class: 'page narrow' },
      h('div', { class: `finish ${r.ok ? 'ok' : ''}` }, h('div', { class: 'medal' }, icon(r.ok ? 'trophy' : 'x', 44)),
        h('h1', {}, t(r.ok ? 'result.ok' : 'result.fail')),
        h('p', {}, r.ok ? t('result.sendBy', { date: dateText(run.quest.endAt + 15 * 60000) }) : t(r.reason.key, r.reason.vars))),
      numbers({ ...r, distance: r.distance, duration: r.duration }), view.el,
      r.ok ? btn(t('send'), async () => {
        await api(`/quests/${run.quest.id}/runs`, { points, plan: run.plan });
        await tracker.discard();
        toast(t('sent'));
        leave();
      }, { kind: 'primary big wide', icon: 'share', 'data-testid': 'send-run' }) : null,
      btn(t('discard'), async () => {
        if (await dialog({ title: t('discard'), text: t('discard.text'), yes: t('delete') })) { await tracker.discard(); leave(); }
      }, { kind: 'link', icon: 'trash' })),
    mounted: view.mounted, cleanup: view.map.destroy,
  };
}

export async function runView({ nav, params: [id] }) {
  const r = await api(`/runs/${id}`);
  const view = routeMap(r.plan, r.track);
  return {
    tab: 'home',
    el: h('div', { class: 'page narrow' },
      h('header', { class: 'top' }, btn('', () => nav.back('home'), { kind: 'ghost round', icon: 'back', 'aria-label': t('back') }), h('h1', {}, t('run.details'))),
      numbers({ distance: r.distanceM, duration: r.durationMs, avgKmh: r.avgKmh, onRoutePct: r.onRoutePct }), view.el,
      h('p', { class: 'dim' }, t('run.legend'))),
    mounted: view.mounted, cleanup: view.map.destroy,
  };
}

export function places() {
  const map = createMap({ zoom: 13 });
  const show = (p) => { map.goTo([p.lat, p.lng], 16); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  map.set({ places: PLACES.map((p) => ({ ...p, onclick: () => { map.goTo([p.lat, p.lng], 16); toast(`${placeName(p)}: ${placeInfo(p)}`); } })) });
  return {
    tab: 'places',
    el: h('div', { class: 'page' },
      h('header', { class: 'top' }, h('div', {}, h('p', { class: 'kicker' }, t('city')), h('h1', {}, t('places.title')))),
      h('div', { class: 'mapbox tall' }, map.el),
      h('div', { class: 'grid' }, PLACES.map((p) => h('button', { type: 'button', class: 'card place-card', onclick: () => show(p) }, icon('route', 28), h('span', {}, h('b', {}, placeName(p)), h('small', {}, placeInfo(p)))))),
      h('p', { class: 'dim' }, t('places.note'))),
    mounted: () => map.fit(PLACES.map((p) => [p.lat, p.lng])),
    cleanup: map.destroy,
  };
}
