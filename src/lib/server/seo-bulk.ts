// SEO → Toplu düzenleme: yazıların, kayıtların ve listelerin arama alanları ile görsellerin alt metni tek tabloda.
// Yalnızca değişen satırlar yazılır; içeriğin güncellenme tarihi değişmez (içerik değişmedi).
import { pt } from '../pt';
import { adm } from '../admin-path';
import { and, count, desc, eq, inArray, isNotNull, notInArray, or, isNull } from 'drizzle-orm';
import { db, schema } from '../../db';
import { contains } from '../../db/contains';
import { isLocale, localized, own, path, t, type Locale } from '../i18n';
import { recordSeoChange } from './seo-impact';
import { customPageSeo, FIXED_PAGES, saveCustomPageSeo, savePageSeo, storedPageSeo, type FixedPage } from './page-seo';
import { customPage, customPageExists, listCustomPages } from './pages';
import { cleanItemSeo, ITEM_SEO_LIMITS, type ItemSeo } from '../item-seo';
import { postScores } from './seo-audit';
import { categoryTitle, getCategory, listCategories, saveCategorySeo } from './categories';
import { listPostCategories, postCategoryIntro, postCategoryTitle, savePostCategorySeo } from './post-categories';
import { imageUrl } from './images';
import { mediaSeo } from './media';
import { clearRenderCache, plainExcerpt } from './markdown';

const { posts, postTranslations, mediaItems, lists, images } = schema;
export const BULK_PAGE = 50;

export interface BulkRow {
  postId: number;
  locale: Locale;
  title: string;
  status: string;
  seoTitle: string;
  seoDescription: string;
  focusKeyword: string;
  excerpt: string;
  noindex: boolean;
  score: number | null;
}

/** Bir dildeki yazılar (taslaklar dahil), en yeni önce. */
export function bulkRows(locale: Locale, opts: { q?: string; missing?: boolean } = {}): BulkRow[] {
  const scores = new Map(postScores().map((p) => [`${p.id}:${p.locale}`, p.score]));
  const q = opts.q?.trim().toLocaleLowerCase(locale) ?? '';
  return db
    .select({ post: posts, tr: postTranslations })
    .from(postTranslations)
    .innerJoin(posts, eq(posts.id, postTranslations.postId))
    .where(eq(postTranslations.locale, locale))
    .all()
    .sort((a, b) => (b.post.publishedAt ?? b.post.updatedAt).getTime() - (a.post.publishedAt ?? a.post.updatedAt).getTime())
    .map(({ post, tr }) => ({
      postId: post.id,
      locale,
      title: tr.title,
      status: post.status,
      seoTitle: tr.seoTitle ?? '',
      seoDescription: tr.seoDescription ?? '',
      focusKeyword: tr.focusKeyword ?? '',
      excerpt: tr.excerpt ?? '',
      noindex: post.seoNoindex,
      score: scores.get(`${post.id}:${locale}`) ?? null,
    }))
    .filter((r) => !q || `${r.title} ${r.seoTitle} ${r.focusKeyword}`.toLocaleLowerCase(locale).includes(q))
    .filter((r) => !opts.missing || !r.seoDescription.trim() || !r.focusKeyword.trim());
}

const text = (form: FormData, key: string, max: number) => {
  const v = form.get(key);
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
};

/** Formdaki satırları kaydeder: `row` alanları "kimlik:dil" listesidir. Değişen satır sayısını döndürür. */
export function saveBulk(form: FormData) {
  let changed = 0;
  const seen = new Set<number>();
  db.transaction((tx) => {
    for (const key of form.getAll('row')) {
      if (typeof key !== 'string') continue;
      const [rawId, locale] = key.split(':');
      const postId = Number(rawId);
      if (!Number.isInteger(postId) || !locale || !isLocale(locale)) continue;
      const tr = tx.select().from(postTranslations).where(and(eq(postTranslations.postId, postId), eq(postTranslations.locale, locale))).get();
      if (!tr) continue;
      const next = {
        seoTitle: text(form, `t:${key}`, 120) || null,
        seoDescription: text(form, `d:${key}`, 300) || null,
        focusKeyword: text(form, `k:${key}`, 200) || null,
      };
      if (next.seoTitle !== tr.seoTitle || next.seoDescription !== tr.seoDescription || next.focusKeyword !== tr.focusKeyword) {
        tx.update(postTranslations).set(next).where(and(eq(postTranslations.postId, postId), eq(postTranslations.locale, locale))).run();
        changed++;
        const live = tx.select({ status: posts.status }).from(posts).where(eq(posts.id, postId)).get()?.status === 'published';
        if (live) {
          const where = path(locale, 'posts', tr.slug);
          recordSeoChange({ postId, locale, path: where, field: 'seoTitle', before: tr.seoTitle || tr.title, after: next.seoTitle || tr.title });
          recordSeoChange({ postId, locale, path: where, field: 'seoDescription', before: tr.seoDescription || tr.excerpt, after: next.seoDescription || tr.excerpt });
        }
      }
      // noindex yazının kendisindedir (bütün dillerde aynı).
      if (!seen.has(postId)) {
        seen.add(postId);
        const noindex = form.get(`n:${postId}`) === 'on';
        const row = tx.select({ v: posts.seoNoindex }).from(posts).where(eq(posts.id, postId)).get();
        if (row && row.v !== noindex) {
          tx.update(posts).set({ seoNoindex: noindex }).where(eq(posts.id, postId)).run();
          changed++;
        }
      }
    }
  });
  return changed;
}

// --- Kayıtlar ve listeler: sayfaya özel SEO alanları (bkz. item-seo) ---

export interface ItemRow {
  id: number;
  title: string;
  /** Kayıtta kategori, listede "Taslak" gibi ek bilgi. */
  meta: string;
  seoTitle: string;
  seoDescription: string;
  /** Boşsa kullanılacak açıklama (yer tutucu). */
  autoDescription: string;
  noindex: boolean;
  /** Kurallara göre dizine giriyor mu (kayıtta not kuralı, listede yayın durumu). */
  indexable: boolean;
  editHref: string;
}

const searchable = (q: string | undefined, locale: Locale) => q?.trim().toLocaleLowerCase(locale) ?? '';
const page = (n: number | undefined) => Math.max(1, Math.floor(n ?? 1));

/** Bitmiş kayıtlar, en yeni önce; `missing`: arama açıklaması olmayanlar. */
export function recordRows(locale: Locale, opts: { q?: string; missing?: boolean; page?: number } = {}) {
  const q = searchable(opts.q, locale);
  const all = db.select().from(mediaItems).where(and(eq(mediaItems.status, 'done'), isNotNull(mediaItems.slug))).orderBy(desc(mediaItems.consumedAt), desc(mediaItems.id)).all();
  const rows = all
    .map((m): ItemRow => {
      const cat = getCategory(m.categoryId);
      const title = localized(m, 'title', locale) || m.title;
      const note = own(m, 'note', locale) || m.note || '';
      return {
        id: m.id,
        title,
        meta: [cat ? categoryTitle(cat, locale) : '', m.creator, m.year].filter(Boolean).join(' · '),
        seoTitle: m.seo?.title?.[locale] ?? '',
        seoDescription: m.seo?.description?.[locale] ?? '',
        autoDescription: note ? plainExcerpt(note, 160) : `${cat ? categoryTitle(cat, locale) : ''}: ${title}`,
        noindex: Boolean(m.seo?.noindex),
        indexable: mediaSeo(m).indexable,
        editHref: adm(`/entries/${m.id}`),
      };
    })
    .filter((r) => !q || `${r.title} ${r.meta} ${r.seoTitle}`.toLocaleLowerCase(locale).includes(q))
    .filter((r) => !opts.missing || !r.seoDescription);
  const p = page(opts.page);
  return { rows: rows.slice((p - 1) * BULK_PAGE, p * BULK_PAGE), total: rows.length, page: p };
}

export function listRows(locale: Locale, opts: { q?: string; missing?: boolean } = {}) {
  const q = searchable(opts.q, locale);
  const rows = db
    .select()
    .from(lists)
    .orderBy(desc(lists.updatedAt))
    .all()
    .map((l): ItemRow => {
      const title = localized(l, 'title', locale) || l.title;
      const intro = localized(l, 'intro', locale) || l.intro || '';
      return {
        id: l.id,
        title,
        meta: l.published ? '' : pt('Draft'),
        seoTitle: l.seo?.title?.[locale] ?? '',
        seoDescription: l.seo?.description?.[locale] ?? '',
        autoDescription: intro.slice(0, 160) || title,
        noindex: Boolean(l.seo?.noindex),
        indexable: l.published && !l.seo?.noindex,
        editHref: adm(`/lists/${l.id}`),
      };
    })
    .filter((r) => !q || `${r.title} ${r.seoTitle}`.toLocaleLowerCase(locale).includes(q))
    .filter((r) => !opts.missing || !r.seoDescription);
  return { rows, total: rows.length, page: 1 };
}

/** Bir dildeki başlık ve açıklamayı ve noindex'i SEO alanına işler (diğer dillere dokunmaz). */
function mergeSeo(seo: ItemSeo | null | undefined, locale: Locale, title: string, description: string, noindex: boolean): ItemSeo {
  const next: ItemSeo = { ...(seo ?? {}), title: { ...(seo?.title ?? {}) }, description: { ...(seo?.description ?? {}) }, noindex };
  if (title) next.title![locale] = title.slice(0, ITEM_SEO_LIMITS.title);
  else delete next.title![locale];
  if (description) next.description![locale] = description.slice(0, ITEM_SEO_LIMITS.description);
  else delete next.description![locale];
  return cleanItemSeo(next);
}

/** Kayıt ya da liste satırlarını kaydeder (`kind`: hangi tablo). Değişen satır sayısını döndürür. */
export function saveItemBulk(kind: 'record' | 'list', locale: Locale, form: FormData) {
  if (!isLocale(locale)) return 0;
  const table = kind === 'record' ? mediaItems : lists;
  let changed = 0;
  const ids = form.getAll('row').map(Number).filter((n) => Number.isInteger(n) && n > 0);
  if (!ids.length) return 0;
  db.transaction((tx) => {
    const rows = tx.select({ id: table.id, seo: table.seo }).from(table).where(inArray(table.id, ids)).all();
    for (const r of rows) {
      const next = mergeSeo(r.seo, locale, text(form, `t:${r.id}`, ITEM_SEO_LIMITS.title), text(form, `d:${r.id}`, ITEM_SEO_LIMITS.description), form.get(`n:${r.id}`) === 'on');
      if (JSON.stringify(next) === JSON.stringify(cleanItemSeo(r.seo ?? {}))) continue;
      tx.update(table).set({ seo: next }).where(eq(table.id, r.id)).run();
      changed++;
    }
  });
  return changed;
}

// --- Görseller: alt metin ---

export interface ImageRow { id: string; thumb: string; alt: string; usedIn: string[] }

/** Yazı ve sayfa görselleri (kayıt afişleri hariç: onların alt metni kaydın adıdır). `missing`: alt metni olmayanlar. */
export function imageRows(opts: { q?: string; missing?: boolean; page?: number } = {}) {
  const posters = db.select({ id: mediaItems.imageId }).from(mediaItems).where(isNotNull(mediaItems.imageId));
  const q = opts.q?.trim().slice(0, 80);
  const where = and(
    notInArray(images.id, posters),
    opts.missing ? or(isNull(images.alt), eq(images.alt, '')) : undefined,
    q ? contains(images.alt, q) : undefined,
  );
  const total = db.select({ n: count() }).from(images).where(where).get()?.n ?? 0;
  const p = page(opts.page);
  const rows = db.select().from(images).where(where).orderBy(desc(images.createdAt), desc(images.id)).limit(BULK_PAGE).offset((p - 1) * BULK_PAGE).all();
  // Görselin kullanıldığı yazılar (kapak ya da paylaşım görseli; metin içindekiler adresinden bulunur).
  const trs = db.select({ id: posts.id, cover: posts.coverImageId, social: posts.socialImageId, title: postTranslations.title, body: postTranslations.body }).from(posts).innerJoin(postTranslations, eq(postTranslations.postId, posts.id)).all();
  return {
    total,
    page: p,
    rows: rows.map((r): ImageRow => ({
      id: r.id,
      thumb: imageUrl(r, 480),
      alt: r.alt ?? '',
      usedIn: [...new Set(trs.filter((t) => t.cover === r.id || t.social === r.id || t.body.includes(r.id)).map((t) => t.title))].slice(0, 3),
    })),
  };
}

export function saveImageBulk(form: FormData) {
  let changed = 0;
  const ids = form.getAll('row').filter((x): x is string => typeof x === 'string' && /^[A-Za-z0-9_-]{6,40}$/.test(x));
  if (!ids.length) return 0;
  db.transaction((tx) => {
    for (const r of tx.select({ id: images.id, alt: images.alt }).from(images).where(inArray(images.id, ids)).all()) {
      const alt = text(form, `a:${r.id}`, 300) || null;
      if (alt === (r.alt || null)) continue;
      tx.update(images).set({ alt }).where(eq(images.id, r.id)).run();
      changed++;
    }
  });
  // Yazı metnindeki boş alt metinler görselin alt metnine düşer (bkz. markdown.ts): önbellekteki sayfalar yenilensin.
  if (changed) clearRenderCache();
  return changed;
}

// --- Sabit sayfalar ve kategoriler ---

export interface PageRow { key: string; title: string; meta: string; seoTitle: string; seoDescription: string; autoDescription: string; noindex: boolean; editHref?: string }

/** Sabit sayfaların ve kategorilerin kendi başlığı ve açıklaması (boş alanların yer tutucusu). */
function pageDefaults(key: FixedPage, locale: Locale) {
  const d = t(locale);
  const map: Record<FixedPage, [string, string]> = {
    posts: [d.nav.posts, d.sectionIntro.posts],
    tags: [d.allTags, d.allTagsIntro],
    lists: [d.nav.lists, d.sectionIntro.lists],
    about: [d.nav.about, pt('Start of the About text')],
    contact: [d.nav.contact, d.contactIntro],
    links: [d.nav.links, d.sectionIntro.links],
    now: [d.nav.now, d.sectionIntro.now],
    stats: [d.nav.stats, d.sectionIntro.stats],
    privacy: [d.nav.privacy, d.privacyDescription],
  };
  return map[key];
}

export function pageRows(locale: Locale): PageRow[] {
  const stored = storedPageSeo();
  const fixed = FIXED_PAGES.map((p): PageRow => {
    const [title, desc] = pageDefaults(p.key, locale);
    const seo = stored[p.key] ?? {};
    return { key: `page:${p.key}`, title: p.label, meta: title, seoTitle: seo.title?.[locale] ?? '', seoDescription: seo.description?.[locale] ?? '', autoDescription: desc, noindex: Boolean(seo.noindex) };
  });
  const cats = listCategories().map((c): PageRow => ({
    key: `cat:${c.id}`,
    title: categoryTitle(c, locale),
    meta: c.hidden ? pt('Section · hidden from the menu') : pt('Section ##entries'),
    seoTitle: c.seo?.title?.[locale] ?? '',
    seoDescription: c.seo?.description?.[locale] ?? '',
    autoDescription: localized(c, 'intro', locale) || c.intro || '',
    noindex: Boolean(c.seo?.noindex),
    editHref: adm('/collections'),
  }));
  const postCats = listPostCategories().map((c): PageRow => ({
    key: `pcat:${c.id}`,
    title: postCategoryTitle(c, locale),
    meta: pt('Post category'),
    seoTitle: c.seo?.title?.[locale] ?? '',
    seoDescription: c.seo?.description?.[locale] ?? '',
    autoDescription: postCategoryIntro(c, locale) ?? '',
    noindex: Boolean(c.seo?.noindex),
    editHref: adm('/posts/categories'),
  }));
  // Serbest sayfalar (Panel → Sayfalar): boş açıklamanın yerinde sayfa metninin başı görünür.
  const free = listCustomPages().map((p): PageRow => {
    const seo = customPageSeo(p.slug);
    const shown = customPage(p.slug, locale);
    return {
      key: `free:${p.slug}`,
      title: shown?.title ?? p.title,
      meta: pt('Page'),
      seoTitle: seo.title?.[locale] ?? '',
      seoDescription: seo.description?.[locale] ?? '',
      autoDescription: shown ? plainExcerpt(shown.body, 160) : '',
      noindex: Boolean(seo.noindex),
      editHref: adm(`/pages/${p.slug}`),
    };
  });
  return [...cats, ...postCats, ...fixed, ...free];
}

/** "Sayfalar" sekmesinin satırlarını kaydeder (yalnızca seçili dil). */
export function savePageBulk(locale: Locale, form: FormData) {
  if (!isLocale(locale)) return 0;
  let changed = 0;
  const stored = storedPageSeo();
  const cats = new Map(listCategories().map((c) => [c.id, c]));
  const postCats = new Map(listPostCategories().map((c) => [c.id, c]));
  for (const key of form.getAll('row')) {
    if (typeof key !== 'string') continue;
    const [kind, id] = key.split(':');
    const before = kind === 'page' ? stored[id as FixedPage] : kind === 'cat' ? cats.get(Number(id))?.seo : kind === 'pcat' ? postCats.get(Number(id))?.seo : kind === 'free' && id && customPageExists(id) ? customPageSeo(id) : undefined;
    if (before === undefined || (kind === 'page' && !FIXED_PAGES.some((p) => p.key === id))) continue;
    const next = mergeSeo(before, locale, text(form, `t:${key}`, ITEM_SEO_LIMITS.title), text(form, `d:${key}`, ITEM_SEO_LIMITS.description), form.get(`n:${key}`) === 'on');
    if (JSON.stringify(next) === JSON.stringify(cleanItemSeo(before ?? {}))) continue;
    if (kind === 'page') savePageSeo(id as FixedPage, next);
    else if (kind === 'free') saveCustomPageSeo(id!, next);
    else if (kind === 'pcat') savePostCategorySeo(Number(id), next);
    else saveCategorySeo(Number(id), next);
    changed++;
  }
  return changed;
}
