// SEO sayfasının form seçenekleri: hem bölümler hem de kayıt işleyicisi kullanır.
import { pt } from '@/lib/pt';
import type { SeoConfig, TitleKind } from '../../../lib/server/seo-config';

export const TITLE_KINDS: { key: TitleKind; label: string; hint: string }[] = [
  { key: 'post', get label() { return pt('Posts'); }, get hint() { return pt('%title%: the post’s search title, or its title if there is none'); } },
  { key: 'tag', get label() { return pt('Tag pages'); }, get hint() { return pt('%title%: #tag'); } },
  { key: 'page', get label() { return pt('Other pages'); }, get hint() { return pt('About, Contact, Posts, Year in review…'); } },
];
export const NOINDEX: { key: keyof SeoConfig['noindex']; label: string; hint: string }[] = [
  { key: 'sparseTags', get label() { return pt('Tag pages with one post'); }, get hint() { return pt('A tag page with a single post is like a copy of the post. Recommended.'); } },
  { key: 'tags', get label() { return pt('All tag pages'); }, get hint() { return pt('No tag page is indexed.'); } },
  { key: 'paginated', get label() { return pt('Page 2 and later of paginated lists'); }, get hint() { return pt('The first page of each archive stays in the index.'); } },
  { key: 'years', get label() { return pt('Year in review pages'); }, get hint() { return pt('The summary page of each year.'); } },
];
export const SITEMAP: { key: keyof SeoConfig['sitemap']; label: string }[] = [
  { key: 'posts', get label() { return pt('Posts and the post list'); } },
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
