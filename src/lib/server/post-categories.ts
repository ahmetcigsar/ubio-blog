// Yazı kategorileri (Teknoloji, Seyahat…). Her yazının en çok bir kategorisi olur; birden çok konu için etiketler vardır.
// Kayıtların bölümleri (panelde "Koleksiyonlar") ayrı bir şeydir: bkz. ./categories.
// Sitedeki adres /yazilar/kategori/<adres> · /en/posts/category/<adres>: yazılar sayfasının altında durduğu için
// koleksiyon ve serbest sayfa adresleriyle çakışmaz; yalnızca kategoriler arasında benzersiz olmalıdır.
import { panelLocale, pt } from '../pt';
import { displayName } from '../locale';
import { UserError } from './http';
import { asc, count, eq, isNotNull } from 'drizzle-orm';
import { db, schema } from '../../db';
import { slugify } from '../format';
import { allLanguages, cleanI18n, defaultLocale, encodeSegment, localized, own, path, postCategoryBase, type Locale } from '../i18n';
import { addRedirect, dropRedirectsFrom, dropRedirectsTo } from './redirects';
import { cleanItemSeo, type ItemSeo } from '../item-seo';

const { postCategories, posts } = schema;

export type PostCategory = typeof postCategories.$inferSelect;

// Her yazı sayfasında gerekir ve nadiren değişir: bellekte tutulur, kayıtta tazelenir. Cloudflare'de site boşta
// kalınca bellek gider; o zaman ilk istekte yeniden okunur.
let cache: PostCategory[] | null = null;
const refresh = () => void (cache = null);
/** Kategoriler bu modülün dışından değişince (varsayılan dil değişikliği, geri yükleme) bellekteki liste boşaltılır. */
export const forgetPostCategories = refresh;

/** Bütün kategoriler, panelde verilen sırayla. */
export const listPostCategories = (): PostCategory[] => (cache ??= db.select().from(postCategories).orderBy(asc(postCategories.position), asc(postCategories.id)).all());
export const getPostCategory = (id: number | null | undefined) => (id ? listPostCategories().find((c) => c.id === id) ?? null : null);

/** Kategorinin bir dildeki adresi; o dilde verilmemişse yedek dillerinkine düşer. */
export const postCategorySlug = (c: Pick<PostCategory, 'slug' | 'i18n'>, locale: Locale) => localized(c, 'slug', locale) || c.slug;
export const postCategoryTitle = (c: Pick<PostCategory, 'title' | 'i18n'>, locale: Locale) => localized(c, 'title', locale);
export const postCategoryIntro = (c: Pick<PostCategory, 'intro' | 'i18n'>, locale: Locale) => localized(c, 'intro', locale) || null;
export const postCategoryBySlug = (locale: Locale, slug: string) => listPostCategories().find((c) => postCategorySlug(c, locale) === slug) ?? null;

/** Kategori sayfası: /yazilar/kategori/teknoloji · /en/posts/category/technology */
export const postCategoryPath = (locale: Locale, c: Pick<PostCategory, 'slug' | 'i18n'>) => `${postCategoryBase(locale)}/${encodeSegment(postCategorySlug(c, locale))}`;
export const postCategoryFeedPath = (locale: Locale, c: Pick<PostCategory, 'slug' | 'i18n'>) => `${postCategoryPath(locale, c)}/rss.xml`;

/** Kategori sayfasının SEO alanları (SEO → Toplu düzenleme → Sayfalar). */
export function savePostCategorySeo(id: number, seo: ItemSeo) {
  db.update(postCategories).set({ seo: cleanItemSeo(seo) }).where(eq(postCategories.id, id)).run();
  refresh();
}

/** Kategori başına yazı sayısı (taslaklar ve çöp kutusundakiler dahil: panel içindir). */
export function postCountsByCategory() {
  const rows = db.select({ id: posts.categoryId, n: count() }).from(posts).where(isNotNull(posts.categoryId)).groupBy(posts.categoryId).all();
  return new Map(rows.map((r) => [r.id!, r.n]));
}

/** Panelin Kategoriler sayfasının satırları. */
export function postCategoryRows() {
  const counts = postCountsByCategory();
  return listPostCategories().map((c) => ({ ...c, createdAt: undefined, count: counts.get(c.id) ?? 0, path: postCategoryPath(defaultLocale(), c) }));
}
export type PostCategoryRow = ReturnType<typeof postCategoryRows>[number];

/** Yazı düzenleyicisinin seçim listesi. */
export const postCategoryOptions = () => listPostCategories().map((c) => ({ id: c.id, title: c.title }));

export class PostCategoryError extends UserError {}

function checkSlug(locale: Locale, slug: string, id: number | null) {
  const where = displayName(locale, panelLocale());
  if (!slug) throw new PostCategoryError(pt('The {where} address cannot be empty.', { where }));
  const clash = listPostCategories().find((c) => c.id !== id && postCategorySlug(c, locale) === slug);
  if (clash) throw new PostCategoryError(pt('The address “{slug}” is used by the category “{title}” ({locale}).', { slug, title: clash.title, locale: locale.toUpperCase() }));
}

type Fields = 'title' | 'slug' | 'intro';
export interface PostCategoryInput {
  title: string;
  slug?: string;
  intro?: string;
  /** Diğer dillerin alanları: { en: { title, slug, intro } } */
  i18n?: Record<Locale, Partial<Record<Fields, string>>>;
}

export function savePostCategory(input: PostCategoryInput, id: number | null) {
  const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const existing = id ? getPostCategory(id) : null;
  if (id && !existing) throw new PostCategoryError(pt('Category not found.'));
  const title = clean(input.title, 80);
  if (!title) throw new PostCategoryError(pt('Give the category a name.'));
  // Adres boş bırakılırsa var olan korunur, yeni kategoride başlıktan üretilir; diğer dillerde de öyle.
  const slug = slugify(clean(input.slug, 60)) || existing?.slug || slugify(title);
  const i18n = cleanI18n(input.i18n, { title: 80, slug: 60, intro: 300 }, existing?.i18n);
  for (const [code, entry] of Object.entries(i18n)) {
    const s = slugify(entry.slug ?? '') || (existing ? own(existing, 'slug', code) : null) || slugify(entry.title ?? '');
    if (s) entry.slug = s;
    else delete entry.slug;
  }
  const values = { title, slug, intro: clean(input.intro, 300) || null, i18n };
  for (const l of allLanguages()) checkSlug(l.code, postCategorySlug(values, l.code), id);

  const all = listPostCategories();
  const saved = existing
    ? (db.update(postCategories).set(values).where(eq(postCategories.id, existing.id)).run(), existing.id)
    : db.insert(postCategories).values({ ...values, position: Math.max(-1, ...all.map((c) => c.position)) + 1 }).returning({ id: postCategories.id }).get().id;
  refresh();

  for (const { code } of allLanguages()) {
    const to = postCategoryPath(code, values);
    // Adres artık gerçek bir sayfa: oradan başka yere giden eski yönlendirme kalmasın.
    dropRedirectsFrom(to);
    if (existing && postCategoryPath(code, existing) !== to) addRedirect(postCategoryPath(code, existing), to);
  }
  return saved;
}

/** Kategori silinir; yazıları silinmez, kategorisiz kalır. Eski adres yazılar sayfasına yönlenir. */
export function deletePostCategory(id: number) {
  const row = getPostCategory(id);
  if (!row) return null;
  db.transaction((tx) => {
    tx.update(posts).set({ categoryId: null }).where(eq(posts.categoryId, id)).run();
    tx.delete(postCategories).where(eq(postCategories.id, id)).run();
  });
  for (const { code } of allLanguages()) {
    const from = postCategoryPath(code, row);
    dropRedirectsTo(from);
    addRedirect(from, path(code, 'posts'));
  }
  refresh();
  return row;
}

/** Sıra: kimlikler istenen sırayla verilir. */
export function reorderPostCategories(ids: unknown) {
  const order = (Array.isArray(ids) ? ids : []).map(Number).filter((n) => Number.isInteger(n) && n > 0);
  const known = new Set(listPostCategories().map((c) => c.id));
  db.transaction((tx) => {
    order.filter((x) => known.has(x)).forEach((cid, position) => tx.update(postCategories).set({ position }).where(eq(postCategories.id, cid)).run());
  });
  refresh();
}

/** Adı verilen kategoriyi bulur ya da açar (içe aktarma): ad, varsayılan dildeki başlıkla ya da adresle eşleşir. */
export function ensurePostCategory(name: string) {
  const title = name.trim().slice(0, 80);
  const slug = slugify(title);
  if (!title || !slug) return null;
  const found = listPostCategories().find((c) => c.title.toLocaleLowerCase() === title.toLocaleLowerCase() || c.slug === slug);
  if (found) return found.id;
  try {
    return savePostCategory({ title, slug }, null);
  } catch (err) {
    if (err instanceof PostCategoryError) return null;
    throw err;
  }
}
