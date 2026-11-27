import { evaluateRun, thin, inCluj } from '../../web/geo.js';
import { LOCALES, pickLang, STRINGS, translate } from '../../web/i18n.js';

const HOUR = 3600e3, DAY = 24 * HOUR;
export const GRACE = 15 * 60e3; // ennyi ideje van beküldeni a határidő előtt befejezett futást
const ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

// a hibák fordítási kulcsot visznek; a szöveg a kérő nyelvén készül el
class HttpError extends Error { constructor(status, key, vars) { super(key); this.status = status; this.vars = vars; } }
const bad = (key, status = 400, vars) => { throw new HttpError(status, key, vars); };

// az app az „x-lang” fejlécben küldi a választott nyelvet
const requestLang = (req) => pickLang(req.headers.get('x-lang'), (req.headers.get('accept-language') || '').split(',').map((s) => s.trim()), 'hu');
const personName = (lang, first, last) => (lang === 'en' ? `${first} ${last}` : `${last} ${first}`);
// az alapértelmezett feladatnév az app szövege, ezért azt is fordítjuk (amit a tanár beírt, az marad)
const questTitle = (lang, title) => (STRINGS['q.default'].includes(title) ? translate(lang, 'q.default') : title);

// a régebben magyar szövegként elmentett csoportüzenetek felismerése, hogy azok is fordíthatók legyenek
const OLD_MESSAGES = [
  ['msg.missed', /^(.+?) nem csinálta meg: „(.*)”\. A streakje lenullázódott\.$/, ['name', 'title']],
  ['msg.everyone', /^Mindenki megcsinálta: „(.*)”!$/, ['title']],
  ['msg.joined', /^(.+?) csatlakozott a csoporthoz\.$/, ['name']],
  ['msg.run', /^(.+?) megcsinálta: „(.*)” – ([\d.]+) km, ([\d.]+) km\/h$/, ['name', 'title', 'km', 'kmh']],
  ['msg.quest', /^Új futás quest: „(.*)” – /, ['title']],
];
function readMessage(text) {
  if (text.startsWith('{')) return JSON.parse(text);
  for (const [k, re, names] of OLD_MESSAGES) {
    const m = text.match(re);
    if (m) return { k, v: Object.fromEntries(names.map((n, i) => [n, m[i + 1]])) };
  }
  return null;
}

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const randomHex = (n) => hex(crypto.getRandomValues(new Uint8Array(n)));
function randomCode(n = 8) {
  let out = '';
  while (out.length < n) {
    const b = crypto.getRandomValues(new Uint8Array(1))[0];
    if (b < 248) out += ABC[b % 31];
  }
  return out;
}
const sha256 = async (s) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
async function hashPassword(password, salt) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: 100000 }, key, 256));
}
const safeEqual = (a, b) => {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
};

const str = (v, label, min = 1, max = 60) => {
  const s = typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '';
  if (s.length < min || s.length > max) bad('err.length', 400, { label: { key: label }, min, max });
  return s;
};
const email = (v) => {
  const s = typeof v === 'string' ? v.trim().toLowerCase() : '';
  if (s.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) bad('err.email');
  return s;
};

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, pass TEXT NOT NULL, salt TEXT NOT NULL,
    role TEXT NOT NULL, first TEXT NOT NULL, last TEXT NOT NULL, age INTEGER, school TEXT, parent_consent INTEGER, created INTEGER)`,
  `CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS teacher_codes(email TEXT PRIMARY KEY, code TEXT NOT NULL, expires INTEGER NOT NULL, tries INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS teams(id TEXT PRIMARY KEY, teacher_id TEXT NOT NULL, name TEXT NOT NULL, join_code TEXT UNIQUE NOT NULL, created INTEGER)`,
  `CREATE TABLE IF NOT EXISTS members(team_id TEXT NOT NULL, user_id TEXT NOT NULL, joined INTEGER NOT NULL, PRIMARY KEY(team_id, user_id))`,
  `CREATE TABLE IF NOT EXISTS quests(id TEXT PRIMARY KEY, team_id TEXT NOT NULL, title TEXT NOT NULL, note TEXT, distance_m INTEGER,
    min_kmh REAL, start_at INTEGER NOT NULL, end_at INTEGER NOT NULL, created INTEGER, closed INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS runs(id TEXT PRIMARY KEY, quest_id TEXT NOT NULL, user_id TEXT NOT NULL, distance_m REAL, duration_ms INTEGER,
    avg_kmh REAL, on_route INTEGER, track TEXT, plan TEXT, started_at INTEGER, ended_at INTEGER, created INTEGER, UNIQUE(quest_id, user_id))`,
  `CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY AUTOINCREMENT, team_id TEXT NOT NULL, kind TEXT NOT NULL, text TEXT NOT NULL,
    quest_id TEXT, user_id TEXT, run_id TEXT, created INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS rate(k TEXT PRIMARY KEY, n INTEGER NOT NULL, reset INTEGER NOT NULL)`,
];

/** db: { all(sql,...a), get(sql,...a), run(sql,...a), tx(fn) } */
export function createApp(db, env, { now = () => Date.now(), send = fetch } = {}) {
  for (const q of SCHEMA) db.run(q);

  function limit(key, max, windowMs) {
    const t = now(), row = db.get('SELECT n, reset FROM rate WHERE k=?', key);
    if (!row || row.reset < t) return db.run('INSERT OR REPLACE INTO rate(k,n,reset) VALUES(?,1,?)', key, t + windowMs);
    if (row.n >= max) bad('err.rate', 429);
    db.run('UPDATE rate SET n=n+1 WHERE k=?', key);
  }

  const fmtDate = (lang, ms) => new Date(ms).toLocaleString(LOCALES[lang], {
    timeZone: 'Europe/Bucharest', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  });
  // az üzenetnek a kulcsát és az adatait tároljuk, hogy mindenki a saját nyelvén olvassa
  const post = (teamId, kind, key, vars, { questId = null, userId = null, runId = null } = {}) =>
    db.run('INSERT INTO messages(team_id,kind,text,quest_id,user_id,run_id,created) VALUES(?,?,?,?,?,?,?)',
      teamId, kind, JSON.stringify({ k: key, v: vars }), questId, userId, runId, now());

  function messageText(lang, row) {
    const msg = readMessage(row.text);
    if (!msg) return row.text;
    const v = { ...msg.v };
    if (v.title !== undefined) v.title = questTitle(lang, v.title);
    if (v.first !== undefined) v.name = personName(lang, v.first, v.last);
    if (msg.k === 'msg.quest') {
      if (v.startAt === undefined) {
        const q = db.get('SELECT * FROM quests WHERE id=?', row.questId);
        if (!q) return row.text;
        Object.assign(v, { distanceM: q.distance_m, minKmh: q.min_kmh, startAt: q.start_at, endAt: q.end_at });
      }
      v.what = (v.distanceM ? `${v.distanceM / 1000} km` : translate(lang, 'quest.free')) +
        (v.minKmh ? `, ${translate(lang, 'quest.min', { kmh: v.minKmh })}` : '');
      v.from = fmtDate(lang, v.startAt); v.to = fmtDate(lang, v.endAt);
    }
    return translate(lang, msg.k, v);
  }

  const publicUser = (u) => ({ id: u.id, email: u.email, role: u.role, firstName: u.first, lastName: u.last, age: u.age, school: u.school });

  async function newSession(userId) {
    const token = randomHex(32);
    db.run('INSERT INTO sessions(token,user_id,expires) VALUES(?,?,?)', await sha256(token), userId, now() + 90 * DAY);
    return token;
  }
  async function auth(req) {
    const token = (req.headers.get('authorization') || '').replace(/^Bearer /, '');
    if (!token) bad('err.signIn', 401);
    const u = db.get('SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires>?', await sha256(token), now());
    if (!u) bad('err.sessionExpired', 401);
    return { user: u, token };
  }

  // ---------- streak ----------
  function stats(teamId, member) {
    const rows = db.all(
      `SELECT q.id, q.closed, r.distance_m AS d FROM quests q
       LEFT JOIN runs r ON r.quest_id=q.id AND r.user_id=?
       WHERE q.team_id=? AND q.end_at>? ORDER BY q.end_at, q.created`, member.user_id, teamId, member.joined);
    let streak = 0, best = 0, done = 0, missed = 0, metres = 0;
    for (const r of rows) {
      if (r.d !== null) { streak++; done++; metres += r.d; best = Math.max(best, streak); }
      else if (r.closed) { streak = 0; missed++; }
    }
    return { streak, best, done, missed, km: metres / 1000 };
  }

  /** Lejárt questek lezárása + üzenet a csoportba a mulasztókról (cron 5 percenként). */
  function closeDueQuests() {
    const due = db.all('SELECT * FROM quests WHERE closed=0 AND end_at+?<? ORDER BY end_at', GRACE, now());
    for (const q of due) db.tx(() => {
      db.run('UPDATE quests SET closed=1 WHERE id=?', q.id);
      const missing = db.all(
        `SELECT u.* FROM members m JOIN users u ON u.id=m.user_id
         WHERE m.team_id=? AND m.joined<? AND NOT EXISTS(SELECT 1 FROM runs r WHERE r.quest_id=? AND r.user_id=u.id)
         ORDER BY u.last, u.first`, q.team_id, q.end_at, q.id);
      for (const u of missing)
        post(q.team_id, 'missed', 'msg.missed', { first: u.first, last: u.last, title: q.title }, { questId: q.id, userId: u.id });
      if (!missing.length && db.get('SELECT 1 AS x FROM runs WHERE quest_id=?', q.id))
        post(q.team_id, 'info', 'msg.everyone', { title: q.title }, { questId: q.id });
    });
    return due.length;
  }

  // ---------- jogosultság ----------
  function teamFor(user, teamId) {
    const t = db.get('SELECT * FROM teams WHERE id=?', teamId);
    if (!t) bad('err.noGroup', 404);
    const coach = t.teacher_id === user.id;
    if (!coach && !db.get('SELECT 1 AS x FROM members WHERE team_id=? AND user_id=?', teamId, user.id)) bad('err.notMember', 403);
    return { team: t, coach };
  }
  const coachOnly = (user, teamId) => {
    const r = teamFor(user, teamId);
    if (!r.coach) bad('err.coachOnly', 403);
    return r.team;
  };
  const shareUrl = (req, code) => `${env.PUBLIC_URL || new URL(req.url).origin}/j/${code}`;
  const questOut = (lang) => (q) => ({ id: q.id, teamId: q.team_id, title: questTitle(lang, q.title), note: q.note, distanceM: q.distance_m, minKmh: q.min_kmh, startAt: q.start_at, endAt: q.end_at, closed: !!q.closed });

  function deleteTeam(id) {
    db.run('DELETE FROM runs WHERE quest_id IN (SELECT id FROM quests WHERE team_id=?)', id);
    for (const table of ['quests', 'members', 'messages']) db.run(`DELETE FROM ${table} WHERE team_id=?`, id);
    db.run('DELETE FROM teams WHERE id=?', id);
  }

  async function sendTeacherCode(first, last, mail, code) {
    // a levél az üzemeltetőnek megy: az ő nyelve a MAIL_LANG (alapból magyar)
    const lang = pickLang(env.MAIL_LANG, 'hu'), who = personName(lang, first, last);
    const key = String(env.RESEND_API_KEY || '').trim(), owner = String(env.OWNER_EMAIL || '').trim();
    if (!key || !owner) bad('err.mailMissing', 503, { names: [!key && 'RESEND_API_KEY', !owner && 'OWNER_EMAIL'].filter(Boolean).join(', ') });
    const res = await send('https://api.resend.com/emails', {
      method: 'POST',
      // a Resend a User-Agent nélküli kérést 403-mal elutasítja, a Cloudflare pedig magától nem küld ilyet
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'User-Agent': 'Runner/1.0' },
      body: JSON.stringify({
        from: env.MAIL_FROM || 'Runner <onboarding@resend.dev>',
        to: [owner],
        subject: translate(lang, 'mail.subject', { who }),
        text: translate(lang, 'mail.body', { who, mail, code }),
      }),
    });
    if (res.ok) return;
    const detail = await res.text().catch(() => '');
    console.error('Resend hiba', res.status, detail); // a részletek csak a Cloudflare naplóban látszanak
    bad('err.mail', 502, { reason: { key: mailProblem(res.status, detail), vars: { status: res.status } } });
  }

  // rövid ok a képernyőre; email címet és kulcsot nem árulhat el
  function mailProblem(status, detail) {
    if (/testing emails|verify a domain|domain is not verified/i.test(detail)) return 'mail.owner';
    if (status === 401 || /api key/i.test(detail)) return 'mail.key';
    if (status === 422) return 'mail.address';
    if (status === 429) return 'mail.quota';
    return 'mail.other';
  }

  function dropMember(teamId, userId) {
    db.tx(() => {
      db.run('DELETE FROM runs WHERE user_id=? AND quest_id IN (SELECT id FROM quests WHERE team_id=?)', userId, teamId);
      db.run('DELETE FROM messages WHERE team_id=? AND user_id=?', teamId, userId);
      db.run('DELETE FROM members WHERE team_id=? AND user_id=?', teamId, userId);
    });
  }

  // ---------- útvonalak ----------
  const routes = [];
  const on = (method, pattern, handler, open = false) =>
    routes.push({ method, re: new RegExp(`^${pattern.replace(/:\w+/g, '([\\w-]+)')}$`), handler, open });

  on('POST', '/auth/teacher-code', async ({ body, ip }) => {
    const first = str(body.firstName, 'firstName'), last = str(body.lastName, 'lastName'), mail = email(body.email);
    if (db.get('SELECT 1 AS x FROM users WHERE email=?', mail)) bad('err.accountExists', 409);
    limit(`code-ip:${ip}`, 20, HOUR);
    limit(`code-to:${mail}`, 3, HOUR);
    limit('code-all', 50, DAY);
    const code = randomCode(8), hash = await sha256(`${mail}:${code}`);
    try {
      await sendTeacherCode(first, last, mail, code);
    } catch (e) {
      db.run('UPDATE rate SET n=n-1 WHERE k IN (?,?) AND n>0', `code-to:${mail}`, 'code-all');
      throw e;
    }
    db.run('INSERT OR REPLACE INTO teacher_codes(email,code,expires,tries) VALUES(?,?,?,0)', mail, hash, now() + 7 * DAY);
    return { ok: true };
  }, true);

  on('POST', '/auth/register', async ({ body, ip }) => {
    limit(`reg:${ip}`, 300, HOUR);
    const role = body.role === 'teacher' ? 'teacher' : body.role === 'student' ? 'student' : bad('err.chooseRole');
    const mail = email(body.email), first = str(body.firstName, 'firstName'), last = str(body.lastName, 'lastName');
    const password = typeof body.password === 'string' ? body.password : '';
    if (password.length < 8 || password.length > 100) bad('err.password');
    let age = null, school = null, consent = null, codeHash = null;
    if (role === 'student') {
      age = Number(body.age);
      if (!Number.isInteger(age) || age < 6 || age > 99) bad('err.age');
      if (age < 16 && body.parentConsent !== true) bad('err.consent');
      consent = age < 16 ? 1 : 0;
      school = body.school ? str(body.school, 'school', 1, 80) : null;
    } else {
      codeHash = await sha256(`${mail}:${String(body.teacherCode || '').trim().toUpperCase()}`);
    }
    if (db.get('SELECT 1 AS x FROM users WHERE email=?', mail)) bad('err.accountExists', 409);
    const salt = randomHex(16), pass = await hashPassword(password, salt), id = crypto.randomUUID();
    // innen nincs await az írásig, így a kód nem használható fel kétszer
    if (role === 'teacher') {
      const row = db.get('SELECT * FROM teacher_codes WHERE email=?', mail);
      if (!row || row.expires < now() || row.tries >= 5) bad('err.noCode', 403);
      if (!safeEqual(row.code, codeHash)) {
        db.run('UPDATE teacher_codes SET tries=tries+1 WHERE email=?', mail);
        bad('err.badCode', 403);
      }
    }
    if (db.get('SELECT 1 AS x FROM users WHERE email=?', mail)) bad('err.accountExists', 409);
    db.tx(() => {
      db.run('INSERT INTO users(id,email,pass,salt,role,first,last,age,school,parent_consent,created) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
        id, mail, pass, salt, role, first, last, age, school, consent, now());
      if (role === 'teacher') db.run('DELETE FROM teacher_codes WHERE email=?', mail);
    });
    return { token: await newSession(id), user: publicUser(db.get('SELECT * FROM users WHERE id=?', id)) };
  }, true);

  on('POST', '/auth/login', async ({ body, ip }) => {
    const mail = email(body.email);
    limit(`login:${ip}:${mail}`, 10, 15 * 60e3);
    limit(`login-mail:${mail}`, 40, HOUR); // IP-től függetlenül is
    const u = db.get('SELECT * FROM users WHERE email=?', mail);
    const h = await hashPassword(String(body.password || '').slice(0, 100), u ? u.salt : 'nincs');
    if (!u || !safeEqual(u.pass, h)) bad('err.badLogin', 401);
    return { token: await newSession(u.id), user: publicUser(u) };
  }, true);

  on('POST', '/auth/logout', async ({ token }) => { db.run('DELETE FROM sessions WHERE token=?', await sha256(token)); return { ok: true }; });
  on('GET', '/me', ({ user }) => ({ user: publicUser(user) }));

  on('POST', '/me/delete', async ({ user, body }) => {
    limit(`del:${user.id}`, 5, HOUR);
    if (!safeEqual(user.pass, await hashPassword(String(body.password || '').slice(0, 100), user.salt))) bad('err.badPassword', 403);
    db.tx(() => {
      for (const t of db.all('SELECT id FROM teams WHERE teacher_id=?', user.id)) deleteTeam(t.id);
      for (const table of ['runs', 'members', 'messages', 'sessions']) db.run(`DELETE FROM ${table} WHERE user_id=?`, user.id);
      db.run('DELETE FROM users WHERE id=?', user.id);
    });
    return { ok: true };
  });

  on('GET', '/groups', ({ user, lang }) => {
    closeDueQuests();
    const t = now();
    const rows = db.all(
      `SELECT t.id, t.name, t.teacher_id, u.first, u.last,
        (SELECT COUNT(*) FROM members m WHERE m.team_id=t.id) AS members,
        (SELECT COUNT(*) FROM quests q WHERE q.team_id=t.id AND q.start_at<=? AND q.end_at>?) AS active
       FROM teams t JOIN users u ON u.id=t.teacher_id
       WHERE t.teacher_id=? OR t.id IN (SELECT team_id FROM members WHERE user_id=?) ORDER BY t.created DESC`,
      t, t, user.id, user.id);
    return {
      serverTime: t,
      groups: rows.map((r) => {
        const out = { id: r.id, name: r.name, teacher: personName(lang, r.first, r.last), members: r.members, active: r.active };
        const me = r.teacher_id === user.id ? null : db.get('SELECT user_id, joined FROM members WHERE team_id=? AND user_id=?', r.id, user.id);
        if (me) {
          out.stats = stats(r.id, me);
          const todo = db.get(
            `SELECT * FROM quests q WHERE q.team_id=? AND q.start_at<=? AND q.end_at>?
             AND NOT EXISTS(SELECT 1 FROM runs x WHERE x.quest_id=q.id AND x.user_id=?) ORDER BY q.end_at LIMIT 1`,
            r.id, t, t, user.id);
          out.todo = todo ? questOut(lang)(todo) : null;
        }
        return out;
      }),
    };
  });

  on('POST', '/groups', ({ user, body }) => {
    if (user.role !== 'teacher') bad('err.teacherCreates', 403);
    limit(`team:${user.id}`, 20, DAY);
    const name = str(body.name, 'label.groupName', 1, 60), id = crypto.randomUUID();
    db.run('INSERT INTO teams(id,teacher_id,name,join_code,created) VALUES(?,?,?,?,?)', id, user.id, name, randomCode(8), now());
    return { id };
  });

  on('GET', '/groups/:id', ({ user, params: [id], req, lang }) => {
    closeDueQuests();
    const { team, coach } = teamFor(user, id);
    const members = db.all(
      `SELECT u.*, m.joined, m.user_id FROM members m JOIN users u ON u.id=m.user_id WHERE m.team_id=? ORDER BY u.last, u.first`, id)
      .map((m) => ({
        id: m.id, name: personName(lang, m.first, m.last), ...stats(id, m),
        ...(coach ? { email: m.email, age: m.age, school: m.school } : {}),
      }));
    const runs = db.all(
      `SELECT r.id, r.quest_id, r.user_id, r.distance_m, r.duration_ms, r.avg_kmh, r.on_route, r.ended_at, u.first, u.last
       FROM runs r JOIN quests q ON q.id=r.quest_id JOIN users u ON u.id=r.user_id WHERE q.team_id=? ORDER BY r.distance_m DESC`, id)
      .map((r) => ({
        id: r.id, questId: r.quest_id, userId: r.user_id, name: personName(lang, r.first, r.last), distanceM: r.distance_m,
        durationMs: r.duration_ms, avgKmh: r.avg_kmh, onRoutePct: r.on_route, endedAt: r.ended_at,
      }));
    return {
      group: { id, name: team.name, ...(coach ? { joinCode: team.join_code, shareUrl: shareUrl(req, team.join_code) } : {}) },
      coach, members, runs, serverTime: now(),
      quests: db.all('SELECT * FROM quests WHERE team_id=? ORDER BY end_at DESC LIMIT 100', id).map(questOut(lang)),
      messages: db.all('SELECT id, kind, text, quest_id AS questId, run_id AS runId, created FROM messages WHERE team_id=? ORDER BY id DESC LIMIT 100', id)
        .map((m) => ({ ...m, text: messageText(lang, m) })),
    };
  });

  on('POST', '/groups/:id/rename', ({ user, params: [id], body }) => {
    coachOnly(user, id);
    db.run('UPDATE teams SET name=? WHERE id=?', str(body.name, 'label.groupName', 1, 60), id);
    return { ok: true };
  });
  on('POST', '/groups/:id/new-code', ({ user, params: [id], req }) => {
    coachOnly(user, id);
    const code = randomCode(8);
    db.run('UPDATE teams SET join_code=? WHERE id=?', code, id);
    return { joinCode: code, shareUrl: shareUrl(req, code) };
  });
  on('POST', '/groups/:id/delete', ({ user, params: [id] }) => { coachOnly(user, id); db.tx(() => deleteTeam(id)); return { ok: true }; });
  on('POST', '/groups/:id/leave', ({ user, params: [id] }) => {
    dropMember(id, user.id);
    return { ok: true };
  });
  on('POST', '/groups/:id/remove/:uid', ({ user, params: [id, uid] }) => {
    coachOnly(user, id);
    dropMember(id, uid);
    return { ok: true };
  });

  on('POST', '/join', ({ user, body }) => {
    if (user.role !== 'student') bad('join.students', 403);
    limit(`join:${user.id}`, 20, 15 * 60e3);
    const code = String(body.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const t = db.get('SELECT * FROM teams WHERE join_code=?', code);
    if (!t) bad('err.noJoinCode', 404);
    if (!db.get('SELECT 1 AS x FROM members WHERE team_id=? AND user_id=?', t.id, user.id)) {
      db.run('INSERT INTO members(team_id,user_id,joined) VALUES(?,?,?)', t.id, user.id, now());
      post(t.id, 'join', 'msg.joined', { first: user.first, last: user.last }, { userId: user.id });
    }
    return { id: t.id, name: t.name };
  });

  on('POST', '/groups/:id/quests', ({ user, params: [id], body }) => {
    coachOnly(user, id);
    limit(`quest:${user.id}`, 60, DAY);
    const title = str(body.title, 'q.name', 1, 80);
    const note = body.note ? str(body.note, 'label.description', 1, 500) : null;
    const distance = body.distanceM == null ? null : Math.round(Number(body.distanceM));
    if (distance !== null && !(distance >= 200 && distance <= 50000)) bad('err.distance');
    const minKmh = body.minKmh == null ? null : Number(body.minKmh);
    if (minKmh !== null && !(minKmh >= 1 && minKmh <= 25)) bad('err.speed');
    const startAt = Number(body.startAt), endAt = Number(body.endAt);
    if (!Number.isFinite(startAt) || !Number.isFinite(endAt) || endAt <= startAt) bad('err.endBeforeStart');
    if (endAt <= now()) bad('err.pastDeadline');
    if (endAt - startAt > 60 * DAY) bad('err.tooLong');
    const qid = crypto.randomUUID();
    db.run('INSERT INTO quests(id,team_id,title,note,distance_m,min_kmh,start_at,end_at,created) VALUES(?,?,?,?,?,?,?,?,?)',
      qid, id, title, note, distance, minKmh, startAt, endAt, now());
    post(id, 'quest', 'msg.quest', { title, distanceM: distance, minKmh, startAt, endAt }, { questId: qid });
    return { id: qid };
  });

  on('POST', '/quests/:id/delete', ({ user, params: [qid] }) => {
    const q = db.get('SELECT * FROM quests WHERE id=?', qid);
    if (!q) bad('err.noQuest', 404);
    coachOnly(user, q.team_id);
    db.tx(() => {
      for (const table of ['runs', 'messages']) db.run(`DELETE FROM ${table} WHERE quest_id=?`, qid);
      db.run('DELETE FROM quests WHERE id=?', qid);
    });
    return { ok: true };
  });

  on('POST', '/quests/:id/runs', ({ user, params: [qid], body }) => {
    const q = db.get('SELECT * FROM quests WHERE id=?', qid);
    if (!q) bad('err.questDeleted', 404);
    const { coach } = teamFor(user, q.team_id);
    if (coach || user.role !== 'student') bad('err.studentRuns', 403);
    limit(`run:${user.id}`, 30, HOUR);
    if (db.get('SELECT 1 AS x FROM runs WHERE quest_id=? AND user_id=?', qid, user.id)) bad('err.alreadySent', 409);
    if (q.closed || now() > q.end_at + GRACE) bad('err.deadline', 410);
    const points = body.points, plan = body.plan;
    if (!Array.isArray(points) || points.length < 2 || points.length > 30000 || !points.every((p) => Array.isArray(p) && p.length === 6))
      bad('err.badRun');
    if (!Array.isArray(plan) || plan.length < 2 || plan.length > 5000 ||
      !plan.every((p) => Array.isArray(p) && inCluj(p[0], p[1]))) bad('err.badRoute');
    const r = evaluateRun(points, { distanceM: q.distance_m, minKmh: q.min_kmh, startAt: q.start_at, endAt: q.end_at }, plan, now());
    if (!r.ok) bad(r.reason.key, 422, r.reason.vars);
    const rid = crypto.randomUUID(), startedAt = r.track.length ? points[0][0] : now();
    db.tx(() => {
      db.run(`INSERT INTO runs(id,quest_id,user_id,distance_m,duration_ms,avg_kmh,on_route,track,plan,started_at,ended_at,created)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`, rid, qid, user.id, r.distance, r.duration, r.avgKmh, r.onRoutePct,
        JSON.stringify(thin(r.track)), JSON.stringify(thin(plan, 3)), startedAt, startedAt + r.duration, now());
      post(q.team_id, 'run', 'msg.run', { first: user.first, last: user.last, title: q.title, km: (r.distance / 1000).toFixed(2), kmh: r.avgKmh.toFixed(1) },
        { questId: qid, userId: user.id, runId: rid });
    });
    return { id: rid, distanceM: r.distance, durationMs: r.duration, avgKmh: r.avgKmh };
  });

  // Útvonalat csak a tanár és maga a futó láthatja (a nyomvonal elárulhatja, hol lakik a gyerek)
  on('GET', '/runs/:id', ({ user, params: [rid] }) => {
    const r = db.get('SELECT r.*, t.teacher_id FROM runs r JOIN quests q ON q.id=r.quest_id JOIN teams t ON t.id=q.team_id WHERE r.id=?', rid);
    if (!r) bad('err.noRun', 404);
    if (r.user_id !== user.id && r.teacher_id !== user.id) bad('err.routePrivate', 403);
    return { track: JSON.parse(r.track), plan: JSON.parse(r.plan), distanceM: r.distance_m, durationMs: r.duration_ms, avgKmh: r.avg_kmh, onRoutePct: r.on_route };
  });

  // ---------- a weboldal beállításai ----------
  const ESRI = 'World_Imagery/MapServer/tile/{z}/{y}/{x}';
  on('GET', '/config', () => ({
    tiles: env.ESRI_KEY
      ? `https://ibasemaps-api.arcgis.com/arcgis/rest/services/${ESRI}?token=${encodeURIComponent(env.ESRI_KEY)}`
      : `https://server.arcgisonline.com/ArcGIS/rest/services/${ESRI}`,
    attribution: 'Powered by Esri — Esri, Maxar, Earthstar Geographics',
    apkUrl: env.APK_URL || 'https://github.com/DevTop-dev/Runner/releases/latest/download/Runner.apk',
  }), true);

  const json = (data, status = 200) => new Response(JSON.stringify(data), {
    status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });

  async function handle(req) {
    const lang = requestLang(req);
    try {
      const url = new URL(req.url);
      const j = req.method === 'GET' && url.pathname.match(/^\/j\/([A-Za-z0-9]{4,16})$/);
      if (j) return new Response(null, { status: 302, headers: { location: `/#/join/${j[1].toUpperCase()}`, 'referrer-policy': 'no-referrer' } });
      const pathname = url.pathname.startsWith('/api/') ? url.pathname.slice(4) : '';
      for (const route of routes) {
        const m = req.method === route.method && pathname.match(route.re);
        if (!m) continue;
        const session = route.open ? {} : await auth(req);
        let body = {};
        if (req.method === 'POST') {
          const text = await req.text();
          if (text.length > 3e6) bad('err.tooBig', 413);
          try { body = text ? JSON.parse(text) : {}; } catch { bad('err.badRequest'); }
          if (!body || typeof body !== 'object') bad('err.badRequest');
        }
        return json(await route.handler({ ...session, req, lang, body, params: m.slice(1), ip: req.headers.get('cf-connecting-ip') || 'local' }));
      }
      return json({ error: translate(lang, 'err.notFound') }, 404);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: translate(lang, e.message, e.vars) }, e.status);
      console.error(e);
      return json({ error: translate(lang, 'err.server') }, 500);
    }
  }

  return { handle, closeDueQuests };
}
