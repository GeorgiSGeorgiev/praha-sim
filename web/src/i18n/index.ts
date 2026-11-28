import { signal } from '@preact/signals';
import en from './en.json';
import cs from './cs.json';

export type Lang = 'en' | 'cs';
export type I18nKey = keyof typeof en;

const dictionaries: Record<Lang, Record<string, string>> = { en, cs };

function initialLang(): Lang {
  const saved = localStorage.getItem('lang');
  if (saved === 'en' || saved === 'cs') return saved;
  return navigator.language.toLowerCase().startsWith('cs') ? 'cs' : 'en';
}

export const lang = signal<Lang>(initialLang());

export function setLang(next: Lang): void {
  lang.value = next;
  localStorage.setItem('lang', next);
  document.documentElement.lang = next;
}

/** Translate a UI key; falls back to English. Czech proper names are never translated. */
export function t(key: I18nKey): string {
  return dictionaries[lang.value][key] ?? en[key];
}
