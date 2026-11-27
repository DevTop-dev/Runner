import { evaluateRun, thin, inCluj } from '../../web/geo.js';

const HOUR = 3600e3, DAY = 24 * HOUR;
export const GRACE = 15 * 60e3; // ennyi ideje van beküldeni a határidő előtt befejezett futást
const ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const bad = (msg, status = 400) => { throw new HttpError(status, msg); };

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
  if (s.length < min || s.length > max) bad(`${label}: ${min}–${max} karakter kell.`);
  return s;
};
const email = (v) => {
  const s = typeof v === 'string' ? v.trim().toLowerCase() : '';
  if (s.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) bad('Hibás email cím.');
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
    if (row.n >= max) bad('Túl sok próbálkozás. Várj egy kicsit.', 429);
    db.run('UPDATE rate SET n=n+1 WHERE k=?', key);
  }

  const fmtDate = (ms) => new Date(ms).toLocaleString('hu-HU', {
    timeZone: 'Europe/Bucharest', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  });
  const post = (teamId, kind, text, { questId = null, userId = null, runId = null } = {}) =>
    db.run('INSERT INTO messages(team_id,kind,text,quest_id,user_id,run_id,created) VALUES(?,?,?,?,?,?,?)',
      teamId, kind, text, questId, userId, runId, now());

  const publicUser = (u) => ({ id: u.id, email: u.email, role: u.role, firstName: u.first, lastName: u.last, age: u.age, school: u.school });
  const fullName = (u) => `${u.last} ${u.first}`;

  async function newSession(userId) {
    const token = randomHex(32);
    db.run('INSERT INTO sessions(token,user_id,expires) VALUES(?,?,?)', await sha256(token), userId, now() + 90 * DAY);
    return token;
  }
  async function auth(req) {
    const token = (req.headers.get('authorization') || '').replace(/^Bearer /, '');
    if (!token) bad('Jelentkezz be.', 401);
    const u = db.get('SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires>?', await sha256(token), now());
    if (!u) bad('Lejárt a bejelentkezés.', 401);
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
        post(q.team_id, 'missed', `${fullName(u)} nem csinálta meg: „${q.title}”. A streakje lenullázódott.`, { questId: q.id, userId: u.id });
      if (!missing.length && db.get('SELECT 1 AS x FROM runs WHERE quest_id=?', q.id))
        post(q.team_id, 'info', `Mindenki megcsinálta: „${q.title}”!`, { questId: q.id });
    });
    return due.length;
  }

  // ---------- jogosultság ----------
  function teamFor(user, teamId) {
    const t = db.get('SELECT * FROM teams WHERE id=?', teamId);
    if (!t) bad('Nincs ilyen csoport.', 404);
    const coach = t.teacher_id === user.id;
    if (!coach && !db.get('SELECT 1 AS x FROM members WHERE team_id=? AND user_id=?', teamId, user.id)) bad('Nem vagy tagja ennek a csoportnak.', 403);
    return { team: t, coach };
  }
  const coachOnly = (user, teamId) => {
    const r = teamFor(user, teamId);
    if (!r.coach) bad('Ezt csak a csoport tanára teheti meg.', 403);
    return r.team;
  };
  const shareUrl = (req, code) => `${env.PUBLIC_URL || new URL(req.url).origin}/j/${code}`;
  const questOut = (q) => ({ id: q.id, teamId: q.team_id, title: q.title, note: q.note, distanceM: q.distance_m, minKmh: q.min_kmh, startAt: q.start_at, endAt: q.end_at, closed: !!q.closed });

  function deleteTeam(id) {
    db.run('DELETE FROM runs WHERE quest_id IN (SELECT id FROM quests WHERE team_id=?)', id);
    for (const table of ['quests', 'members', 'messages']) db.run(`DELETE FROM ${table} WHERE team_id=?`, id);
    db.run('DELETE FROM teams WHERE id=?', id);
  }

  async function sendTeacherCode(who, mail, code) {
    const key = String(env.RESEND_API_KEY || '').trim(), owner = String(env.OWNER_EMAIL || '').trim();
    if (!key || !owner) bad(`Az email küldés nincs beállítva a szerveren (hiányzik: ${[!key && 'RESEND_API_KEY', !owner && 'OWNER_EMAIL'].filter(Boolean).join(', ')}).`, 503);
    const res = await send('https://api.resend.com/emails', {
      method: 'POST',
      // a Resend a User-Agent nélküli kérést 403-mal elutasítja, a Cloudflare pedig magától nem küld ilyet
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'User-Agent': 'Runner/1.0' },
      body: JSON.stringify({
        from: env.MAIL_FROM || 'Runner <onboarding@resend.dev>',
        to: [owner],
        subject: `Runner tanári kód – ${who}`,
        text: `Tanári regisztrációt kér:\n\nNév: ${who}\nEmail: ${mail}\n\nKód: ${code}\n\n` +
          `Ha ismered és tényleg tanár/edző, küldd el neki ezt a kódot. 7 napig érvényes, és csak a fenti email címmel működik.\n` +
          `Ha nem ismered, ne csinálj semmit.`,
      }),
    });
    if (res.ok) return;
    const detail = await res.text().catch(() => '');
    console.error('Resend hiba', res.status, detail); // a részletek csak a Cloudflare naplóban látszanak
    bad(`Nem sikerült elküldeni az emailt: ${mailProblem(res.status, detail)}`, 502);
  }

  // rövid ok a képernyőre; email címet és kulcsot nem árulhat el
  function mailProblem(status, detail) {
    if (/testing emails|verify a domain|domain is not verified/i.test(detail)) return 'az OWNER_EMAIL nem egyezik a Resend-fiók email címével.';
    if (status === 401 || /api key/i.test(detail)) return 'hibás a RESEND_API_KEY.';
    if (status === 422) return 'a Resend nem fogadta el a címet, ellenőrizd az OWNER_EMAIL értékét.';
    if (status === 429) return 'elfogyott a Resend kerete, próbáld később.';
    return `a Resend hibát adott (${status}).`;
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
    const first = str(body.firstName, 'Keresztnév'), last = str(body.lastName, 'Vezetéknév'), mail = email(body.email);
    if (db.get('SELECT 1 AS x FROM users WHERE email=?', mail)) bad('Ezzel az emaillel már van fiók.', 409);
    limit(`code-ip:${ip}`, 20, HOUR);
    limit(`code-to:${mail}`, 3, HOUR);
    limit('code-all', 50, DAY);
    const code = randomCode(8), hash = await sha256(`${mail}:${code}`);
    try {
      await sendTeacherCode(`${last} ${first}`, mail, code);
    } catch (e) {
      db.run('UPDATE rate SET n=n-1 WHERE k IN (?,?) AND n>0', `code-to:${mail}`, 'code-all');
      throw e;
    }
    db.run('INSERT OR REPLACE INTO teacher_codes(email,code,expires,tries) VALUES(?,?,?,0)', mail, hash, now() + 7 * DAY);
    return { ok: true };
  }, true);

  on('POST', '/auth/register', async ({ body, ip }) => {
    limit(`reg:${ip}`, 300, HOUR);
    const role = body.role === 'teacher' ? 'teacher' : body.role === 'student' ? 'student' : bad('Válassz: Student vagy Tanár.');
    const mail = email(body.email), first = str(body.firstName, 'Keresztnév'), last = str(body.lastName, 'Vezetéknév');
    const password = typeof body.password === 'string' ? body.password : '';
    if (password.length < 8 || password.length > 100) bad('A jelszó legalább 8 karakter legyen.');
    let age = null, school = null, consent = null, codeHash = null;
    if (role === 'student') {
      age = Number(body.age);
      if (!Number.isInteger(age) || age < 6 || age > 99) bad('Add meg az életkorod.');
      if (age < 16 && body.parentConsent !== true) bad('16 év alatt szülői beleegyezés kell.');
      consent = age < 16 ? 1 : 0;
      school = body.school ? str(body.school, 'Iskola / osztály', 1, 80) : null;
    } else {
      codeHash = await sha256(`${mail}:${String(body.teacherCode || '').trim().toUpperCase()}`);
    }
    if (db.get('SELECT 1 AS x FROM users WHERE email=?', mail)) bad('Ezzel az emaillel már van fiók.', 409);
    const salt = randomHex(16), pass = await hashPassword(password, salt), id = crypto.randomUUID();
    // innen nincs await az írásig, így a kód nem használható fel kétszer
    if (role === 'teacher') {
      const row = db.get('SELECT * FROM teacher_codes WHERE email=?', mail);
      if (!row || row.expires < now() || row.tries >= 5) bad('Nincs érvényes kód ehhez az emailhez. Kérj újat.', 403);
      if (!safeEqual(row.code, codeHash)) {
        db.run('UPDATE teacher_codes SET tries=tries+1 WHERE email=?', mail);
        bad('Hibás tanári kód.', 403);
      }
    }
    if (db.get('SELECT 1 AS x FROM users WHERE email=?', mail)) bad('Ezzel az emaillel már van fiók.', 409);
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
    if (!u || !safeEqual(u.pass, h)) bad('Hibás email vagy jelszó.', 401);
    return { token: await newSession(u.id), user: publicUser(u) };
  }, true);

  on('POST', '/auth/logout', async ({ token }) => { db.run('DELETE FROM sessions WHERE token=?', await sha256(token)); return { ok: true }; });
  on('GET', '/me', ({ user }) => ({ user: publicUser(user) }));

  on('POST', '/me/delete', async ({ user, body }) => {
    limit(`del:${user.id}`, 5, HOUR);
    if (!safeEqual(user.pass, await hashPassword(String(body.password || '').slice(0, 100), user.salt))) bad('Hibás jelszó.', 403);
    db.tx(() => {
      for (const t of db.all('SELECT id FROM teams WHERE teacher_id=?', user.id)) deleteTeam(t.id);
      for (const table of ['runs', 'members', 'messages', 'sessions']) db.run(`DELETE FROM ${table} WHERE user_id=?`, user.id);
      db.run('DELETE FROM users WHERE id=?', user.id);
    });
    return { ok: true };
  });

  on('GET', '/groups', ({ user }) => {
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
        const out = { id: r.id, name: r.name, teacher: `${r.last} ${r.first}`, members: r.members, active: r.active };
        const me = r.teacher_id === user.id ? null : db.get('SELECT user_id, joined FROM members WHERE team_id=? AND user_id=?', r.id, user.id);
        if (me) {
          out.stats = stats(r.id, me);
          const todo = db.get(
            `SELECT * FROM quests q WHERE q.team_id=? AND q.start_at<=? AND q.end_at>?
             AND NOT EXISTS(SELECT 1 FROM runs x WHERE x.quest_id=q.id AND x.user_id=?) ORDER BY q.end_at LIMIT 1`,
            r.id, t, t, user.id);
          out.todo = todo ? questOut(todo) : null;
        }
        return out;
      }),
    };
  });

  on('POST', '/groups', ({ user, body }) => {
    if (user.role !== 'teacher') bad('Csoportot csak tanár hozhat létre.', 403);
    limit(`team:${user.id}`, 20, DAY);
    const name = str(body.name, 'Csoport neve', 1, 60), id = crypto.randomUUID();
    db.run('INSERT INTO teams(id,teacher_id,name,join_code,created) VALUES(?,?,?,?,?)', id, user.id, name, randomCode(8), now());
    return { id };
  });

  on('GET', '/groups/:id', ({ user, params: [id], req }) => {
    closeDueQuests();
    const { team, coach } = teamFor(user, id);
    const members = db.all(
      `SELECT u.*, m.joined, m.user_id FROM members m JOIN users u ON u.id=m.user_id WHERE m.team_id=? ORDER BY u.last, u.first`, id)
      .map((m) => ({
        id: m.id, name: fullName(m), ...stats(id, m),
        ...(coach ? { email: m.email, age: m.age, school: m.school } : {}),
      }));
    const runs = db.all(
      `SELECT r.id, r.quest_id, r.user_id, r.distance_m, r.duration_ms, r.avg_kmh, r.on_route, r.ended_at, u.first, u.last
       FROM runs r JOIN quests q ON q.id=r.quest_id JOIN users u ON u.id=r.user_id WHERE q.team_id=? ORDER BY r.distance_m DESC`, id)
      .map((r) => ({
        id: r.id, questId: r.quest_id, userId: r.user_id, name: `${r.last} ${r.first}`, distanceM: r.distance_m,
        durationMs: r.duration_ms, avgKmh: r.avg_kmh, onRoutePct: r.on_route, endedAt: r.ended_at,
      }));
    return {
      group: { id, name: team.name, ...(coach ? { joinCode: team.join_code, shareUrl: shareUrl(req, team.join_code) } : {}) },
      coach, members, runs, serverTime: now(),
      quests: db.all('SELECT * FROM quests WHERE team_id=? ORDER BY end_at DESC LIMIT 100', id).map(questOut),
      messages: db.all('SELECT id, kind, text, quest_id AS questId, run_id AS runId, created FROM messages WHERE team_id=? ORDER BY id DESC LIMIT 100', id),
    };
  });

  on('POST', '/groups/:id/rename', ({ user, params: [id], body }) => {
    coachOnly(user, id);
    db.run('UPDATE teams SET name=? WHERE id=?', str(body.name, 'Csoport neve', 1, 60), id);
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
    if (user.role !== 'student') bad('Join kóddal diákok léphetnek be.', 403);
    limit(`join:${user.id}`, 20, 15 * 60e3);
    const code = String(body.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const t = db.get('SELECT * FROM teams WHERE join_code=?', code);
    if (!t) bad('Nincs ilyen join kód.', 404);
    if (!db.get('SELECT 1 AS x FROM members WHERE team_id=? AND user_id=?', t.id, user.id)) {
      db.run('INSERT INTO members(team_id,user_id,joined) VALUES(?,?,?)', t.id, user.id, now());
      post(t.id, 'join', `${fullName(user)} csatlakozott a csoporthoz.`, { userId: user.id });
    }
    return { id: t.id, name: t.name };
  });

  on('POST', '/groups/:id/quests', ({ user, params: [id], body }) => {
    coachOnly(user, id);
    limit(`quest:${user.id}`, 60, DAY);
    const title = str(body.title, 'Quest neve', 1, 80);
    const note = body.note ? str(body.note, 'Leírás', 1, 500) : null;
    const distance = body.distanceM == null ? null : Math.round(Number(body.distanceM));
    if (distance !== null && !(distance >= 200 && distance <= 50000)) bad('A táv 0,2 és 50 km között legyen.');
    const minKmh = body.minKmh == null ? null : Number(body.minKmh);
    if (minKmh !== null && !(minKmh >= 1 && minKmh <= 25)) bad('A minimum sebesség 1 és 25 km/h között legyen.');
    const startAt = Number(body.startAt), endAt = Number(body.endAt);
    if (!Number.isFinite(startAt) || !Number.isFinite(endAt) || endAt <= startAt) bad('A vége legyen később, mint a kezdete.');
    if (endAt <= now()) bad('A határidő már elmúlt.');
    if (endAt - startAt > 60 * DAY) bad('Egy quest legfeljebb 60 napig tarthat.');
    const qid = crypto.randomUUID();
    db.run('INSERT INTO quests(id,team_id,title,note,distance_m,min_kmh,start_at,end_at,created) VALUES(?,?,?,?,?,?,?,?,?)',
      qid, id, title, note, distance, minKmh, startAt, endAt, now());
    const what = distance ? `${distance / 1000} km` : 'szabad táv';
    post(id, 'quest', `Új futás quest: „${title}” – ${what}${minKmh ? `, min. ${minKmh} km/h` : ''}. ${fmtDate(startAt)} – ${fmtDate(endAt)}`, { questId: qid });
    return { id: qid };
  });

  on('POST', '/quests/:id/delete', ({ user, params: [qid] }) => {
    const q = db.get('SELECT * FROM quests WHERE id=?', qid);
    if (!q) bad('Nincs ilyen quest.', 404);
    coachOnly(user, q.team_id);
    db.tx(() => {
      for (const table of ['runs', 'messages']) db.run(`DELETE FROM ${table} WHERE quest_id=?`, qid);
      db.run('DELETE FROM quests WHERE id=?', qid);
    });
    return { ok: true };
  });

  on('POST', '/quests/:id/runs', ({ user, params: [qid], body }) => {
    const q = db.get('SELECT * FROM quests WHERE id=?', qid);
    if (!q) bad('Ezt a questet törölték.', 404);
    const { coach } = teamFor(user, q.team_id);
    if (coach || user.role !== 'student') bad('Futást csak diák küldhet be.', 403);
    limit(`run:${user.id}`, 30, HOUR);
    if (db.get('SELECT 1 AS x FROM runs WHERE quest_id=? AND user_id=?', qid, user.id)) bad('Ezt a questet már beküldted.', 409);
    if (q.closed || now() > q.end_at + GRACE) bad('Lejárt a beküldési határidő.', 410);
    const points = body.points, plan = body.plan;
    if (!Array.isArray(points) || points.length < 2 || points.length > 30000 || !points.every((p) => Array.isArray(p) && p.length === 6))
      bad('Hibás futásadat.');
    if (!Array.isArray(plan) || plan.length < 2 || plan.length > 5000 ||
      !plan.every((p) => Array.isArray(p) && inCluj(p[0], p[1]))) bad('Hibás útvonal (csak Kolozsvár).');
    const r = evaluateRun(points, { distanceM: q.distance_m, minKmh: q.min_kmh, startAt: q.start_at, endAt: q.end_at }, plan, now());
    if (!r.ok) bad(r.reason, 422);
    const rid = crypto.randomUUID(), startedAt = r.track.length ? points[0][0] : now();
    db.tx(() => {
      db.run(`INSERT INTO runs(id,quest_id,user_id,distance_m,duration_ms,avg_kmh,on_route,track,plan,started_at,ended_at,created)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`, rid, qid, user.id, r.distance, r.duration, r.avgKmh, r.onRoutePct,
        JSON.stringify(thin(r.track)), JSON.stringify(thin(plan, 3)), startedAt, startedAt + r.duration, now());
      post(q.team_id, 'run', `${fullName(user)} megcsinálta: „${q.title}” – ${(r.distance / 1000).toFixed(2)} km, ${r.avgKmh.toFixed(1)} km/h`,
        { questId: qid, userId: user.id, runId: rid });
    });
    return { id: rid, distanceM: r.distance, durationMs: r.duration, avgKmh: r.avgKmh };
  });

  // Útvonalat csak a tanár és maga a futó láthatja (a nyomvonal elárulhatja, hol lakik a gyerek)
  on('GET', '/runs/:id', ({ user, params: [rid] }) => {
    const r = db.get('SELECT r.*, t.teacher_id FROM runs r JOIN quests q ON q.id=r.quest_id JOIN teams t ON t.id=q.team_id WHERE r.id=?', rid);
    if (!r) bad('Nincs ilyen futás.', 404);
    if (r.user_id !== user.id && r.teacher_id !== user.id) bad('Az útvonalat csak a tanár láthatja.', 403);
    return { track: JSON.parse(r.track), plan: JSON.parse(r.plan), distanceM: r.distance_m, durationMs: r.duration_ms, avgKmh: r.avg_kmh, onRoutePct: r.on_route };
  });

  // ---------- a weboldal beállításai ----------
  const ESRI = 'World_Imagery/MapServer/tile/{z}/{y}/{x}';
  on('GET', '/config', () => ({
    tiles: env.ESRI_KEY
      ? `https://ibasemaps-api.arcgis.com/arcgis/rest/services/${ESRI}?token=${encodeURIComponent(env.ESRI_KEY)}`
      : `https://server.arcgisonline.com/ArcGIS/rest/services/${ESRI}`,
    attribution: 'Műhold: Powered by Esri — Esri, Maxar, Earthstar Geographics',
    apkUrl: env.APK_URL || 'https://github.com/DevTop-dev/Runner/releases/latest/download/Runner.apk',
  }), true);

  const json = (data, status = 200) => new Response(JSON.stringify(data), {
    status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });

  async function handle(req) {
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
          if (text.length > 3e6) bad('Túl nagy kérés.', 413);
          try { body = text ? JSON.parse(text) : {}; } catch { bad('Hibás kérés.'); }
          if (!body || typeof body !== 'object') bad('Hibás kérés.');
        }
        return json(await route.handler({ ...session, req, body, params: m.slice(1), ip: req.headers.get('cf-connecting-ip') || 'local' }));
      }
      return json({ error: 'Nincs ilyen oldal.' }, 404);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status);
      console.error(e);
      return json({ error: 'Szerverhiba.' }, 500);
    }
  }

  return { handle, closeDueQuests };
}
