import { and, eq, lte } from 'drizzle-orm';
import { db, schema } from '../../db';
import { path, routes, type Locale, type RouteKey } from '../i18n';
import { env } from './env';
import { activeYears } from './content';
import { sectionOf } from './media';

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
  const entries: Entry[] = (['home', 'posts', 'watched', 'read', 'listened', 'about', 'contact', 'links'] as RouteKey[]).map(both);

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

  for (const m of db.select({ kind: schema.mediaItems.kind, slug: schema.mediaItems.slug, at: schema.mediaItems.createdAt }).from(schema.mediaItems).all()) {
    if (!m.slug) continue;
    const key = sectionOf(m.kind);
    entries.push({ loc: { tr: path('tr', key, m.slug), en: path('en', key, m.slug) }, lastmod: m.at });
  }
  return entries;
}

export const sitemapXml = () => render(sitemapEntries());
