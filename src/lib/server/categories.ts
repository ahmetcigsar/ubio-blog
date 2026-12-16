// Kategoriler: panelden yönetilen bölümler. Bir kategori başlık ve adresten oluşur;
// review modülü açıksa kayıtları puan, durum, tarih ve "kim" bilgisi taşır.
// Review, Panel → Modüller'den bütünüyle kapatılabilir: o zaman kategoriler review'suz görünür,
// ama kategorinin kendi review ayarı (ve "kim" alanı, kaynak) silinmez; modül açılınca geri gelir.
import { panelLocale, pt } from '../pt';
import { displayName } from '../locale';
import { UserError } from './http';
import { asc, count, eq } from 'drizzle-orm';
import { db, schema } from '../../db';
import type { CategorySource, Tone } from '../../db/schema';
import { slugify } from '../format';
import { allLanguages, cleanI18n, defaultLocale, encodeSegment, localized, own, prefix, reservedSegments, type Locale } from '../i18n';
import { addRedirect, dropRedirectsFrom, dropRedirectsTo } from './redirects';
import { moduleOn } from './modules';
import { cleanItemSeo, type ItemSeo } from '../item-seo';

const { categories, mediaItems } = schema;

export type Category = typeof categories.$inferSelect;
export const TONES: Tone[] = ['watch', 'read', 'listen', 'write', 'signal'];
export const CATEGORY_SOURCES: CategorySource[] = ['tmdb', 'openlibrary', 'music', 'igdb'];

// Kategoriler her sayfada (menü, adres çözme) gerekir ve nadiren değişir: bellekte tutulur, kayıtta tazelenir.
let cache: Category[] | null = null;
const refresh = () => void (cache = null);
/** Kategoriler bu modülün dışından değişince (varsayılan dil değişikliği) bellekteki liste boşaltılır. */
export const forgetCategories = refresh;

/** Kategori sayfasının SEO alanları (SEO → Toplu düzenleme → Sayfalar). */
export function saveCategorySeo(id: number, seo: ItemSeo) {
  db.update(categories).set({ seo: cleanItemSeo(seo) }).where(eq(categories.id, id)).run();
  refresh();
}

/** Kayıtlı hâliyle bütün kategoriler: review modülü kapalı olsa da kategorinin kendi review ayarı görünür. */
const storedCategories = (): Category[] => (cache ??= db.select().from(categories).orderBy(asc(categories.position), asc(categories.id)).all());
/** Bütün kategoriler, menü sırasıyla. Review modülü kapalıysa hiçbir kategori review'lu değildir. */
export const listCategories = (): Category[] => (moduleOn('review') ? storedCategories() : storedCategories().map((c) => (c.review ? { ...c, review: false } : c)));
/** Kategorinin kendi review ayarı (modül kapalı olsa da): modül kapalıyken kayıtların review bilgisi korunsun diye. */
export const storesReview = (id: number | null | undefined) => Boolean(id && storedCategories().find((c) => c.id === id)?.review);
/** Menüde ve ana sayfada görünen kategoriler. */
export const menuCategories = () => listCategories().filter((c) => !c.hidden);
/** Review modülü açık kategoriler: puan, durum ve istatistikler yalnızca bunlardan hesaplanır. */
export const reviewCategories = () => listCategories().filter((c) => c.review);
export const reviewIds = () => reviewCategories().map((c) => c.id);
export const getCategory = (id: number | null | undefined) => (id ? listCategories().find((c) => c.id === id) ?? null : null);
/** Kategorinin bir dildeki adresi; o dilde adres verilmemişse yedek dillerinkine düşer (/de/watched). */
export const categorySlug = (c: Pick<Category, 'slug' | 'i18n'>, locale: Locale) => localized(c, 'slug', locale) || c.slug;
/** Kategorinin kendi RSS akışı: /kitaplar/rss.xml · /en/books/rss.xml */
export const categoryFeedPath = (locale: Locale, c: Pick<Category, 'slug' | 'i18n'>) => `${categoryPath(locale, c)}/rss.xml`;
export const categoryBySlug = (locale: Locale, slug: string) => listCategories().find((c) => categorySlug(c, locale) === slug) ?? null;

export const categoryTitle = (c: Pick<Category, 'title' | 'i18n'>, locale: Locale) => localized(c, 'title', locale);
export const categoryIntro = (c: Pick<Category, 'intro' | 'i18n'>, locale: Locale) => localized(c, 'intro', locale);
/** "Kim" alanının adı (Yönetmen, Yazar…); boşsa alan kullanılmıyor demektir. */
export const creatorLabel = (c: Pick<Category, 'creatorLabel' | 'i18n'>, locale: Locale) => localized(c, 'creatorLabel', locale) || null;

/** Kategorinin (ve içindeki bir kaydın) adresi: /izlediklerim/stalker-1979 · /en/watched/stalker-1979 */
export const categoryPath = (locale: Locale, c: Pick<Category, 'slug' | 'i18n'>, slug?: string | null) =>
  `${prefix(locale)}/${encodeSegment(categorySlug(c, locale))}${slug ? `/${encodeSegment(slug)}` : ''}`;

export const countInCategory = (id: number) => db.select({ n: count() }).from(mediaItems).where(eq(mediaItems.categoryId, id)).get()?.n ?? 0;

// --- Yönetim ---

/** Paneldeki kayıt ekranlarına giden kategori özeti (bkz. components/admin/media/kinds). */
export const panelCategories = () => {
  const counts = new Map(db.select({ id: mediaItems.categoryId, n: count() }).from(mediaItems).groupBy(mediaItems.categoryId).all().map((r) => [r.id, r.n]));
  return listCategories().map((c) => ({
    id: c.id,
    title: c.title,
    tone: c.tone,
    square: c.square,
    review: c.review,
    creator: c.review ? c.creatorLabel : null,
    source: c.source,
    path: categoryPath(defaultLocale(), c),
    count: counts.get(c.id) ?? 0,
  }));
};

/** Kategoriler sayfasının satırları: bütün alanlar ve kayıt sayısı. Review, kategorinin kendi ayarıdır. */
export const categoryRows = () => storedCategories().map((c) => ({ ...c, createdAt: undefined, count: countInCategory(c.id) }));
export type CategoryRow = ReturnType<typeof categoryRows>[number];

export class CategoryError extends UserError {}

function checkSlug(locale: Locale, slug: string, id: number | null) {
  const where = displayName(locale, panelLocale());
  if (!slug) throw new CategoryError(pt('The {where} address cannot be empty.', { where }));
  if (reservedSegments(locale).has(slug))
    throw new CategoryError(pt('“{slug}” is the address of one of the site’s own pages; choose another {where} address.', { slug, where }));
  const clash = listCategories().find((c) => c.id !== id && categorySlug(c, locale) === slug);
  if (clash) throw new CategoryError(pt('The address “{slug}” is used by the collection “{title}” ({locale}).', { slug, title: clash.title, locale: locale.toUpperCase() }));
  // Serbest sayfalar (Panel → Sayfalar) aynı adres alanını paylaşır.
  if (db.select({ k: schema.pages.key }).from(schema.pages).where(eq(schema.pages.key, `sayfa:${slug}`)).get())
    throw new CategoryError(pt('There is a page at “{slug}” (Panel → Pages); choose another {where} address.', { slug, where }));
}

type Fields = 'title' | 'slug' | 'intro' | 'creatorLabel';
export interface CategoryInput {
  title: string;
  slug?: string;
  intro?: string;
  creatorLabel?: string;
  /** Diğer dillerin alanları: { en: { title, slug, intro, creatorLabel } } */
  i18n?: Record<Locale, Partial<Record<Fields, string>>>;
  hidden?: boolean;
  review?: boolean;
  source?: string | null;
  tone?: string;
  square?: boolean;
}

export function saveCategory(input: CategoryInput, id: number | null) {
  const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const existing = id ? storedCategories().find((c) => c.id === id) ?? null : null;
  if (id && !existing) throw new CategoryError(pt('Collection not found.'));
  const title = clean(input.title, 80);
  if (!title) throw new CategoryError(pt('Give the collection a name.'));
  // Review modülü kapalıyken formda review alanları yoktur: kategorinin review ayarı, "kim" alanı ve kaynağı olduğu gibi kalır.
  const paused = !moduleOn('review');
  const review = paused ? existing?.review ?? true : input.review !== false;

  // Adres boş bırakılırsa: var olan korunur, yeni kategoride başlıktan üretilir. Diğer dillerde adres boşsa
  // o dilin başlığından üretilir; başlık da yoksa yedek dilin adresi kullanılır.
  const slug = slugify(clean(input.slug, 60)) || existing?.slug || slugify(title);
  const i18n = cleanI18n(input.i18n, { title: 80, slug: 60, intro: 300, creatorLabel: 40 }, existing?.i18n);
  for (const [code, entry] of Object.entries(i18n)) {
    const s = slugify(entry.slug ?? '') || (existing ? own(existing, 'slug', code) : null) || slugify(entry.title ?? '');
    if (s) entry.slug = s;
    else delete entry.slug;
    if (paused) {
      const kept = existing ? own(existing, 'creatorLabel', code) : null;
      if (kept) entry.creatorLabel = kept;
      else delete entry.creatorLabel;
    } else if (!review) delete entry.creatorLabel;
  }

  const source = CATEGORY_SOURCES.includes(input.source as CategorySource) ? (input.source as CategorySource) : null;
  const all = storedCategories();
  const values = {
    title,
    slug,
    intro: clean(input.intro, 300) || null,
    i18n,
    hidden: input.hidden === true,
    review,
    creatorLabel: paused ? existing?.creatorLabel ?? null : review ? clean(input.creatorLabel, 40) || null : null,
    // Otomatik doldurma yalnızca review kategorilerinde anlamlıdır (kaynaklar film, kitap ve müzik içindir).
    source: paused ? existing?.source ?? null : review ? source : null,
    // Renk seçilmediyse sıradaki ton verilir: yan yana kategoriler farklı renkte olsun.
    tone: TONES.includes(input.tone as Tone) ? (input.tone as Tone) : existing?.tone ?? TONES[all.length % TONES.length]!,
    square: input.square === true,
  };
  for (const l of allLanguages()) checkSlug(l.code, categorySlug(values, l.code), id);

  const saved = existing
    ? (db.update(categories).set(values).where(eq(categories.id, existing.id)).run(), existing.id)
    : db.insert(categories).values({ ...values, position: Math.max(-1, ...all.map((c) => c.position)) + 1 }).returning({ id: categories.id }).get().id;
  refresh();

  for (const { code } of allLanguages()) {
    const to = categoryPath(code, values);
    // Adres artık gerçek bir sayfa: oradan başka yere giden eski yönlendirme kalmasın.
    dropRedirectsFrom(to);
    // Adresi değişen kategorinin eski adresi yenisine gider; kayıt sayfaları da ön ekten çözülür (bkz. resolveRedirect).
    if (existing && categoryPath(code, existing) !== to) addRedirect(categoryPath(code, existing), to);
  }
  return saved;
}

/** Yalnızca boş kategori silinir: kayıtlar önce başka bir kategoriye taşınmalı ya da silinmelidir. */
export function deleteCategory(id: number) {
  const row = getCategory(id);
  if (!row) return null;
  const n = countInCategory(id);
  if (n > 0) throw new CategoryError(pt('This collection has {n} {n|entry|entries}. Move them to another collection or delete them first.', { n }));
  db.delete(categories).where(eq(categories.id, id)).run();
  for (const { code } of allLanguages()) dropRedirectsTo(categoryPath(code, row));
  refresh();
  return row;
}

/** Menüde ve ana sayfada görünecek kategoriler; diğerleri gizlenir (silinmez). */
export function showOnlyCategories(ids: number[]) {
  const visible = new Set(ids);
  db.transaction((tx) => {
    for (const c of storedCategories()) tx.update(categories).set({ hidden: !visible.has(c.id) }).where(eq(categories.id, c.id)).run();
  });
  refresh();
}

/** Menü sırası: kimlikler istenen sırayla verilir. */
export function reorderCategories(ids: unknown) {
  const order = (Array.isArray(ids) ? ids : []).map(Number).filter((n) => Number.isInteger(n) && n > 0);
  const known = new Set(listCategories().map((c) => c.id));
  db.transaction((tx) => {
    order.filter((x) => known.has(x)).forEach((cid, position) => tx.update(categories).set({ position }).where(eq(categories.id, cid)).run());
  });
  refresh();
}
