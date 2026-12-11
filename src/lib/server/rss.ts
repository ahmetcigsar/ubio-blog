// RSS akışları: yazılar (tam metin) ve kategori kayıtları.
import { path, t, tagFeedPath, tagPath, type Locale } from '../i18n';
import { listPosts, listMedia, listTags, siteIdentity } from './content';
import { plainExcerpt, renderMarkdown } from './markdown';
import { imageUrl } from './images';
import { mediaPath } from './media';
import { categoryIntro, categoryTitle, getCategory, menuCategories } from './categories';
import { env } from './env';

const esc = (s: string) => s.replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c]!);
const cdata = (s: string) => `<![CDATA[${s.replace(/]]>/g, ']]]]><![CDATA[>')}]]>`;
/** Akış okuyucuları göreli adresleri çözemez: site içi bağlantı ve görseller tam adrese çevrilir. */
const absolutize = (html: string) => html.replace(/\s(src|href)="\/(?!\/)/g, ` $1="${env.siteUrl}/`).replace(/(srcset)="([^"]*)"/g, (_m, k, v: string) => `${k}="${v.replace(/(^|,\s*)\//g, `$1${env.siteUrl}/`)}"`);
const abs = (u: string) => (u.startsWith('http') ? u : env.siteUrl + u);

export const feedPath = (locale: Locale, kind: 'posts' | 'log') =>
  kind === 'posts' ? (locale === 'tr' ? '/rss.xml' : '/en/rss.xml') : locale === 'tr' ? '/kayitlar.xml' : '/en/log.xml';

function feed(o: { title: string; link: string; self: string; description: string; locale: Locale; updated: Date; items: string }) {
  const xml =
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:dc="http://purl.org/dc/elements/1.1/">` +
    `<channel><title>${esc(o.title)}</title><link>${o.link}</link><description>${esc(o.description)}</description><language>${o.locale}</language>` +
    `<lastBuildDate>${o.updated.toUTCString()}</lastBuildDate><atom:link href="${o.self}" rel="self" type="application/rss+xml"/>` +
    `${o.items}</channel></rss>`;
  return new Response(xml, { headers: { 'Content-Type': 'application/rss+xml; charset=utf-8', 'Cache-Control': 'public, max-age=600' } });
}

/** `tag` verilirse yalnızca o etiketin yazıları (adres biçimiyle: bilim-kurgu); etiket yoksa null döner. */
export function rssResponse(locale: Locale, tag?: string) {
  const id = siteIdentity(locale);
  const tagInfo = tag ? listTags(locale).find((x) => x.slug === tag) : undefined;
  if (tag && !tagInfo) return null;
  const rows = listPosts(locale, { limit: 30, tag });
  const items = rows
    .map(({ post, tr, cover }) => {
      const url = env.siteUrl + path(locale, 'posts', tr.slug);
      const lead = cover ? `<p><img src="${abs(imageUrl(cover, 1600))}" alt="${esc(cover.alt ?? '')}"></p>` : '';
      return (
        `<item><title>${esc(tr.title)}</title><link>${url}</link><guid isPermaLink="true">${url}</guid>` +
        `<pubDate>${post.publishedAt!.toUTCString()}</pubDate><dc:creator>${esc(id.name)}</dc:creator>` +
        tr.tags.map((g) => `<category>${esc(g)}</category>`).join('') +
        `<description>${esc(tr.excerpt || plainExcerpt(tr.body, 300))}</description>` +
        `<content:encoded>${cdata(lead + absolutize(renderMarkdown(tr.body, { plain: true, locale })))}</content:encoded></item>`
      );
    })
    .join('');
  return feed({
    title: tagInfo ? `${id.name} · #${tagInfo.label}` : id.name,
    link: env.siteUrl + (tag ? tagPath(locale, tag) : path(locale, 'home')),
    self: env.siteUrl + (tag ? tagFeedPath(locale, tag) : feedPath(locale, 'posts')),
    description: tagInfo ? t(locale).taggedIntro(tagInfo.label, rows.length) : id.description,
    locale,
    updated: rows.reduce((a, r) => (r.post.updatedAt > a ? r.post.updatedAt : a), rows[0]?.post.publishedAt ?? new Date(0)),
    items,
  });
}

/** Kayıt akışı: bütün kategorilerden son kayıtlar; puan ve not varsa onlarla. */
export function logRssResponse(locale: Locale) {
  const id = siteIdentity(locale);
  const d = t(locale);
  const rows = listMedia('all', { limit: 40 });
  const items = rows
    .filter((r) => r.item.slug)
    .map(({ item }) => {
      const category = categoryTitle(getCategory(item.categoryId) ?? { titleTr: d.personalArchive, titleEn: null }, locale);
      const url = env.siteUrl + mediaPath(locale, item);
      const title = (locale === 'en' && item.titleEn) || item.title;
      const stars = item.rating ? ` · ${(item.rating / 2).toLocaleString(locale === 'tr' ? 'tr-TR' : 'en-GB')} ${d.outOf}` : '';
      const note = (locale === 'tr' ? item.noteTr ?? item.noteEn : item.noteEn ?? item.noteTr) ?? '';
      const by = [item.creator, item.year].filter(Boolean).join(' · ');
      return (
        `<item><title>${esc(`${category}: ${title}${stars}`)}</title><link>${url}</link><guid isPermaLink="true">${url}</guid>` +
        `<pubDate>${item.consumedAt.toUTCString()}</pubDate><category>${esc(category)}</category>` +
        `<description>${esc([by, note].filter(Boolean).join(' — '))}</description></item>`
      );
    })
    .join('');
  return feed({
    title: `${id.name} · ${d.personalArchive}`,
    link: env.siteUrl + path(locale, 'home'),
    self: env.siteUrl + feedPath(locale, 'log'),
    description: menuCategories().map((c) => categoryIntro(c, locale)).filter(Boolean).join(' ') || id.description,
    locale,
    updated: rows[0]?.item.consumedAt ?? new Date(0),
    items,
  });
}
