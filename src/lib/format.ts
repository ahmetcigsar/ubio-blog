import { timeZone, zoned, zonedDay, zonedInput } from './time';
import { intlTag, localized, type Locale } from './locale';
import { countWords } from './words';

const PLAIN: Record<string, string> = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u', ß: 'ss', æ: 'ae', œ: 'oe', ø: 'o', đ: 'd', ł: 'l' };

/** Başlıktan adres: Latin harfleri sadeleşir (ğ → g, é → e), diğer yazılar (العربية, 日本語, 한국어, ไทย) olduğu gibi kalır;
 *  adreste yüzde kodlamasıyla yazılırlar (bkz. i18n → encodeSegment). Harf, rakam dışındaki her şey tire olur. */
export function slugify(input: string, max = 80) {
  return input
    .toLocaleLowerCase('tr')
    .replace(/[çğıöşüâîûßæœøđł]/g, (c) => PLAIN[c] ?? c)
    .normalize('NFKD')
    // Latin aksanları ve Arapça hareke işaretleri atılır; kalanlar birleşik biçimine döner (hangul heceleri, が).
    .replace(/[\u0300-\u036f\u064b-\u0652\u0670]/g, '')
    .normalize('NFC')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, max)
    .replace(/-+$/, '');
}

const tag = intlTag;

export const formatDate = (d: Date, locale: Locale) =>
  new Intl.DateTimeFormat(tag(locale), { day: 'numeric', month: 'long', year: 'numeric', timeZone: timeZone() }).format(d);

export const formatMonth = (d: Date, locale: Locale) =>
  new Intl.DateTimeFormat(tag(locale), { month: 'long', year: 'numeric', timeZone: timeZone() }).format(d);

/** Kaydın o dildeki başlığı: o dilde (ya da yedek dilde) verilmiş başlık, yoksa özgün başlık. */
export const mediaTitle = (item: { title: string; i18n?: Record<Locale, { title?: string }> | null }, locale: Locale) => localized(item, 'title', locale) || item.title;

export const readingMinutes = (body: string) => Math.max(1, Math.round(countWords(body) / 220));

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
