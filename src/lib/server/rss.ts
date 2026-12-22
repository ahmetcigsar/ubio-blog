// RSS akışları: yazılar (tam metin); etiket ve yazı kategorisi başına da. İncelemelerin (Reviews modülü) kendi akışları vardır.
import { readingOptions } from './site-settings';
import { feedPath, path, t, tagFeedPath, tagPath, type Locale } from '../i18n';
import { contentDate, listPosts, listTags, siteIdentity } from './content';
import { plainExcerpt, renderMarkdown } from './markdown';
import { imageUrl } from './images';
import { getPostCategory, postCategoryBySlug, postCategoryFeedPath, postCategoryIntro, postCategoryPath, postCategoryTitle } from './post-categories';
import { env } from './env';
import { letterForWeb, listArchive } from './newsletter';
import { listReviews, reviewCategoryBySlugs, reviewCategoryFeedPath, reviewCategoryIntro, reviewCategoryPath, reviewCategoryTitle, reviewsFeedPath, reviewsOn, reviewView } from './reviews';
import type { PostRow } from './content';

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

/** Akıştaki bir yazı. İnceleme ise kategorilerine inceleme kategorisi, açıklamasının başına puanı ve kısa hükmü eklenir. */
function itemXml(locale: Locale, row: PostRow, author: string, full: boolean) {
  const { post, tr, cover } = row;
  const url = env.siteUrl + path(locale, 'posts', tr.slug);
  const lead = cover ? `<p><img src="${abs(imageUrl(cover, 1600))}" alt="${esc(cover.alt ?? '')}"></p>` : '';
  const review = reviewView(locale, row);
  const rated = review?.ratingText ? `${review.ratingText}${review.suffix}` : '';
  const summary = [rated, review?.verdict || tr.excerpt || plainExcerpt(tr.body, 300)].filter(Boolean).join(' · ');
  return (
    `<item><title>${esc(tr.title)}</title><link>${url}</link><guid isPermaLink="true">${url}</guid>` +
    `<pubDate>${post.publishedAt!.toUTCString()}</pubDate><dc:creator>${esc(author)}</dc:creator>` +
    // Yazının kategorisi önce, inceleme kategorileri ve etiketleri sonra.
    [...(getPostCategory(post.categoryId) ? [postCategoryTitle(getPostCategory(post.categoryId)!, locale)] : []), ...(review?.categories.map((c) => c.name) ?? []), ...tr.tags].map((g) => `<category>${esc(g)}</category>`).join('') +
    `<description>${esc(summary)}</description>` +
    (full ? `<content:encoded>${cdata(lead + absolutize(renderMarkdown(tr.body, { plain: true, locale })))}</content:encoded>` : '') +
    '</item>'
  );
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
  const rows = listPosts(locale, { limit: reading.rssCount, tag, category: category?.id, stream: !tag && !category });
  const items = rows.map((row) => itemXml(locale, row, id.name, reading.rssFull)).join('');
  return feed({
    title: tagInfo ? `${id.name} · #${tagInfo.label}` : category ? `${id.name} · ${categoryName}` : id.name,
    link: env.siteUrl + (tag ? tagPath(locale, tag) : category ? postCategoryPath(locale, category) : path(locale, 'home')),
    self: env.siteUrl + (tag ? tagFeedPath(locale, tag) : category ? postCategoryFeedPath(locale, category) : feedPath(locale)),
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

/** İncelemelerin akışı; `categorySlug` (üst kategorinin adresi) verilirse o kategorinin ve alt kategorilerinin incelemeleri.
 *  Modül kapalıysa ya da kategori yoksa null. */
export function reviewsRssResponse(locale: Locale, categorySlug?: string) {
  if (!reviewsOn()) return null;
  const category = categorySlug ? reviewCategoryBySlugs(locale, [categorySlug]) : null;
  if (categorySlug && !category) return null;
  const id = siteIdentity(locale);
  const d = t(locale);
  const reading = readingOptions();
  const rows = listReviews(locale, { category: category?.id, limit: reading.rssCount });
  const name = category ? reviewCategoryTitle(category, locale) : d.nav.reviews;
  return feed({
    title: `${id.name} · ${name}`,
    link: env.siteUrl + (category ? reviewCategoryPath(locale, category) : path(locale, 'reviews')),
    self: env.siteUrl + (category ? reviewCategoryFeedPath(locale, category) : reviewsFeedPath(locale)),
    description: category ? reviewCategoryIntro(category, locale) ?? d.review.categoryIntro({ category: name, n: rows.length }) : d.sectionIntro.reviews,
    locale,
    updated: rows.reduce((a, r) => (contentDate(r.post) > a ? contentDate(r.post) : a), rows[0]?.post.publishedAt ?? new Date(0)),
    items: rows.map((row) => itemXml(locale, row, id.name, reading.rssFull)).join(''),
  });
}

export const newsletterFeedPath = (locale: Locale) => `${path(locale, 'newsletter')}/rss.xml`;
/** Bülten arşivinin akışı (E-bülten modülünde arşiv açıksa); bu dilde bülten yoksa ya da arşiv kapalıysa null. */
export function newsletterRssResponse(locale: Locale) {
  const reading = readingOptions();
  const rows = listArchive(locale).slice(0, reading.rssCount);
  if (!rows.length) return null;
  const id = siteIdentity(locale);
  const d = t(locale);
  const link = env.siteUrl + path(locale, 'newsletter');
  const items = rows.map((r) => {
    const url = `${link}/${r.id}`;
    const body = letterForWeb(r.body);
    return (
      `<item><title>${esc(r.subject)}</title><link>${url}</link><guid isPermaLink="true">${url}</guid><pubDate>${r.sentAt.toUTCString()}</pubDate><dc:creator>${esc(id.name)}</dc:creator>` +
      `<description>${esc(plainExcerpt(body, 300))}</description>${reading.rssFull ? `<content:encoded>${cdata(absolutize(renderMarkdown(body, { plain: true, locale })))}</content:encoded>` : ''}</item>`
    );
  });
  return feed({ title: `${id.name} · ${d.nav.newsletter}`, link, self: env.siteUrl + newsletterFeedPath(locale), description: d.sectionIntro.newsletter, locale, updated: rows[0]!.sentAt, items: items.join('') });
}
