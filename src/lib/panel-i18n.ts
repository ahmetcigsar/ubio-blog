// Panelin kendi metinleri (şimdilik yalnızca kurulum sihirbazı). Sitenin iletilerinden (lib/i18n) ayrıdır: Diller
// sayfasında görünmez ve değiştirilmez. Kaynak dil İngilizcedir; diğer dosyalar aynı anahtarları taşır.
import ar from '../panel-locales/ar.json';
import en from '../panel-locales/en.json';
import es from '../panel-locales/es.json';
import ja from '../panel-locales/ja.json';
import ko from '../panel-locales/ko.json';
import th from '../panel-locales/th.json';
import tr from '../panel-locales/tr.json';
import zhHans from '../panel-locales/zh-Hans.json';
import { FALLBACK_LOCALE, type Locale } from './locale';

export type PanelMessages = typeof en;
const FILES: Record<Locale, PanelMessages> = { en, tr, ar, es, ja, ko, th, 'zh-Hans': zhHans };

/** Panel dilleri ve kendi dillerindeki adları, seçicideki sırasıyla. */
export const PANEL_LOCALES: { code: Locale; name: string; dir: 'ltr' | 'rtl' }[] = [
  { code: 'en', name: 'English', dir: 'ltr' },
  { code: 'tr', name: 'Türkçe', dir: 'ltr' },
  { code: 'ar', name: 'العربية', dir: 'rtl' },
  { code: 'es', name: 'Español', dir: 'ltr' },
  { code: 'zh-Hans', name: '简体中文', dir: 'ltr' },
  { code: 'ja', name: '日本語', dir: 'ltr' },
  { code: 'ko', name: '한국어', dir: 'ltr' },
  { code: 'th', name: 'ไทย', dir: 'ltr' },
];
export const isPanelLocale = (code: unknown): code is Locale => typeof code === 'string' && code in FILES;
export const panelDir = (code: Locale) => PANEL_LOCALES.find((l) => l.code === code)?.dir ?? 'ltr';

export const panelText = (locale: Locale): PanelMessages => FILES[locale] ?? FILES[FALLBACK_LOCALE]!;
/** İletideki {ad} yerlerini doldurur. */
export const fill = (message: string, values: Record<string, string | number>) => message.replace(/\{(\w+)\}/g, (m, k: string) => (k in values ? String(values[k]) : m));

/** Tarayıcının dil tercihlerinden (Accept-Language) çevirisi olan ilki; yoksa İngilizce. Çince yalnızca
 *  Basitleştirilmiş yazıyla vardır: Geleneksel Çince isteyen tarayıcıda sıradaki tercihe bakılır. */
export function preferredPanelLocale(header: string | null | undefined): Locale {
  const wanted = (header ?? '')
    .split(',')
    .map((part) => {
      const [tag = '', ...params] = part.trim().split(';');
      const q = params.map((p) => p.trim()).find((p) => p.startsWith('q='));
      return { tag: tag.trim().toLowerCase(), q: q ? Number(q.slice(2)) || 0 : 1 };
    })
    .filter((x) => x.tag && x.q > 0)
    .sort((a, b) => b.q - a.q);
  for (const { tag } of wanted) {
    const base = tag.split('-')[0]!;
    if (base === 'zh') {
      if (!/-(hant|tw|hk|mo)\b/.test(tag)) return 'zh-Hans';
    } else if (isPanelLocale(base)) return base;
  }
  return FALLBACK_LOCALE;
}
