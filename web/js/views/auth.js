import { api, getConfig, native, session, store } from '../api.js';
import { btn, field, form, h, icon, langSwitch, toast } from '../ui.js';
import { lang, t } from '../lang.js';

const back = (nav, to) => btn(t('back'), () => nav.back(to), { kind: 'ghost small back', icon: 'back' });
const logo = () => h('div', { class: 'logo' }, h('img', { src: '/icons/logo.svg', alt: '' }), h('span', {}, 'Runner'));
const auth = (nav, to, title, sub, ...body) => ({ el: h('div', { class: 'auth' }, h('div', { class: 'auth-top' }, back(nav, to), langSwitch()), logo(), h('h1', {}, title), sub ? h('p', { class: 'sub' }, sub) : null, body) });
const privacy = () => h('p', { class: 'fine' }, t('accept.before'), h('a', { href: '/privacy.html' }, t('accept.link')), '.');
// névmezők a nyelvnek megfelelő sorrendben
const names = (last, first) => h('div', { class: 'two' }, lang === 'en' ? [first.el, last.el] : [last.el, first.el]);

async function signedIn(nav, data, next) { session.set(data); await nav.entered(next); }

function hero() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg'); svg.setAttribute('viewBox', '0 0 420 300'); svg.setAttribute('class', 'hero-art'); svg.setAttribute('aria-hidden', 'true');
  const add = (tag, attrs) => { const n = document.createElementNS(ns, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); svg.append(n); };
  for (let i = 0; i < 9; i++) add('path', { class: 'grid', d: `M0 ${20 + i * 34} H420 M${14 + i * 50} 0 V300` });
  const d = 'M40 250 C60 190 130 235 150 180 S110 90 190 80 S270 160 310 130 S330 55 385 45';
  add('path', { class: 'glow', d }); add('path', { class: 'line', d, pathLength: 1 });
  add('circle', { cx: 40, cy: 250, r: 10, class: 'dot' }); add('circle', { cx: 385, cy: 45, r: 10, class: 'dot end' });
  return h('div', { class: 'hero-visual' }, svg,
    h('div', { class: 'float a' }, h('small', {}, t('hero.distance')), h('b', {}, '2.00 km')),
    h('div', { class: 'float b' }, icon('flame', 26), h('b', {}, '7'), h('small', {}, t('streak'))));
}

export async function welcome({ nav }) {
  const invite = store.get('invite');
  const cfg = native ? null : await getConfig();
  const feature = (ic, title, text) => h('div', { class: 'feature' }, icon(ic, 28), h('h3', {}, title), h('p', {}, text));
  return {
    el: h('div', { class: 'welcome' },
      h('div', { class: 'welcome-top' }, langSwitch()),
      h('div', { class: 'hero' },
        h('div', { class: 'hero-text' }, logo(),
          h('h1', {}, t('hero.a'), ' ', h('em', {}, t('hero.b'))),
          h('p', {}, t('hero.sub')),
          invite ? h('div', { class: 'banner' }, icon('users'), h('span', {}, t('invite.banner', { code: invite }))) : null,
          h('div', { class: 'actions' },
            btn(t('login'), () => nav.go('login'), { kind: 'primary big', 'data-testid': 'go-login' }),
            btn(t('signup'), () => nav.go('signup'), { kind: 'ghost big', 'data-testid': 'go-signup' })),
          cfg ? h('div', { class: 'platforms' },
            h('a', { href: cfg.apkUrl }, icon('download', 18), t('platform.android')),
            h('a', { href: '#/download' }, icon('phone', 18), 'iPhone'),
            h('span', {}, icon('desktop', 18), t('platform.desktop'))) : null),
        hero()),
      h('div', { class: 'features' },
        feature('flag', t('feature.quests'), t('feature.quests.text')),
        feature('flame', t('feature.streak'), t('feature.streak.text')),
        feature('map', t('feature.map'), t('feature.map.text')),
        feature('trophy', t('feature.rank'), t('feature.rank.text'))),
      h('p', { class: 'fine center' }, h('a', { href: '/privacy.html' }, t('privacy')))),
  };
}

export function login({ nav }) {
  const email = field(t('email'), { type: 'email', autocomplete: 'email', name: 'email' });
  const pass = field(t('password'), { type: 'password', autocomplete: 'current-password', name: 'password' });
  return auth(nav, '', t('login'), t('login.sub'),
    form([email.el, pass.el], t('login.submit'), async () => signedIn(nav, await api('/auth/login', { email: email.input.value, password: pass.input.value }))));
}

export function role({ nav }) {
  const choice = (title, text, ic, to) => h('button', { type: 'button', class: 'choice', 'data-testid': to.replace('signup/', 'role-'), onclick: () => nav.go(to) },
    icon(ic, 34), h('span', {}, h('b', {}, title), h('small', {}, text)), icon('next'));
  return auth(nav, '', t('signup'), t('role.sub'),
    h('div', { class: 'stack' },
      choice(t('student'), t('role.student'), 'bolt', 'signup/student'),
      choice(t('teacher'), t('role.teacher'), 'users', 'signup/teacher')));
}

export function signupStudent({ nav }) {
  const last = field(t('lastName'), { autocomplete: 'family-name', name: 'lastName' });
  const first = field(t('firstName'), { autocomplete: 'given-name', name: 'firstName' });
  const email = field(t('email'), { type: 'email', autocomplete: 'email', name: 'email' });
  const pass = field(t('password8'), { type: 'password', autocomplete: 'new-password', name: 'password' });
  const age = field(t('age'), { type: 'number', inputmode: 'numeric', min: 6, max: 99, name: 'age' });
  const school = field(t('school.optional'), { name: 'school' });
  const consent = h('input', { type: 'checkbox', name: 'consent' });
  const consentRow = h('label', { class: 'check' }, consent, h('span', {}, t('consent')));
  consentRow.hidden = true;
  age.input.addEventListener('input', () => { consentRow.hidden = !(Number(age.input.value) > 0 && Number(age.input.value) < 16); });
  return auth(nav, 'signup', t('student'), t('student.sub'),
    form([names(last, first), email.el, pass.el, h('div', { class: 'two' }, age.el, school.el), consentRow], t('next'), async () => {
      const data = await api('/auth/register', {
        role: 'student', lastName: last.input.value, firstName: first.input.value, email: email.input.value, password: pass.input.value,
        age: Number(age.input.value), school: school.input.value.trim() || null, parentConsent: consent.checked,
      });
      await signedIn(nav, data, 'join');
    }, privacy()));
}

export function signupTeacher({ nav }) {
  const last = field(t('lastName'), { autocomplete: 'family-name', name: 'lastName' });
  const first = field(t('firstName'), { autocomplete: 'given-name', name: 'firstName' });
  const email = field(t('email'), { type: 'email', autocomplete: 'email', name: 'email' });
  const code = field(t('teacher.code'), { autocapitalize: 'characters', autocomplete: 'off', maxlength: 8, name: 'code', class: 'code-input' });
  const pass = field(t('password8'), { type: 'password', autocomplete: 'new-password', name: 'password' });
  const note = h('p', { class: 'banner', hidden: true }, t('teacher.note'));
  const ask = btn(t('teacher.ask'), async () => {
    await api('/auth/teacher-code', { firstName: first.input.value, lastName: last.input.value, email: email.input.value });
    note.hidden = false; toast(t('teacher.asked'));
  }, { kind: 'ghost wide', 'data-testid': 'ask-code' });
  return auth(nav, 'signup', t('teacher'), t('teacher.sub'),
    form([names(last, first), email.el, ask, note, code.el, pass.el], t('signup'), async () => {
      const data = await api('/auth/register', {
        role: 'teacher', lastName: last.input.value, firstName: first.input.value, email: email.input.value,
        password: pass.input.value, teacherCode: code.input.value,
      });
      await signedIn(nav, data, 'home');
    }, privacy()));
}

export async function join({ nav, params: [code], user }) {
  const invite = (code || '').toUpperCase();
  if (!session.token) { if (invite) store.set('invite', invite); nav.go('', { replace: true }); return null; }
  if (invite) {
    store.del('invite');
    if (user.role !== 'student') toast(t('join.students'), 'err');
    else {
      try {
        const g = await api('/join', { code: invite });
        toast(t('join.in', { name: g.name }));
        nav.go(`group/${g.id}`, { replace: true }); return null;
      } catch (e) { toast(e.message, 'err'); }
    }
  }
  if (user.role !== 'student') { nav.go('home', { replace: true }); return null; }
  const input = field(t('join.code'), { maxlength: 8, autocapitalize: 'characters', autocomplete: 'off', class: 'code-input', value: invite, name: 'join' });
  const ua = navigator.userAgent;
  return auth(nav, 'home', t('join.title'), t('join.sub'),
    form([input.el], t('join.submit'), async () => {
      const g = await api('/join', { code: input.input.value });
      nav.go(`group/${g.id}`, { replace: true });
    }, [
      !native && /Android/i.test(ua) && invite ? h('a', { class: 'btn ghost wide', href: `runner://join/${invite}` }, t('join.openApp')) : null,
      btn(t('later'), () => nav.go('home', { replace: true }), { kind: 'ghost wide' }),
    ]));
}
