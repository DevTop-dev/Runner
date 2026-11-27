// A választott nyelv a böngészőben. Első indításkor a készülék nyelvét követi.
import { LANGS, LOCALES, pickLang, translate } from '../i18n.js';

const KEY = 'runner.lang';
const saved = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };

export { LANGS };
export let lang = pickLang(saved(), navigator.languages || navigator.language);
export const t = (key, vars) => translate(lang, key, vars);
export const locale = () => LOCALES[lang];
/** Angolul „Keresztnév Vezetéknév”, magyarul és románul fordítva. */
export const personName = (first, last) => (lang === 'en' ? `${first} ${last}` : `${last} ${first}`);

export function applyDocument() {
  document.documentElement.lang = lang;
  document.title = t('app.title');
  document.querySelector('meta[name="description"]')?.setAttribute('content', t('app.desc'));
}

export function setLang(next) {
  if (next === lang || !LANGS.includes(next)) return;
  lang = next;
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* privát mód */ }
  applyDocument();
  window.dispatchEvent(new Event('runner-lang'));
}
