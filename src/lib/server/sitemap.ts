import { and, eq, lte } from 'drizzle-orm';
import { db, schema } from '../../db';
import { path, routes, tagPath, type Locale, type RouteKey } from '../i18n';
import { env } from './env';
import { activeYears, getSettings, listTags } from './content';
import { listLists } from './lists';
import { mediaSeo, sectionOf } from './media';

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

const both = (key: RouteKey): Entry => ({ loc: { tr: routes[key].tr, en: routes[key].en } });

export function sitemapEntries(): Entry[] {
  const { posts, postTranslations } = schema;
  // Site ayarlarında menüden çıkarılan sayfalar haritaya da girmez.
  const hidden = new Set((getSettings().hidden ?? '').split(',').filter(Boolean));
  const entries: Entry[] = (['home', 'posts', 'watched', 'read', 'listened', 'about', 'contact', 'links', 'now', 'stats'] as RouteKey[]).filter((k) => !hidden.has(k)).map(both);

  // Listeler: İngilizce başlığı olanlar iki dilde, diğerleri yalnızca Türkçe.
  const allLists = listLists();
  if (allLists.length && !hidden.has('lists')) entries.push(both('lists'));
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
  for (const locale of ['tr', 'en'] as Locale[]) {
    for (const tag of listTags(locale)) if (tag.count >= 2) entries.push({ loc: { [locale]: tagPath(locale, tag.slug) } });
  }

  entries.push(both('privacy'));
  const trYears = new Set(activeYears('tr'));
  const enYears = new Set(activeYears('en'));
  for (const y of new Set([...trYears, ...enYears])) {
    entries.push({
      loc: {
        ...(trYears.has(y) ? { tr: path('tr', 'year', String(y)) } : {}),
        ...(enYears.has(y) ? { en: path('en', 'year', String(y)) } : {}),
      },
    });
  }

  // Kayıtlar: yalnızca dizine girecek olanlar, yalnızca kendi içeriği olan dillerde (bkz. mediaSeo).
  for (const m of db.select().from(schema.mediaItems).all()) {
    if (!m.slug) continue;
    const seo = mediaSeo(m);
    if (!seo.indexable) continue;
    const key = sectionOf(m.kind);
    entries.push({ loc: Object.fromEntries(seo.locales.map((l) => [l, path(l, key, m.slug!)])), lastmod: m.updatedAt ?? m.createdAt });
  }
  return entries;
}

export const sitemapXml = () => render(sitemapEntries());
