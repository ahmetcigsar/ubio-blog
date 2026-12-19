// Sabit sayfaların (Yazılar, Etiketler, Listeler, Hakkımda…), serbest sayfaların ve kategori sayfalarının özel SEO
// alanları. Sabit ve serbest sayfalarınki `settings` tablosunda `seoPages` anahtarında (serbest sayfalar `sayfa:<adres>`
// adıyla), kategorilerinki kendi satırlarındadır.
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

/** Kayıtlı ham değer: sabit sayfalar kendi adlarıyla, serbest sayfalar `sayfa:<adres>` adıyla. */
function rawPageSeo(): Record<string, unknown> {
  try {
    const raw = JSON.parse(getSettings().seoPages ?? '{}') as unknown;
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}
const writePageSeo = (all: Record<string, unknown>) => setSetting('seoPages', JSON.stringify(all));

/** Bütün sabit sayfaların kayıtlı SEO alanları (modül pasifken de; panel bunları gösterir). */
export function storedPageSeo(): Partial<Record<FixedPage, ItemSeo>> {
  const raw = rawPageSeo();
  return Object.fromEntries(FIXED_PAGES.map((p) => [p.key, cleanItemSeo(raw[p.key] ?? {})]));
}

export function savePageSeo(key: FixedPage, seo: ItemSeo) {
  writePageSeo({ ...rawPageSeo(), [key]: cleanItemSeo(seo) });
}

// --- Serbest sayfalar (Panel → Sayfalar) ---

const CUSTOM = 'sayfa:';
/** Serbest sayfanın kayıtlı SEO alanları (modül pasifken de). */
export const customPageSeo = (slug: string): ItemSeo => cleanItemSeo(rawPageSeo()[CUSTOM + slug] ?? {});

export function saveCustomPageSeo(slug: string, seo: ItemSeo) {
  const all = rawPageSeo();
  const clean = cleanItemSeo(seo);
  // Boş kayıt tutulmaz: ayar satırı silinen ve hiç doldurulmayan sayfalarla büyümesin.
  if (Object.keys(clean).length) all[CUSTOM + slug] = clean;
  else delete all[CUSTOM + slug];
  writePageSeo(all);
}

/** Sayfanın adresi değişince alanları yeni adrese taşır; `to` verilmezse (sayfa silindi) siler. */
export function moveCustomPageSeo(from: string, to?: string) {
  const all = rawPageSeo();
  if (!(CUSTOM + from in all)) return;
  if (to) all[CUSTOM + to] = all[CUSTOM + from];
  delete all[CUSTOM + from];
  writePageSeo(all);
}

/** Sayfada uygulanacak değerler: modül pasifse hiçbiri. */
export interface ResolvedSeo { title?: string; description?: string; noindex: boolean }
export const resolveSeo = (seo: ItemSeo | null | undefined, locale: Locale): ResolvedSeo =>
  moduleOn('seo') && seo ? { title: seo.title?.[locale] || undefined, description: seo.description?.[locale] || undefined, noindex: Boolean(seo.noindex) } : { noindex: false };

export const pageSeo = (key: FixedPage, locale: Locale) => resolveSeo(storedPageSeo()[key], locale);

/** Sayfaya özel "arama motorlarında gösterme" seçili mi (modül pasifse hiçbiri sayılmaz). */
export const itemNoindex = (seo: ItemSeo | null | undefined) => moduleOn('seo') && Boolean(seo?.noindex);
