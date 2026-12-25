// Kod temalarının görünümlerine verilen veriler (biçimleri: lib/theme-views). Sitenin satırları burada temaların okuduğu sade
// nesnelere çevrilir: temalar veritabanı alanlarına bağlanmaz, taslak belirteci gibi gizli alanlar da onlara gitmez.
import { normalizePath, path, seriesIndexPath, tagPath, tagsIndexPath, t, withPage, type Locale } from '../i18n';
import { readingMinutes, slugify } from '../format';
import type { CategoryLink, PagerData, PostCard, Profile, TagLink, ThemeViews } from '../theme-views';
import { activeYears, getAvatar, listPosts, listTags, siteIdentity, type PostRow } from './content';
import { homeLinks } from './home';
import { plainExcerpt } from './markdown';
import { newsletterOn } from './newsletter';
import { getPostCategory, listPostCategories, postCategoryIntro, postCategoryPath, postCategoryTitle } from './post-categories';
import { listReviews, reviewStars } from './reviews';
import { viewsByPath } from './traffic';

export function postCard(locale: Locale, { post, tr, cover }: PostRow): PostCard {
  const category = getPostCategory(post.categoryId);
  return {
    id: post.id,
    href: path(locale, 'posts', tr.slug),
    title: tr.title,
    excerpt: tr.excerpt || plainExcerpt(tr.body, 190),
    date: post.publishedAt ?? post.createdAt,
    minutes: readingMinutes(tr.body),
    cover,
    tags: tr.tags.map((g) => ({ href: tagPath(locale, slugify(g)), label: g })),
    category: category ? { href: postCategoryPath(locale, category), label: postCategoryTitle(category, locale) } : null,
    series: tr.series?.trim() || null,
    featured: post.featured,
    rating: reviewStars(locale, post.id),
  };
}
export const postCards = (locale: Locale, rows: PostRow[]) => rows.map((r) => postCard(locale, r));

/** `base`: ilk sayfanın adresi. */
export function pagerData(locale: Locale, base: string, { page, pages, total }: { page: number; pages: number; total: number }): PagerData {
  const hrefs = Array.from({ length: pages }, (_, i) => withPage(locale, base, i + 1));
  return { page, pages, total, prev: hrefs[page - 2] ?? null, next: hrefs[page] ?? null, hrefs };
}

export function profileData(locale: Locale): Profile {
  const { name, tagline, job } = siteIdentity(locale);
  return { name, tagline: tagline || t(locale).siteTagline, job: job || null, avatar: getAvatar(), about: path(locale, 'about') };
}

export const tagLinks = (locale: Locale, tags: { slug: string; label: string; count: number }[]): TagLink[] => tags.map((x) => ({ href: tagPath(locale, x.slug), label: x.label, count: x.count }));
export const allTagsLink = (locale: Locale) => (listTags(locale).length ? { href: tagsIndexPath(locale), label: t(locale).tags } : null);
export const seriesLink = (locale: Locale, name: string) => `${seriesIndexPath(locale)}#${slugify(name)}`;
/** Bu dilde yazısı olan yazı kategorileri. */
export function categoryLinks(locale: Locale): CategoryLink[] {
  const rows = listPosts(locale);
  return listPostCategories().flatMap((c) => {
    const own = rows.filter((r) => r.post.categoryId === c.id);
    if (!own.length) return [];
    return [{ href: postCategoryPath(locale, c), label: postCategoryTitle(c, locale), count: own.length, intro: postCategoryIntro(c, locale), cover: own.find((r) => r.cover)?.cover ?? null }];
  });
}
/** Son 30 günde en çok görüntülenen yazılar; yalnızca sıraları verilir, sayıları değil. */
export function popularPosts(locale: Locale, limit = 6) {
  const views = viewsByPath(30);
  return listPosts(locale)
    .map((row) => ({ row, n: views.get(normalizePath(path(locale, 'posts', row.tr.slug))) ?? 0 }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n)
    .slice(0, limit)
    .map((x) => postCard(locale, x.row));
}

const HOME_POSTS = 24;
export function homeData(locale: Locale): ThemeViews['home'] {
  const d = t(locale);
  const rows = listPosts(locale, { stream: true });
  const lead = rows.find((r) => r.post.featured) ?? rows[0];
  const { socials, others } = homeLinks(locale);
  return {
    profile: profileData(locale),
    lead: lead ? postCard(locale, lead) : null,
    posts: postCards(locale, rows.filter((r) => r !== lead).slice(0, HOME_POSTS)),
    total: rows.length,
    more: { href: path(locale, 'posts'), label: d.allPosts },
    reviews: postCards(locale, listReviews(locale).slice(0, 6)),
    popular: popularPosts(locale),
    tags: tagLinks(locale, listTags(locale)),
    categories: categoryLinks(locale),
    years: activeYears(locale).map((y) => ({ href: path(locale, 'year', String(y)), label: String(y) })),
    socials,
    links: others,
    newsletter: newsletterOn(),
  };
}
