// Adatvédelmi tájékoztató a választott nyelven.
import { lang, locale, t } from './lang.js';
import { h, langSwitch } from './ui.js';

const UPDATED = new Date(2026, 10, 27);

function draw() {
  document.documentElement.lang = lang;
  document.title = t('p.pageTitle');
  const part = (title, ...body) => h('section', { class: 'card' }, h('h3', {}, t(title)), body);
  const text = (key) => h('p', {}, t(key));
  document.getElementById('app').replaceChildren(
    h('div', { class: 'row between' }, h('div', { class: 'logo' }, h('img', { src: '/icons/logo.svg', alt: '' }), h('span', {}, 'Runner')), langSwitch()),
    h('h1', {}, t('p.title')),
    h('p', { class: 'dim' }, t('p.updated', { date: UPDATED.toLocaleDateString(locale(), { year: 'numeric', month: 'long', day: 'numeric' }) })),
    part('p.who', text('p.who.text')),
    part('p.what', h('ol', {}, [1, 2, 3, 4].map((n) => h('li', {}, t(`p.what.${n}`))))),
    part('p.location', text('p.location.text')),
    part('p.sees', text('p.sees.text')),
    part('p.services', text('p.services.text')),
    part('p.rights', text('p.rights.text')),
    part('p.under16', text('p.under16.text')),
    h('a', { class: 'btn primary wide', href: '/' }, t('p.backToApp')),
  );
}

window.addEventListener('runner-lang', draw);
draw();
