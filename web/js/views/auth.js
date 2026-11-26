import { api, getConfig, native, session, store } from '../api.js';
import { btn, field, form, h, icon, toast } from '../ui.js';

const back = (nav, to) => btn('Vissza', () => nav.back(to), { kind: 'ghost small back', icon: 'back' });
const logo = () => h('div', { class: 'logo' }, h('img', { src: '/icons/logo.svg', alt: '' }), h('span', {}, 'Runner'));
const auth = (nav, to, title, sub, ...body) => ({ el: h('div', { class: 'auth' }, back(nav, to), logo(), h('h1', {}, title), sub ? h('p', { class: 'sub' }, sub) : null, body) });
const privacy = () => h('p', { class: 'fine' }, 'A regisztrációval elfogadod az ', h('a', { href: '/adatvedelem.html' }, 'adatvédelmi tájékoztatót'), '.');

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
    h('div', { class: 'float a' }, h('small', {}, 'Táv'), h('b', {}, '2.00 km')),
    h('div', { class: 'float b' }, icon('flame', 26), h('b', {}, '7'), h('small', {}, 'streak')));
}

export async function welcome({ nav }) {
  const invite = store.get('invite');
  const cfg = native ? null : await getConfig();
  const feature = (ic, title, text) => h('div', { class: 'feature' }, icon(ic, 28), h('h3', {}, title), h('p', {}, text));
  return {
    el: h('div', { class: 'welcome' },
      h('div', { class: 'hero' },
        h('div', { class: 'hero-text' }, logo(),
          h('h1', {}, 'Fuss a ', h('em', {}, 'csapatoddal.')),
          h('p', {}, 'Heti futás questek, élő mérés és streak Kolozsváron. Ingyenes.'),
          invite ? h('div', { class: 'banner' }, icon('users'), h('span', {}, `Meghívást kaptál egy csoportba (${invite}). Jelentkezz be vagy regisztrálj!`)) : null,
          h('div', { class: 'actions' },
            btn('Log in', () => nav.go('login'), { kind: 'primary big' }),
            btn('Sign up', () => nav.go('signup'), { kind: 'ghost big' })),
          cfg ? h('div', { class: 'platforms' },
            h('a', { href: cfg.apkUrl }, icon('download', 18), 'Android app'),
            h('a', { href: '#/download' }, icon('phone', 18), 'iPhone'),
            h('span', {}, icon('desktop', 18), 'Számítógépen itt, a böngészőben')) : null),
        hero()),
      h('div', { class: 'features' },
        feature('flag', 'Heti questek', 'Az edző beállítja a távot, a sebességet és a határidőt.'),
        feature('flame', 'Streak', 'Teljesíts sorban mindent. Egy kihagyás nulláz.'),
        feature('map', 'Műholdas térkép', 'Tervezd meg az útvonalat, és lásd, ha letérsz róla.'),
        feature('trophy', 'Ranglista', 'A csapat látja, ki mennyit futott.')),
      h('p', { class: 'fine center' }, h('a', { href: '/adatvedelem.html' }, 'Adatvédelem'))),
  };
}

export function login({ nav }) {
  const email = field('Email', { type: 'email', autocomplete: 'email', name: 'email' });
  const pass = field('Jelszó', { type: 'password', autocomplete: 'current-password', name: 'password' });
  return auth(nav, '', 'Log in', 'Üdv újra a pályán.',
    form([email.el, pass.el], 'Belépés', async () => signedIn(nav, await api('/auth/login', { email: email.input.value, password: pass.input.value }))));
}

export function role({ nav }) {
  const choice = (title, text, ic, to) => h('button', { type: 'button', class: 'choice', onclick: () => nav.go(to) },
    icon(ic, 34), h('span', {}, h('b', {}, title), h('small', {}, text)), icon('next'));
  return auth(nav, '', 'Sign up', 'Ki vagy?',
    h('div', { class: 'stack' },
      choice('Student', 'Futok, és csatlakozom egy csoporthoz', 'bolt', 'signup/student'),
      choice('Tanár', 'Csoportot vezetek és feladatokat adok', 'users', 'signup/teacher')));
}

export function signupStudent({ nav }) {
  const last = field('Vezetéknév', { autocomplete: 'family-name', name: 'lastName' });
  const first = field('Keresztnév', { autocomplete: 'given-name', name: 'firstName' });
  const email = field('Email', { type: 'email', autocomplete: 'email', name: 'email' });
  const pass = field('Jelszó (legalább 8 karakter)', { type: 'password', autocomplete: 'new-password', name: 'password' });
  const age = field('Életkor', { type: 'number', inputmode: 'numeric', min: 6, max: 99, name: 'age' });
  const school = field('Iskola / osztály (nem kötelező)', { name: 'school' });
  const consent = h('input', { type: 'checkbox', name: 'consent' });
  const consentRow = h('label', { class: 'check' }, consent, h('span', {}, 'Szülőm / gondviselőm beleegyezett, hogy regisztráljak, és az app futás közben mérje a helyzetemet.'));
  consentRow.hidden = true;
  age.input.addEventListener('input', () => { consentRow.hidden = !(Number(age.input.value) > 0 && Number(age.input.value) < 16); });
  return auth(nav, 'signup', 'Student', 'Pár adat, és indulhat a futás.',
    form([h('div', { class: 'two' }, last.el, first.el), email.el, pass.el, h('div', { class: 'two' }, age.el, school.el), consentRow], 'Tovább', async () => {
      const data = await api('/auth/register', {
        role: 'student', lastName: last.input.value, firstName: first.input.value, email: email.input.value, password: pass.input.value,
        age: Number(age.input.value), school: school.input.value.trim() || null, parentConsent: consent.checked,
      });
      await signedIn(nav, data, 'join');
    }, privacy()));
}

export function signupTeacher({ nav }) {
  const last = field('Vezetéknév', { autocomplete: 'family-name', name: 'lastName' });
  const first = field('Keresztnév', { autocomplete: 'given-name', name: 'firstName' });
  const email = field('Email', { type: 'email', autocomplete: 'email', name: 'email' });
  const code = field('Tanári kód', { autocapitalize: 'characters', autocomplete: 'off', maxlength: 8, name: 'code', class: 'code-input' });
  const pass = field('Jelszó (legalább 8 karakter)', { type: 'password', autocomplete: 'new-password', name: 'password' });
  const note = h('p', { class: 'banner', hidden: true }, 'A kérés elment. A kódot a Runner üzemeltetőjétől kapod meg. Írd be ide, ugyanazzal az email címmel.');
  const ask = btn('Ask for kód', async () => {
    await api('/auth/teacher-code', { firstName: first.input.value, lastName: last.input.value, email: email.input.value });
    note.hidden = false; toast('Kód kérés elküldve');
  }, { kind: 'ghost wide' });
  return auth(nav, 'signup', 'Tanár', '1. Kérj kódot. 2. Írd be, és regisztrálj.',
    form([h('div', { class: 'two' }, last.el, first.el), email.el, ask, note, code.el, pass.el], 'Sign up', async () => {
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
    if (user.role !== 'student') toast('Join kóddal diákok léphetnek be.', 'err');
    else {
      try {
        const g = await api('/join', { code: invite });
        toast(`Bent vagy: ${g.name}`);
        nav.go(`group/${g.id}`, { replace: true }); return null;
      } catch (e) { toast(e.message, 'err'); }
    }
  }
  if (user.role !== 'student') { nav.go('home', { replace: true }); return null; }
  const input = field('Join kód', { maxlength: 8, autocapitalize: 'characters', autocomplete: 'off', class: 'code-input', value: invite, name: 'join' });
  const ua = navigator.userAgent;
  return auth(nav, 'home', 'Enter join kód', 'A kódot az edződ látja a csoportjánál.',
    form([input.el], 'Csatlakozás', async () => {
      const g = await api('/join', { code: input.input.value });
      nav.go(`group/${g.id}`, { replace: true });
    }, [
      !native && /Android/i.test(ua) && invite ? h('a', { class: 'btn ghost wide', href: `runner://join/${invite}` }, 'Megnyitás az Android appban') : null,
      btn('Később', () => nav.go('home', { replace: true }), { kind: 'ghost wide' }),
    ]));
}
