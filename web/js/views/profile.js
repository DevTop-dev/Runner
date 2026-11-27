import { api, getConfig, native, session, store } from '../api.js';
import { btn, card, dialog, h, icon, langSwitch, toast } from '../ui.js';
import { personName, t } from '../lang.js';
import { tracker } from '../tracker.js';

export function profile({ nav, user }) {
  const row = (label, value) => h('div', { class: 'info' }, h('small', {}, label), h('b', {}, value));
  const leave = async () => { await tracker.discard().catch(() => {}); session.clear(); store.del('invite'); nav.go('', { replace: true }); };
  return {
    tab: 'profile',
    el: h('div', { class: 'page narrow' },
      h('div', { class: 'profile-head' }, h('div', { class: 'avatar xl' }, user.firstName.charAt(0).toUpperCase()), h('h1', {}, personName(user.firstName, user.lastName)), h('span', { class: 'tag' }, t(user.role))),
      card(row(t('email'), user.email), user.age ? row(t('age'), t('age.value', { n: user.age })) : null, user.school ? row(t('school'), user.school) : null),
      card(h('div', { class: 'row between' }, h('b', {}, t('language')), langSwitch())),
      native ? null : h('a', { class: 'btn ghost wide', href: '#/download' }, icon('download', 20), h('span', {}, t('nav.download'))),
      h('a', { class: 'btn ghost wide', href: '/privacy.html' }, icon('lock', 20), h('span', {}, t('privacy'))),
      btn(t('logout'), async () => {
        const snap = await tracker.snapshot().catch(() => null);
        if (snap && !(await dialog({ title: t('unsent.title'), text: t('unsent.text'), yes: t('logout') }))) return;
        await api('/auth/logout', {}).catch(() => {});
        await leave();
      }, { kind: 'primary wide', icon: 'logout' }),
      btn(t('account.delete'), async () => {
        const password = await dialog({ title: t('account.delete'), yes: t('account.delete.final'), input: { type: 'password', label: t('password') },
          text: t(user.role === 'teacher' ? 'account.delete.teacher' : 'account.delete.student') });
        if (password === false) return;
        await api('/me/delete', { password });
        toast(t('account.deleted'));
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
      h('div', { class: 'welcome-top' }, langSwitch()),
      h('header', { class: 'top' }, btn('', () => nav.back(session.token ? 'profile' : ''), { kind: 'ghost round', icon: 'back', 'aria-label': t('back') }), h('h1', {}, t('dl.title'))),
      platform('phone', 'Android', [1, 2, 3, 4].map((n) => t(`dl.android.${n}`)),
        h('a', { class: 'btn primary big wide', href: cfg.apkUrl }, icon('download', 20), h('span', {}, t('dl.apk')))),
      platform('phone', 'iPhone', [1, 2, 3, 4].map((n) => t(`dl.iphone.${n}`))),
      platform('desktop', t('computer'), [t('dl.computer.1'), t('dl.computer.2')])),
  };
}
