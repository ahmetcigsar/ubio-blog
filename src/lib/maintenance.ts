// Bakım modu: bakım sayfasının şablonları ve ayarları. Açık/kapalı durumu sitenin erişim durumudur (siteMode);
// sayfanın görünümü `settings` tablosunda `maintenancePage` satırında JSON, başlık ve not dile göre
// maintenanceHead / maintenance (.en, .de…) satırlarında tutulur.
// Bu dosya hem sunucuda hem paneldeki React adacıklarında kullanılır: sunucuya özgü bir şey içe aktarmayın.

export type MaintenanceTemplate = 'minimal' | 'maximal' | 'futuristic';

export const MAINTENANCE_TEMPLATES: { key: MaintenanceTemplate; label: string; text: string }[] = [
  { key: 'minimal', label: 'Minimalist', text: 'Yazı ve başlangıçtan dönüşe uzanan bir zaman çizgisi.' },
  { key: 'maximal', label: 'Maksimalist', text: 'Vurgu renginde dev alan, kalan saat, marka kartları.' },
  { key: 'futuristic', label: 'Fütüristik', text: 'Gece mavisi uzay, ilerlemeyi gösteren yörünge.' },
];

/** Vurgu renkleri: sitenin bölüm renkleri (açık ve koyu düzendeki değerleriyle). */
export type MaintenanceAccent = 'write' | 'signal' | 'listen' | 'watch' | 'read';
export const MAINTENANCE_ACCENTS: { key: MaintenanceAccent; label: string; light: string; dark: string }[] = [
  { key: 'write', label: 'Mavi', light: '#3654f5', dark: '#7089ff' },
  { key: 'signal', label: 'Camgöbeği', light: '#0a7ea6', dark: '#4ad8ff' },
  { key: 'listen', label: 'Mor', light: '#7a35ea', dark: '#b787ff' },
  { key: 'watch', label: 'Pembe', light: '#d4175f', dark: '#ff5c9b' },
  { key: 'read', label: 'Nane', light: '#037f5d', dark: '#36e2b1' },
];

/** Renk düzeni: ziyaretçinin sistemine uyar ya da sabittir. Fütüristik tema her zaman koyudur. */
export type MaintenanceScheme = 'auto' | 'light' | 'dark';
/** Yazı tipi: cihazın kendi yazı tipi (dosya inmez) ya da sitenin yazı tipi (Mona Sans, ~100 KB). */
export type MaintenanceFont = 'system' | 'site';

export interface MaintenancePage {
  template: MaintenanceTemplate;
  accent: MaintenanceAccent;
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
}

export const MAINTENANCE_DEFAULTS: MaintenancePage = { template: 'minimal', accent: 'write', scheme: 'auto', font: 'system', avatar: true, until: '', autoOpen: false, socials: true };
export const MAINTENANCE_LIMITS = { head: 80, text: 300 };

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
    accent: pick(i.accent, MAINTENANCE_ACCENTS.map((a) => a.key), base.accent),
    scheme: pick(i.scheme, ['auto', 'light', 'dark'] as const, base.scheme),
    font: pick(i.font, ['system', 'site'] as const, base.font),
    avatar: typeof i.avatar === 'boolean' ? i.avatar : base.avatar,
    until,
    autoOpen: typeof i.autoOpen === 'boolean' ? i.autoOpen : base.autoOpen,
    socials: typeof i.socials === 'boolean' ? i.socials : base.socials,
  };
}

/** Panelin tarih alanı (İstanbul saati, "2026-12-15T18:00") ile kayıt (ISO) arasında çeviri. İstanbul 2016'dan beri UTC+3. */
export const untilToInput = (iso: string) => (iso ? new Date(new Date(iso).getTime() + 3 * 3600_000).toISOString().slice(0, 16) : '');
export const inputToUntil = (local: string) => (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local) ? new Date(`${local}:00+03:00`).toISOString() : '');
