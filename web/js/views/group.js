import { api } from '../api.js';
import { btn, card, clock, dateText, dialog, empty, field, form, h, icon, km, pace, stat, timeLeft, toast } from '../ui.js';
import { tracker } from '../tracker.js';
import { questLine } from './home.js';
import { dateTimePicker } from './picker.js';
import { t } from '../lang.js';

const tabs = {}; // csoportonként megjegyzett fül

export async function group({ nav, params: [id], user }) {
  const body = h('div', { class: 'page group' });
  let data = null, offset = 0, last = '', alive = true, tab = tabs[id] || 'wall', share = false, older = false;

  async function load(force) {
    const d = await api(`/groups/${id}`);
    offset = d.serverTime - Date.now();
    const key = JSON.stringify({ ...d, serverTime: Math.floor(d.serverTime / 60000) });
    // amíg valaki gépel, nem rajzoljuk újra az oldalt
    const typing = [...body.querySelectorAll('input')].some((i) => i.value || i === document.activeElement);
    if (!alive || (!force && (typing || key === last))) return;
    last = key; data = d; draw();
  }
  const ask = async (title, text, path, after) => {
    if (!(await dialog({ title, text, yes: t('yes') }))) return;
    await api(path, {});
    if (after) after(); else await load(true);
  };

  function draw() {
    const { group: g, coach, quests, runs, members, messages } = data;
    const now = Date.now() + offset;
    const open = quests.filter((q) => q.endAt > now).sort((a, b) => a.endAt - b.endAt);
    const past = quests.filter((q) => q.endAt <= now);
    const mine = (q) => runs.find((r) => r.questId === q.id && r.userId === user.id);
    const todo = coach ? null : open.find((q) => q.startAt <= now && !mine(q));
    const start = (q) => nav.go(`plan/${id}/${q.id}`);

    const resultRow = (r, i) => {
      const canSee = coach || r.userId === user.id;
      return h(canSee ? 'a' : 'div', { class: `result ${r.userId === user.id ? 'me' : ''}`, href: canSee ? `#/runview/${r.id}` : null },
        h('span', { class: 'pos' }, i + 1),
        h('span', { class: 'grow' }, h('b', {}, r.name, r.userId === user.id ? ` ${t('you')}` : ''),
          h('small', {}, `${clock(r.durationMs)} · ${r.avgKmh.toFixed(1)} km/h${coach ? ` · ${pace(r.avgKmh)} · ${t('onRoute.pct', { pct: r.onRoutePct })}` : ''}`)),
        h('strong', {}, `${km(r.distanceM)} km`), canSee ? icon('next', 16) : null);
    };

    const questCard = (q) => {
      const results = runs.filter((r) => r.questId === q.id);
      const done = mine(q), live = q.startAt <= now && q.endAt > now;
      const missing = members.filter((m) => !results.some((r) => r.userId === m.id));
      const bar = h('i'); bar.style.width = `${members.length ? Math.min(100, (100 * results.length) / members.length) : 0}%`;
      return h('section', { class: `card quest ${live ? 'live' : ''}` },
        h('div', { class: 'row between' }, h('span', { class: 'tag' }, t(q.endAt <= now ? 'tag.closed' : live ? 'tag.live' : 'tag.soon')),
          h('span', { class: 'count' }, icon('clock', 16), q.endAt <= now ? dateText(q.endAt) : live ? t('time.left', { time: timeLeft(q.endAt - now) }) : t('starts', { date: dateText(q.startAt) }))),
        h('h3', {}, q.title),
        h('div', { class: 'stats-row tight' }, stat(q.distanceM ? `${q.distanceM / 1000} km` : t('free'), t('stat.distance')), stat(q.minKmh ? `${q.minKmh} km/h` : '–', t('stat.minSpeed')), stat(`${results.length}/${members.length}`, t('stat.finished'))),
        h('div', { class: 'bar' }, bar),
        h('p', { class: 'when' }, `${dateText(q.startAt)}  →  ${dateText(q.endAt)}`),
        q.note ? h('p', { class: 'note' }, q.note) : null,
        results.map(resultRow),
        coach && missing.length && q.startAt <= now ? h('p', { class: 'missing' }, t(q.endAt <= now ? 'missing.past' : 'missing.now', { names: missing.map((m) => m.name).join(', ') })) : null,
        !coach && done ? h('p', { class: 'done' }, icon('check'), t('done.you')) : null,
        !coach && live && !done ? btn(t('run.start'), () => start(q), { kind: 'primary wide', icon: 'play' }) : null,
        coach ? btn(t('quest.delete'), () => ask(t('quest.delete'), t('quest.delete.text'), `/quests/${q.id}/delete`), { kind: 'link', icon: 'trash' }) : null);
    };

    const link = `${location.origin}/j/${g.joinCode}`;
    const shareText = () => t('share.text', { name: g.name, link, code: g.joinCode });
    const copy = async (text) => { await navigator.clipboard.writeText(text); toast(t('copied')); };
    const shareCard = coach && share ? h('section', { class: 'card share' },
      h('p', { class: 'kicker' }, t('share.kicker')),
      h('div', { class: 'join-code', 'data-testid': 'join-code' }, g.joinCode),
      h('p', { class: 'url' }, link),
      h('div', { class: 'row wrap' },
        btn(t('share'), async () => { if ((await tracker.share(shareText())) === 'copied') toast(t('copied')); }, { kind: 'primary', icon: 'share' }),
        btn(t('copy.link'), () => copy(link), { kind: 'ghost', icon: 'copy' }),
        btn(t('copy.code'), () => copy(g.joinCode), { kind: 'ghost', icon: 'copy' })),
      btn(t('code.newButton'), () => ask(t('code.new'), t('code.new.text'), `/groups/${id}/new-code`), { kind: 'link' })) : null;

    const wall = () => [
      open.length ? open.map(questCard) : empty('flag', t('quest.none'), t(coach ? 'quest.none.coach' : 'quest.none.student')),
      h('h2', {}, t('messages')),
      messages.length ? h('div', { class: 'feed' }, messages.map((m) => h('div', { class: `msg ${m.kind}` },
        icon({ missed: 'x', run: 'check', quest: 'flag', join: 'user', info: 'trophy' }[m.kind] || 'flag', 18),
        h('div', {}, h('p', {}, m.text), h('small', {}, dateText(m.created)))))) : h('p', { class: 'dim' }, t('messages.none')),
      past.length ? btn(older ? t('quests.hidePast') : t('quests.past', { n: past.length }), () => { older = !older; draw(); }, { kind: 'ghost wide' }) : null,
      older ? past.map(questCard) : null,
    ];

    const ranking = () => {
      const list = [...members].sort((a, b) => b.streak - a.streak || b.done - a.done || b.km - a.km);
      if (!list.length) return empty('trophy', t('rank.empty'), t('rank.empty.text'));
      const step = (m, n) => (m ? h('div', { class: `step s${n}` }, h('div', { class: 'avatar' }, m.name.charAt(0)), h('b', {}, m.name),
        h('div', { class: 'flame' }, icon('flame', 18), h('strong', {}, m.streak)), h('div', { class: 'block' }, n)) : h('div', { class: 'step' }));
      return [
        h('div', { class: 'podium' }, step(list[1], 2), step(list[0], 1), step(list[2], 3)),
        list.map((m, i) => card(h('div', { class: `rank ${m.id === user.id ? 'me' : ''}` }, h('span', { class: 'pos' }, i + 1),
          h('div', { class: 'grow' }, h('b', {}, m.name), h('small', {}, t('rank.line', { best: m.best, done: m.done, km: m.km.toFixed(1) }))),
          h('div', { class: 'flame' }, icon('flame'), h('strong', {}, m.streak))))),
      ];
    };

    const people = () => {
      const rename = coach ? field(t('group.rename'), { placeholder: g.name, maxlength: 60, name: 'rename' }) : null;
      return [
        members.length ? members.map((m) => card(h('div', { class: 'rank' }, h('div', { class: 'avatar' }, m.name.charAt(0)),
          h('div', { class: 'grow' }, h('b', {}, m.name), coach ? h('small', {}, t('member.line', { email: m.email, age: m.age, school: m.school ? ` · ${m.school}` : '', missed: m.missed })) : null),
          coach ? btn('', () => ask(t('remove'), t('remove.text', { name: m.name }), `/groups/${id}/remove/${m.id}`), { kind: 'ghost round', icon: 'x', 'aria-label': t('remove.aria', { name: m.name }) }) : null)))
          : empty('users', t('students.none'), t('students.none.text')),
        coach ? card(form([rename.el], t('rename'), async () => { await api(`/groups/${id}/rename`, { name: rename.input.value }); await load(true); }),
          btn(t('group.delete'), () => ask(t('group.delete'), t('group.delete.text'), `/groups/${id}/delete`, () => nav.go('home', { replace: true })), { kind: 'link', icon: 'trash' }))
          : btn(t('group.leave'), () => ask(t('leave'), t('leave.text'), `/groups/${id}/leave`, () => nav.go('home', { replace: true })), { kind: 'link', icon: 'logout' }),
      ];
    };

    const tabButton = (key, label) => h('button', { type: 'button', role: 'tab', 'data-tab': key, 'aria-selected': String(tab === key), class: tab === key ? 'on' : '', onclick: () => { tab = tabs[id] = key; draw(); } }, label);
    body.replaceChildren(
      h('header', { class: 'top' }, btn('', () => nav.back('home'), { kind: 'ghost round', icon: 'back', 'aria-label': t('back') }),
        h('div', { class: 'grow' }, h('p', { class: 'kicker' }, t('students.n', { n: members.length })), h('h1', {}, g.name)),
        coach ? btn(t('share'), () => { share = !share; draw(); }, { kind: share ? 'ghost' : 'primary', icon: 'share', 'data-testid': 'share-toggle' }) : null),
      shareCard || '',
      h('div', { class: 'seg', role: 'tablist' }, tabButton('wall', t('tab.wall')), tabButton('rank', t('tab.rank')), tabButton('members', t(coach ? 'tab.members' : 'tab.group'))),
      h('div', { class: 'content' }, tab === 'wall' ? wall() : tab === 'rank' ? ranking() : people()),
      coach ? h('div', { class: 'dock' }, btn('', () => nav.go(`group/${id}/new`), { kind: 'primary fab', icon: 'plus', 'aria-label': t('quest.new.title'), 'data-testid': 'new-quest' }), h('small', {}, t('quest.new')))
        : todo ? h('div', { class: 'dock' }, btn(t('run.start'), () => start(todo), { kind: 'primary big', icon: 'play' })) : '',
    );
  }

  await load(true);
  const timer = setInterval(() => load().catch(() => {}), 20000);
  return { el: body, tab: 'home', cleanup: () => { alive = false; clearInterval(timer); } };
}

export function newQuest({ nav, params: [id] }) {
  const title = field(t('q.name'), { value: t('q.default'), maxlength: 80, name: 'title' });
  const note = field(t('q.note'), { rows: 3, maxlength: 500, name: 'note' });
  const choose = (label, options, initial, custom, name) => {
    let value = initial;
    const own = field(custom, { type: 'number', inputmode: 'decimal', step: '0.1', min: 0, name });
    own.el.hidden = true;
    const chips = options.map(([v, text]) => h('button', { type: 'button', class: `chip ${v === initial ? 'on' : ''}`, onclick: (e) => {
      value = v; own.el.hidden = v !== 'own';
      chips.forEach((c) => c.classList.toggle('on', c === e.currentTarget));
    } }, text));
    return {
      el: h('fieldset', {}, h('legend', {}, label), h('div', { class: 'chips' }, chips), own.el),
      get() { return value === 'own' ? Number(own.input.value.replace(',', '.')) || -1 : value; },
    };
  };
  const dist = choose(t('q.distance'), [[1, '1 km'], [2, '2 km'], [3, '3 km'], [5, '5 km'], ['own', t('custom')], [null, t('q.studentChooses')]], 2, t('q.customDistance'), 'customDistance');
  const speed = choose(t('q.speed'), [[null, t('none')], [6, '6 km/h'], [8, '8 km/h'], [10, '10 km/h'], ['own', t('custom')]], null, t('q.customSpeed'), 'customSpeed');
  const now = new Date(); now.setSeconds(0, 0); now.setMinutes(now.getMinutes() - (now.getMinutes() % 5));
  const end = new Date(now); end.setDate(end.getDate() + 7); end.setHours(20, 0, 0, 0);
  const from = dateTimePicker(t('q.from'), now.getTime()), to = dateTimePicker(t('q.to'), end.getTime());
  return {
    tab: 'home',
    el: h('div', { class: 'page narrow' },
      h('header', { class: 'top' }, btn('', () => nav.back(`group/${id}`), { kind: 'ghost round', icon: 'back', 'aria-label': t('back') }), h('div', { class: 'grow' }, h('p', { class: 'kicker' }, t('q.kicker')), h('h1', {}, t('quest.new.title')))),
      form([title.el, dist.el, speed.el, h('div', { class: 'two' }, from.el, to.el), note.el], t('q.submit'), async () => {
        const d = dist.get(), s = speed.get();
        await api(`/groups/${id}/quests`, {
          title: title.input.value, note: note.input.value.trim() || null, distanceM: d === null ? null : Math.round(d * 1000),
          minKmh: s, startAt: from.value(), endAt: to.value(),
        });
        toast(t('q.done'));
        nav.back(`group/${id}`);
      })),
  };
}
