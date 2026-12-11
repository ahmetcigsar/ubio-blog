// Kategoriler: panelden yönetilen bölümler. Bir kategori başlık ve adresten oluşur;
// review modülü açıksa kayıtları puan, durum, tarih ve "kim" bilgisi taşır.
import { asc, count, eq } from 'drizzle-orm';
import { db, schema } from '../../db';
import type { CategorySource, Tone } from '../../db/schema';
import { slugify } from '../format';
import { routes, type Locale } from '../i18n';
import { addRedirect, dropRedirectsFrom, dropRedirectsTo } from './redirects';

const { categories, mediaItems } = schema;

export type Category = typeof categories.$inferSelect;
export const TONES: Tone[] = ['watch', 'read', 'listen', 'write', 'signal'];
export const CATEGORY_SOURCES: CategorySource[] = ['tmdb', 'openlibrary', 'music'];

// Kategoriler her sayfada (menü, adres çözme) gerekir ve nadiren değişir: bellekte tutulur, kayıtta tazelenir.
let cache: Category[] | null = null;
const refresh = () => void (cache = null);

/** Bütün kategoriler, menü sırasıyla. */
export const listCategories = (): Category[] => (cache ??= db.select().from(categories).orderBy(asc(categories.position), asc(categories.id)).all());
/** Menüde ve ana sayfada görünen kategoriler. */
export const menuCategories = () => listCategories().filter((c) => !c.hidden);
/** Review modülü açık kategoriler: puan, durum ve istatistikler yalnızca bunlardan hesaplanır. */
export const reviewCategories = () => listCategories().filter((c) => c.review);
export const reviewIds = () => reviewCategories().map((c) => c.id);
export const getCategory = (id: number | null | undefined) => (id ? listCategories().find((c) => c.id === id) ?? null : null);
export const categorySlug = (c: Pick<Category, 'slugTr' | 'slugEn'>, locale: Locale) => (locale === 'tr' ? c.slugTr : c.slugEn);
export const categoryBySlug = (locale: Locale, slug: string) => listCategories().find((c) => categorySlug(c, locale) === slug) ?? null;

export const categoryTitle = (c: Pick<Category, 'titleTr' | 'titleEn'>, locale: Locale) => (locale === 'en' && c.titleEn) || c.titleTr;
export const categoryIntro = (c: Pick<Category, 'introTr' | 'introEn'>, locale: Locale) => (locale === 'en' ? c.introEn ?? c.introTr : c.introTr ?? c.introEn) ?? '';
/** "Kim" alanının adı (Yönetmen, Yazar…); boşsa alan kullanılmıyor demektir. */
export const creatorLabel = (c: Pick<Category, 'creatorLabelTr' | 'creatorLabelEn'>, locale: Locale) =>
  (locale === 'en' ? c.creatorLabelEn ?? c.creatorLabelTr : c.creatorLabelTr) ?? null;

/** Kategorinin (ve içindeki bir kaydın) adresi: /izlediklerim/stalker-1979 · /en/watched/stalker-1979 */
export const categoryPath = (locale: Locale, c: Pick<Category, 'slugTr' | 'slugEn'>, slug?: string | null) =>
  `${locale === 'tr' ? '' : '/en'}/${categorySlug(c, locale)}${slug ? `/${slug}` : ''}`;

export const countInCategory = (id: number) => db.select({ n: count() }).from(mediaItems).where(eq(mediaItems.categoryId, id)).get()?.n ?? 0;

// --- Yönetim ---

/** Paneldeki kayıt ekranlarına giden kategori özeti (bkz. components/admin/media/kinds). */
export const panelCategories = () => {
  const counts = new Map(db.select({ id: mediaItems.categoryId, n: count() }).from(mediaItems).groupBy(mediaItems.categoryId).all().map((r) => [r.id, r.n]));
  return listCategories().map((c) => ({
    id: c.id,
    title: c.titleTr,
    tone: c.tone,
    square: c.square,
    review: c.review,
    creator: c.review ? c.creatorLabelTr : null,
    source: c.source,
    path: categoryPath('tr', c),
    count: counts.get(c.id) ?? 0,
  }));
};

/** Kategoriler sayfasının satırları: bütün alanlar ve kayıt sayısı. */
export const categoryRows = () => listCategories().map((c) => ({ ...c, createdAt: undefined, count: countInCategory(c.id) }));
export type CategoryRow = ReturnType<typeof categoryRows>[number];

export class CategoryError extends Error {}

/** Sitenin kendi sayfalarının adresleri: bir kategori bunlardan birini alamaz. */
const RESERVED: Record<Locale, Set<string>> = {
  tr: new Set(['en', 'yonetim', 'api', 'og', 'dev-media', 'saglik', 'kayitlar', 'rss', 'sitemap', 'robots', 'manifest', 'favicon', ...Object.values(routes).map((r) => r.tr.split('/')[1] ?? '')].filter(Boolean)),
  en: new Set(['log', 'rss', ...Object.values(routes).map((r) => r.en.split('/')[2] ?? '')].filter(Boolean)),
};

function checkSlug(locale: Locale, slug: string, id: number | null) {
  const where = locale === 'tr' ? 'Türkçe' : 'İngilizce';
  if (!slug) throw new CategoryError(`${where} adres boş olamaz.`);
  if (RESERVED[locale].has(slug)) throw new CategoryError(`“${slug}” sitenin kendi sayfalarından birinin adresi; başka bir ${where} adres seçin.`);
  const clash = listCategories().find((c) => c.id !== id && categorySlug(c, locale) === slug);
  if (clash) throw new CategoryError(`“${slug}” adresi “${clash.titleTr}” kategorisinde kullanılıyor.`);
}

export interface CategoryInput {
  titleTr: string;
  titleEn?: string;
  slugTr?: string;
  slugEn?: string;
  introTr?: string;
  introEn?: string;
  hidden?: boolean;
  review?: boolean;
  creatorLabelTr?: string;
  creatorLabelEn?: string;
  source?: string | null;
  tone?: string;
  square?: boolean;
}

export function saveCategory(input: CategoryInput, id: number | null) {
  const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const existing = id ? getCategory(id) : null;
  if (id && !existing) throw new CategoryError('Kategori bulunamadı.');
  const titleTr = clean(input.titleTr, 80);
  if (!titleTr) throw new CategoryError('Kategoriye bir ad verin.');
  const titleEn = clean(input.titleEn, 80) || null;

  // Adres boş bırakılırsa: var olan korunur, yeni kategoride başlıktan üretilir.
  const slugTr = slugify(clean(input.slugTr, 60)) || existing?.slugTr || slugify(titleTr);
  const slugEn = slugify(clean(input.slugEn, 60)) || existing?.slugEn || slugify(titleEn ?? '') || slugTr;
  checkSlug('tr', slugTr, id);
  checkSlug('en', slugEn, id);

  const review = input.review !== false;
  const source = CATEGORY_SOURCES.includes(input.source as CategorySource) ? (input.source as CategorySource) : null;
  const all = listCategories();
  const values = {
    titleTr,
    titleEn,
    slugTr,
    slugEn,
    introTr: clean(input.introTr, 300) || null,
    introEn: clean(input.introEn, 300) || null,
    hidden: input.hidden === true,
    review,
    creatorLabelTr: review ? clean(input.creatorLabelTr, 40) || null : null,
    creatorLabelEn: review ? clean(input.creatorLabelEn, 40) || null : null,
    // Otomatik doldurma yalnızca review kategorilerinde anlamlıdır (kaynaklar film, kitap ve müzik içindir).
    source: review ? source : null,
    // Renk seçilmediyse sıradaki ton verilir: yan yana kategoriler farklı renkte olsun.
    tone: TONES.includes(input.tone as Tone) ? (input.tone as Tone) : existing?.tone ?? TONES[all.length % TONES.length]!,
    square: input.square === true,
  };

  const saved = existing
    ? (db.update(categories).set(values).where(eq(categories.id, existing.id)).run(), existing.id)
    : db.insert(categories).values({ ...values, position: Math.max(-1, ...all.map((c) => c.position)) + 1 }).returning({ id: categories.id }).get().id;
  refresh();

  for (const locale of ['tr', 'en'] as Locale[]) {
    const to = categoryPath(locale, values);
    // Adres artık gerçek bir sayfa: oradan başka yere giden eski yönlendirme kalmasın.
    dropRedirectsFrom(to);
    // Adresi değişen kategorinin eski adresi yenisine gider; kayıt sayfaları da ön ekten çözülür (bkz. resolveRedirect).
    if (existing && categoryPath(locale, existing) !== to) addRedirect(categoryPath(locale, existing), to);
  }
  return saved;
}

/** Yalnızca boş kategori silinir: kayıtlar önce başka bir kategoriye taşınmalı ya da silinmelidir. */
export function deleteCategory(id: number) {
  const row = getCategory(id);
  if (!row) return null;
  const n = countInCategory(id);
  if (n > 0) throw new CategoryError(`Bu kategoride ${n} kayıt var. Önce kayıtları başka bir kategoriye taşıyın ya da silin.`);
  db.delete(categories).where(eq(categories.id, id)).run();
  for (const locale of ['tr', 'en'] as Locale[]) dropRedirectsTo(categoryPath(locale, row));
  refresh();
  return row;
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
