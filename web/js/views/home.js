import { api } from '../api.js';
import { btn, card, empty, field, form, h, icon, km, stat, timeLeft } from '../ui.js';
import { tracker } from '../tracker.js';
import { personName, t } from '../lang.js';

export const questLine = (q) => `${q.distanceM ? `${q.distanceM / 1000} km` : t('quest.free')}${q.minKmh ? ` · ${t('quest.min', { kmh: q.minKmh })}` : ''}`;

export async function home({ nav, user }) {
  const body = h('div', { class: 'page' });
  const teacher = user.role === 'teacher';
  let last = '', alive = true;

  async function load() {
    const [data, snap] = await Promise.all([api('/groups'), tracker.snapshot().catch(() => null)]);
    const mine = snap && snap.run.userId === user.id ? snap : null;
    const key = JSON.stringify([data.groups, mine?.run.finishedAt, !!mine, Math.floor(data.serverTime / 60000)]);
    // amíg valaki gépel, nem rajzoljuk újra az oldalt
    const typing = [...body.querySelectorAll('input')].some((i) => i.value || i === document.activeElement);
    if (!alive || typing || key === last) return;
    last = key;
    draw(data, mine);
  }

  function draw({ groups, serverTime }, snap) {
    const header = h('header', { class: 'top' }, h('div', {}, h('p', { class: 'kicker' }, teacher ? t('home.coach') : t('hi')), h('h1', {}, teacher ? personName(user.firstName, user.lastName) : `${user.firstName}!`)));
    const active = snap ? h('button', { type: 'button', class: 'banner live', onclick: () => nav.go(snap.run.finishedAt ? 'result' : 'run') },
      icon(snap.run.finishedAt ? 'share' : 'bolt'), h('span', {}, t(snap.run.finishedAt ? 'home.unsent' : 'home.running', { km: km(snap.distance) }))) : null;

    const list = h('div', { class: 'grid' }, groups.map((g) => h('a', { class: 'card group-card', href: `#/group/${g.id}` },
      h('div', { class: 'avatar' }, g.name.trim().charAt(0).toUpperCase()),
      h('div', { class: 'grow' }, h('h3', {}, g.name), h('p', {}, teacher ? t('students.n', { n: g.members }) : t('coach.name', { name: g.teacher })),
        g.active ? h('span', { class: 'tag' }, t('active.n', { n: g.active })) : null),
      !teacher && g.stats ? h('div', { class: 'flame' }, icon('flame'), h('b', {}, g.stats.streak)) : icon('next'))));

    if (teacher) {
      const name = field(t('group.new'), { maxlength: 60, name: 'group' });
      body.replaceChildren(header, active || '',
        h('div', { class: 'stats-row' }, card(stat(groups.length, t('stat.groups'))), card(stat(groups.reduce((n, g) => n + g.members, 0), t('stat.students'))), card(stat(groups.reduce((n, g) => n + g.active, 0), t('stat.active')))),
        h('h2', {}, t('groups.mine')),
        groups.length ? list : empty('users', t('groups.none'), t('groups.none.text')),
        card(form([name.el], t('group.create'), async () => { const g = await api('/groups', { name: name.input.value }); nav.go(`group/${g.id}`); })));
      return;
    }

    const stats = groups.map((g) => g.stats).filter(Boolean);
    const sum = (k) => stats.reduce((n, s) => n + s[k], 0);
    const next = groups.filter((g) => g.todo).sort((a, b) => a.todo.endAt - b.todo.endAt)[0];
    body.replaceChildren(header, active || '',
      next && !snap ? h('section', { class: 'card hero-card' },
        h('p', { class: 'kicker' }, t('run.nextIn', { name: next.name })), h('h2', {}, next.todo.title),
        h('p', {}, questLine(next.todo)), h('p', { class: 'count' }, icon('clock', 18), t('time.left', { time: timeLeft(next.todo.endAt - serverTime) })),
        btn(t('run.start'), () => nav.go(`plan/${next.id}/${next.todo.id}`), { kind: 'dark big wide', icon: 'play' })) : '',
      h('div', { class: 'stats-row' },
        card(h('div', { class: 'flame big' }, icon('flame', 30), stat(Math.max(0, ...stats.map((s) => s.streak)), t('streak')))),
        card(stat(sum('done'), t('stat.done'))), card(stat(sum('km').toFixed(1), t('stat.totalKm')))),
      h('h2', {}, t('groups.mine')),
      groups.length ? list : empty('users', t('groups.notIn'), t('groups.notIn.text')),
      btn(t('join.button'), () => nav.go('join'), { kind: groups.length ? 'ghost wide' : 'primary wide', icon: 'plus' }));
  }

  await load();
  const timer = setInterval(() => load().catch(() => {}), 20000);
  return { el: body, tab: 'home', cleanup: () => { alive = false; clearInterval(timer); } };
}
