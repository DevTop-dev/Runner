import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp, GRACE } from '../src/core.js';
import { createTracker, evaluateRun, distanceToPath, meters } from '../../web/geo.js';
import { LANGS, pickLang, STRINGS } from '../../web/i18n.js';
import { memoryDb } from './db.mjs';
import { simulate } from './sim.mjs';

const T0 = Date.UTC(2026, 10, 27, 8, 0, 0), HOUR = 3600e3, DAY = 24 * HOUR;

function setup() {
  let clock = T0; const mails = [];
  const app = createApp(memoryDb(), { RESEND_API_KEY: 'x', OWNER_EMAIL: 'tulaj@example.com' }, {
    now: () => clock, send: async (_u, o) => { mails.push(JSON.parse(o.body)); return { ok: true }; },
  });
  const call = async (method, path, body, token) => {
    const res = await app.handle(new Request(`https://k.test${path.startsWith('/j/') ? '' : '/api'}${path}`, {
      method, body: body ? JSON.stringify(body) : undefined, headers: token ? { authorization: `Bearer ${token}` } : {},
    }));
    const type = res.headers.get('content-type');
    return { status: res.status, data: type.includes('json') ? await res.json() : await res.text() };
  };
  return { app, call, mails, tick: (ms) => { clock += ms; }, now: () => clock };
}
async function teacher(s, mail = 'edzo@example.com') {
  await s.call('POST', '/auth/teacher-code', { firstName: 'Béla', lastName: 'Edző', email: mail });
  const code = s.mails.at(-1).text.match(/Kód: (\w{8})/)[1];
  const r = await s.call('POST', '/auth/register', { role: 'teacher', email: mail, password: 'titkos123', firstName: 'Béla', lastName: 'Edző', teacherCode: code });
  assert.equal(r.status, 200);
  return { token: r.data.token, code };
}
async function student(s, n) {
  const r = await s.call('POST', '/auth/register', { role: 'student', email: `d${n}@example.com`, password: 'titkos123', firstName: `D${n}`, lastName: 'Diák', age: 17 });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return r.data.token;
}
async function group(s) {
  const coach = await teacher(s);
  const g = await s.call('POST', '/groups', { name: '9.B futók' }, coach.token);
  const view = await s.call('GET', `/groups/${g.data.id}`, null, coach.token);
  return { coach: coach.token, id: g.data.id, join: view.data.group.joinCode, view: view.data };
}
async function quest(s, g, extra = {}) {
  const r = await s.call('POST', `/groups/${g.id}/quests`, { title: 'Heti 2 km', distanceM: 2000, startAt: s.now(), endAt: s.now() + DAY, ...extra }, g.coach);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return r.data.id;
}
function runData(s, { seconds = 750, speed = 3, ...o } = {}) {
  const points = simulate({ seconds, speed, t0: s.now() + 1000, ...o });
  s.tick(seconds * 1000 + 5000);
  const plan = simulate({ seconds, speed, noise: 0, t0: 0, ...o }).map((p) => [p[1], p[2]]);
  return { points, plan };
}

test('GPS: a mért táv 3%-on belül van zajos jelnél', () => {
  for (let seed = 1; seed <= 10; seed++) {
    const tr = createTracker();
    simulate({ seconds: 700, speed: 3, noise: 4, seed }).forEach((p) => tr.add(p));
    assert.ok(Math.abs(tr.summary().distance / 2100 - 1) < 0.03, `seed ${seed}: ${tr.summary().distance}`);
  }
});
test('GPS: álló helyzetben nem gyűlik táv, pontatlan jel és ugrás nem számít', () => {
  const a = createTracker(); simulate({ seconds: 600, shape: 'still' }).forEach((p) => a.add(p));
  assert.ok(a.summary().distance < 50);
  const b = createTracker(); assert.equal(b.add([1, 46.77, 23.6, 80, 3, 0]), false);
  const c = createTracker(); c.add([1000, 46.77, 23.6, 5, 3, 0]); c.add([2000, 46.78, 23.6, 5, 3, 0]);
  assert.equal(c.summary().distance, 0); assert.ok(c.state.fastDistance > 100);
});
test('GPS: útvonaltól mért távolság', () => {
  const path = [[46.77, 23.58], [46.77, 23.59]];
  assert.ok(distanceToPath(46.77, 23.585, path) < 0.5);
  assert.ok(Math.abs(distanceToPath(46.771, 23.585, path) - meters(46.77, 23.585, 46.771, 23.585)) < 1);
});

test('tanári kód csak a tulaj emailjére megy, egyszer és csak a kérő emaillel jó', async () => {
  const s = setup();
  await s.call('POST', '/auth/teacher-code', { firstName: 'A', lastName: 'B', email: 'a@example.com' });
  assert.deepEqual(s.mails[0].to, ['tulaj@example.com']);
  const code = s.mails[0].text.match(/Kód: (\w{8})/)[1];
  const base = { role: 'teacher', password: 'titkos123', firstName: 'A', lastName: 'B', teacherCode: code };
  assert.equal((await s.call('POST', '/auth/register', { ...base, email: 'mas@example.com' })).status, 403);
  assert.equal((await s.call('POST', '/auth/register', { ...base, email: 'a@example.com', teacherCode: 'ROSSZKOD' })).status, 403);
  assert.equal((await s.call('POST', '/auth/register', { ...base, email: 'a@example.com' })).status, 200);
  assert.equal((await s.call('POST', '/auth/register', { ...base, email: 'a@example.com' })).status, 409);
});
test('tanári kód lejár 7 nap után, és 5 rossz próba után letilt', async () => {
  const s = setup();
  const ask = () => s.call('POST', '/auth/teacher-code', { firstName: 'A', lastName: 'B', email: 'a@example.com' });
  const reg = (c) => s.call('POST', '/auth/register', { role: 'teacher', email: 'a@example.com', password: 'titkos123', firstName: 'A', lastName: 'B', teacherCode: c });
  await ask(); let code = s.mails.at(-1).text.match(/Kód: (\w{8})/)[1];
  s.tick(8 * DAY); assert.equal((await reg(code)).status, 403);
  await ask(); code = s.mails.at(-1).text.match(/Kód: (\w{8})/)[1];
  for (let i = 0; i < 5; i++) await reg('ROSSZKOD');
  assert.equal((await reg(code)).status, 403);
});
test('16 év alatt szülői beleegyezés kell; belépés; rossz jelszó', async () => {
  const s = setup();
  const base = { role: 'student', email: 'k@example.com', password: 'titkos123', firstName: 'K', lastName: 'L', age: 13 };
  assert.equal((await s.call('POST', '/auth/register', base)).status, 400);
  assert.equal((await s.call('POST', '/auth/register', { ...base, parentConsent: true })).status, 200);
  assert.equal((await s.call('POST', '/auth/login', { email: 'K@example.com', password: 'titkos123' })).status, 200);
  assert.equal((await s.call('POST', '/auth/login', { email: 'k@example.com', password: 'rossz1234' })).status, 401);
});
test('csoportot csak tanár hoz létre; a join kódot csak az edző látja; megosztó link', async () => {
  const s = setup(), g = await group(s), d = await student(s, 1);
  assert.equal((await s.call('POST', '/groups', { name: 'x' }, d)).status, 403);
  assert.equal((await s.call('GET', `/groups/${g.id}`, null, d)).status, 403);
  assert.equal((await s.call('POST', '/join', { code: g.join.toLowerCase() }, d)).status, 200);
  const v = (await s.call('GET', `/groups/${g.id}`, null, d)).data;
  assert.equal(v.group.joinCode, undefined); assert.equal(v.members[0].email, undefined);
  assert.equal(g.view.group.shareUrl, `https://k.test/j/${g.join}`);
  const redirect = await s.app.handle(new Request(`https://k.test/j/${g.join.toLowerCase()}`));
  assert.equal(redirect.status, 302);
  assert.equal(redirect.headers.get('location'), `/#/join/${g.join}`);
  const conf = await s.call('GET', '/config');
  assert.ok(conf.data.tiles.includes('World_Imagery') && conf.data.apkUrl.endsWith('Runner.apk'));
  assert.equal((await s.call('POST', `/groups/${g.id}/quests`, {}, d)).status, 403);
});
test('futás beküldése: ellenőrzés, láthatóság, útvonal adatvédelem', async () => {
  const s = setup(), g = await group(s), a = await student(s, 1), b = await student(s, 2);
  for (const t of [a, b]) await s.call('POST', '/join', { code: g.join }, t);
  const q = await quest(s, g, { minKmh: 8 });
  const short = await s.call('POST', `/quests/${q}/runs`, runData(s, { seconds: 400 }), a);
  assert.equal(short.status, 422); assert.match(short.data.error, /táv/);
  const slow = await s.call('POST', `/quests/${q}/runs`, runData(s, { seconds: 1300, speed: 1.7 }), a);
  assert.match(slow.data.error, /Lassú/);
  const car = await s.call('POST', `/quests/${q}/runs`, runData(s, { seconds: 200, speed: 15, shape: 'line' }), a);
  assert.match(car.data.error, /gyors/);
  const fake = runData(s); fake.points[5][5] = 1;
  assert.match((await s.call('POST', `/quests/${q}/runs`, fake, a)).data.error, /Hamis/);
  const away = runData(s, { lat0: 47.05, lng0: 21.93 });
  assert.equal((await s.call('POST', `/quests/${q}/runs`, away, a)).status, 400);
  const good = await s.call('POST', `/quests/${q}/runs`, runData(s), a);
  assert.equal(good.status, 200, JSON.stringify(good.data));
  assert.equal((await s.call('POST', `/quests/${q}/runs`, runData(s), a)).status, 409);
  const seen = (await s.call('GET', `/groups/${g.id}`, null, b)).data;
  assert.equal(seen.runs.length, 1); assert.ok(seen.runs[0].distanceM >= 2000); assert.ok(seen.runs[0].onRoutePct > 90);
  assert.equal((await s.call('GET', `/runs/${good.data.id}`, null, b)).status, 403);
  assert.equal((await s.call('GET', `/runs/${good.data.id}`, null, g.coach)).status, 200);
});
test('szabad táv: a diák dönt, de legalább 200 m', async () => {
  const s = setup(), g = await group(s), a = await student(s, 1);
  await s.call('POST', '/join', { code: g.join }, a);
  const q = await quest(s, g, { distanceM: null });
  assert.equal((await s.call('POST', `/quests/${q}/runs`, runData(s, { seconds: 100 }), a)).status, 200);
});
test('határidő utáni futás nem számít', () => {
  const t = T0, pts = simulate({ seconds: 750, t0: t });
  const r = evaluateRun(pts, { distanceM: 2000, startAt: t, endAt: t + 600e3 }, null, t + HOUR);
  assert.equal(r.ok, false); assert.equal(r.reason.key, 'eval.late');
});
test('ha a cél után sétál és később állítja le, a célig mért eredmény számít', () => {
  const t = T0, quick = simulate({ seconds: 750, speed: 3, t0: t });
  const end = quick.at(-1);
  const idle = Array.from({ length: 900 }, (_, i) => [end[0] + (i + 1) * 1000, end[1], end[2], 5, 0, 0]);
  const q = { distanceM: 2000, minKmh: 9, startAt: t, endAt: t + HOUR };
  const r = evaluateRun([...quick, ...idle], q, null, t + HOUR);
  assert.equal(r.ok, true, r.reason?.key); assert.ok(r.avgKmh >= 9); assert.ok(r.duration < 750e3);
});
test('eltávolított diák eredményei eltűnnek a csoportból', async () => {
  const s = setup(), g = await group(s), a = await student(s, 1);
  await s.call('POST', '/join', { code: g.join }, a);
  const q = await quest(s, g);
  await s.call('POST', `/quests/${q}/runs`, runData(s), a);
  const uid = (await s.call('GET', '/me', null, a)).data.user.id;
  await s.call('POST', `/groups/${g.id}/remove/${uid}`, {}, g.coach);
  const v = (await s.call('GET', `/groups/${g.id}`, null, g.coach)).data;
  assert.equal(v.runs.length, 0); assert.equal(v.members.length, 0);
  assert.equal((await s.call('GET', `/groups/${g.id}`, null, a)).status, 403);
});
test('mulasztás üzenet és streak nullázás', async () => {
  const s = setup(), g = await group(s), a = await student(s, 1), b = await student(s, 2);
  for (const t of [a, b]) await s.call('POST', '/join', { code: g.join }, t);
  const view = async () => (await s.call('GET', `/groups/${g.id}`, null, g.coach)).data;
  const me = (v, n) => v.members.find((m) => m.name.endsWith(`D${n}`));
  async function week(runners) {
    s.tick(1000);
    const q = await quest(s, g);
    for (const t of runners) assert.equal((await s.call('POST', `/quests/${q}/runs`, runData(s), t)).status, 200);
    s.tick(DAY + GRACE); s.app.closeDueQuests(); s.app.closeDueQuests();
  }
  await week([a, b]); await week([a, b]);
  let v = await view(); assert.equal(me(v, 1).streak, 2); assert.equal(me(v, 2).streak, 2);
  await week([a]);
  v = await view(); assert.equal(me(v, 1).streak, 3); assert.equal(me(v, 2).streak, 0); assert.equal(me(v, 2).best, 2);
  const missed = v.messages.filter((m) => m.kind === 'missed');
  assert.equal(missed.length, 1); assert.match(missed[0].text, /D2 nem csinálta meg/);
  await week([b]);
  v = await view(); assert.equal(me(v, 1).streak, 0); assert.equal(me(v, 2).streak, 1);
  const c = await student(s, 3); await s.call('POST', '/join', { code: g.join }, c);
  assert.equal(me(await view(), 3).missed, 0);
});
test('fiók törlése mindent töröl', async () => {
  const s = setup(), g = await group(s), a = await student(s, 1);
  await s.call('POST', '/join', { code: g.join }, a);
  assert.equal((await s.call('POST', '/me/delete', { password: 'titkos123' }, g.coach)).status, 200);
  assert.deepEqual((await s.call('GET', '/groups', null, a)).data.groups, []);
  assert.equal((await s.call('GET', '/me', null, g.coach)).status, 401);
});

test('főoldal: a diák látja a streakjét és a teendőjét, a tanár nem kap személyes statisztikát', async () => {
  const s = setup(), g = await group(s), kid = await student(s, 1);
  await s.call('POST', '/join', { code: g.join }, kid);
  const qid = await quest(s, g);
  let home = await s.call('GET', '/groups', null, kid);
  assert.equal(home.data.groups[0].todo.id, qid);
  assert.equal(home.data.groups[0].stats.streak, 0);
  assert.equal((await s.call('POST', `/quests/${qid}/runs`, runData(s), kid)).status, 200);
  home = await s.call('GET', '/groups', null, kid);
  assert.equal(home.data.groups[0].todo, null);
  assert.equal(home.data.groups[0].stats.streak, 1);
  const coach = await s.call('GET', '/groups', null, g.coach);
  assert.equal(coach.data.groups[0].stats, undefined);
});

test('tanári kód: User-Agent megy a Resendnek, a hiba oka látszik, és nem fogy a keret', async () => {
  const seen = [];
  let reply = { ok: false, status: 403, text: async () => '{"message":"You can only send testing emails to your own email address (titok@example.com)."}' };
  const app = createApp(memoryDb(), { RESEND_API_KEY: ' kulcs\n', OWNER_EMAIL: 'titok@example.com ' }, { send: async (_u, o) => { seen.push(o); return reply; } });
  const ask = async () => {
    const r = await app.handle(new Request('http://x/api/auth/teacher-code', { method: 'POST', body: JSON.stringify({ firstName: 'A', lastName: 'B', email: 'a@example.com' }) }));
    return { status: r.status, ...(await r.json()) };
  };
  const log = console.error; console.error = () => {};
  try {
    for (let i = 0; i < 5; i++) {
      const r = await ask();
      assert.equal(r.status, 502); assert.match(r.error, /OWNER_EMAIL/); assert.doesNotMatch(r.error, /titok/);
    }
    reply = { ok: false, status: 401, text: async () => '{"message":"API key is invalid"}' };
    assert.match((await ask()).error, /RESEND_API_KEY/);
  } finally { console.error = log; }
  reply = { ok: true };
  assert.equal((await ask()).status, 200);
  assert.equal(seen.at(-1).headers['User-Agent'], 'Runner/1.0');
  assert.equal(seen.at(-1).headers.Authorization, 'Bearer kulcs');
  assert.deepEqual(JSON.parse(seen.at(-1).body).to, ['titok@example.com']);
});

test('minden felirat megvan mindhárom nyelven, azonos helyőrzőkkel', () => {
  const holes = (s) => [...new Set(s.match(/\{\w+\}/g) || [])].sort().join();
  for (const [key, texts] of Object.entries(STRINGS)) {
    assert.equal(texts.length, LANGS.length, key);
    assert.ok(texts.every((x) => x.trim()), key);
    assert.equal(new Set(texts.map(holes)).size, 1, key);
    for (const text of texts.slice(1)) assert.doesNotMatch(text, /[őűŐŰ]/, key);
  }
  assert.equal(pickLang('ro-RO'), 'ro'); assert.equal(pickLang(null, ['de-DE', 'hu']), 'hu'); assert.equal(pickLang('fr'), 'en');
});

test('a hibák, az üzenetek, a nevek és az értékelés mindenkinek a saját nyelvén jön', async () => {
  const db = memoryDb(); let clock = T0; const mails = [];
  const app = createApp(db, { RESEND_API_KEY: 'x', OWNER_EMAIL: 'tulaj@example.com' }, { now: () => clock, send: async (_u, o) => { mails.push(JSON.parse(o.body)); return { ok: true }; } });
  const s = { app, mails, tick: (ms) => { clock += ms; }, now: () => clock };
  s.call = async (method, path, body, token, lang) => {
    const res = await app.handle(new Request(`https://k.test/api${path}`, { method, body: body ? JSON.stringify(body) : undefined,
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(lang ? { 'x-lang': lang } : {}) } }));
    return { status: res.status, data: await res.json() };
  };
  const login = (lang) => s.call('POST', '/auth/login', { email: 'nincs@example.com', password: 'rossz1234' }, null, lang);
  assert.equal((await login('en')).data.error, 'Wrong email or password.');
  assert.equal((await login('ro')).data.error, 'Email sau parolă greșită.');
  assert.equal((await login()).data.error, 'Hibás email vagy jelszó.');
  assert.equal((await s.call('POST', '/auth/teacher-code', { firstName: '', lastName: 'B', email: 'a@example.com' }, null, 'en')).data.error, 'First name: must be 1–60 characters.');

  const g = await group(s), kid = await student(s, 1), idle = await student(s, 2);
  for (const t of [kid, idle]) await s.call('POST', '/join', { code: g.join }, t);
  const qid = await quest(s, g, { title: 'Heti futás', minKmh: 8 });
  const short = await s.call('POST', `/quests/${qid}/runs`, runData(s, { seconds: 400 }), kid, 'en');
  assert.match(short.data.error, /^Distance not reached: \d+ m \/ 2000 m\.$/);
  assert.equal((await s.call('POST', `/quests/${qid}/runs`, runData(s), kid)).status, 200);
  s.tick(DAY + GRACE);
  // régi, magyar szövegként mentett üzenet
  db.run('INSERT INTO messages(team_id,kind,text,created) VALUES(?,?,?,?)', g.id, 'join', 'Diák Régi csatlakozott a csoporthoz.', s.now());

  const view = async (lang) => (await s.call('GET', `/groups/${g.id}`, null, g.coach, lang)).data;
  const en = await view('en'), texts = en.messages.map((m) => m.text).join('\n');
  assert.match(texts, /D2 Diák missed “Weekly run”\. Their streak has been reset\./);
  assert.match(texts, /D1 Diák completed “Weekly run” – [\d.]+ km/);
  assert.match(texts, /New running quest: “Weekly run” – 2 km, min\. 8 km\/h\./);
  assert.match(texts, /Diák Régi joined the group\./);
  assert.doesNotMatch(texts, /csatlakozott|megcsinálta|futás|sorozat|szabad/);
  assert.equal(en.quests[0].title, 'Weekly run');
  assert.ok(en.members.some((m) => m.name === 'D1 Diák'));
  const ro = await view('ro');
  assert.match(ro.messages.map((m) => m.text).join('\n'), /Diák D2 nu a făcut: „Alergarea săptămânii”/);
  assert.match((await view('hu')).messages.map((m) => m.text).join('\n'), /Diák D2 nem csinálta meg/);
});
