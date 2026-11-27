// Saját narancs-fekete dátum- és időválasztó
import { btn, dateText, h } from '../ui.js';
import { locale, t } from '../lang.js';

export function dateTimePicker(label, initial) {
  const d = new Date(initial);
  let month = new Date(d.getFullYear(), d.getMonth(), 1), open = false;
  const el = h('div', { class: 'picker' });
  const change = (fn) => { fn(); draw(); };
  function draw() {
    const head = h('button', { type: 'button', class: 'picker-head', 'aria-expanded': String(open), onclick: () => change(() => { open = !open; }) },
      h('small', {}, label), h('b', {}, dateText(d.getTime())));
    if (!open) return el.replaceChildren(head);
    const first = (month.getDay() + 6) % 7, days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
    const today = new Date(); today.setHours(0, 0, 0, 0);
    // 2024. január 1. hétfő: innen jönnek a napok rövid nevei
    const cells = [1, 2, 3, 4, 5, 6, 7].map((n) => h('small', {}, new Date(2024, 0, n).toLocaleDateString(locale(), { weekday: 'short' }).replace('.', '')));
    for (let i = 0; i < first; i++) cells.push(h('span'));
    for (let n = 1; n <= days; n++) {
      const day = new Date(month.getFullYear(), month.getMonth(), n);
      cells.push(h('button', { type: 'button', disabled: day < today, class: day.toDateString() === d.toDateString() ? 'on' : '', onclick: () => change(() => d.setFullYear(day.getFullYear(), day.getMonth(), day.getDate())) }, n));
    }
    const move = (n) => change(() => { month = new Date(month.getFullYear(), month.getMonth() + n, 1); });
    const stepper = (text, value, minus, plus) => h('div', { class: 'stepper' }, h('small', {}, text),
      btn('', () => change(minus), { kind: 'ghost round', icon: 'minus', 'aria-label': t('stepper.less', { what: text }) }),
      h('b', {}, String(value).padStart(2, '0')),
      btn('', () => change(plus), { kind: 'ghost round', icon: 'plus', 'aria-label': t('stepper.more', { what: text }) }));
    return el.replaceChildren(head,
      h('div', { class: 'row between' }, btn('', () => move(-1), { kind: 'ghost round', icon: 'back', 'aria-label': t('month.prev') }),
        h('b', { class: 'month' }, month.toLocaleDateString(locale(), { month: 'long', year: 'numeric' })), btn('', () => move(1), { kind: 'ghost round', icon: 'next', 'aria-label': t('month.next') })),
      h('div', { class: 'calendar' }, cells),
      stepper(t('hour'), d.getHours(), () => d.setHours((d.getHours() + 23) % 24), () => d.setHours((d.getHours() + 1) % 24)),
      stepper(t('minute'), d.getMinutes(), () => d.setMinutes((d.getMinutes() + 55) % 60), () => d.setMinutes((d.getMinutes() + 5) % 60)));
  }
  draw();
  return { el, value: () => d.getTime() };
}
