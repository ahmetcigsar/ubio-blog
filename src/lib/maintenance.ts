import { pt } from './pt';
import { zoned, zonedInput } from './time';
// Bakım modu: bakım sayfasının şablonları ve ayarları. Açık/kapalı durumu sitenin erişim durumudur (siteMode);
// sayfanın görünümü `settings` tablosunda `maintenancePage` satırında JSON, başlık ve not dile göre
// maintenanceHead / maintenance / maintenanceCta (.en, .de…) satırlarında tutulur.
// Bu dosya hem sunucuda hem paneldeki React adacıklarında kullanılır: sunucuya özgü bir şey içe aktarmayın.

export type MaintenanceTemplate = 'minimal' | 'maximal' | 'console';

export const MAINTENANCE_TEMPLATES: { key: MaintenanceTemplate; label: string; text: string }[] = [
  { key: 'minimal', get label() { return pt('Minimalist'); }, get text() { return pt('Type, and a timeline from the start to the return.'); } },
  { key: 'maximal', get label() { return pt('Maximalist'); }, get text() { return pt('A huge area in the accent colour, hours left, brand cards.'); } },
  { key: 'console', get label() { return pt('Console'); }, get text() { return pt('Code typing itself and a working terminal.'); } },
];

/** Vurgu renkleri: sitenin bölüm renkleri (açık ve koyu düzendeki değerleriyle). */
export type MaintenanceAccent = 'write' | 'signal' | 'listen' | 'watch' | 'read';
export const MAINTENANCE_ACCENTS: { key: MaintenanceAccent; label: string; light: string; dark: string }[] = [
  { key: 'write', get label() { return pt('Blue'); }, light: '#3654f5', dark: '#7089ff' },
  { key: 'signal', get label() { return pt('Cyan'); }, light: '#0a7ea6', dark: '#4ad8ff' },
  { key: 'listen', get label() { return pt('Purple'); }, light: '#7a35ea', dark: '#b787ff' },
  { key: 'watch', get label() { return pt('Pink'); }, light: '#d4175f', dark: '#ff5c9b' },
  { key: 'read', get label() { return pt('Mint'); }, light: '#037f5d', dark: '#36e2b1' },
];

/** Renk düzeni: ziyaretçinin sistemine uyar ya da sabittir. */
export type MaintenanceScheme = 'auto' | 'light' | 'dark';
/** Yazı tipi: cihazın kendi yazı tipi (dosya inmez) ya da sitenin yazı tipi (Mona Sans, ~100 KB). */
export type MaintenanceFont = 'system' | 'site';

export interface MaintenancePage {
  template: MaintenanceTemplate;
  /** Hazır renklerden biri ya da `custom` (customColor). */
  accent: MaintenanceAccent | 'custom';
  /** Özel vurgu rengi (#rrggbb); açık ve koyu düzen için okunaklı tonlar bundan türetilir (accentTones). */
  customColor: string;
  scheme: MaintenanceScheme;
  font: MaintenanceFont;
  /** Profil görseli sayfada görünür (bir görsel isteği); kapalıyken adın baş harfi gösterilir. */
  avatar: boolean;
  /** Tahmini dönüş (ISO, UTC); boşsa sayaç ve ilerleme gösterilmez. */
  until: string;
  /** Tahmini dönüş geçince site kendiliğinden açılır. */
  autoOpen: boolean;
  /** Sosyal hesaplar ve bağlantılar sayfada görünür. */
  socials: boolean;
  /** Gösterilecek parçalar: ad ve profil görseli, geri sayım, ilerleme, tahmini dönüş saati. */
  showName: boolean;
  showCountdown: boolean;
  showProgress: boolean;
  showBack: boolean;
  /** Düğmenin adresi (https:, http: ya da mailto:); yazısı dile göre maintenanceCta'da. İkisi de doluysa görünür. */
  ctaUrl: string;
  // Şablona özel ayarlar
  /** Minimalist: başlık boyutu (büyük: afiş gibi). */
  minimalHead: 'normal' | 'large';
  /** Maksimalist: dev rakam kalan saati, adın baş harfini ya da kendi metninizi (en çok 3 karakter) gösterir. */
  maximalGhost: 'hours' | 'initial' | 'text';
  maximalGhostText: string;
  /** Konsol: yazılan kodun havası (TypeScript ile site kodu ya da Python ile sızma betikleri). */
  consoleCode: 'developer' | 'hacker';
  /** Konsol: ziyaretçi komut satırına yazabilir (help, status, links…). */
  consoleShell: boolean;
}

export const MAINTENANCE_DEFAULTS: MaintenancePage = {
  template: 'minimal', accent: 'write', customColor: '#6d5dfc', scheme: 'auto', font: 'system', avatar: true, until: '', autoOpen: false, socials: true,
  showName: true, showCountdown: true, showProgress: true, showBack: true, ctaUrl: '',
  minimalHead: 'normal', maximalGhost: 'hours', maximalGhostText: '', consoleCode: 'developer', consoleShell: true,
};
export const MAINTENANCE_LIMITS = { head: 80, text: 300, cta: 40, url: 300, ghost: 3 };

const HEX = /^#[0-9a-f]{6}$/i;
/** Düğme adresi: yalnızca web ve e-posta bağlantıları (javascript: gibi adresler atılır). */
export const safeCtaUrl = (v: string) => (/^(https?:\/\/[^\s]+|mailto:[^\s@]+@[^\s@]+)$/i.test(v.trim()) ? v.trim().slice(0, MAINTENANCE_LIMITS.url) : '');

/** Kayıtlı ya da gönderilen değerleri temizler: bilinmeyen alanlar atılır, eksikler `base`ten ya da varsayılandan gelir. */
export function normalizeMaintenance(raw: unknown, base: MaintenancePage = MAINTENANCE_DEFAULTS): MaintenancePage {
  const i = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const template = MAINTENANCE_TEMPLATES.find((t) => t.key === i.template)?.key ?? base.template;
  let until = base.until;
  if (typeof i.until === 'string') {
    const d = new Date(i.until);
    until = i.until && !Number.isNaN(d.getTime()) ? d.toISOString() : '';
  }
  const pick = <T extends string>(v: unknown, list: readonly T[], fallback: T): T => (list.includes(v as T) ? (v as T) : fallback);
  return {
    template,
    accent: pick(i.accent, [...MAINTENANCE_ACCENTS.map((a) => a.key), 'custom' as const], base.accent),
    customColor: typeof i.customColor === 'string' && HEX.test(i.customColor) ? i.customColor.toLowerCase() : base.customColor,
    scheme: pick(i.scheme, ['auto', 'light', 'dark'] as const, base.scheme),
    font: pick(i.font, ['system', 'site'] as const, base.font),
    avatar: typeof i.avatar === 'boolean' ? i.avatar : base.avatar,
    until,
    autoOpen: typeof i.autoOpen === 'boolean' ? i.autoOpen : base.autoOpen,
    socials: typeof i.socials === 'boolean' ? i.socials : base.socials,
    showName: bool(i.showName, base.showName),
    showCountdown: bool(i.showCountdown, base.showCountdown),
    showProgress: bool(i.showProgress, base.showProgress),
    showBack: bool(i.showBack, base.showBack),
    ctaUrl: typeof i.ctaUrl === 'string' ? safeCtaUrl(i.ctaUrl) : base.ctaUrl,
    minimalHead: pick(i.minimalHead, ['normal', 'large'] as const, base.minimalHead),
    maximalGhost: pick(i.maximalGhost, ['hours', 'initial', 'text'] as const, base.maximalGhost),
    maximalGhostText: typeof i.maximalGhostText === 'string' ? clip(i.maximalGhostText, MAINTENANCE_LIMITS.ghost) : base.maximalGhostText,
    consoleCode: pick(i.consoleCode, ['developer', 'hacker'] as const, base.consoleCode),
    consoleShell: bool(i.consoleShell, base.consoleShell),
  };
}
const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);
/** Kısa metin: boşluklar sadeleşir, karakter sınırına (birleşik harfler bölünmeden) kırpılır. */
const clip = (v: string, max: number) => Array.from(v.replace(/\s+/g, ' ').trim()).slice(0, max).join('');

// --- Vurgu tonları: özel renkten okunaklı açık ve koyu düzen tonları ---

const rgbOf = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
const luminance = ([r, g, b]: number[]) => {
  const c = [r, g, b].map((v) => (v! <= 0.03928 ? v! / 12.92 : ((v! + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
};
/** WCAG karşıtlık oranı. */
export const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(rgbOf(a)), luminance(rgbOf(b))].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
};
function toHsl([r, g, b]: [number, number, number]): [number, number, number] {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  if (!d) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, s, l];
}
function toHex([h, s, l]: [number, number, number]) {
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return '#' + [r, g, b].map((v) => Math.round((v + m) * 255).toString(16).padStart(2, '0')).join('');
}
/** Rengin açıklığını, verilen zemine karşı istenen karşıtlığa ulaşana dek adım adım değiştirir (koyulaştırır ya da açar). */
function reach(hex: string, against: string, ratio: number, step: number) {
  const [h, s, l0] = toHsl(rgbOf(hex));
  let l = l0, out = hex;
  while (contrast(out, against) < ratio && l > 0 && l < 1) {
    l = Math.min(1, Math.max(0, l + step));
    out = toHex([h, s, l]);
  }
  return out;
}
/** Seçilen rengin açık ve koyu düzendeki tonları. Özel renkte: açık düzende beyaz zemine karşı 4,5:1, koyu düzende
 *  koyu zemine karşı 6:1 karşıtlık sağlanır (gerekirse ton koyulaştırılır ya da açılır). Sitenin kendi vurgu rengi
 *  (Site → Görünüm) zemini beyazdan biraz koyu olduğu ve temayla değiştiği için `light` ve `dark` zeminlerine karşı hesaplanır. */
export function accentTones(page: Pick<MaintenancePage, 'accent' | 'customColor'>, light = '#ffffff', dark = '#0b0d12') {
  if (page.accent !== 'custom') {
    const a = MAINTENANCE_ACCENTS.find((x) => x.key === page.accent) ?? MAINTENANCE_ACCENTS[0]!;
    return { light: a.light, dark: a.dark };
  }
  const base = HEX.test(page.customColor) ? page.customColor.toLowerCase() : MAINTENANCE_DEFAULTS.customColor;
  // Yüklenen tema açık düzende koyu, koyu düzende açık zemin de kullanabilir: yön zemine göre seçilir.
  const step = (ground: string) => (contrast('#000000', ground) > contrast('#ffffff', ground) ? -0.01 : 0.01);
  return { light: reach(base, light, 4.5, step(light)), dark: reach(base, dark, 6, step(dark)) };
}

/** Konsol şablonunun sözdizimi renkleri: vurgu rengine ve birbirine ton olarak en uzak iki bölüm rengi. Metinler vurgu
 *  renginde yazıldığı için hangi renk seçilirse seçilsin anahtar sözcükler ve sayılar ondan ayrışır. */
export function syntaxTones(accent: string) {
  const hue = (hex: string) => toHsl(rgbOf(hex))[0];
  const far = (a: string, b: string) => { const d = Math.abs(hue(a) - hue(b)); return Math.min(d, 360 - d); };
  const best = (from: string[]) => [...MAINTENANCE_ACCENTS].sort((a, b) => Math.min(...from.map((f) => far(b.light, f))) - Math.min(...from.map((f) => far(a.light, f))))[0]!;
  const keyword = best([accent]);
  return { keyword, number: best([accent, keyword.light]) };
}

/** Panelin tarih alanı (sitenin saat dilimiyle, "2026-12-15T18:00") ile kayıt (ISO) arasında çeviri. */
export const untilToInput = (iso: string) => (iso ? zonedInput(new Date(iso)) : '');
export const inputToUntil = (local: string) => (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local) ? zoned(`${local}:00`).toISOString() : '');
