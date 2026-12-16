// SEO sayfasının form seçenekleri: hem bölümler hem de kayıt işleyicisi kullanır.
import { pt } from '@/lib/pt';
import type { SeoConfig, TitleKind } from '../../../lib/server/seo-config';

export const TITLE_KINDS: { key: TitleKind; label: string; hint: string }[] = [
  { key: 'post', get label() { return pt('Posts'); }, get hint() { return pt('%title%: the post’s search title, or its title if there is none'); } },
  { key: 'record', get label() { return pt('Entries'); }, get hint() { return pt('Film, book and album pages: %category%, %creator% and %year% can be used'); } },
  { key: 'category', get label() { return pt('Collection pages'); }, get hint() { return pt('Watched, Read…'); } },
  { key: 'tag', get label() { return pt('Tag pages'); }, get hint() { return pt('%title%: #tag'); } },
  { key: 'list', get label() { return pt('Lists'); }, get hint() { return pt('Lists ordered by hand'); } },
  { key: 'page', get label() { return pt('Other pages'); }, get hint() { return pt('About, Contact, Posts, Year in review…'); } },
];
export const NOINDEX: { key: keyof SeoConfig['noindex']; label: string; hint: string }[] = [
  { key: 'thinRecords', get label() { return pt('Entries without a note'); }, get hint() { return pt('Pages with only a cover, a name and a rating count as “thin content”. Recommended.'); } },
  { key: 'sparseTags', get label() { return pt('Tag pages with one post'); }, get hint() { return pt('A tag page with a single post is like a copy of the post. Recommended.'); } },
  { key: 'tags', get label() { return pt('All tag pages'); }, get hint() { return pt('No tag page is indexed.'); } },
  { key: 'paginated', get label() { return pt('Page 2 and later of paginated lists'); }, get hint() { return pt('The first page of each archive stays in the index.'); } },
  { key: 'categories', get label() { return pt('Collection pages'); }, get hint() { return pt('The entries themselves are still indexed according to the rules.'); } },
  { key: 'lists', get label() { return pt('Lists'); }, get hint() { return pt('The Lists page and every list.'); } },
  { key: 'years', get label() { return pt('Year in review pages'); }, get hint() { return pt('The summary page of each year.'); } },
];
export const SITEMAP: { key: keyof SeoConfig['sitemap']; label: string }[] = [
  { key: 'posts', get label() { return pt('Posts and the post list'); } },
  { key: 'categories', get label() { return pt('Collection pages'); } },
  { key: 'records', get label() { return pt('Entries (those that are indexed)'); } },
  { key: 'lists', get label() { return pt('Lists'); } },
  { key: 'tags', get label() { return pt('Tag pages'); } },
  { key: 'years', get label() { return pt('Years in review'); } },
  { key: 'pages', get label() { return pt('Fixed pages (About, Contact, Links, Privacy…)'); } },
];
export const VERIFY = [
  { key: 'google', label: 'Google Search Console', hint: 'google-site-verification' },
  { key: 'bing', label: 'Bing Webmaster Tools', hint: 'msvalidate.01' },
  { key: 'yandex', label: 'Yandex Webmaster', hint: 'yandex-verification' },
  { key: 'pinterest', label: 'Pinterest', hint: 'p:domain_verify' },
  { key: 'baidu', label: 'Baidu', hint: 'baidu-site-verification' },
] as const;
