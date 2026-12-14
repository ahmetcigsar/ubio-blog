import { timeZone, zoned, zonedDay, zonedInput } from './time';
import { intlTag, localized, type Locale } from './locale';

const TR: Record<string, string> = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u' };

export function slugify(input: string) {
  return input
    .toLocaleLowerCase('tr')
    .replace(/[çğıöşüâîû]/g, (c) => TR[c] ?? c)
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

const tag = intlTag;

export const formatDate = (d: Date, locale: Locale) =>
  new Intl.DateTimeFormat(tag(locale), { day: 'numeric', month: 'long', year: 'numeric', timeZone: timeZone() }).format(d);

export const formatMonth = (d: Date, locale: Locale) =>
  new Intl.DateTimeFormat(tag(locale), { month: 'long', year: 'numeric', timeZone: timeZone() }).format(d);

/** Kaydın o dildeki başlığı: o dilde (ya da yedek dilde) verilmiş başlık, yoksa özgün başlık. */
export const mediaTitle = (item: { title: string; i18n?: Record<Locale, { title?: string }> | null }, locale: Locale) => localized(item, 'title', locale) || item.title;

export const readingMinutes = (body: string) => Math.max(1, Math.round(body.trim().split(/\s+/).length / 220));

/** <input type="datetime-local"> / <input type="date"> için sitenin saat dilimine göre değer. */
export function toInputDate(d: Date, withTime = false) {
  return withTime ? zonedInput(d) : zonedDay(d);
}

/** Formdan gelen tarihi sitenin saat diliminde kabul ederek çözer. */
export function fromInputDate(v: string) {
  if (!v) return null;
  const d = zoned(v.length === 10 ? `${v}T12:00:00` : v);
  return Number.isNaN(d.getTime()) ? null : d;
}
