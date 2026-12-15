// Çok dil desteği (sunucu): sitenin dilleri, arayüz iletileri ve dile göre adresler.
//
// - Diller `languages` tablosundadır; panelden eklenir, açılıp kapatılır (bkz. /admin/languages).
// - Arayüz iletileri ICU MessageFormat biçimindedir: Türkçe ve İngilizce src/locales/<kod>.json dosyalarında,
//   panelden eklenen dillerin çevirileri (ve dosyadaki iletilerin panelde değiştirilenleri) veritabanında.
//   Bir dilde çevrilmemiş ileti sırayla İngilizceye ve Türkçeye düşer.
// - Adres sözcükleri de birer iletidir (routes.*): /yazilar · /en/posts · /de/beitraege
import { IntlMessageFormat } from 'intl-messageformat';
import { asc } from 'drizzle-orm';
import { db, schema } from '../db';
import trMessages from '../locales/tr.json';
import enMessages from '../locales/en.json';
import { DEFAULT_LOCALE, fallbacks, intlTag, type Locale } from './locale';
import { DEFAULT_ADMIN_SEGMENT, adminBase } from './admin-path';

export { DEFAULT_LOCALE, FALLBACK_LOCALE, LOCALE_PATTERN, displayName, fallbacks, intlTag, localized, localizedIn, own, type Locale } from './locale';

// --- Diller ---

export type Language = typeof schema.languages.$inferSelect;
/** Dosyası olan diller: silinemez, Türkçe kapatılamaz. */
export const BUILTIN_LOCALES: Locale[] = ['tr', 'en'];

// Diller her istekte gerekir ve nadiren değişir: bellekte tutulur, panelde kaydedilince tazelenir.
let languageCache: Language[] | null = null;
const dictCache = new Map<Locale, Dict>();

/** Bütün diller (kapalılar dahil), sırasıyla. */
export const allLanguages = (): Language[] =>
  (languageCache ??= db.select().from(schema.languages).orderBy(asc(schema.languages.position), asc(schema.languages.code)).all());
/** Sitede açık diller; varsayılan dil her zaman açıktır ve ilk sıradadır. */
export const languages = (): Language[] => {
  const all = allLanguages();
  const def = all.find((l) => l.code === DEFAULT_LOCALE);
  return [...(def ? [def] : []), ...all.filter((l) => l.enabled && l.code !== DEFAULT_LOCALE)];
};
export const locales = (): Locale[] => languages().map((l) => l.code);
export const language = (code: Locale) => allLanguages().find((l) => l.code === code) ?? null;
/** Sitede açık bir dil mi. */
export const isLocale = (code: string | null | undefined): code is Locale => Boolean(code) && languages().some((l) => l.code === code);
/** Dil adı, kendi dilinde (dil seçicide gösterilir). */
export const nativeName = (code: Locale) => language(code)?.name ?? code;
export const dirOf = (code: Locale) => language(code)?.dir ?? 'ltr';

/** Dil kayıtları değişince (panel) önbellekler boşaltılır. */
export function refreshLanguages() {
  languageCache = null;
  dictCache.clear();
}

// --- Arayüz iletileri ---

type Nested = { [k: string]: string | Nested };
const FILES: Record<Locale, Nested> = { tr: trMessages, en: enMessages };

function flatten(o: Nested, prefix = '', out: Record<string, string> = {}) {
  for (const [k, v] of Object.entries(o)) {
    if (typeof v === 'string') out[prefix + k] = v;
    else flatten(v, `${prefix}${k}.`, out);
  }
  return out;
}
const FLAT: Record<Locale, Record<string, string>> = Object.fromEntries(Object.entries(FILES).map(([l, m]) => [l, flatten(m)]));
/** Bütün ileti anahtarları (Türkçe dosyanın sırasıyla). */
export const MESSAGE_KEYS = Object.keys(FLAT[DEFAULT_LOCALE]!);

/** Değişken alan iletiler ve değişkenleri. Buradaki anahtarlar sözlükte birer işlevdir: d.searchCount({ n: 3 }) */
export type Params = {
  yearIntro: { year: string };
  taggedIntro: { tag: string; n: number };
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
  'mail.announceLead': { name: string };
  'mail.announceWhy': { site: string };
  'mail.digestSubject': { name: string };
  'mail.digestLead': { name: string };
  'embed.notice': { service: string };
  'postSeries.part': { n: number; total: number };
  entriesUnit: { n: number };
  postsUnitN: { n: number };
  tagsUnit: { n: number };
  followersUnit: { n: number };
  subscribersUnit: { n: number };
  ratedUnit: { n: number };
};
const PARAM_KEYS: Record<keyof Params, true> = {
  yearIntro: true, taggedIntro: true, searchNone: true, searchCount: true, shareOn: true, replyingTo: true, moreFrom: true,
  timesCount: true, listCount: true, alsoIn: true, onlyIn: true, noteOnlyIn: true, 'mail.confirmSubject': true, 'mail.confirmText': true,
  'mail.commentLiveSubject': true, 'mail.commentLiveText': true, 'mail.announceLead': true, 'mail.announceWhy': true,
  'mail.digestSubject': true, 'mail.digestLead': true,
  'embed.notice': true, 'postSeries.part': true,
  entriesUnit: true, postsUnitN: true, tagsUnit: true, followersUnit: true, subscribersUnit: true, ratedUnit: true,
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

/** Panelin çeviri ekranı için: her anahtarın Türkçe ve İngilizce metni ile bu dilde kayıtlı çevirisi. */
export function messageCatalog(locale: Locale) {
  const saved = language(locale)?.messages ?? {};
  return MESSAGE_KEYS.map((key) => ({
    key,
    tr: FLAT.tr![key] ?? '',
    en: FLAT.en![key] ?? '',
    /** Dosyadaki çeviri (yalnızca Türkçe ve İngilizce). */
    file: FLAT[locale]?.[key] ?? null,
    value: saved[key] ?? null,
  }));
}

// --- Adresler ---

export const ROUTE_KEYS = ['posts', 'about', 'contact', 'links', 'year', 'privacy', 'search', 'now', 'stats', 'lists', 'subscribe', 'newsletter'] as const;
export type RouteKey = 'home' | (typeof ROUTE_KEYS)[number];
/** Adres sözcükleri: sayfalar ve alt adresler (etiket, etiketler, kayıt akışı). */
type Word = (typeof ROUTE_KEYS)[number] | 'tag' | 'tags' | 'log' | 'seriesIndex';

/** Dilin adres ön eki: Türkçe için boş, diğerleri için /en, /de… */
export const prefix = (locale: Locale) => (locale === DEFAULT_LOCALE ? '' : `/${locale}`);
const word = (locale: Locale, w: Word) => t(locale).routes[w];

/** Bir sayfanın adresi: path('en', 'posts', 'bir-yazi') → /en/posts/bir-yazi */
export function path(locale: Locale, key: RouteKey, slug?: string) {
  if (key === 'home') return prefix(locale) || '/';
  const base = `${prefix(locale)}/${word(locale, key)}`;
  return slug ? `${base}/${slug}` : base;
}

/** Etiket sayfası: /yazilar/etiket/sinema · /en/posts/tag/cinema */
export const tagPath = (locale: Locale, slug: string) => `${path(locale, 'posts')}/${word(locale, 'tag')}/${slug}`;
/** Bütün etiketlerin listelendiği sayfa. */
export const tagsIndexPath = (locale: Locale) => `${path(locale, 'posts')}/${word(locale, 'tags')}`;
/** Yazı serilerinin dizini: /yazilar/seriler · /en/posts/series */
export const seriesIndexPath = (locale: Locale) => `${path(locale, 'posts')}/${word(locale, 'seriesIndex')}`;
/** Bir etiketin RSS akışı. */
export const tagFeedPath = (locale: Locale, slug: string) => `${tagPath(locale, slug)}/rss.xml`;
/** RSS akışları: yazılar (/rss.xml · /en/rss.xml) ve arşiv kayıtları (/kayitlar.xml · /en/log.xml). */
export const feedPath = (locale: Locale, kind: 'posts' | 'log') => `${prefix(locale)}/${kind === 'posts' ? 'rss' : word(locale, 'log')}.xml`;

/** Sayfalama sorgusu: ?sayfa=2 · ?page=2 (ilk sayfada sorgu yoktur). */
export const pageParam = (locale: Locale) => t(locale).routes.page;
export function withPage(locale: Locale, base: string, page: number) {
  if (page <= 1) return base;
  return `${base}${base.includes('?') ? '&' : '?'}${pageParam(locale)}=${page}`;
}

/** Sitenin kendi adresleri (dil ön eki olmadan): kategori adresi bunlardan biri olamaz. */
export function reservedSegments(locale: Locale) {
  const own = [...ROUTE_KEYS.map((k) => word(locale, k)), word(locale, 'log'), 'rss'];
  return locale === DEFAULT_LOCALE
    ? new Set([...own, 'yonetim', DEFAULT_ADMIN_SEGMENT, adminBase().slice(1), 'api', 'og', 'media', 'dev-media', 'yazi-tipi', 'saglik', 'sitemap', 'robots', 'manifest', 'favicon', ...allLanguages().map((l) => l.code)])
    : new Set(own);
}

/** Ziyaretçinin istediği adresi çözer: dil ve sayfanın varsayılan dildeki (dosya yolundaki) adresi.
 *  /en/posts/tag/x → { locale: 'en', internal: '/yazilar/etiket/x' }. Varsayılan dilde `internal` boştur (yeniden yazılmaz).
 *  Dilin sözcüklerine uymayan bilinen bir adres (/en/yazilar) `internal: null` döner: bulunamadı. */
export function resolveLocalePath(pathname: string): { locale: Locale; internal?: string | null } {
  const segs = pathname.split('/').filter(Boolean);
  const first = segs[0];
  if (!first || first === DEFAULT_LOCALE || !isLocale(first)) return { locale: DEFAULT_LOCALE };
  const locale = first;
  const [head, ...rest] = segs.slice(1);
  if (!head) return { locale, internal: '/' };
  const tr = (w: Word) => word(DEFAULT_LOCALE, w);
  // Akışlar
  if (head === 'rss.xml' && !rest.length) return { locale, internal: '/rss.xml' };
  if (head === `${word(locale, 'log')}.xml` && !rest.length) return { locale, internal: `/${tr('log')}.xml` };
  // Başka bir dosya adı (/en/kayitlar.xml) bu dilde yoktur.
  if (head.includes('.') && !rest.length) return { locale, internal: null };
  const key = ROUTE_KEYS.find((k) => word(locale, k) === head);
  if (key) {
    let tail = rest;
    if (key === 'posts' && rest[0] === word(locale, 'tags') && rest.length === 1) tail = [tr('tags')];
    else if (key === 'posts' && rest[0] === word(locale, 'seriesIndex') && rest.length === 1) tail = [tr('seriesIndex')];
    else if (key === 'posts' && rest[0] === word(locale, 'tag')) tail = [tr('tag'), ...rest.slice(1)];
    return { locale, internal: `/${[tr(key), ...tail].join('/')}` };
  }
  // Varsayılan dilin sözcükleri ya da sitenin iç adresleri bu dilde geçerli değildir.
  if (reservedSegments(DEFAULT_LOCALE).has(head)) return { locale, internal: null };
  // Geri kalanı kategori adresidir; kategori sayfası adresi dile göre çözer.
  return { locale, internal: `/${[head, ...rest].join('/')}` };
}

// --- İçerik ---

/** Dile göre site ayarı: tagline (Türkçe), tagline.en, tagline.de…; boşsa yedek dillere düşer. */
export function localSetting(settings: Record<string, string | undefined>, key: string, locale: Locale) {
  for (const l of fallbacks(locale)) {
    const v = settings[l === DEFAULT_LOCALE ? key : `${key}.${l}`];
    if (v?.trim()) return v;
  }
  return '';
}
export const settingKey = (key: string, locale: Locale) => (locale === DEFAULT_LOCALE ? key : `${key}.${locale}`);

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
    if (code === DEFAULT_LOCALE || !known.has(code) || !raw || typeof raw !== 'object') continue;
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
