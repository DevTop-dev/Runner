import { api, getConfig, native, session, store } from '../api.js';
import { btn, card, dialog, h, icon, toast } from '../ui.js';
import { tracker } from '../tracker.js';

export function profile({ nav, user }) {
  const row = (label, value) => h('div', { class: 'info' }, h('small', {}, label), h('b', {}, value));
  const leave = async () => { await tracker.discard().catch(() => {}); session.clear(); store.del('invite'); nav.go('', { replace: true }); };
  return {
    tab: 'profile',
    el: h('div', { class: 'page narrow' },
      h('div', { class: 'profile-head' }, h('div', { class: 'avatar xl' }, user.firstName.charAt(0).toUpperCase()), h('h1', {}, `${user.lastName} ${user.firstName}`), h('span', { class: 'tag' }, user.role === 'teacher' ? 'Tanár' : 'Student')),
      card(row('Email', user.email), user.age ? row('Életkor', `${user.age} év`) : null, user.school ? row('Iskola / osztály', user.school) : null),
      native ? null : h('a', { class: 'btn ghost wide', href: '#/download' }, icon('download', 20), h('span', {}, 'App letöltése')),
      h('a', { class: 'btn ghost wide', href: '/adatvedelem.html' }, icon('lock', 20), h('span', {}, 'Adatvédelem')),
      btn('Kijelentkezés', async () => {
        const snap = await tracker.snapshot().catch(() => null);
        if (snap && !(await dialog({ title: 'Beküldetlen futás', text: 'Ha kijelentkezel, a folyamatban lévő vagy beküldetlen futás elvész.', yes: 'Kijelentkezés' }))) return;
        await api('/auth/logout', {}).catch(() => {});
        await leave();
      }, { kind: 'primary wide', icon: 'logout' }),
      btn('Fiók törlése', async () => {
        const password = await dialog({ title: 'Fiók törlése', yes: 'Végleges törlés', input: { type: 'password', label: 'Jelszó' },
          text: user.role === 'teacher' ? 'A fiókod, a csoportjaid és minden eredmény végleg törlődik.' : 'A fiókod és minden futásod végleg törlődik.' });
        if (password === false) return;
        await api('/me/delete', { password });
        toast('A fiók törölve.');
        await leave();
      }, { kind: 'link', icon: 'trash' })),
  };
}

export async function download({ nav }) {
  const cfg = await getConfig();
  const platform = (ic, title, steps, action) => card(h('div', { class: 'platform' }, icon(ic, 34), h('h3', {}, title)), h('ol', {}, steps.map((s) => h('li', {}, s))), action);
  return {
    tab: 'profile',
    el: h('div', { class: 'page narrow' },
      h('header', { class: 'top' }, btn('', () => nav.back(session.token ? 'profile' : ''), { kind: 'ghost round', icon: 'back', 'aria-label': 'Vissza' }), h('h1', {}, 'Runner letöltése')),
      platform('phone', 'Android', ['Nyomd meg a letöltés gombot.', 'Nyisd meg a letöltött Runner.apk fájlt.', 'Ha a telefon kéri, engedélyezd a telepítést ebből a forrásból.', 'Újabb Androidon (2027-től) a telefon egy egyszeri, akár 24 órás biztonsági beállítást is kérhet.'],
        h('a', { class: 'btn primary big wide', href: cfg.apkUrl }, icon('download', 20), h('span', {}, 'APK letöltése'))),
      platform('phone', 'iPhone', ['Nyisd meg ezt az oldalt Safariban.', 'Koppints a Megosztás gombra.', 'Válaszd: „Főképernyőhöz adás”.', 'Futás indítása után nyomd meg a „Zseb mód” gombot, és ne zárd le a telefont.']),
      platform('desktop', 'Számítógép', ['Nincs mit telepíteni: itt, a böngészőben minden elérhető.', 'Futni telefonnal érdemes, a gép helymeghatározása nem elég pontos.'])),
  };
}
