// RSS akışları: yazılar (tam metin) ve kategori kayıtları.
import { readingOptions } from './site-settings';
import { feedPath, intlTag, localized, path, t, tagFeedPath, tagPath, type Locale } from '../i18n';
import { mediaTitle } from '../format';
import { contentDate, listPosts, listMedia, listTags, siteIdentity } from './content';
import { plainExcerpt, renderMarkdown } from './markdown';
import { imageUrl } from './images';
import { mediaPath } from './media';
import { categoryFeedPath, categoryIntro, categoryPath, categoryTitle, getCategory, menuCategories, type Category } from './categories';
import { getPostCategory, postCategoryBySlug, postCategoryFeedPath, postCategoryIntro, postCategoryPath, postCategoryTitle } from './post-categories';
import { env } from './env';
import { reviewShows } from './modules';

const esc = (s: string) => s.replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c]!);
const cdata = (s: string) => `<![CDATA[${s.replace(/]]>/g, ']]]]><![CDATA[>')}]]>`;
/** Akış okuyucuları göreli adresleri çözemez: site içi bağlantı ve görseller tam adrese çevrilir. */
const absolutize = (html: string) => html.replace(/\s(src|href)="\/(?!\/)/g, ` $1="${env.siteUrl}/`).replace(/(srcset)="([^"]*)"/g, (_m, k, v: string) => `${k}="${v.replace(/(^|,\s*)\//g, `$1${env.siteUrl}/`)}"`);
const abs = (u: string) => (u.startsWith('http') ? u : env.siteUrl + u);

// Akış adresleri artık lib/i18n'de (her dil için); eski içe aktarmalar kırılmasın.
export { feedPath };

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
/** Yazıların akışı; `tag` (etiketin adres biçimi) ya da `category` (yazı kategorisinin adresi) verilirse yalnızca onlarınki. */
export function rssResponse(locale: Locale, tag?: string, categorySlug?: string) {
  const id = siteIdentity(locale);
  const tagInfo = tag ? listTags(locale).find((x) => x.slug === tag) : undefined;
  if (tag && !tagInfo) return null;
  const category = categorySlug ? postCategoryBySlug(locale, categorySlug) : null;
  if (categorySlug && !category) return null;
  const categoryName = category ? postCategoryTitle(category, locale) : '';
  // Öğe sayısı ve tam metin/özet: Site → Yayın.
  const reading = readingOptions();
  const rows = listPosts(locale, { limit: reading.rssCount, tag, category: category?.id });
  const items = rows
    .map(({ post, tr, cover }) => {
      const url = env.siteUrl + path(locale, 'posts', tr.slug);
      const lead = cover ? `<p><img src="${abs(imageUrl(cover, 1600))}" alt="${esc(cover.alt ?? '')}"></p>` : '';
      return (
        `<item><title>${esc(tr.title)}</title><link>${url}</link><guid isPermaLink="true">${url}</guid>` +
        `<pubDate>${post.publishedAt!.toUTCString()}</pubDate><dc:creator>${esc(id.name)}</dc:creator>` +
        // Yazının kategorisi önce, etiketleri sonra.
        [...(getPostCategory(post.categoryId) ? [postCategoryTitle(getPostCategory(post.categoryId)!, locale)] : []), ...tr.tags].map((g) => `<category>${esc(g)}</category>`).join('') +
        `<description>${esc(tr.excerpt || plainExcerpt(tr.body, 300))}</description>` +
        (reading.rssFull ? `<content:encoded>${cdata(lead + absolutize(renderMarkdown(tr.body, { plain: true, locale })))}</content:encoded>` : '') +
        '</item>'
      );
    })
    .join('');
  return feed({
    title: tagInfo ? `${id.name} · #${tagInfo.label}` : category ? `${id.name} · ${categoryName}` : id.name,
    link: env.siteUrl + (tag ? tagPath(locale, tag) : category ? postCategoryPath(locale, category) : path(locale, 'home')),
    self: env.siteUrl + (tag ? tagFeedPath(locale, tag) : category ? postCategoryFeedPath(locale, category) : feedPath(locale, 'posts')),
    description: tagInfo
      ? t(locale).taggedIntro({ tag: tagInfo.label, n: rows.length })
      : category
        ? postCategoryIntro(category, locale) ?? t(locale).categoryIntro({ category: categoryName, n: rows.length })
        : id.description,
    locale,
    updated: rows.reduce((a, r) => (contentDate(r.post) > a ? contentDate(r.post) : a), rows[0]?.post.publishedAt ?? new Date(0)),
    items,
  });
}

/** Kayıt akışı: bütün kategorilerden (ya da yalnızca birinden: /kitaplar/rss.xml) son kayıtlar; puan ve not varsa onlarla. */
export function logRssResponse(locale: Locale, only?: Category) {
  const id = siteIdentity(locale);
  const d = t(locale);
  const rows = listMedia(only ? only.id : 'all', { limit: 40 });
  const shows = reviewShows();
  const items = rows
    .filter((r) => r.item.slug)
    .map(({ item }) => {
      const cat = getCategory(item.categoryId);
      const category = cat ? categoryTitle(cat, locale) : d.personalArchive;
      const url = env.siteUrl + mediaPath(locale, item);
      const title = mediaTitle(item, locale);
      const stars = item.rating && shows.ratings ? ` · ${(item.rating / 2).toLocaleString(intlTag(locale))} ${d.outOf}` : '';
      const note = localized(item, 'note', locale);
      const by = [item.creator, item.year].filter(Boolean).join(' · ');
      return (
        `<item><title>${esc(`${category}: ${title}${stars}`)}</title><link>${url}</link><guid isPermaLink="true">${url}</guid>` +
        `<pubDate>${item.consumedAt.toUTCString()}</pubDate><category>${esc(category)}</category>` +
        `<description>${esc([by, note].filter(Boolean).join(' — '))}</description></item>`
      );
    })
    .join('');
  return feed({
    title: `${id.name} · ${only ? categoryTitle(only, locale) : d.personalArchive}`,
    link: env.siteUrl + (only ? categoryPath(locale, only) : path(locale, 'home')),
    self: env.siteUrl + (only ? categoryFeedPath(locale, only) : feedPath(locale, 'log')),
    description: (only ? categoryIntro(only, locale) : menuCategories().map((c) => categoryIntro(c, locale)).filter(Boolean).join(' ')) || id.description,
    locale,
    updated: rows[0]?.item.consumedAt ?? new Date(0),
    items,
  });
}
