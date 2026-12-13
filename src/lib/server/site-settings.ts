// Site → ayarlarının okunması: her ayarın varsayılanı ve geçerli değer aralığı burada tek yerde durur.
// Değerler `settings` tablosunda düz metin olarak saklanır; dile bağlı olanlar settingKey ile (footer, footer.en…).
import { createHash, createHmac, randomBytes, scryptSync } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { db, schema } from '../../db';
import { localSetting, type Locale } from '../i18n';
import type { Tone } from '../../db/schema';
import { getSettings } from './content';
import { env } from './env';
import { safeEqual } from './security';

/** Tek bir ayarın değeri: bütün tabloyu okumadan (ara katman her istekte sorar). */
export const getSetting = (key: string) => db.select().from(schema.settings).where(eq(schema.settings.key, key)).get()?.value;

const int = (v: string | undefined, def: number, min: number, max: number) => {
  const n = Math.round(Number(v));
  return v === undefined || v === '' || !Number.isFinite(n) ? def : Math.min(Math.max(n, min), max);
};
const onOff = (v: string | undefined, def: boolean) => (v === 'on' ? true : v === 'off' ? false : def);
export const clampInt = int;

// --- Yorumlar ve iletişim ---

/** Yorum ve mesaj kuralları. Varsayılanlar bu ayarlar eklenmeden önceki davranıştır. */
export function commentRules() {
  const s = getSettings();
  return {
    /** Bundan fazla bağlantı içeren yorum spam sayılır. */
    maxLinks: int(s.commentMaxLinks, 2, 0, 20),
    /** Daha önce yorumu onaylanmış e-posta adresinden gelen yorum beklemeden yayımlanır. */
    trustApproved: onOff(s.commentsTrust, false),
    /** Yeni yorum ve mesajlarda ADMIN_EMAIL adresine bildirim gider. */
    notifyComments: onOff(s.notifyComments, true),
    notifyMessages: onOff(s.notifyMessages, true),
    /** İletişim sayfasındaki form; kapalıyken sayfada yalnızca giriş metni ve bağlantılar kalır. */
    contactForm: onOff(s.contactForm, true),
  };
}

// --- Okuma ---

export function readingOptions() {
  const s = getSettings();
  return {
    postsPerPage: int(s.postsPerPage, 12, 4, 48),
    rssCount: int(s.rssCount, 30, 5, 100),
    /** RSS'te yazının tamamı mı, yalnızca özeti mi. */
    rssFull: onOff(s.rssFull, true),
  };
}

// --- Görünüm ---

export type ThemeDefault = 'auto' | 'light' | 'dark';
export const ACCENTS: { key: Tone; label: string }[] = [
  { key: 'write', label: 'Mavi' },
  { key: 'signal', label: 'Camgöbeği' },
  { key: 'listen', label: 'Mor' },
  { key: 'watch', label: 'Pembe' },
  { key: 'read', label: 'Nane' },
];

export interface MenuLink { label: string; url: string }
export const MAX_MENU_LINKS = 3;

export function appearance(locale: Locale) {
  const s = getSettings();
  const theme: ThemeDefault = s.theme === 'light' || s.theme === 'dark' ? s.theme : 'auto';
  const accent = ACCENTS.find((a) => a.key === s.accent)?.key ?? 'write';
  return {
    theme,
    /** Ana sayfanın, yazıların ve yıl özetinin rengi. */
    accent,
    /** Yazılar bölümünün menüdeki sırası (kategoriler arasında); boşsa en başta. */
    postsAt: int(s.menuPostsAt, 0, 0, 99),
    menuLinks: menuLinks(s.menuLinks),
    /** Ana sayfadaki üç medya karosunun kategorileri, yuva sırasıyla; boş yuva (null) kendiliğinden doldurulur. */
    homeTiles: homeTileSlots(s.homeTiles),
    footer: localSetting(s, 'footer', locale),
    iconVersion: s.siteIconV ?? '',
    announcement: announcement(s, locale),
  };
}

/** "0,5,0" → [null, 5, null]: her zaman üç yuva; aynı kategori ikinci kez seçilemez. Eski kayıtlar ("5,7") de okunur. */
export function homeTileSlots(raw: string | undefined): (number | null)[] {
  const seen = new Set<number>();
  return [0, 1, 2].map((i) => {
    const n = Number((raw ?? '').split(',')[i]);
    if (!Number.isInteger(n) || n <= 0 || seen.has(n)) return null;
    seen.add(n);
    return n;
  });
}

export function menuLinks(raw: string | undefined): MenuLink[] {
  try {
    const v = JSON.parse(raw || '[]');
    if (!Array.isArray(v)) return [];
    return v
      .filter((x): x is MenuLink => typeof x?.label === 'string' && typeof x?.url === 'string')
      .filter((x) => x.label.trim() && isSafeUrl(x.url))
      .slice(0, MAX_MENU_LINKS);
  } catch {
    return [];
  }
}

/** Menüde ve duyuruda kabul edilen adresler: site içi yol ya da http(s)/mailto. */
export const isSafeUrl = (u: string) => /^(https?:\/\/[^\s]+|mailto:[^\s]+|\/(?!\/)[^\s]*)$/.test(u.trim());

/** Sitenin üstündeki duyuru bandı. Bitiş tarihi geçince kendiliğinden kalkar. */
function announcement(s: Record<string, string | undefined>, locale: Locale) {
  const text = localSetting(s, 'announce', locale).trim();
  if (!text) return null;
  const until = s.announceUntil;
  // Bitiş günü dahil: o günün sonuna (İstanbul) kadar görünür.
  if (until && /^\d{4}-\d{2}-\d{2}$/.test(until) && Date.now() > new Date(`${until}T23:59:59+03:00`).getTime()) return null;
  const url = s.announceUrl && isSafeUrl(s.announceUrl) ? s.announceUrl.trim() : null;
  // Ziyaretçi kapattığında aynı duyuru bir daha gösterilmez; metin değişince yeniden görünür.
  const id = createHash('sha256').update(`${text}|${url ?? ''}`).digest('base64url').slice(0, 10);
  return { text, url, id };
}

// --- Site simgesi ---

export const MAX_ICON_BYTES = 256 * 1024;
const ICON_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/svg+xml'];

/** Yüklenen simgeyi kayda uygun hale getirir: SVG metin olarak, diğerleri data: adresi olarak saklanır. */
export async function iconFromFile(file: File): Promise<string> {
  if (!ICON_TYPES.includes(file.type)) throw new Error('Site simgesi için PNG, JPEG, GIF ya da SVG yükleyin.');
  if (file.size > MAX_ICON_BYTES) throw new Error('Site simgesi 256 KB sınırını aşıyor.');
  const data = Buffer.from(await file.arrayBuffer());
  if (file.type === 'image/svg+xml') {
    const svg = data.toString('utf8');
    if (!/^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(svg)) throw new Error('SVG dosyası okunamadı.');
    return svg;
  }
  return `data:${file.type};base64,${data.toString('base64')}`;
}

// --- Bakım modu ve parolalı site ---

export type SiteMode = 'open' | 'maintenance' | 'password';
export const siteMode = (): SiteMode => {
  const v = getSetting('siteMode');
  return v === 'maintenance' || v === 'password' ? v : 'open';
};

export function hashSitePassword(password: string) {
  const salt = randomBytes(16).toString('base64url');
  return `${salt}:${scryptSync(password, salt, 32).toString('base64url')}`;
}

export function checkSitePassword(password: string) {
  const [salt, hash] = (getSetting('sitePassword') ?? '').split(':');
  if (!salt || !hash) return false;
  return safeEqual(scryptSync(password, salt, 32).toString('base64url'), hash);
}

/** Ziyaretçi çerezi: parolanın kendisi değil, kayıtlı özetten türetilen bir değer. Parola değişince eski çerezler geçersizleşir. */
export const SITE_PASS_COOKIE = 'site_giris';
export const sitePassToken = () => createHmac('sha256', env.appSecret).update(`site:${getSetting('sitePassword') ?? ''}`).digest('base64url');
