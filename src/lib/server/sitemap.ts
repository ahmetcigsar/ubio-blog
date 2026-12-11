import { and, eq, lte } from 'drizzle-orm';
import { db, schema } from '../../db';
import { path, routes, tagPath, tagsIndexPath, type Locale, type RouteKey } from '../i18n';
import { env } from './env';
import { activeYears, countPosts, getSettings, listPosts, listTags } from './content';
import { listLists } from './lists';
import { mediaPath, mediaSeo } from './media';
import { categoryPath, listCategories } from './categories';

type Entry = { loc: Partial<Record<Locale, string>>; lastmod?: Date };

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Her dildeki adres ayrı bir <url> olur; çevirisi olanlar xhtml:link ile birbirini gösterir. */
function render(entries: Entry[]) {
  const urls = entries.flatMap(({ loc, lastmod }) => {
    const langs = Object.entries(loc) as [Locale, string][];
    const alts =
      langs.length > 1
        ? langs
            .map(([l, u]) => `<xhtml:link rel="alternate" hreflang="${l}" href="${esc(env.siteUrl + u)}"/>`)
            .concat(loc.tr ? `<xhtml:link rel="alternate" hreflang="x-default" href="${esc(env.siteUrl + loc.tr)}"/>` : [])
            .join('')
        : '';
    const mod = lastmod ? `<lastmod>${lastmod.toISOString()}</lastmod>` : '';
    return langs.map(([, u]) => `<url><loc>${esc(env.siteUrl + u)}</loc>${mod}${alts}</url>`);
  });
  return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">${urls.join('')}</urlset>`;
}

const both = (key: RouteKey, lastmod?: Date): Entry => ({ loc: { tr: routes[key].tr, en: routes[key].en }, lastmod });
const newest = (...dates: (Date | null | undefined)[]) => dates.filter((d): d is Date => Boolean(d)).sort((a, b) => b.getTime() - a.getTime())[0];

export function sitemapEntries(): Entry[] {
  const { posts, postTranslations, mediaItems, pages } = schema;
  // Site ayarlarında menüden çıkarılan sayfalar haritaya da girmez.
  const hidden = new Set((getSettings().hidden ?? '').split(',').filter(Boolean));

  // lastmod: bölüm sayfaları, içlerindeki en yeni içeriğin tarihini taşır (arama motoru neyin değiştiğini bilsin).
  const media = db.select().from(mediaItems).all();
  const mediaMod = (categoryId?: number) => newest(...media.filter((m) => categoryId === undefined || m.categoryId === categoryId).map((m) => m.updatedAt ?? m.createdAt));
  const postMod = newest(...db.select({ at: posts.updatedAt }).from(posts).where(and(eq(posts.status, 'published'), lte(posts.publishedAt, new Date()))).all().map((r) => r.at));
  const allMedia = mediaMod();
  const pageRows = db.select({ key: pages.key, locale: pages.locale, at: pages.updatedAt }).from(pages).all();
  const pageMod = (key: string) => newest(...pageRows.filter((p) => p.key === key).map((p) => p.at));
  const sectionMod: Partial<Record<RouteKey, Date | undefined>> = {
    home: newest(postMod, allMedia),
    posts: postMod,
    now: allMedia,
    stats: allMedia,
  };

  const entries: Entry[] = [];
  for (const key of ['home', 'posts', 'about', 'contact', 'links', 'now', 'stats'] as RouteKey[]) {
    if (hidden.has(key)) continue;
    if (key === 'posts') {
      // Yazı listesi yalnızca o dilde yazı varsa (boş liste dizine girmez).
      const loc = Object.fromEntries((['tr', 'en'] as Locale[]).filter((l) => countPosts(l) > 0).map((l) => [l, routes.posts[l]]));
      if (Object.keys(loc).length) entries.push({ loc, lastmod: postMod });
    } else if (key === 'about') {
      // Hakkımda yalnızca metni olan dillerde: diğer dilde aynı metin gösterilir ve asıl adres olarak burayı gösterir.
      const have = (['tr', 'en'] as Locale[]).filter((l) => pageRows.some((p) => p.key === 'about' && p.locale === l));
      entries.push({ loc: Object.fromEntries((have.length ? have : (['tr', 'en'] as Locale[])).map((l) => [l, routes.about[l]])), lastmod: pageMod('about') });
    } else entries.push(both(key, sectionMod[key]));
  }

  // Kategoriler: menüden gizlenenler haritaya da girmez.
  for (const c of listCategories()) {
    if (!c.hidden) entries.push({ loc: { tr: categoryPath('tr', c), en: categoryPath('en', c) }, lastmod: mediaMod(c.id) });
  }

  // Listeler: İngilizce başlığı olanlar iki dilde, diğerleri yalnızca Türkçe.
  const allLists = listLists();
  if (allLists.length && !hidden.has('lists')) entries.push(both('lists', newest(...allLists.map(({ list }) => list.updatedAt))));
  for (const { list } of allLists) {
    entries.push({ loc: { tr: path('tr', 'lists', list.slug), ...(list.titleEn ? { en: path('en', 'lists', list.slug) } : {}) }, lastmod: list.updatedAt });
  }

  const rows = db
    .select({ id: posts.id, updatedAt: posts.updatedAt, publishedAt: posts.publishedAt, locale: postTranslations.locale, slug: postTranslations.slug })
    .from(posts)
    .innerJoin(postTranslations, eq(postTranslations.postId, posts.id))
    .where(and(eq(posts.status, 'published'), lte(posts.publishedAt, new Date())))
    .all();
  const byPost = new Map<number, Entry>();
  for (const r of rows) {
    const e = byPost.get(r.id) ?? { loc: {}, lastmod: r.updatedAt > r.publishedAt! ? r.updatedAt : r.publishedAt! };
    e.loc[r.locale] = path(r.locale, 'posts', r.slug);
    byPost.set(r.id, e);
  }
  entries.push(...byPost.values());

  // Etiket sayfaları: en az iki yazısı olanlar (tek yazılı etiket sayfası dizine girmez).
  const tagIndex: Partial<Record<Locale, string>> = {};
  for (const locale of ['tr', 'en'] as Locale[]) {
    const tags = listTags(locale);
    if (tags.length) tagIndex[locale] = tagsIndexPath(locale);
    for (const tag of tags) {
      if (tag.count < 2) continue;
      const rows = listPosts(locale, { tag: tag.slug });
      entries.push({ loc: { [locale]: tagPath(locale, tag.slug) }, lastmod: newest(...rows.map((r) => r.post.publishedAt)) });
    }
  }
  if (Object.keys(tagIndex).length) entries.push({ loc: tagIndex, lastmod: postMod });

  entries.push(both('privacy', pageMod('privacy')));
  const trYears = new Set(activeYears('tr'));
  const enYears = new Set(activeYears('en'));
  for (const y of new Set([...trYears, ...enYears])) {
    entries.push({
      loc: {
        ...(trYears.has(y) ? { tr: path('tr', 'year', String(y)) } : {}),
        ...(enYears.has(y) ? { en: path('en', 'year', String(y)) } : {}),
      },
      // İçinde bulunulan yılın özeti yeni içerikle değişir; geçmiş yıllarınki değişmez.
      lastmod: y === new Date().getFullYear() ? newest(postMod, allMedia) : undefined,
    });
  }

  // Kayıtlar: yalnızca dizine girecek olanlar, yalnızca kendi içeriği olan dillerde (bkz. mediaSeo).
  for (const m of media) {
    if (!m.slug) continue;
    const seo = mediaSeo(m);
    if (!seo.indexable) continue;
    if (!m.categoryId) continue;
    entries.push({ loc: Object.fromEntries(seo.locales.map((l) => [l, mediaPath(l, m)])), lastmod: m.updatedAt ?? m.createdAt });
  }
  return entries;
}

export const sitemapXml = () => render(sitemapEntries());
