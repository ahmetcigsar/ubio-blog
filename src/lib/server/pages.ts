// Serbest sayfalar (Panel → Sayfalar): /kullandiklarim, /ozgecmis gibi başlık + Markdown metninden oluşan sayfalar.
// `pages` tablosunda `sayfa:<adres>` anahtarıyla, dil başına bir satır olarak durur. Adres bütün dillerde aynıdır
// (/kullandiklarim, /en/kullandiklarim); bir dilde metin yoksa yedek dildeki gösterilir ve asıl adres olarak o dil
// bildirilir. Adres değişince eski adres 301 ile yenisine gider.
//
// "Şu sıralar" sayfasının üstündeki serbest metin de aynı tabloda `now` anahtarıyla durur.
import { UserError } from './http';
import { and, eq, like } from 'drizzle-orm';
import { db, schema } from '../../db';
import { allLanguages, defaultLocale, fallbacks, isLocale, locales, path, reservedSegments, type Locale } from '../i18n';
import { slugify } from '../format';
import { addRedirect, dropRedirectsTo } from './redirects';
import { listCategories, categorySlug } from './categories';
import { pingIndexNow } from './indexnow';

const { pages } = schema;
export const CUSTOM_PREFIX = 'sayfa:';
const keyOf = (slug: string) => CUSTOM_PREFIX + slug;

export class PageError extends UserError {}

/** Sayfanın sitedeki adresi (dile göre ön ekli). */
export const customPagePath = (locale: Locale, slug: string) => `${path(locale, 'home').replace(/\/$/, '')}/${slug}`;

export interface CustomPage { slug: string; locale: Locale; title: string; body: string; updatedAt: Date; translated: Locale[] }

/** Paneldeki liste: her sayfa bir kez, Türkçe (yoksa ilk) başlığıyla. */
export function listCustomPages() {
  const rows = db.select().from(pages).where(like(pages.key, `${CUSTOM_PREFIX}%`)).all();
  const bySlug = new Map<string, typeof rows>();
  for (const r of rows) {
    const slug = r.key.slice(CUSTOM_PREFIX.length);
    bySlug.set(slug, [...(bySlug.get(slug) ?? []), r]);
  }
  return [...bySlug].map(([slug, rs]) => {
    const main = rs.find((r) => r.locale === defaultLocale()) ?? rs[0]!;
    return { slug, title: main.title || slug, locales: rs.map((r) => r.locale), updatedAt: new Date(Math.max(...rs.map((r) => r.updatedAt.getTime()))) };
  }).sort((a, b) => a.title.localeCompare(b.title, 'tr'));
}

export const customPageExists = (slug: string) => Boolean(db.select({ k: pages.key }).from(pages).where(eq(pages.key, keyOf(slug))).get());

/** Ziyaretçiye gösterilecek sürüm: bu dilde yoksa yedek dillerdeki (İngilizce, Türkçe). */
export function customPage(slug: string, locale: Locale): CustomPage | null {
  const rows = db.select().from(pages).where(eq(pages.key, keyOf(slug))).all().filter((r) => isLocale(r.locale) && (r.title.trim() || r.body.trim()));
  if (!rows.length) return null;
  const row = fallbacks(locale).map((l) => rows.find((r) => r.locale === l)).find(Boolean) ?? rows[0]!;
  return { slug, locale: row.locale, title: row.title || slug, body: row.body, updatedAt: row.updatedAt, translated: rows.map((r) => r.locale) };
}

/** Panelde düzenlenecek bütün diller. */
export function customPageForEdit(slug: string) {
  const rows = db.select().from(pages).where(eq(pages.key, keyOf(slug))).all();
  return rows.length ? Object.fromEntries(rows.map((r) => [r.locale, { title: r.title, body: r.body, updatedAt: r.updatedAt }])) : null;
}

/** Adresin kullanılabilir olup olmadığı: sitenin kendi sözcükleri, kategoriler ve başka sayfalar ayrılmıştır. */
function checkSlug(slug: string, previous: string | null) {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 80) throw new PageError('Adres yalnızca küçük harf, rakam ve tire içerebilir.');
  // Panelde /admin/pages/new yeni sayfa formudur.
  if (slug === 'new') throw new PageError('“new” panelde yeni sayfa formunun adresidir; başka bir adres seçin.');
  const reserved = allLanguages().some((l) => reservedSegments(l.code).has(slug)) || reservedSegments(defaultLocale()).has(slug);
  if (reserved) throw new PageError(`“${slug}” sitenin kendi sayfalarından birinin adresi; başka bir adres seçin.`);
  const cat = listCategories().find((c) => allLanguages().some((l) => categorySlug(c, l.code) === slug));
  if (cat) throw new PageError(`“${slug}” adresi “${cat.title}” kategorisinde kullanılıyor.`);
  if (slug !== previous && customPageExists(slug)) throw new PageError(`“${slug}” adresinde zaten bir sayfa var.`);
}

/** Sayfayı kaydeder (yeni ya da var olan). `texts`: dil → başlık ve metin; ikisi de boş olan dil silinir.
 *  Adres boş bırakılırsa Türkçe başlıktan üretilir. Kaydedilen adresi döndürür. */
export function saveCustomPage(previous: string | null, rawSlug: string, texts: Record<Locale, { title: string; body: string }>) {
  if (previous && !customPageExists(previous)) throw new PageError('Sayfa bulunamadı.');
  const filled = Object.entries(texts)
    .filter(([l]) => allLanguages().some((x) => x.code === l))
    .map(([l, v]) => [l, { title: v.title.trim().slice(0, 120), body: v.body.replace(/\r\n?/g, '\n').slice(0, 200_000) }] as const);
  const main = filled.find(([l]) => l === defaultLocale())?.[1] ?? filled.find(([, v]) => v.title)?.[1];
  const slug = (rawSlug.trim() ? slugify(rawSlug) : slugify(main?.title ?? '')).slice(0, 80);
  if (!slug) throw new PageError('Sayfaya bir başlık ya da adres verin.');
  checkSlug(slug, previous);
  if (!filled.some(([, v]) => v.title || v.body.trim())) throw new PageError('Sayfa en az bir dilde başlık ya da metin içermeli.');
  db.transaction((tx) => {
    if (previous) tx.delete(pages).where(eq(pages.key, keyOf(previous))).run();
    for (const [l, v] of filled) {
      if (!v.title && !v.body.trim()) continue;
      tx.insert(pages).values({ key: keyOf(slug), locale: l, title: v.title, body: v.body, updatedAt: new Date() }).run();
    }
  });
  if (previous && previous !== slug) for (const l of locales()) addRedirect(customPagePath(l, previous), customPagePath(l, slug));
  pingIndexNow(locales().map((l) => customPagePath(l, slug)));
  return slug;
}

export function deleteCustomPage(slug: string) {
  const n = db.delete(pages).where(eq(pages.key, keyOf(slug))).returning({ k: pages.key }).all().length;
  if (!n) throw new PageError('Sayfa bulunamadı.');
  for (const l of locales()) dropRedirectsTo(customPagePath(l, slug));
  pingIndexNow(locales().map((l) => customPagePath(l, slug)));
}

// --- Şu sıralar metni ---

/** "Şu sıralar" sayfasının başındaki serbest metin ("şu an neye odaklanıyorum"); bu dilde yoksa yedek dildeki. */
export function nowIntro(locale: Locale) {
  for (const l of fallbacks(locale)) {
    const row = db.select().from(pages).where(and(eq(pages.key, 'now'), eq(pages.locale, l))).get();
    if (row?.body.trim()) return { locale: l, body: row.body, updatedAt: row.updatedAt };
  }
  return null;
}

export function nowIntroForEdit() {
  return Object.fromEntries(db.select().from(pages).where(eq(pages.key, 'now')).all().map((r) => [r.locale, r.body]));
}

export function saveNowIntro(texts: Record<Locale, string>) {
  db.transaction((tx) => {
    for (const [l, body] of Object.entries(texts)) {
      if (!allLanguages().some((x) => x.code === l)) continue;
      const clean = body.replace(/\r\n?/g, '\n').slice(0, 20_000);
      if (!clean.trim()) tx.delete(pages).where(and(eq(pages.key, 'now'), eq(pages.locale, l))).run();
      else tx.insert(pages).values({ key: 'now', locale: l, body: clean, updatedAt: new Date() }).onConflictDoUpdate({ target: [pages.key, pages.locale], set: { body: clean, updatedAt: new Date() } }).run();
    }
  });
}
