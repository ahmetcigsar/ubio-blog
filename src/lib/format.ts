import type { Locale } from './i18n';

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

const tag = (locale: Locale) => (locale === 'tr' ? 'tr-TR' : 'en-GB');

export const formatDate = (d: Date, locale: Locale) =>
  new Intl.DateTimeFormat(tag(locale), { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Istanbul' }).format(d);

export const formatMonth = (d: Date, locale: Locale) =>
  new Intl.DateTimeFormat(tag(locale), { month: 'long', year: 'numeric', timeZone: 'Europe/Istanbul' }).format(d);

/** Kaydın o dildeki başlığı: İngilizce sayfada varsa İngilizce başlık. */
export const mediaTitle = (item: { title: string; titleEn?: string | null }, locale: Locale) => (locale === 'en' && item.titleEn) || item.title;

export const readingMinutes = (body: string) => Math.max(1, Math.round(body.trim().split(/\s+/).length / 220));

/** <input type="datetime-local"> / <input type="date"> için İstanbul saatine göre değer. */
export function toInputDate(d: Date, withTime = false) {
  const parts = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  }).format(d);
  return withTime ? parts.replace(' ', 'T') : parts.slice(0, 10);
}

/** Formdan gelen tarihi İstanbul saati (UTC+3) kabul ederek çözer. */
export function fromInputDate(v: string) {
  if (!v) return null;
  const d = new Date(v.length === 10 ? `${v}T12:00:00+03:00` : `${v}:00+03:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}
