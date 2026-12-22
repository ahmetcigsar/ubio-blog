import { and, eq, inArray, lte } from 'drizzle-orm';
import { db, memo, schema } from '../../db';
import { defaultLocale, isLocale, locales, path, tagPath, tagsIndexPath, type Locale, type RouteKey } from '../i18n';
import { env } from './env';
import { activeYears, countPosts, getSettings, listPosts, listTags } from './content';
import { listPostCategories, postCategoryPath } from './post-categories';
import { collectionPath, collectionReviews, listReviewCategories, listReviewCollections, listReviews, reviewCategoryPath } from './reviews';
import { publicListing } from './downloads';
import { moduleHiddenPages } from './modules';
import { seoConfig } from './seo-config';
import { itemNoindex, pageSeo, type FixedPage } from './page-seo';
import { imageUrl, type ImageRow } from './images';
import { activePages, pageIndexable, pagePath } from './pages';
import { listArchive } from './newsletter';

/** `images`: sayfanın asıl görselleri (yazı kapağı, kaydın afişi); Google Görseller için image:image olarak yazılır. */
type Entry = { loc: Partial<Record<Locale, string>>; lastmod?: Date; images?: string[] };

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Her dildeki adres ayrı bir <url> olur; çevirisi olanlar xhtml:link ile birbirini gösterir. */
function render(entries: Entry[]) {
  const urls = entries.flatMap(({ loc, lastmod, images }) => {
    const langs = Object.entries(loc) as [Locale, string][];
    const alts =
      langs.length > 1
        ? langs
            .map(([l, u]) => `<xhtml:link rel="alternate" hreflang="${l}" href="${esc(env.siteUrl + u)}"/>`)
            .concat(loc[defaultLocale()] ? `<xhtml:link rel="alternate" hreflang="x-default" href="${esc(env.siteUrl + loc[defaultLocale()])}"/>` : [])
            .join('')
        : '';
    const mod = lastmod ? `<lastmod>${lastmod.toISOString()}</lastmod>` : '';
    const img = (images ?? []).map((u) => `<image:image><image:loc>${esc(u)}</image:loc></image:image>`).join('');
    return langs.map(([, u]) => `<url><loc>${esc(env.siteUrl + u)}</loc>${mod}${alts}${img}</url>`);
  });
  return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">${urls.join('')}</urlset>`;
}

/** Bir adresin açık dillerdeki karşılıkları; `has` verilirse yalnızca o dillerde. */
const inLocales = (to: (l: Locale) => string, has: (l: Locale) => boolean = () => true) =>
  Object.fromEntries(locales().filter(has).map((l) => [l, to(l)])) as Partial<Record<Locale, string>>;
const every = (key: RouteKey, lastmod?: Date): Entry => ({ loc: inLocales((l) => path(l, key)), lastmod });
const abs = (u: string) => (u.startsWith('http') ? u : env.siteUrl + u);
/** Kimliklerin görsel adresleri (tek sorguda). */
function imageMap(ids: (string | null)[]) {
  const list = [...new Set(ids.filter((x): x is string => Boolean(x)))];
  const rows: ImageRow[] = list.length ? db.select().from(schema.images).where(inArray(schema.images.id, list)).all() : [];
  return new Map(rows.map((r) => [r.id, abs(imageUrl(r, 1600))]));
}
const newest = (...dates: (Date | null | undefined)[]) => dates.filter((d): d is Date => Boolean(d)).sort((a, b) => b.getTime() - a.getTime())[0];

const entriesCache = new Map<string, { stamp: string; at: number; value: Entry[] }>();
/** Site haritasının adresleri. Panelde ve taramada birçok yerden okunur: veri değişene kadar, en çok bir dakika aynı
 *  liste döner (zamanı gelen yazı yazma olmadan yayına girdiği için süre sınırlıdır). Dönen liste değiştirilmemelidir. */
export const sitemapEntries = (): Entry[] => memo(entriesCache, 'all', readEntries, 60_000);

function readEntries(): Entry[] {
  const { posts, postTranslations, pages } = schema;
  // Site ayarlarında menüden çıkarılan sayfalar haritaya da girmez.
  const hidden = new Set([...(getSettings().hidden ?? '').split(',').filter(Boolean), ...moduleHiddenPages()]);
  // SEO → Site haritası: bölüm seçimi; dizine girmeyen sayfa türleri (SEO → Dizin) haritaya hiç girmez.
  const { sitemap: include, noindex } = seoConfig();
  const pageKeys = new Set<RouteKey>(include.pages ? ['about', 'contact', 'links', 'privacy'] : []);
  if (!include.posts) hidden.add('posts');
  // SEO → Toplu düzenleme → Sayfalar'da "arama motorlarında gösterme" seçilen sabit sayfalar.
  const off = (k: FixedPage) => pageSeo(k, defaultLocale()).noindex;
  for (const k of ['posts', 'about', 'contact', 'links', 'privacy'] as const) if (off(k)) hidden.add(k);

  // lastmod: bölüm sayfaları, içlerindeki en yeni içeriğin tarihini taşır (arama motoru neyin değiştiğini bilsin).
  const postMod = newest(...db.select({ at: posts.updatedAt, content: posts.contentUpdatedAt }).from(posts).where(and(eq(posts.status, 'published'), lte(posts.publishedAt, new Date()))).all().map((r) => r.content ?? r.at));
  const pageRows = db.select({ key: pages.key, locale: pages.locale, at: pages.updatedAt }).from(pages).all();
  const pageMod = (key: string) => newest(...pageRows.filter((p) => p.key === key).map((p) => p.at));
  const sectionMod: Partial<Record<RouteKey, Date | undefined>> = {
    home: postMod,
    posts: postMod,
  };

  const entries: Entry[] = [];
  for (const key of ['home', 'posts', 'about', 'contact', 'links'] as RouteKey[]) {
    if (hidden.has(key) || (key !== 'home' && key !== 'posts' && !pageKeys.has(key))) continue;
    if (key === 'posts') {
      // Yazı listesi yalnızca o dilde yazı varsa (boş liste dizine girmez).
      const loc = inLocales((l) => path(l, 'posts'), (l) => countPosts(l) > 0);
      if (Object.keys(loc).length) entries.push({ loc, lastmod: postMod });
    } else if (key === 'about') {
      // Hakkımda yalnızca metni olan dillerde: diğer dilde aynı metin gösterilir ve asıl adres olarak burayı gösterir.
      const have = (l: Locale) => pageRows.some((p) => p.key === 'about' && p.locale === l);
      const any = locales().some(have);
      entries.push({ loc: inLocales((l) => path(l, 'about'), (l) => !any || have(l)), lastmod: pageMod('about') });
    } else entries.push(every(key, sectionMod[key]));
  }

  // İndirilenler: liste sayfası yayındaysa o ve herkese açık dosyalarla koleksiyonların sayfaları.
  if (!hidden.has('downloads')) {
    const listing = publicListing();
    const items = [...listing.collections.map((c) => c.collection), ...listing.files.map((f) => f.file)];
    if (items.length) entries.push(every('downloads', newest(...items.map((x) => x.updatedAt))));
    for (const x of items) entries.push({ loc: inLocales((l) => path(l, 'downloads', x.slug)), lastmod: x.updatedAt });
  }

  const rows = db
    .select({ id: posts.id, updatedAt: posts.updatedAt, contentUpdatedAt: posts.contentUpdatedAt, publishedAt: posts.publishedAt, noindex: posts.seoNoindex, cover: posts.coverImageId, locale: postTranslations.locale, slug: postTranslations.slug })
    .from(posts)
    .innerJoin(postTranslations, eq(postTranslations.postId, posts.id))
    .where(and(eq(posts.status, 'published'), lte(posts.publishedAt, new Date())))
    .all();
  const byPost = new Map<number, Entry>();
  const covers = imageMap(include.posts ? rows.map((r) => r.cover) : []);
  for (const r of include.posts ? rows : []) {
    // Kapatılmış dildeki çeviri ve dizin dışı bırakılan yazı haritaya girmez.
    if (!isLocale(r.locale) || r.noindex) continue;
    const cover = r.cover ? covers.get(r.cover) : undefined;
    const e = byPost.get(r.id) ?? { loc: {}, lastmod: (r.contentUpdatedAt ?? r.updatedAt) > r.publishedAt! ? (r.contentUpdatedAt ?? r.updatedAt) : r.publishedAt!, ...(cover ? { images: [cover] } : {}) };
    e.loc[r.locale] = path(r.locale, 'posts', r.slug);
    byPost.set(r.id, e);
  }
  entries.push(...byPost.values());

  // Etiket sayfaları: en az iki yazısı olanlar (tek yazılı etiket sayfası dizine girmez).
  const tagIndex: Partial<Record<Locale, string>> = {};
  for (const locale of include.tags && !noindex.tags ? locales() : []) {
    const tags = listTags(locale);
    if (tags.length) tagIndex[locale] = tagsIndexPath(locale);
    for (const tag of tags) {
      if (noindex.sparseTags && tag.count < 2) continue;
      const rows = listPosts(locale, { tag: tag.slug });
      entries.push({ loc: { [locale]: tagPath(locale, tag.slug) }, lastmod: newest(...rows.map((r) => r.post.publishedAt)) });
    }
  }
  if (Object.keys(tagIndex).length && !off('tags')) entries.push({ loc: tagIndex, lastmod: postMod });

  // Yazı kategorileri: yazı listesi haritadaysa, o dilde yazısı olan kategoriler (boş kategori sayfası dizine girmez).
  for (const c of hidden.has('posts') ? [] : listPostCategories()) {
    if (itemNoindex(c.seo)) continue;
    const loc = inLocales((l) => postCategoryPath(l, c), (l) => listPosts(l, { category: c.id }).length > 0);
    if (Object.keys(loc).length) entries.push({ loc, lastmod: newest(...locales().flatMap((l) => listPosts(l, { category: c.id }).map((r) => r.post.publishedAt))) });
  }

  // İncelemeler (Reviews modülü açıkken): sayfa, kategorileri ve derlemeleri, o dilde incelemesi olanlar. Boş sayfa dizine girmez.
  if (!hidden.has('reviews')) {
    const mod = (category?: number) => newest(...locales().flatMap((l) => listReviews(l, { category }).map((r) => r.post.contentUpdatedAt ?? r.post.publishedAt)));
    const index = inLocales((l) => path(l, 'reviews'), (l) => listReviews(l).length > 0);
    if (Object.keys(index).length && !off('reviews')) entries.push({ loc: index, lastmod: mod() });
    for (const c of listReviewCategories()) {
      if (itemNoindex(c.seo)) continue;
      const loc = inLocales((l) => reviewCategoryPath(l, c), (l) => listReviews(l, { category: c.id }).length > 0);
      if (Object.keys(loc).length) entries.push({ loc, lastmod: mod(c.id) });
    }
    // Derlemeler: o dilde kuralına uyan incelemesi olanlar.
    for (const c of listReviewCollections()) {
      const loc = inLocales((l) => collectionPath(l, c), (l) => collectionReviews(l, c).length > 0);
      if (Object.keys(loc).length) entries.push({ loc, lastmod: newest(...locales().flatMap((l) => collectionReviews(l, c).map((r) => r.post.contentUpdatedAt ?? r.post.publishedAt))) });
    }
  }

  if (pageKeys.has('privacy') && !hidden.has('privacy')) entries.push(every('privacy', pageMod('privacy')));
  // Bülten arşivi (E-bülten modülünde açıksa): liste ve tek tek bültenler, yazıldıkları dilde.
  if (!hidden.has('newsletter')) {
    for (const l of locales()) {
      const issues = listArchive(l);
      if (!issues.length) continue;
      entries.push({ loc: { [l]: path(l, 'newsletter') }, lastmod: issues[0]!.sentAt });
      // Birkaç dilde yazılmış bülten tek kayıttır: dilleri birbirinin karşılığıdır.
      for (const i of issues) {
        const all = i.locales.filter((x) => isLocale(x));
        if (l === all[0]) entries.push({ loc: Object.fromEntries(all.map((x) => [x, `${path(x, 'newsletter')}/${i.id}`])), lastmod: i.sentAt });
      }
    }
  }
  // Panelden eklenen sayfalar: yayında, dizine açık ve parolasız olanlar; yalnızca metni olan dillerde.
  if (include.pages) {
    const pages = activePages().filter((p) => pageIndexable(p));
    const ids = [...new Set(pages.flatMap((p) => (p.coverImageId ? [p.coverImageId] : [])))];
    const covers = new Map(ids.length ? db.select().from(schema.images).where(inArray(schema.images.id, ids)).all().map((i) => [i.id, i]) : []);
    for (const p of pages) {
      const loc = inLocales((l) => pagePath(p, l), (l) => p.texts.some((x) => x.locale === l));
      if (!Object.keys(loc).length) continue;
      const cover = p.coverImageId ? covers.get(p.coverImageId) : undefined;
      entries.push({ loc, lastmod: new Date(Math.max(...p.texts.map((x) => x.contentUpdatedAt.getTime()))), ...(cover ? { images: [imageUrl(cover, 1600)] } : {}) });
    }
  }
  const years = new Map((include.years && !noindex.years ? locales() : []).map((l) => [l, new Set(activeYears(l))]));
  for (const y of new Set([...years.values()].flatMap((s) => [...s]))) {
    entries.push({
      loc: inLocales((l) => path(l, 'year', String(y)), (l) => years.get(l)!.has(y)),
      // İçinde bulunulan yılın özeti yeni içerikle değişir; geçmiş yıllarınki değişmez.
      lastmod: y === new Date().getFullYear() ? postMod : undefined,
    });
  }

  return entries;
}

export const sitemapXml = () => render(sitemapEntries());
