import { api, native, session, store } from './api.js';
import { h, icon, toast } from './ui.js';
import { tracker } from './tracker.js';
import { applyDocument, lang, t } from './lang.js';
import { login, role, signupStudent, signupTeacher, welcome, join } from './views/auth.js';
import { home } from './views/home.js';
import { group, newQuest } from './views/group.js';
import { plan, running, result, runView, places } from './views/run.js';
import { profile, download } from './views/profile.js';

const ID = '([\\w-]+)';
// [minta, nézet, kinek: 'out' = kijelentkezve, 'in' = bejelentkezve, 'any']
const ROUTES = [
  [/^$/, welcome, 'out'], [/^login$/, login, 'out'], [/^signup$/, role, 'out'],
  [/^signup\/student$/, signupStudent, 'out'], [/^signup\/teacher$/, signupTeacher, 'out'],
  [/^join(?:\/([A-Za-z0-9]{8}))?$/, join, 'any'],
  [/^home$/, home, 'in'], [new RegExp(`^group/${ID}$`), group, 'in'], [new RegExp(`^group/${ID}/new$`), newQuest, 'in'],
  [new RegExp(`^plan/${ID}/${ID}$`), plan, 'in'], [/^run$/, running, 'in'], [/^result$/, result, 'in'],
  [new RegExp(`^runview/${ID}$`), runView, 'in'], [/^places$/, places, 'in'], [/^profile$/, profile, 'in'],
  [/^download$/, download, 'any'],
];

const root = document.getElementById('app');
let version = 0, cleanup = null;
let shown = null, goingBack = false; // az éppen látható oldal: { path, d }
const depth = () => history.state?.d || 0;

export const nav = {
  go(route, { replace = false } = {}) {
    history[replace ? 'replaceState' : 'pushState']({ d: depth() + (replace ? 0 : 1) }, '', `#/${route}`);
    render();
  },
  back(fallback = 'home') { if (depth() > 0) history.back(); else { goingBack = true; this.go(fallback, { replace: true }); } },
  /** bejelentkezés után: ha meghívó linkkel jött, oda visszük */
  async entered(fallback = 'home') {
    const code = store.get('invite');
    this.go(code && session.user.role === 'student' ? `join/${code}` : fallback, { replace: true });
  },
};

const NAV = [['home', 'home', 'home'], ['places', 'nav.places', 'map'], ['profile', 'nav.profile', 'user']]; // [útvonal, felirat kulcsa, ikon]
const brand = () => h('a', { class: 'brand', href: '#/home' }, h('img', { src: '/icons/logo.svg', alt: '' }), h('span', {}, 'Runner'));
const links = (active) => NAV.map(([to, label, ic]) => h('a', { href: `#/${to}`, class: active === to ? 'on' : '' }, icon(ic), h('span', {}, t(label))));

// merre csússzon az új oldal: a menüpontok között a sorrendjük szerint, máskülönben előre vagy vissza
function direction(path, d, back) {
  if (!shown || shown.path === path) return null;
  const tab = (p) => NAV.findIndex(([to]) => to === p);
  if (tab(path) >= 0 && tab(shown.path) >= 0) return tab(path) > tab(shown.path) ? 'forward' : 'back';
  return back || d < shown.d ? 'back' : 'forward';
}

// az új oldal becsúszik (ahol a böngésző tudja, a régi közben kicsúszik)
function slide(dir, swap) {
  if (!dir || matchMedia('(prefers-reduced-motion: reduce)').matches) return swap();
  const html = document.documentElement;
  if (document.startViewTransition) {
    html.dataset.slide = dir;
    const transition = document.startViewTransition(swap);
    transition.ready.catch(() => {});
    transition.finished.finally(() => { if (html.dataset.slide === dir) delete html.dataset.slide; });
    return undefined;
  }
  swap();
  const main = root.querySelector('main');
  main.classList.add(`enter-${dir}`);
  main.addEventListener('animationend', (e) => { if (e.target === main) main.classList.remove(`enter-${dir}`); });
  return undefined;
}

async function render() {
  const mine = ++version;
  const path = location.hash.replace(/^#\/?/, '');
  // sima linkre kattintva nincs állapot: itt kap sorszámot, hogy a „vissza” és az irány jó legyen
  if (history.state === null) history.replaceState({ d: shown ? shown.d + (shown.path === path ? 0 : 1) : 0 }, '');
  let match = null, entry = null;
  for (const r of ROUTES) { match = path.match(r[0]); if (match) { entry = r; break; } }
  if (!entry) return nav.go(session.token ? 'home' : '', { replace: true });
  const [, view, who] = entry;
  if (who === 'in' && !session.token) return nav.go('', { replace: true });
  if (who === 'out' && session.token) return nav.go('home', { replace: true });

  cleanup?.(); cleanup = null;
  document.querySelectorAll('.modal').forEach((m) => m.remove());
  // töltés közben a régi oldal marad látható, fölötte csík fut; üres képernyőn pörgő jel
  const slow = setTimeout(() => {
    if (mine !== version) return;
    if (shown) document.documentElement.classList.add('waiting'); else root.replaceChildren(h('div', { class: 'loading' }, h('i')));
  }, 150);
  let page;
  try {
    page = await view({ nav, params: match.slice(1), user: session.user });
  } catch (e) {
    page = { el: h('div', { class: 'empty' }, icon('x', 40), h('h3', {}, t('oops')), h('p', {}, e.message),
      h('button', { class: 'btn primary', onclick: render }, h('span', {}, t('retry'))), h('a', { class: 'btn ghost', href: '#/home' }, h('span', {}, t('home')))) };
  }
  clearTimeout(slow);
  if (mine === version) document.documentElement.classList.remove('waiting');
  if (mine !== version) return page?.cleanup?.();
  if (!page) return undefined; // a nézet átirányított
  cleanup = page.cleanup;
  const full = !!page.full, shell = !!session.token && !full;
  const dir = direction(path, depth(), goingBack);
  goingBack = false;
  shown = { path, d: depth() };
  slide(dir, () => {
    if (mine !== version) return;
    document.body.className = [native ? 'native' : '', shell ? 'shell' : full ? 'full' : 'landing'].join(' ');
    root.replaceChildren(...(shell
      ? [h('aside', {}, brand(), h('nav', {}, links(page.tab)), native ? null : h('a', { class: 'get', href: '#/download' }, icon('download'), h('span', {}, t('nav.download')))),
        h('main', {}, page.el), h('nav', { class: 'tabs' }, links(page.tab))]
      : [h('main', {}, page.el)]));
    window.scrollTo(0, 0);
    page.mounted?.();
  });
  return undefined;
}

window.addEventListener('popstate', render);

// nyelvváltás: az oldal újrarajzolódik, a beírt adatok megmaradnak
window.addEventListener('runner-lang', async () => {
  const typed = [...root.querySelectorAll('input[name], textarea[name]')].map((i) => [i.name, i.value, i.checked]);
  tracker.setLang(lang);
  await render();
  for (const [name, value, checked] of typed) {
    const input = root.querySelector(`[name="${CSS.escape(name)}"]`);
    if (!input) continue;
    input.value = value; input.checked = checked;
    input.dispatchEvent(new Event('input'));
  }
});

(async () => {
  applyDocument();
  tracker.setLang(lang);
  const invite = location.hash.match(/^#\/join\/([A-Za-z0-9]{8})$/);
  if (invite) store.set('invite', invite[1].toUpperCase());
  if (session.token) {
    api('/me').then((r) => store.set('user', r.user)).catch(() => {});
    const snap = await tracker.snapshot().catch(() => null);
    // ha futás közben bezáródott, oda térünk vissza
    if (snap && snap.run.userId === session.user.id) history.replaceState({ d: 0 }, '', snap.run.finishedAt ? '#/result' : '#/run');
    else if (!location.hash || location.hash === '#/') history.replaceState({ d: 0 }, '', '#/home');
  }
  render();
  if ('serviceWorker' in navigator && !native && location.protocol === 'https:') navigator.serviceWorker.register('/sw.js').catch(() => {});
})();
window.addEventListener('unhandledrejection', (e) => toast(e.reason?.message || t('unexpected'), 'err'));
