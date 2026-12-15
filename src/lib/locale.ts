// Dil kodları ve çeviri alanları için saf yardımcılar. Veritabanına dokunmaz: tarayıcıdaki panel bileşenleri de kullanır.
// Sitenin dil listesi ve arayüz iletileri sunucudadır (bkz. lib/i18n).

/** BCP 47 dil kodu: tr, en, de, pt-BR… */
export type Locale = string;

/** Bir dilde metin yoksa önce bu dile, sonra varsayılan dile düşülür. */
export const FALLBACK_LOCALE = 'en';
/** Yönetim panelinin dili. Sitenin dilinden bağımsızdır; panel şimdilik yalnızca Türkçedir. */
export const PANEL_LOCALE: Locale = 'tr';

// Sunucuda süreç genelinde tek değer: açılışta ve dil değişince ayardan okunur (bkz. i18n → loadSiteLocale).
let site: { current: Locale; former: Locale[] } = { current: FALLBACK_LOCALE, former: [] };
export function setSiteLocales(current: Locale, former: Locale[]) {
  site = { current, former };
}
/** Tarayıcıda panel düzeninin <html data-locales="en tr"> özniteliğinden okunur: varsayılan dil, ardından eskileri. */
const siteLocales = () => {
  const codes = typeof document !== 'undefined' ? document.documentElement.dataset.locales?.split(' ').filter(Boolean) : undefined;
  return codes?.length ? { current: codes[0]!, former: codes.slice(1) } : site;
};

/** Sitenin varsayılan dili: adreslerde ön ek taşımaz, içeriğin asıl metni tablonun kendi sütunlarındadır. Kurulumda ve
 *  Panel → Diller'den seçilir; değişince sütunlarla çeviri alanları yer değiştirir (bkz. db/site-locale). */
export const defaultLocale = (): Locale => siteLocales().current;
/** Bir zamanlar varsayılan olmuş diller (yeniden eskiye): yalnızca o dilde yazılmış metinler görünmeye devam eder ve
 *  o dilin ön eksiz eski adresleri yönlendirilir. */
export const formerLocales = (): Locale[] => siteLocales().former;

/** Dil kodunun biçimi: "de", "pt-BR", "zh-Hant". */
export const LOCALE_PATTERN = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;

/** Bir dilde aranacak diller, sırasıyla: kendisi, İngilizce, varsayılan dil, eski varsayılan diller. */
export const fallbacks = (locale: Locale): Locale[] => [...new Set([locale, FALLBACK_LOCALE, defaultLocale(), ...formerLocales()])];

/** Tarih ve sayı biçimleri için Intl etiketi. Türkçe ve İngilizce (İngiltere) sitenin önceki biçimini korur. Tayca varsayılan
 *  olarak Budist takvimi, Arapça bölgeye göre Doğu Arap rakamlarını kullanır: adreslerdeki yıllarla aynı olsun diye miladi
 *  takvim ve Latin rakamları seçilir. */
const INTL_TAGS: Record<string, string> = { tr: 'tr-TR', en: 'en-GB', th: 'th-TH-u-ca-gregory-nu-latn', ar: 'ar-u-ca-gregory-nu-latn' };
export const intlTag = (locale: Locale) => INTL_TAGS[locale] ?? locale;

/** Dilin bölgeli kodu: bölge isteyen dış hizmetler için (TMDB, og:locale). Listede yoksa dil kodunun kendisi. */
const REGIONS: Record<string, string> = { tr: 'tr-TR', en: 'en-US', ar: 'ar-SA', es: 'es-ES', ja: 'ja-JP', ko: 'ko-KR', th: 'th-TH', 'zh-Hans': 'zh-CN', 'zh-Hant': 'zh-TW' };
export const regionTag = (locale: Locale) => REGIONS[locale] ?? locale;

/** Bir dilin adı, başka bir dilde: displayName('en', 'tr') → "İngilizce". */
export function displayName(code: Locale, inLocale: Locale = code) {
  try {
    const name = new Intl.DisplayNames([intlTag(inLocale)], { type: 'language' }).of(code);
    if (name && name !== code) return name.charAt(0).toLocaleUpperCase(intlTag(inLocale)) + name.slice(1);
  } catch {}
  return code;
}

/** Çeviri alanı taşıyan satır: varsayılan dilin metni sütunda, diğerleri i18n içinde. */
type Translatable<F extends string> = Partial<Record<F, string | null | undefined>> & { i18n?: Partial<Record<Locale, Partial<Record<F, string>>>> | null };

/** Alanın bir dildeki kendi değeri (yedek dillere düşmeden). */
export function own<F extends string>(row: Translatable<F>, field: F, locale: Locale): string | null {
  const v = locale === defaultLocale() ? row[field] : row.i18n?.[locale]?.[field];
  return typeof v === 'string' && v.trim() ? v : null;
}

/** Alanın bir dildeki değeri ve hangi dilden geldiği; o dilde yoksa yedek dillere düşer (bkz. fallbacks). */
export function localizedIn<F extends string>(row: Translatable<F>, field: F, locale: Locale): { value: string; locale: Locale } | null {
  for (const l of fallbacks(locale)) {
    const value = own(row, field, l);
    if (value) return { value, locale: l };
  }
  return null;
}

/** Alanın bir dildeki değeri (yedek dillerle); hiçbir dilde yoksa boş metin. */
export const localized = <F extends string>(row: Translatable<F>, field: F, locale: Locale) => localizedIn(row, field, locale)?.value ?? '';
