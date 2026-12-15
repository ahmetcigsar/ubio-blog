// Sabit sayfaların (Yazılar, Etiketler, Listeler, Hakkımda…) ve kategori sayfalarının özel SEO alanları.
// Sabit sayfalarınki `settings` tablosunda `seoPages` anahtarında, kategorilerinki kendi satırlarındadır.
// Boş alanlar sayfanın kendi başlığını ve açıklamasını kullanır. Ana sayfa SEO → Başlıklar ve meta'dadır.
import { pt } from '../pt';
import type { Locale } from '../i18n';
import { cleanItemSeo, type ItemSeo } from '../item-seo';
import { getSettings, setSetting } from './content';
import { moduleOn } from './modules';

export const FIXED_PAGES = [
  { key: 'posts', get label() { return pt('Posts'); } },
  { key: 'tags', get label() { return pt('Tags'); } },
  { key: 'lists', get label() { return pt('Lists'); } },
  { key: 'about', get label() { return pt('About'); } },
  { key: 'contact', get label() { return pt('Contact'); } },
  { key: 'links', get label() { return pt('Links'); } },
  { key: 'now', get label() { return pt('In progress'); } },
  { key: 'stats', get label() { return pt('Statistics'); } },
  { key: 'privacy', get label() { return pt('Privacy'); } },
] as const;
export type FixedPage = (typeof FIXED_PAGES)[number]['key'];

/** Bütün sabit sayfaların kayıtlı SEO alanları (modül pasifken de; panel bunları gösterir). */
export function storedPageSeo(): Partial<Record<FixedPage, ItemSeo>> {
  try {
    const raw = JSON.parse(getSettings().seoPages ?? '{}') as Record<string, unknown>;
    return Object.fromEntries(FIXED_PAGES.map((p) => [p.key, cleanItemSeo(raw[p.key] ?? {})]));
  } catch {
    return {};
  }
}

export function savePageSeo(key: FixedPage, seo: ItemSeo) {
  const all = { ...storedPageSeo(), [key]: cleanItemSeo(seo) };
  setSetting('seoPages', JSON.stringify(all));
}

/** Sayfada uygulanacak değerler: modül pasifse hiçbiri. */
export interface ResolvedSeo { title?: string; description?: string; noindex: boolean }
export const resolveSeo = (seo: ItemSeo | null | undefined, locale: Locale): ResolvedSeo =>
  moduleOn('seo') && seo ? { title: seo.title?.[locale] || undefined, description: seo.description?.[locale] || undefined, noindex: Boolean(seo.noindex) } : { noindex: false };

export const pageSeo = (key: FixedPage, locale: Locale) => resolveSeo(storedPageSeo()[key], locale);

/** Sayfaya özel "arama motorlarında gösterme" seçili mi (modül pasifse hiçbiri sayılmaz). */
export const itemNoindex = (seo: ItemSeo | null | undefined) => moduleOn('seo') && Boolean(seo?.noindex);
