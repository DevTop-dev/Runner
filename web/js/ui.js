// Kis felület-eszköztár. Felhasználói szöveg mindig szövegként kerül az oldalra (nincs innerHTML).
import { lang, LANGS, locale, setLang, t } from './lang.js';

export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style') el.style.cssText = v;
    else if (k === 'value' || k === 'checked' || k === 'disabled') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(Infinity).filter((x) => x !== null && x !== undefined && x !== false && x !== ''));
  return el;
}

const ICONS = {
  home: 'M3 11.5 12 4l9 7.5M5.5 10v10h5v-6h3v6h5V10',
  map: 'M9 4 3 6.5V20l6-2.5 6 2.5 6-2.5V4l-6 2.5L9 4zm0 0v13.5M15 6.5V20',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-7.5 8c1-4 4-5.5 7.5-5.5s6.5 1.5 7.5 5.5',
  users: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zm-6.5 9c.8-3.6 3.4-5 6.500-5s5.700 1.400 6.500 5M16 4.5a3.500 3.500 0 0 1 0 6.500M17.500 15c2.2.5 3.600 2 4 5',
  plus: 'M12 5v14M5 12h14', minus: 'M5 12h14', back: 'M15 5l-7 7 7 7', next: 'M9 5l7 7-7 7',
  share: 'M12 15V4m0 0L8 8m4-4 4 4M5 12v8h14v-8', copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  flame: 'M12 3c1 4 6 5.500 6 11a6 6 0 0 1-12 0c0-2.500 1.200-4 2.500-5 .2 2 1 3 2 3.500C10 9 10.500 5.500 12 3z',
  check: 'M5 12.5 10 17.5 19.500 7', x: 'M6 6l12 12M18 6 6 18', play: 'M8 5v14l11-7z', stop: 'M7 7h10v10H7z',
  flag: 'M6 21V4m0 1h11l-2.500 4L17 13H6', clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zm0-14v5l3.500 2',
  trophy: 'M8 4h8v6a4 4 0 0 1-8 0V4zM8 6H4.500c0 3 1.500 4.500 4 4.500M16 6h3.500c0 3-1.500 4.500-4 4.500M12 14v3m-4 3h8l-1-3H9z',
  locate: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zm0-6v3m0 14v3M2 12h3m14 0h3',
  download: 'M12 4v11m0 0-4.500-4.500M12 15l4.500-4.500M5 20h14', logout: 'M10 5H5v14h5M14 8l4 4-4 4m4-4H9',
  phone: 'M8 3h8a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zm3 15h2',
  desktop: 'M4 5h16v11H4zM9 20h6m-3-4v4', trash: 'M5 7h14M10 7V4h4v3m-7 0 1 13h8l1-13', lock: 'M7 11V8a5 5 0 0 1 10 0v3M6 11h12v9H6z',
  bolt: 'M13 3 5 14h6l-1 7 9-12h-6z', route: 'M6 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zm12-10a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM8 17h7a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h7',
};
export function icon(name, size = 22) {
  const ns = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(ns, 'svg'), p = document.createElementNS(ns, 'path');
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: size, height: size, 'aria-hidden': 'true', class: `ic ic-${name}` })) s.setAttribute(k, v);
  p.setAttribute('d', ICONS[name]);
  s.append(p);
  return s;
}

/** Gomb. Ha az onclick Promise-t ad, közben tölt, a hibát pedig buborékban mutatja. */
export function btn(label, onclick, { kind = '', icon: ic, type = 'button', ...rest } = {}) {
  const el = h('button', { type, class: `btn ${kind}`, ...rest }, ic ? icon(ic, 20) : null, label ? h('span', {}, label) : null);
  if (onclick) el.addEventListener('click', async () => {
    if (el.classList.contains('busy')) return;
    try {
      const r = onclick();
      if (r && r.then) { el.classList.add('busy'); await r; }
    } catch (e) { toast(e.message, 'err'); } finally { el.classList.remove('busy'); }
  });
  return el;
}

export function field(label, props = {}) {
  const input = h(props.rows ? 'textarea' : 'input', props);
  return { el: h('label', { class: 'field' }, h('span', {}, label), input), input };
}

export function form(children, submitLabel, onsubmit, extra) {
  const submit = h('button', { type: 'submit', class: 'btn primary wide' }, h('span', {}, submitLabel));
  const error = h('p', { class: 'error', role: 'alert' });
  const el = h('form', { class: 'stack', novalidate: true }, children, error, submit, extra);
  el.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (submit.classList.contains('busy')) return;
    error.textContent = ''; submit.classList.add('busy');
    try { await onsubmit(); } catch (err) { error.textContent = err.message; } finally { submit.classList.remove('busy'); }
  });
  return el;
}

export function toast(message, kind = '') {
  let box = document.getElementById('toasts');
  if (!box) document.body.append(box = h('div', { id: 'toasts', 'aria-live': 'polite' }));
  const item = h('div', { class: `toast ${kind}` }, message);
  box.append(item);
  setTimeout(() => item.remove(), 4500);
}

/** Megerősítő ablak; input megadásakor a beírt szöveget adja vissza. */
export function dialog({ title, text, yes = t('ok'), no = t('cancel'), input }) {
  return new Promise((resolve) => {
    const f = input ? field(input.label, input) : null;
    const close = (v) => { wrap.remove(); resolve(v); };
    const wrap = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true' },
      h('div', { class: 'sheet' }, h('h3', {}, title), text ? h('p', {}, text) : null, f?.el,
        h('div', { class: 'row end' }, btn(no, () => close(false), { kind: 'ghost' }),
          btn(yes, () => close(f ? f.input.value : true), { kind: 'primary', 'data-yes': true }))));
    document.body.append(wrap);
  });
}

export const km = (m) => (m / 1000).toFixed(2);
export function clock(ms) {
  const s = Math.max(0, Math.round(ms / 1000)), pad = (n) => String(n).padStart(2, '0');
  const hh = Math.floor(s / 3600);
  return `${hh ? `${hh}:` : ''}${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
}
export function pace(kmh) {
  if (!(kmh > 1)) return '–';
  const s = Math.round(3600 / kmh);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} /km`;
}
export const dateText = (ms) => new Date(ms).toLocaleString(locale(), { timeZone: 'Europe/Bucharest', month: 'short', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit' });
export function timeLeft(ms) {
  if (ms <= 0) return t('expired');
  const m = Math.floor(ms / 60000), d = Math.floor(m / 1440), hh = Math.floor((m % 1440) / 60);
  return d ? t('time.dh', { d, h: hh }) : hh ? t('time.hm', { h: hh, m: m % 60 }) : t('time.m', { m: Math.max(1, m) });
}

/** Nyelvválasztó gombok */
export const langSwitch = () => h('div', { class: 'langs', role: 'group', 'aria-label': t('language') },
  LANGS.map((code) => h('button', { type: 'button', class: code === lang ? 'on' : '', 'aria-pressed': String(code === lang), 'data-lang': code, onclick: () => setLang(code) }, code.toUpperCase())));

export const stat = (value, label, cls = '') => h('div', { class: `stat ${cls}` }, h('b', {}, value), h('small', {}, label));
export const card = (...kids) => h('section', { class: 'card' }, kids);
export const empty = (ic, title, text, action) => h('div', { class: 'empty' }, icon(ic, 40), h('h3', {}, title), h('p', {}, text), action);

/** Körös haladásjelző */
export function ring(size = 180) {
  const ns = 'http://www.w3.org/2000/svg', r = 52, len = 2 * Math.PI * r;
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 120 120'); svg.setAttribute('width', size); svg.setAttribute('height', size);
  const circle = (cls) => {
    const c = document.createElementNS(ns, 'circle');
    for (const [k, v] of Object.entries({ cx: 60, cy: 60, r, class: cls })) c.setAttribute(k, v);
    svg.append(c); return c;
  };
  circle('track'); const bar = circle('bar');
  bar.style.strokeDasharray = len; bar.style.strokeDashoffset = len;
  const big = h('b', {}), small = h('small', {});
  const el = h('div', { class: 'ring', style: `width:${size}px;height:${size}px` }, svg, h('div', {}, big, small));
  return { el, set(p, a, b) { bar.style.strokeDashoffset = len * (1 - Math.max(0, Math.min(1, p))); big.textContent = a; small.textContent = b; } };
}
