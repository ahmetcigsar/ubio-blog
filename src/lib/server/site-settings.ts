// Site → ayarlarının okunması: her ayarın varsayılanı ve geçerli değer aralığı burada tek yerde durur.
// Değerler `settings` tablosunda düz metin olarak saklanır; dile bağlı olanlar settingKey ile (footer, footer.en…).
import { pt } from '../pt';
import { zoned } from '../time';
import { createHash, createHmac, randomBytes, scryptSync } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { db, schema } from '../../db';
import { slugify } from '../format';
import { defaultLocale, localSetting, settingKey, type Locale } from '../i18n';
import type { Tone } from '../../db/schema';
import { getSettings, setSetting } from './content';
import { isSafeUrl, isHex, parseMenuLinks, parseMenuLooks, parseMenuNames } from '../menu';
import { accentTones, MAINTENANCE_DEFAULTS, normalizeMaintenance, type MaintenancePage } from '../maintenance';
import { THEME_COLORS } from '../theme';
import { hexOf } from './theme-css';
import { siteTheme } from './themes';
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

// --- Saklama süreleri (Sistem → Veri saklama) ---

/** Kayıtların kaç gün saklandığı: varsayılan ve izin verilen aralık. Gizlilik metninin taslağı da bu değerleri okur. */
export const KEEP = {
  spam: { def: 30, min: 1, max: 365 },
  ipHash: { def: 365, min: 1, max: 1095 },
  deliveries: { def: 365, min: 30, max: 1095 },
  counters: { def: 400, min: 30, max: 1500 },
  audit: { def: 180, min: 30, max: 1095 },
} as const;
export type KeepKey = keyof typeof KEEP;
export const keepDays = (key: KeepKey) => int(getSettings()[`keep_${key}`], KEEP[key].def, KEEP[key].min, KEEP[key].max);
export const saveKeepDays = (input: Partial<Record<KeepKey, unknown>>) => {
  for (const key of Object.keys(KEEP) as KeepKey[]) if (input[key] !== undefined && input[key] !== null) setSetting(`keep_${key}`, String(int(String(input[key]), KEEP[key].def, KEEP[key].min, KEEP[key].max)));
};

// --- Okuma ---

export function readingOptions() {
  const s = getSettings();
  return {
    postsPerPage: int(s.postsPerPage, 12, 4, 48),
    rssCount: int(s.rssCount, 30, 5, 100),
    /** RSS'te yazının tamamı mı, yalnızca özeti mi. */
    rssFull: onOff(s.rssFull, true),
    /** Yazı sayfasının parçaları (Site → Yayın). */
    toc: onOff(s.postToc, true),
    related: onOff(s.postRelated, true),
    share: onOff(s.postShare, true),
    readingTime: onOff(s.postReadingTime, true),
  };
}

// --- Görünüm ---

export type ThemeDefault = 'auto' | 'light' | 'dark';
export const ACCENTS: { key: Tone; label: string }[] = [
  { key: 'write', get label() { return pt('Blue'); } },
  { key: 'signal', get label() { return pt('Cyan'); } },
  { key: 'listen', get label() { return pt('Purple'); } },
  { key: 'watch', get label() { return pt('Pink'); } },
  { key: 'read', get label() { return pt('Mint'); } },
];

/** Özel CSS'in sınırı (karakter). */
export const MAX_CSS = 50_000;
/** Özel vurgu renginin açık ve koyu temadaki okunaklı tonları. */
export function ownAccent(color: string | undefined, theme = siteTheme()) {
  const ground = theme?.bg;
  return accentTones({ accent: 'custom', customColor: color ?? '' }, hexOf(ground?.[0] ?? '') ?? THEME_COLORS.bg[0], hexOf(ground?.[1] ?? '') ?? undefined);
}

/** `look`: sayfaya uygulanan yüklü tema; önizlemede etkin olandan farklıdır. */
export function appearance(locale: Locale, look = siteTheme()) {
  const s = getSettings();
  const menuLinks = parseMenuLinks(s.menuLinks, defaultLocale()).links;
  const menuLooks = parseMenuLooks(s.menuLooks);
  const menuColors = [...new Set([...menuLinks, ...Object.values(menuLooks)].map((x) => x.tone).filter(isHex))];
  const theme: ThemeDefault = s.theme === 'light' || s.theme === 'dark' ? s.theme : 'auto';
  const accent: Tone | 'custom' = s.accent === 'custom' ? 'custom' : ACCENTS.find((a) => a.key === s.accent)?.key ?? 'write';
  return {
    theme,
    /** Ana sayfanın, yazıların ve yıl özetinin rengi. */
    accent,
    /** Özel rengin tonları; hazır renk seçiliyse null. */
    accentTones: accent === 'custom' ? ownAccent(s.accentColor, look) : null,
    /** Özel CSS'in sürümü (içeriği değişince değişir); CSS yoksa null. */
    cssVersion: s.customCss?.trim() ? createHash('sha256').update(s.customCss).digest('base64url').slice(0, 10) : null,
    /** Yazılar bölümünün menüdeki sırası (kategoriler arasında); boşsa en başta. */
    postsAt: int(s.menuPostsAt, 0, 0, 99),
    /** Elle eklenen bağlantılar (gizlenenler dahil) ve menü ögelerine verilen adlar (bkz. lib/menu). */
    menuLinks,
    menuLooks,
    /** Menüde seçilen özel renklerin açık ve koyu düzendeki tonları. */
    menuTones: menuColors.map((color) => ({ color, ...ownAccent(color, look) })),
    menuNames: parseMenuNames(s.menuNames),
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

/** Temanın `topic` bloklarında gösterilecek etiketler, blok sırasıyla (etiketin adres biçimi); boş yer kendiliğinden dolar. */
export const homeTopics = (locale: Locale) => localSetting(getSettings(), 'homeTopics', locale).split(',');
/** Bir dilin seçimini kaydeder. Etkin temanın kullanmadığı yerler korunur: başka bir temaya dönülünce seçim durur. */
export function saveHomeTopics(locale: Locale, picked: string[]) {
  const key = settingKey('homeTopics', locale);
  const all = [...picked.map((t) => slugify(t)), ...(getSettings()[key] ?? '').split(',').slice(picked.length)];
  setSetting(key, all.join(',').replace(/,+$/, ''));
}

/** Sitenin üstündeki duyuru bandı. Bitiş tarihi geçince kendiliğinden kalkar. */
function announcement(s: Record<string, string | undefined>, locale: Locale) {
  const text = localSetting(s, 'announce', locale).trim();
  if (!text) return null;
  const until = s.announceUntil;
  // Bitiş günü dahil: o günün sonuna (İstanbul) kadar görünür.
  if (until && /^\d{4}-\d{2}-\d{2}$/.test(until) && Date.now() > zoned(`${until}T23:59:59`).getTime()) return null;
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
  if (!ICON_TYPES.includes(file.type)) throw new Error(pt('Upload a PNG, JPEG, GIF or SVG for the site icon.'));
  if (file.size > MAX_ICON_BYTES) throw new Error(pt('The site icon is over the 256 KB limit.'));
  const data = Buffer.from(await file.arrayBuffer());
  if (file.type === 'image/svg+xml') {
    const svg = data.toString('utf8');
    if (!/^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(svg)) throw new Error(pt('The SVG file could not be read.'));
    return svg;
  }
  return `data:${file.type};base64,${data.toString('base64')}`;
}

// --- Bakım modu ve parolalı site ---

export type SiteMode = 'open' | 'maintenance' | 'password';
export const siteMode = (): SiteMode => {
  const v = getSetting('siteMode');
  if (v === 'maintenance') {
    // Bakım modu: tahmini dönüş geçmişse ve "kendiliğinden aç" seçiliyse site bu istekte açılır; bakımdan önce
    // parolalıysa yeniden parolalı olur.
    const page = maintenancePage();
    if (page.autoOpen && page.until && Date.parse(page.until) <= Date.now()) {
      setSiteMode('open', { restore: true });
      return siteMode();
    }
    return v;
  }
  return v === 'password' ? v : 'open';
};

/** Erişim durumunu değiştirir. Bakıma girilen an (ilerleme çubuğunun başlangıcı) ve bakımdan önceki durum saklanır:
 *  parolalı site bakıma alınıp açılınca yeniden parolalı olur. `open` istenip site bakımdaysa önceki duruma dönülür. */
export function setSiteMode(mode: SiteMode, opts: { restore?: boolean } = {}) {
  const before = getSetting('siteMode') ?? 'open';
  if (mode === 'maintenance' && before !== 'maintenance') {
    setSetting('maintenanceSince', new Date().toISOString());
    setSetting('siteModeBefore', before === 'password' ? 'password' : 'open');
  }
  let next: SiteMode = mode;
  if (mode === 'open' && opts.restore && before === 'maintenance' && getSetting('siteModeBefore') === 'password' && getSetting('sitePassword')) next = 'password';
  setSetting('siteMode', next);
  return next;
}

/** Bakım sayfasının görünümü (Modüller → Bakım modu). */
export function maintenancePage(): MaintenancePage {
  try {
    return normalizeMaintenance(JSON.parse(getSetting('maintenancePage') ?? '{}'));
  } catch {
    return MAINTENANCE_DEFAULTS;
  }
}
export const saveMaintenancePage = (page: MaintenancePage) => setSetting('maintenancePage', JSON.stringify(page));
/** Bakım modunun önizleme bağlantısı: /?bakim=<anahtar> (taslakların ?onizleme= bağlantısından ayrı). Açan kişiye çerez verilir ve bakım sürerken siteyi
 *  {MAINTENANCE_PASS_DAYS} gün görür. Çerez anahtarın kendisi değil, ondan türetilen değerdir: bağlantı yenilenince ya da
 *  kapatılınca eski bağlantı ve verilmiş bütün çerezler geçersizleşir. */
export const MAINTENANCE_PASS_PARAM = 'bakim';
export const MAINTENANCE_PASS_COOKIE = 'bakim_onizleme';
export const MAINTENANCE_PASS_DAYS = 7;
export const maintenanceLinkKey = () => getSetting('maintenanceLink') || null;
export const maintenancePassToken = (key: string) => createHmac('sha256', env.appSecret).update(`bakim:${key}`).digest('base64url');
/** Bağlantıyı oluşturur ya da yeniler (yeni anahtar); `false` ile kapatır. */
export function setMaintenanceLink(on: boolean) {
  setSetting('maintenanceLink', on ? randomBytes(24).toString('base64url') : '');
  return maintenanceLinkKey();
}
export const maintenanceLinkUrl = (key: string | null) => (key ? `${env.siteUrl}/?${MAINTENANCE_PASS_PARAM}=${key}` : null);

/** Bakıma girilen an; bilinmiyorsa null. */
export const maintenanceSince = () => {
  const v = getSetting('maintenanceSince');
  return v && !Number.isNaN(Date.parse(v)) ? v : null;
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
