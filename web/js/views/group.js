import { api } from '../api.js';
import { btn, card, clock, dateText, dialog, empty, field, form, h, icon, km, pace, stat, timeLeft, toast } from '../ui.js';
import { tracker } from '../tracker.js';
import { questLine } from './home.js';
import { dateTimePicker } from './picker.js';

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
    if (!(await dialog({ title, text, yes: 'Igen' }))) return;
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
        h('span', { class: 'grow' }, h('b', {}, r.name, r.userId === user.id ? ' (te)' : ''),
          h('small', {}, `${clock(r.durationMs)} · ${r.avgKmh.toFixed(1)} km/h${coach ? ` · ${pace(r.avgKmh)} · útvonalon ${r.onRoutePct}%` : ''}`)),
        h('strong', {}, `${km(r.distanceM)} km`), canSee ? icon('next', 16) : null);
    };

    const questCard = (q) => {
      const results = runs.filter((r) => r.questId === q.id);
      const done = mine(q), live = q.startAt <= now && q.endAt > now;
      const missing = members.filter((m) => !results.some((r) => r.userId === m.id));
      const bar = h('i'); bar.style.width = `${members.length ? Math.min(100, (100 * results.length) / members.length) : 0}%`;
      return h('section', { class: `card quest ${live ? 'live' : ''}` },
        h('div', { class: 'row between' }, h('span', { class: 'tag' }, q.endAt <= now ? 'Lezárt' : live ? 'Aktív quest' : 'Hamarosan'),
          h('span', { class: 'count' }, icon('clock', 16), q.endAt <= now ? dateText(q.endAt) : live ? `még ${timeLeft(q.endAt - now)}` : `indul: ${dateText(q.startAt)}`)),
        h('h3', {}, q.title),
        h('div', { class: 'stats-row tight' }, stat(q.distanceM ? `${q.distanceM / 1000} km` : 'Szabad', 'táv'), stat(q.minKmh ? `${q.minKmh} km/h` : '–', 'min. sebesség'), stat(`${results.length}/${members.length}`, 'teljesítette')),
        h('div', { class: 'bar' }, bar),
        h('p', { class: 'when' }, `${dateText(q.startAt)}  →  ${dateText(q.endAt)}`),
        q.note ? h('p', { class: 'note' }, q.note) : null,
        results.map(resultRow),
        coach && missing.length && q.startAt <= now ? h('p', { class: 'missing' }, `${q.endAt <= now ? 'Nem csinálta meg' : 'Még hiányzik'}: ${missing.map((m) => m.name).join(', ')}`) : null,
        !coach && done ? h('p', { class: 'done' }, icon('check'), 'Megcsináltad!') : null,
        !coach && live && !done ? btn('Futás indítása', () => start(q), { kind: 'primary wide', icon: 'play' }) : null,
        coach ? btn('Quest törlése', () => ask('Quest törlése', 'A quest és a beküldött futások törlődnek.', `/quests/${q.id}/delete`), { kind: 'link', icon: 'trash' }) : null);
    };

    const link = `${location.origin}/j/${g.joinCode}`;
    const shareText = () => `Csatlakozz a „${g.name}” futócsoporthoz a Runnerben!\n${link}\nJoin kód: ${g.joinCode}`;
    const copy = async (text) => { await navigator.clipboard.writeText(text); toast('Kimásolva'); };
    const shareCard = coach && share ? h('section', { class: 'card share' },
      h('p', { class: 'kicker' }, 'Join kód – csak te látod'),
      h('div', { class: 'join-code', 'data-testid': 'join-code' }, g.joinCode),
      h('p', { class: 'url' }, link),
      h('div', { class: 'row wrap' },
        btn('Megosztás', async () => { if ((await tracker.share(shareText())) === 'copied') toast('Kimásolva'); }, { kind: 'primary', icon: 'share' }),
        btn('Link másolása', () => copy(link), { kind: 'ghost', icon: 'copy' }),
        btn('Kód másolása', () => copy(g.joinCode), { kind: 'ghost', icon: 'copy' })),
      btn('Új kód (a régi megszűnik)', () => ask('Új kód', 'A régi kód és link nem fog működni.', `/groups/${id}/new-code`), { kind: 'link' })) : null;

    const wall = () => [
      open.length ? open.map(questCard) : empty('flag', 'Nincs aktív quest', coach ? 'Nyomd meg a + gombot, és tölts fel egyet.' : 'Az edző hamarosan feltesz egyet.'),
      h('h2', {}, 'Üzenetek'),
      messages.length ? h('div', { class: 'feed' }, messages.map((m) => h('div', { class: `msg ${m.kind}` },
        icon({ missed: 'x', run: 'check', quest: 'flag', join: 'user', info: 'trophy' }[m.kind] || 'flag', 18),
        h('div', {}, h('p', {}, m.text), h('small', {}, dateText(m.created)))))) : h('p', { class: 'dim' }, 'Még nincs üzenet.'),
      past.length ? btn(older ? 'Korábbi questek elrejtése' : `Korábbi questek (${past.length})`, () => { older = !older; draw(); }, { kind: 'ghost wide' }) : null,
      older ? past.map(questCard) : null,
    ];

    const ranking = () => {
      const list = [...members].sort((a, b) => b.streak - a.streak || b.done - a.done || b.km - a.km);
      if (!list.length) return empty('trophy', 'Még üres a ranglista', 'Amint belépnek a diákok, itt versenyezhetnek.');
      const step = (m, n) => (m ? h('div', { class: `step s${n}` }, h('div', { class: 'avatar' }, m.name.charAt(0)), h('b', {}, m.name),
        h('div', { class: 'flame' }, icon('flame', 18), h('strong', {}, m.streak)), h('div', { class: 'block' }, n)) : h('div', { class: 'step' }));
      return [
        h('div', { class: 'podium' }, step(list[1], 2), step(list[0], 1), step(list[2], 3)),
        list.map((m, i) => card(h('div', { class: `rank ${m.id === user.id ? 'me' : ''}` }, h('span', { class: 'pos' }, i + 1),
          h('div', { class: 'grow' }, h('b', {}, m.name), h('small', {}, `legjobb ${m.best} · teljesített ${m.done} · ${m.km.toFixed(1)} km`)),
          h('div', { class: 'flame' }, icon('flame'), h('strong', {}, m.streak))))),
      ];
    };

    const people = () => {
      const rename = coach ? field('Csoport átnevezése', { placeholder: g.name, maxlength: 60, name: 'rename' }) : null;
      return [
        members.length ? members.map((m) => card(h('div', { class: 'rank' }, h('div', { class: 'avatar' }, m.name.charAt(0)),
          h('div', { class: 'grow' }, h('b', {}, m.name), coach ? h('small', {}, `${m.email} · ${m.age} év${m.school ? ` · ${m.school}` : ''} · kihagyott: ${m.missed}`) : null),
          coach ? btn('', () => ask('Eltávolítás', `${m.name} kikerül a csoportból.`, `/groups/${id}/remove/${m.id}`), { kind: 'ghost round', icon: 'x', 'aria-label': `${m.name} eltávolítása` }) : null)))
          : empty('users', 'Még nincs diák', 'Oszd meg a join kódot.'),
        coach ? card(form([rename.el], 'Átnevezés', async () => { await api(`/groups/${id}/rename`, { name: rename.input.value }); await load(true); }),
          btn('Csoport törlése', () => ask('Csoport törlése', 'Minden quest és eredmény végleg törlődik.', `/groups/${id}/delete`, () => nav.go('home', { replace: true })), { kind: 'link', icon: 'trash' }))
          : btn('Kilépés a csoportból', () => ask('Kilépés', 'Biztosan kilépsz? Az eredményeid törlődnek ebből a csoportból.', `/groups/${id}/leave`, () => nav.go('home', { replace: true })), { kind: 'link', icon: 'logout' }),
      ];
    };

    const tabButton = (key, label) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(tab === key), class: tab === key ? 'on' : '', onclick: () => { tab = tabs[id] = key; draw(); } }, label);
    body.replaceChildren(
      h('header', { class: 'top' }, btn('', () => nav.back('home'), { kind: 'ghost round', icon: 'back', 'aria-label': 'Vissza' }),
        h('div', { class: 'grow' }, h('p', { class: 'kicker' }, `${members.length} diák`), h('h1', {}, g.name)),
        coach ? btn('Megosztás', () => { share = !share; draw(); }, { kind: share ? 'ghost' : 'primary', icon: 'share', 'data-testid': 'share-toggle' }) : null),
      shareCard || '',
      h('div', { class: 'seg', role: 'tablist' }, tabButton('wall', 'Fal'), tabButton('rank', 'Streak ranglista'), tabButton('members', coach ? 'Tagok' : 'Csoport')),
      h('div', { class: 'content' }, tab === 'wall' ? wall() : tab === 'rank' ? ranking() : people()),
      coach ? h('div', { class: 'dock' }, btn('', () => nav.go(`group/${id}/new`), { kind: 'primary fab', icon: 'plus', 'aria-label': 'Új futás quest' }), h('small', {}, 'Új quest'))
        : todo ? h('div', { class: 'dock' }, btn('Futás indítása', () => start(todo), { kind: 'primary big', icon: 'play' })) : '',
    );
  }

  await load(true);
  const timer = setInterval(() => load().catch(() => {}), 20000);
  return { el: body, tab: 'home', cleanup: () => { alive = false; clearInterval(timer); } };
}

export function newQuest({ nav, params: [id] }) {
  const title = field('Quest neve', { value: 'Heti futás', maxlength: 80, name: 'title' });
  const note = field('Megjegyzés (nem kötelező)', { rows: 3, maxlength: 500, name: 'note' });
  const choose = (label, options, initial, custom) => {
    let value = initial;
    const own = field(custom, { type: 'number', inputmode: 'decimal', step: '0.1', min: 0, name: custom });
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
  const dist = choose('Táv (ennél kevesebbet nem lehet futni)', [[1, '1 km'], [2, '2 km'], [3, '3 km'], [5, '5 km'], ['own', 'Egyéni'], [null, 'A diák dönti el']], 2, 'Egyéni táv (km)');
  const speed = choose('Minimum átlagsebesség', [[null, 'Nincs'], [6, '6 km/h'], [8, '8 km/h'], [10, '10 km/h'], ['own', 'Egyéni']], null, 'Egyéni sebesség (km/h)');
  const now = new Date(); now.setSeconds(0, 0); now.setMinutes(now.getMinutes() - (now.getMinutes() % 5));
  const end = new Date(now); end.setDate(end.getDate() + 7); end.setHours(20, 0, 0, 0);
  const from = dateTimePicker('Mettől', now.getTime()), to = dateTimePicker('Meddig (határidő)', end.getTime());
  return {
    tab: 'home',
    el: h('div', { class: 'page narrow' },
      h('header', { class: 'top' }, btn('', () => nav.back(`group/${id}`), { kind: 'ghost round', icon: 'back', 'aria-label': 'Vissza' }), h('div', { class: 'grow' }, h('p', { class: 'kicker' }, 'Edzői feladat'), h('h1', {}, 'Új futás quest'))),
      form([title.el, dist.el, speed.el, h('div', { class: 'two' }, from.el, to.el), note.el], 'Quest feltöltése', async () => {
        const d = dist.get(), s = speed.get();
        await api(`/groups/${id}/quests`, {
          title: title.input.value, note: note.input.value.trim() || null, distanceM: d === null ? null : Math.round(d * 1000),
          minKmh: s, startAt: from.value(), endAt: to.value(),
        });
        toast('Quest feltöltve');
        nav.back(`group/${id}`);
      })),
  };
}
