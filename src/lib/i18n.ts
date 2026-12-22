// Çok dil desteği (sunucu): sitenin dilleri, arayüz iletileri ve dile göre adresler.
//
// - Diller `languages` tablosundadır; panelden eklenir, açılıp kapatılır (bkz. /admin/languages).
// - Arayüz iletileri ICU MessageFormat biçimindedir: siteyle gelen sekiz dil src/locales/<kod>.json dosyalarında,
//   panelden eklenen dillerin çevirileri (ve dosyadaki iletilerin panelde değiştirilenleri) veritabanında.
//   Bir dilde çevrilmemiş ileti sırayla İngilizceye ve varsayılan dile düşer.
// - Varsayılan dil ayardır (siteLocale); ön eksiz adresler onundur.
// - Adres sözcükleri de birer iletidir (routes.*): /yazilar · /en/posts · /de/beitraege
import { panelLocale } from './pt';
import { IntlMessageFormat } from 'intl-messageformat';
import { asc } from 'drizzle-orm';
import { db, schema, sqlite } from '../db';
import { readSiteLocales } from '../db/site-locale';
import trMessages from '../locales/tr.json';
import enMessages from '../locales/en.json';
import arMessages from '../locales/ar.json';
import esMessages from '../locales/es.json';
import jaMessages from '../locales/ja.json';
import koMessages from '../locales/ko.json';
import thMessages from '../locales/th.json';
import zhHansMessages from '../locales/zh-Hans.json';
import { defaultLocale, fallbacks, formerLocales, intlTag, setSiteLocales, type Locale } from './locale';
import { adminBase } from './admin-path';
import { CATEGORY_DIR, FILE_WORDS, isSystemSegment, SYSTEM_SEGMENTS } from './site-paths';

export { defaultLocale, FALLBACK_LOCALE, LOCALE_PATTERN, displayName, fallbacks, formerLocales, intlTag, localized, localizedIn, own, type Locale } from './locale';

// --- Diller ---

export type Language = typeof schema.languages.$inferSelect;
/** Arayüz iletileri dosyadan gelen diller: silinemez, kapatılabilir (varsayılan dil dışında). */
export const BUILTIN_LOCALES: Locale[] = ['en', 'tr', 'ar', 'es', 'ja', 'ko', 'th', 'zh-Hans'];

// Diller her istekte gerekir ve nadiren değişir: bellekte tutulur, panelde kaydedilince tazelenir.
let languageCache: Language[] | null = null;
const dictCache = new Map<Locale, Dict>();

/** Bütün diller (kapalılar dahil), sırasıyla. */
export const allLanguages = (): Language[] =>
  (languageCache ??= db.select().from(schema.languages).orderBy(asc(schema.languages.position), asc(schema.languages.code)).all());
/** Sitede açık diller; varsayılan dil her zaman açıktır ve ilk sıradadır. */
export const languages = (): Language[] => {
  const all = allLanguages();
  const def = all.find((l) => l.code === defaultLocale());
  return [...(def ? [def] : []), ...all.filter((l) => l.enabled && l.code !== defaultLocale())];
};
export const locales = (): Locale[] => languages().map((l) => l.code);
export const language = (code: Locale) => allLanguages().find((l) => l.code === code) ?? null;
/** Sitede açık bir dil mi. */
export const isLocale = (code: string | null | undefined): code is Locale => Boolean(code) && languages().some((l) => l.code === code);
/** Dil adı, kendi dilinde (dil seçicide gösterilir). */
export const nativeName = (code: Locale) => language(code)?.name ?? code;
export const dirOf = (code: Locale) => language(code)?.dir ?? 'ltr';

/** Varsayılan dili ayardan okur. */
function loadSiteLocale() {
  const { current, former } = readSiteLocales(sqlite);
  setSiteLocales(current, former);
}
loadSiteLocale();

/** Dil kayıtları ya da varsayılan dil değişince (panel) önbellekler boşaltılır. */
export function refreshLanguages() {
  languageCache = null;
  dictCache.clear();
  loadSiteLocale();
}

// --- Arayüz iletileri ---

type Nested = { [k: string]: string | Nested };
const FILES: Record<Locale, Nested> = {
  tr: trMessages, en: enMessages, ar: arMessages, es: esMessages, ja: jaMessages, ko: koMessages, th: thMessages, 'zh-Hans': zhHansMessages,
};

function flatten(o: Nested, prefix = '', out: Record<string, string> = {}) {
  for (const [k, v] of Object.entries(o)) {
    if (typeof v === 'string') out[prefix + k] = v;
    else flatten(v, `${prefix}${k}.`, out);
  }
  return out;
}
const FLAT: Record<Locale, Record<string, string>> = Object.fromEntries(Object.entries(FILES).map(([l, m]) => [l, flatten(m)]));
/** Bütün ileti anahtarları (Türkçe dosyanın sırasıyla; dosyaların anahtarları aynıdır). */
export const MESSAGE_KEYS = Object.keys(FLAT.tr!);

/** Değişken alan iletiler ve değişkenleri. Buradaki anahtarlar sözlükte birer işlevdir: d.searchCount({ n: 3 }) */
export type Params = {
  yearIntro: { year: string };
  taggedIntro: { tag: string; n: number };
  categoryIntro: { category: string; n: number };
  searchNone: { q: string };
  searchCount: { n: number };
  shareOn: { network: string };
  replyingTo: { name: string };
  moreFrom: { name: string };
  timesCount: { n: number };
  listCount: { n: number };
  alsoIn: { language: string };
  onlyIn: { language: string };
  noteOnlyIn: { language: string };
  'mail.confirmSubject': { site: string };
  'mail.confirmText': { site: string; url: string };
  'mail.commentLiveSubject': { title: string };
  'mail.commentLiveText': { name: string; title: string; url: string };
  'mail.commentReplySubject': { site: string; title: string };
  'mail.commentReplyText': { name: string; site: string; title: string; reply: string; url: string };
  'mail.messageReplySubject': { site: string };
  'mail.messageReplyQuote': { name: string };
  'mail.announceLead': { name: string };
  'mail.announceWhy': { site: string };
  'mail.digestSubject': { name: string };
  'mail.digestLead': { name: string };
  'mail.digestMonthSubject': { name: string };
  'mail.digestMonthLead': { name: string };
  'mail.changeSubject': { site: string };
  'mail.changeText': { site: string; url: string };
  'prefs.intro': { email: string };
  'prefs.addressAsk': { email: string };
  'embed.notice': { service: string };
  'postSeries.part': { n: number; total: number };
  'review.categoryIntro': { category: string; n: number };
  'review.unit': { n: number };
  'review.readerSummary': { avg: string; of: string; n: number };
  'review.giveRating': { v: string };
  'review.atLeast': { v: string };
  'review.summary': { n: number; avg: string; of: string };
  'review.earlier': { rating: string; date: string };
  'review.collectionIntro': { n: number };
  entriesUnit: { n: number };
  postsUnitN: { n: number };
  tagsUnit: { n: number };
  followersUnit: { n: number };
  subscribersUnit: { n: number };
  ratedUnit: { n: number };
  filesUnit: { n: number };
  'download.count': { n: number };
  'download.moreVersions': { n: number };
  'download.choose': { name: string };
};
const PARAM_KEYS: Record<keyof Params, true> = {
  yearIntro: true, taggedIntro: true, categoryIntro: true, searchNone: true, searchCount: true, shareOn: true, replyingTo: true, moreFrom: true,
  timesCount: true, listCount: true, alsoIn: true, onlyIn: true, noteOnlyIn: true, 'mail.confirmSubject': true, 'mail.confirmText': true,
  'mail.commentLiveSubject': true, 'mail.commentLiveText': true, 'mail.commentReplySubject': true, 'mail.commentReplyText': true, 'mail.messageReplySubject': true, 'mail.messageReplyQuote': true, 'mail.announceLead': true, 'mail.announceWhy': true,
  'mail.digestSubject': true, 'mail.digestLead': true, 'mail.digestMonthSubject': true, 'mail.digestMonthLead': true, 'mail.changeSubject': true, 'mail.changeText': true,
  'prefs.intro': true, 'prefs.addressAsk': true,
  'embed.notice': true, 'postSeries.part': true, 'review.categoryIntro': true, 'review.unit': true,
  'review.readerSummary': true, 'review.giveRating': true, 'review.atLeast': true, 'review.summary': true, 'review.earlier': true, 'review.collectionIntro': true,
  entriesUnit: true, postsUnitN: true, tagsUnit: true, followersUnit: true, subscribersUnit: true, ratedUnit: true, filesUnit: true,
  'download.count': true, 'download.moreVersions': true, 'download.choose': true,
};
export const isParamKey = (key: string): key is keyof Params => key in PARAM_KEYS;

type Build<T, P extends string = ''> = {
  readonly [K in keyof T & string]: T[K] extends string ? (`${P}${K}` extends infer Q extends keyof Params ? (v: Params[Q]) => string : string) : Build<T[K], `${P}${K}.`>;
};
/** Bir dilin arayüz sözlüğü: d.nav.posts, d.searchCount({ n }) */
export type Dict = Build<typeof trMessages>;

/** ICU söz dizimi denetimi; geçersizse hata iletisi döner. */
export function messageError(message: string, locale: Locale): string | null {
  try {
    new IntlMessageFormat(message, intlTag(locale));
    return null;
  } catch (err) {
    return (err as Error).message;
  }
}

/** Bir iletinin bir dildeki metni: panelde girilen çeviri, dosyadaki çeviri, sonra yedek diller. */
export function rawMessage(locale: Locale, key: string): { message: string; locale: Locale } | null {
  for (const l of fallbacks(locale)) {
    const fromDb = language(l)?.messages?.[key];
    if (fromDb?.trim() && !messageError(fromDb, l)) return { message: fromDb, locale: l };
    const fromFile = FLAT[l]?.[key];
    if (fromFile) return { message: fromFile, locale: l };
  }
  return null;
}

function compile(locale: Locale, key: string) {
  const raw = rawMessage(locale, key);
  if (!raw) return () => key;
  const fmt = new IntlMessageFormat(raw.message, intlTag(raw.locale));
  return (values?: Record<string, string | number>) => {
    try {
      return String(fmt.format(values));
    } catch {
      // Çeviride değişken adı yanlış yazılmışsa ileti ham hâliyle gösterilir; sayfa kırılmaz.
      return raw.message;
    }
  };
}

function build(locale: Locale): Dict {
  const out: Record<string, unknown> = {};
  for (const key of MESSAGE_KEYS) {
    const fn = compile(locale, key);
    const parts = key.split('.');
    let node = out;
    for (const p of parts.slice(0, -1)) node = (node[p] ??= {}) as Record<string, unknown>;
    node[parts.at(-1)!] = isParamKey(key) ? fn : fn();
  }
  return out as Dict;
}

/** Bir dilin arayüz sözlüğü. */
export function t(locale: Locale): Dict {
  let d = dictCache.get(locale);
  if (!d) dictCache.set(locale, (d = build(locale)));
  return d;
}

/** Panelin çeviri ekranı için: her anahtarın panelin dilindeki ve İngilizce metni ile bu dilde kayıtlı çevirisi. */
export function messageCatalog(locale: Locale) {
  const saved = language(locale)?.messages ?? {};
  return MESSAGE_KEYS.map((key) => ({
    key,
    /** Panelin dilindeki metin; panel İngilizceyse ya da o dilde dosya yoksa boş. */
    own: panelLocale() === 'en' ? '' : (FLAT[panelLocale()]?.[key] ?? ''),
    en: FLAT.en![key] ?? '',
    /** Dosyadaki çeviri (siteyle gelen diller). */
    file: FLAT[locale]?.[key] ?? null,
    value: saved[key] ?? null,
  }));
}

// --- Adresler ---

export const ROUTE_KEYS = ['posts', 'about', 'contact', 'links', 'year', 'privacy', 'search', 'downloads', 'subscribe', 'newsletter', 'reviews'] as const;
export type RouteKey = 'home' | (typeof ROUTE_KEYS)[number];
/** Adres sözcükleri: sayfalar ve alt adresler (etiket, etiketler, seriler, kategori). */
type Word = (typeof ROUTE_KEYS)[number] | 'tag' | 'tags' | 'seriesIndex' | 'category';

/** Dilin adres ön eki: varsayılan dil için boş, diğerleri için /en, /de… */
export const prefix = (locale: Locale) => (locale === defaultLocale() ? '' : `/${locale}`);
const word = (locale: Locale, w: Word) => t(locale).routes[w];
/** Adres parçası olarak: Latin dışı harfler yüzde kodlamasıyla yazılır, tarayıcının kodlamadığı işaretler (@ : + =) olduğu gibi
 *  kalır. İstekle gelen adres de böyledir; ikisi karşılaştırılabilsin. */
export const encodeSegment = (s: string) => encodeURIComponent(s).replace(/%(?:40|3A|24|26|2B|2C|3B|3D)/g, decodeURIComponent);
/** Adresin path() ile aynı biçime getirilmiş hâli: çözülmüş (Astro.originPathname) ya da farklı kodlanmış gelebilir. */
export const normalizePath = (p: string) => p.split('/').map((s) => encodeSegment(decodeSegment(s))).join('/').replace(/(.)\/$/, '$1');
const segment = (locale: Locale, w: Word) => encodeSegment(word(locale, w));

/** Bir sayfanın adresi: path('en', 'posts', 'bir-yazi') → /en/posts/bir-yazi */
export function path(locale: Locale, key: RouteKey, slug?: string) {
  if (key === 'home') return prefix(locale) || '/';
  const base = `${prefix(locale)}/${segment(locale, key)}`;
  return slug ? `${base}/${encodeSegment(slug)}` : base;
}

/** Etiket sayfası: /yazilar/etiket/sinema · /en/posts/tag/cinema */
export const tagPath = (locale: Locale, slug: string) => `${path(locale, 'posts')}/${segment(locale, 'tag')}/${encodeSegment(slug)}`;
/** Bütün etiketlerin listelendiği sayfa. */
export const tagsIndexPath = (locale: Locale) => `${path(locale, 'posts')}/${segment(locale, 'tags')}`;
/** Yazı kategorisinin sayfası: /yazilar/kategori/teknoloji · /en/posts/category/technology */
export const postCategoryBase = (locale: Locale) => `${path(locale, 'posts')}/${segment(locale, 'category')}`;
/** Yazı serilerinin dizini: /yazilar/seriler · /en/posts/series */
export const seriesIndexPath = (locale: Locale) => `${path(locale, 'posts')}/${segment(locale, 'seriesIndex')}`;
/** Bir etiketin RSS akışı. */
export const tagFeedPath = (locale: Locale, slug: string) => `${tagPath(locale, slug)}/rss.xml`;
/** Yazıların RSS akışı: /rss.xml · /en/rss.xml */
export const feedPath = (locale: Locale) => `${prefix(locale)}/rss.xml`;

/** Sayfalama sorgusu: ?sayfa=2 · ?page=2 (ilk sayfada sorgu yoktur). */
export const pageParam = (locale: Locale) => t(locale).routes.page;
export function withPage(locale: Locale, base: string, page: number) {
  if (page <= 1) return base;
  return `${base}${base.includes('?') ? '&' : '?'}${pageParam(locale)}=${page}`;
}

/** Sitenin kendi adresleri (dil ön eki olmadan): kategori ya da sayfa adresi bunlardan biri olamaz. Dilden bağımsız adresler
 *  ve dil kodları her dilde ayrılmıştır: o dil bir gün varsayılan olursa adresleri ön eksiz kalır. */
export const reservedSegments = (locale: Locale) =>
  new Set([...ROUTE_KEYS.map((k) => word(locale, k)), 'rss', ...SYSTEM_SEGMENTS, adminBase().slice(1), ...allLanguages().map((l) => l.code)]);

/** Adres parçasının çözülmüş hâli: Latin dışı sözcükler adreste yüzde kodlamasıyla gelir. Kodlaması bozuksa (`50%`) olduğu
 *  gibi kalır. */
export const decodeSegment = (seg: string) => {
  try {
    return decodeURIComponent(seg);
  } catch {
    return seg;
  }
};

/** Dilin sözcükleriyle yazılmış adres parçalarının (ön ek olmadan) iç adresi; bulunamayacağı kesinse null. */
function internalPath(locale: Locale, segs: string[]): string | null {
  const [head, ...rest] = segs;
  if (!head) return '/';
  const first = decodeSegment(head);
  // Akışlar; bunların dışında kökteki bir dosya adı (/en/robots.txt) dilin adresi değildir.
  if (!rest.length && first === 'rss.xml') return '/rss.xml';
  if (!rest.length && first.includes('.')) return null;
  const key = ROUTE_KEYS.find((k) => word(locale, k) === first);
  // Geri kalanı serbest sayfa adresidir; sayfası adresi dile göre çözer.
  if (!key) return `${CATEGORY_DIR}/${segs.join('/')}`;
  let tail = rest;
  if (key === 'posts' && rest[0]) {
    const sub = decodeSegment(rest[0]);
    if (rest.length === 1 && sub === word(locale, 'tags')) tail = [FILE_WORDS.tags];
    else if (rest.length === 1 && sub === word(locale, 'seriesIndex')) tail = [FILE_WORDS.seriesIndex];
    else if (rest.length > 1 && sub === word(locale, 'tag')) tail = [FILE_WORDS.tag, ...rest.slice(1)];
    else if (rest.length > 1 && sub === word(locale, 'category')) tail = [FILE_WORDS.category, ...rest.slice(1)];
  }
  return `/${[FILE_WORDS[key], ...tail].join('/')}`;
}

/** Ziyaretçinin istediği adresi çözer: dil ve sayfa dosyasının yolu (iç adres).
 *  /yazilar/etiket/x → { locale: 'tr', internal: '/posts/tag/x' } · /en/about → { locale: 'en', internal: '/about' }
 *  Dilden bağımsız adreslerde (panel, API, görseller, kökteki dosyalar) `internal` yoktur: istek olduğu gibi işlenir.
 *  Dilde karşılığı olmadığı kesin olan adres `internal: null` döner: bulunamadı. */
export function resolveLocalePath(pathname: string): { locale: Locale; internal?: string | null } {
  const segs = pathname.split('/').filter(Boolean);
  const def = defaultLocale();
  const first = segs[0];
  if (first && first !== def && isLocale(first)) return { locale: first, internal: internalPath(first, segs.slice(1)) };
  if (first && isSystemSegment(first)) return { locale: def };
  const internal = internalPath(def, segs);
  // Kökteki dosyalar (robots.txt, llms.txt…) dosyanın kendisidir.
  return internal === null ? { locale: def } : { locale: def, internal };
}

/** Varsayılan dil değiştikten sonra gelen eski adresin bugünkü karşılığı; yoksa null.
 *  /en/posts/x → /posts/x (artık varsayılan olan dilin ön eki) · /yazilar/x → /tr/yazilar/x (eski varsayılan dilin ön eksiz
 *  adresi). `isCategory`: parça o dilde bir kategorinin adresi mi. */
export function movedLocalePath(pathname: string, isPage: (locale: Locale, slug: string) => boolean): string | null {
  const segs = pathname.split('/').filter(Boolean);
  const head = segs[0] && decodeSegment(segs[0]);
  if (!head) return null;
  if (head === defaultLocale()) return `/${segs.slice(1).join('/')}`;
  if (isLocale(head) || isSystemSegment(head)) return null;
  for (const l of formerLocales()) {
    if (!isLocale(l)) continue;
    const known = ROUTE_KEYS.some((k) => word(l, k) === head) || isPage(l, head);
    if (known) return `${prefix(l)}/${segs.join('/')}`;
  }
  return null;
}

// --- İçerik ---

/** Dile göre site ayarı: tagline (varsayılan dil), tagline.tr, tagline.de…; boşsa yedek dillere düşer. Anahtarlar
 *  db/site-locale → LOCAL_SETTINGS listesinde de olmalıdır: varsayılan dil değişince yer değiştirirler. */
export function localSetting(settings: Record<string, string | undefined>, key: string, locale: Locale) {
  for (const l of fallbacks(locale)) {
    const v = settings[l === defaultLocale() ? key : `${key}.${l}`];
    if (v?.trim()) return v;
  }
  return '';
}
export const settingKey = (key: string, locale: Locale) => (locale === defaultLocale() ? key : `${key}.${locale}`);

/** Panelden gelen çeviri alanlarını temizler: yalnızca kayıtlı diller (varsayılan dil hariç) ve dolu alanlar kalır.
 *  `fields`: alan adı → en çok karakter. `previous`: kaydın önceki çevirileri; kapalı diller panel editörlerinde
 *  gösterilmediğinden o dillerin formda gelmeyen çevirileri buradan korunur (dil yeniden açılınca geri gelir). */
export function cleanI18n<F extends string>(
  input: unknown,
  fields: Record<F, number>,
  previous?: Record<Locale, Partial<Record<NoInfer<F>, string>>> | null,
): Record<Locale, Partial<Record<F, string>>> {
  const out: Record<Locale, Partial<Record<F, string>>> = {};
  const open = new Set(locales());
  for (const [code, entry] of Object.entries(previous ?? {})) if (!open.has(code) && language(code) && entry && Object.keys(entry).length) out[code] = { ...entry };
  if (!input || typeof input !== 'object') return out;
  const known = new Set(allLanguages().map((l) => l.code));
  for (const [code, raw] of Object.entries(input as Record<string, unknown>)) {
    if (code === defaultLocale() || !known.has(code) || !raw || typeof raw !== 'object') continue;
    const entry: Partial<Record<F, string>> = {};
    for (const [field, max] of Object.entries(fields) as [F, number][]) {
      const v = (raw as Record<string, unknown>)[field];
      if (typeof v === 'string' && v.trim()) entry[field] = v.trim().slice(0, max);
    }
    // Kapalı dilin çevirisi formda gelmediyse (editörde gösterilmez) önceki değer korunur.
    if (Object.keys(entry).length) out[code] = entry;
    else if (open.has(code)) delete out[code];
  }
  return out;
}

/** Panel editörlerine giden dil listesi: sitede açık diller, varsayılan dil ilk. Kapalı dillerin alanları editörlerde
 *  gösterilmez; o dillerdeki çeviriler kayıtta korunur (bkz. cleanI18n). */
export const adminLanguages = () => languages().map(({ code, name, enabled, dir }) => ({ code, name, enabled, dir }));
export type AdminLanguage = ReturnType<typeof adminLanguages>[number];
