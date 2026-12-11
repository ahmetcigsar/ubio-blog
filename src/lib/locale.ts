// Dil kodları ve çeviri alanları için saf yardımcılar. Veritabanına dokunmaz: tarayıcıdaki panel bileşenleri de kullanır.
// Sitenin dil listesi ve arayüz iletileri sunucudadır (bkz. lib/i18n).

/** BCP 47 dil kodu: tr, en, de, pt-BR… */
export type Locale = string;

/** Varsayılan dil: adreslerde ön ek taşımaz, içeriğin asıl metni tablonun kendi sütunlarındadır. */
export const DEFAULT_LOCALE = 'tr';
/** Bir dilde metin yoksa önce bu dile, sonra varsayılan dile düşülür. */
export const FALLBACK_LOCALE = 'en';

/** Dil kodunun biçimi: "de", "pt-BR", "zh-Hant". */
export const LOCALE_PATTERN = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;

/** Bir dilde aranacak diller, sırasıyla: kendisi, İngilizce, Türkçe. */
export const fallbacks = (locale: Locale): Locale[] => [...new Set([locale, FALLBACK_LOCALE, DEFAULT_LOCALE])];

/** Tarih ve sayı biçimleri için Intl etiketi. Türkçe ve İngilizce (İngiltere) sitenin önceki biçimini korur. */
export const intlTag = (locale: Locale) => (locale === 'tr' ? 'tr-TR' : locale === 'en' ? 'en-GB' : locale);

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
  const v = locale === DEFAULT_LOCALE ? row[field] : row.i18n?.[locale]?.[field];
  return typeof v === 'string' && v.trim() ? v : null;
}

/** Alanın bir dildeki değeri ve hangi dilden geldiği; o dilde yoksa İngilizceye, sonra Türkçeye düşer. */
export function localizedIn<F extends string>(row: Translatable<F>, field: F, locale: Locale): { value: string; locale: Locale } | null {
  for (const l of fallbacks(locale)) {
    const value = own(row, field, l);
    if (value) return { value, locale: l };
  }
  return null;
}

/** Alanın bir dildeki değeri (yedek dillerle); hiçbir dilde yoksa boş metin. */
export const localized = <F extends string>(row: Translatable<F>, field: F, locale: Locale) => localizedIn(row, field, locale)?.value ?? '';
