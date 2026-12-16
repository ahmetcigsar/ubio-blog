// Dillerin yönetimi: ekle, aç/kapat, sırala, sil ve arayüz iletilerini çevir.
// Okuma tarafı (dil listesi, sözlük, adresler) lib/i18n'dedir; buradaki her değişiklik onun önbelleğini boşaltır.
import { panelLocale, pt } from '../pt';
import { UserError } from './http';
import { and, count, eq } from 'drizzle-orm';
import { db, schema, sqlite } from '../../db';
import { changeSiteLocale } from '../../db/site-locale';
import { allLanguages, BUILTIN_LOCALES, defaultLocale, displayName, language, LOCALE_PATTERN, MESSAGE_KEYS, messageCatalog, messageError, refreshLanguages, reservedSegments, type Locale } from '../i18n';
import { categorySlug, forgetCategories, listCategories } from './categories';
import { forgetPostCategories } from './post-categories';
import { prepareLanguage } from './og-fonts';
import { forgetRedirects } from './redirects';

const { languages } = schema;

export class LanguageError extends UserError {}

/** Sağdan sola yazılan diller: kod verildiğinde yön kendiliğinden seçilir. */
const RTL = new Set(['ar', 'he', 'fa', 'ur', 'ps', 'sd', 'ug', 'yi', 'dv', 'ckb']);
export const defaultDir = (code: string) => (RTL.has(code.split('-')[0]!.toLowerCase()) ? 'rtl' : 'ltr');

/** Bir dilin çevrilmiş ileti sayısı: dosyadaki ya da panelde girilen. */
function translatedCount(code: Locale) {
  return messageCatalog(code).filter((m) => m.value?.trim() || m.file).length;
}

/** Yayındaki yazılardan bu dilde çevirisi olmayanların sayısı (varsayılan dil seçilirken gösterilir). */
const untranslatedPosts = (code: Locale) => {
  const { posts, postTranslations: tr } = schema;
  const all = db.select({ n: count() }).from(posts).where(eq(posts.status, 'published')).get()?.n ?? 0;
  const done = db.select({ n: count() }).from(posts).innerJoin(tr, and(eq(tr.postId, posts.id), eq(tr.locale, code))).where(eq(posts.status, 'published')).get()?.n ?? 0;
  return all - done;
};

/** Diller sayfasının satırları. */
export const languageRows = () =>
  allLanguages().map((l) => ({
    code: l.code,
    name: l.name,
    dir: l.dir,
    enabled: l.code === defaultLocale() || l.enabled,
    builtin: BUILTIN_LOCALES.includes(l.code),
    isDefault: l.code === defaultLocale(),
    translated: translatedCount(l.code),
    total: MESSAGE_KEYS.length,
    /** Türkçe adı (panelde açıklama olarak). */
    label: displayName(l.code, panelLocale()),
    untranslatedPosts: untranslatedPosts(l.code),
  }));
export type LanguageRow = ReturnType<typeof languageRows>[number];

/** Kod biçimi: dil küçük, bölge büyük harf (pt-BR, zh-Hant). */
function normalizeCode(raw: unknown) {
  const parts = String(raw ?? '').trim().replace(/_/g, '-').split('-').filter(Boolean);
  if (!parts.length) return '';
  return [parts[0]!.toLowerCase(), ...parts.slice(1).map((p) => (p.length === 2 ? p.toUpperCase() : p.length === 4 ? p[0]!.toUpperCase() + p.slice(1).toLowerCase() : p.toLowerCase()))].join('-');
}

export function addLanguage(input: { code?: unknown; name?: unknown; dir?: unknown }) {
  const code = normalizeCode(input.code);
  if (!LOCALE_PATTERN.test(code)) throw new LanguageError(pt('Enter a valid language code (e.g. de, fr, pt-BR).'));
  if (language(code)) throw new LanguageError(pt('“{code}” has already been added.', { code }));
  // Dil kodu adresin ilk parçasıdır (/de/…): Türkçe sayfaların ya da kategorilerin adresiyle çakışmamalı.
  if (reservedSegments(defaultLocale()).has(code) || listCategories().some((c) => c.slug === code))
    throw new LanguageError(pt('“{code}” is the address of another page on the site; a language cannot be added with this code.', { code }));
  const name = String(input.name ?? '').trim().slice(0, 40) || displayName(code);
  const dir = input.dir === 'rtl' || input.dir === 'ltr' ? input.dir : defaultDir(code);
  const position = Math.max(0, ...allLanguages().map((l) => l.position)) + 1;
  // Yeni dil kapalı başlar: çeviriler hazırlanınca açılır.
  db.insert(languages).values({ code, name, dir, enabled: false, position }).run();
  refreshLanguages();
  return code;
}

export function updateLanguage(code: Locale, input: { name?: unknown; dir?: unknown; enabled?: unknown }) {
  const row = language(code);
  if (!row) throw new LanguageError(pt('Language not found.'));
  const patch: Partial<typeof languages.$inferInsert> = {};
  if (typeof input.name === 'string') {
    const name = input.name.trim().slice(0, 40);
    if (!name) throw new LanguageError(pt('The language needs a name.'));
    patch.name = name;
  }
  if (input.dir === 'ltr' || input.dir === 'rtl') patch.dir = input.dir;
  if (typeof input.enabled === 'boolean') {
    if (code === defaultLocale() && !input.enabled) throw new LanguageError(pt('The default language cannot be switched off.'));
    patch.enabled = input.enabled;
    if (input.enabled) prepareLanguage(code, row.name);
  }
  if (Object.keys(patch).length) db.update(languages).set(patch).where(eq(languages.code, code)).run();
  refreshLanguages();
}

/** Sitenin varsayılan dilini değiştirir: o dilin adresleri ön eksiz olur, eskisininkiler ön ek alır; metinler yer değiştirir
 *  ve eski adresler yenilerine yönlenir (bkz. db/site-locale, i18n → movedLocalePath). Hiçbir metin silinmez. */
export function changeDefaultLanguage(code: Locale) {
  const row = language(code);
  if (!row) throw new LanguageError(pt('Language not found.'));
  if (code === defaultLocale()) throw new LanguageError(pt('{name} is already the default language.', { name: row.name }));
  // Ön eksiz kalacak kategori adresleri sitenin kendi adresleriyle çakışmamalı.
  const reserved = reservedSegments(code);
  const clash = listCategories().find((c) => reserved.has(categorySlug(c, code)));
  if (clash) throw new LanguageError(pt('The address of the collection “{title}” in this language ({clash}) is one of the site’s own addresses; change it under Collections first.', { title: clash.title, clash: categorySlug(clash, code) }));
  changeSiteLocale(sqlite, code);
  refreshLanguages();
  forgetCategories();
  forgetPostCategories();
  forgetRedirects();
  return row;
}

/** Dil sırası (dil seçicide ve panel sekmelerinde); varsayılan dil her zaman ilktir. */
export function reorderLanguages(order: unknown) {
  const codes = (Array.isArray(order) ? order : []).map(String);
  const known = new Set(allLanguages().map((l) => l.code));
  db.transaction((tx) => {
    codes.filter((c) => known.has(c)).forEach((code, i) => tx.update(languages).set({ position: code === defaultLocale() ? 0 : i + 1 }).where(eq(languages.code, code)).run());
  });
  refreshLanguages();
}

/** Dil kaydını siler. İçerikteki çeviriler (yazılar, kayıt notları…) silinmez: dil yeniden eklenirse geri gelir. */
export function deleteLanguage(code: Locale) {
  const row = language(code);
  if (!row) return null;
  if (BUILTIN_LOCALES.includes(code)) throw new LanguageError(pt('Languages that come with the site cannot be deleted; you can switch them off.'));
  db.delete(languages).where(eq(languages.code, code)).run();
  refreshLanguages();
  return row;
}

/** Arayüz çevirilerini kaydeder. Boş bırakılan ileti silinir (yedek dile düşer).
 *  ICU söz dizimi bozuk iletiler kaydedilmez; anahtarlarıyla birlikte geri döner. */
export function saveMessages(code: Locale, input: unknown) {
  const row = language(code);
  if (!row) throw new LanguageError(pt('Language not found.'));
  const incoming = input && typeof input === 'object' ? (input as Record<string, unknown>) : {};
  const known = new Set(MESSAGE_KEYS);
  const messages: Record<string, string> = { ...row.messages };
  const errors: Record<string, string> = {};
  for (const [key, raw] of Object.entries(incoming)) {
    if (!known.has(key)) continue;
    const value = typeof raw === 'string' ? raw.trim().slice(0, 2000) : '';
    if (!value) {
      delete messages[key];
      continue;
    }
    const err = messageError(value, code);
    if (err) errors[key] = err;
    else messages[key] = value;
  }
  // Adres sözcükleri yalnızca harf, rakam ve tire içerir; aynı dilde iki sayfa aynı sözcüğü alamaz.
  for (const key of MESSAGE_KEYS.filter((k) => k.startsWith('routes.'))) {
    const v = messages[key];
    if (v && !/^[\p{L}\p{N}-]+$/u.test(v)) {
      errors[key] = pt('An address word can contain only letters, digits and hyphens.');
      delete messages[key];
    }
  }
  const words = MESSAGE_KEYS.filter((k) => k.startsWith('routes.') && k !== 'routes.page').map((k) => [k, messages[k]] as const).filter(([, v]) => v);
  for (const [k, v] of words) {
    if (words.some(([k2, v2]) => k2 !== k && v2 === v)) {
      errors[k] = pt('The word “{v}” is used by another page in this language too.', { v });
      delete messages[k];
    }
  }
  db.update(languages).set({ messages }).where(eq(languages.code, code)).run();
  refreshLanguages();
  return { errors, translated: translatedCount(code) };
}
