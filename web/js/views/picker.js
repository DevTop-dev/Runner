// Saját narancs-fekete dátum- és időválasztó
import { btn, dateText, h } from '../ui.js';

const MONTHS = ['január', 'február', 'március', 'április', 'május', 'június', 'július', 'augusztus', 'szeptember', 'október', 'november', 'december'];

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
    const cells = ['H', 'K', 'Sze', 'Cs', 'P', 'Szo', 'V'].map((x) => h('small', {}, x));
    for (let i = 0; i < first; i++) cells.push(h('span'));
    for (let n = 1; n <= days; n++) {
      const day = new Date(month.getFullYear(), month.getMonth(), n);
      cells.push(h('button', { type: 'button', disabled: day < today, class: day.toDateString() === d.toDateString() ? 'on' : '', onclick: () => change(() => d.setFullYear(day.getFullYear(), day.getMonth(), day.getDate())) }, n));
    }
    const move = (n) => change(() => { month = new Date(month.getFullYear(), month.getMonth() + n, 1); });
    const stepper = (text, value, minus, plus) => h('div', { class: 'stepper' }, h('small', {}, text),
      btn('', () => change(minus), { kind: 'ghost round', icon: 'minus', 'aria-label': `${text} kevesebb` }),
      h('b', {}, String(value).padStart(2, '0')),
      btn('', () => change(plus), { kind: 'ghost round', icon: 'plus', 'aria-label': `${text} több` }));
    return el.replaceChildren(head,
      h('div', { class: 'row between' }, btn('', () => move(-1), { kind: 'ghost round', icon: 'back', 'aria-label': 'Előző hónap' }),
        h('b', {}, `${month.getFullYear()}. ${MONTHS[month.getMonth()]}`), btn('', () => move(1), { kind: 'ghost round', icon: 'next', 'aria-label': 'Következő hónap' })),
      h('div', { class: 'calendar' }, cells),
      stepper('Óra', d.getHours(), () => d.setHours((d.getHours() + 23) % 24), () => d.setHours((d.getHours() + 1) % 24)),
      stepper('Perc', d.getMinutes(), () => d.setMinutes((d.getMinutes() + 55) % 60), () => d.setMinutes((d.getMinutes() + 5) % 60)));
  }
  draw();
  return { el, value: () => d.getTime() };
}
