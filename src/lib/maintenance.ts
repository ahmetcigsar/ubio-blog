// Bakım modu: bakım sayfasının şablonları ve ayarları. Açık/kapalı durumu sitenin erişim durumudur (siteMode);
// sayfanın görünümü `settings` tablosunda `maintenancePage` satırında JSON, başlık ve not dile göre
// maintenanceHead / maintenance (.en, .de…) satırlarında tutulur.
// Bu dosya hem sunucuda hem paneldeki React adacıklarında kullanılır: sunucuya özgü bir şey içe aktarmayın.

export type MaintenanceTemplate = 'minimal' | 'maximal' | 'futuristic';

export const MAINTENANCE_TEMPLATES: { key: MaintenanceTemplate; label: string; text: string }[] = [
  { key: 'minimal', label: 'Minimalist', text: 'Bol boşluk, tek başlık, sessiz bir nabız.' },
  { key: 'maximal', label: 'Maksimalist', text: 'Renkli karolar, dev sayaç, marka renginde hesaplar.' },
  { key: 'futuristic', label: 'Fütüristik', text: 'Koyu ızgara, parlayan halkalar, ilerleme çubuğu.' },
];

export interface MaintenancePage {
  template: MaintenanceTemplate;
  /** Tahmini dönüş (ISO, UTC); boşsa sayaç ve ilerleme gösterilmez. */
  until: string;
  /** Tahmini dönüş geçince site kendiliğinden açılır. */
  autoOpen: boolean;
  /** Sosyal hesaplar ve bağlantılar sayfada görünür. */
  socials: boolean;
}

export const MAINTENANCE_DEFAULTS: MaintenancePage = { template: 'minimal', until: '', autoOpen: false, socials: true };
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
  return {
    template,
    until,
    autoOpen: typeof i.autoOpen === 'boolean' ? i.autoOpen : base.autoOpen,
    socials: typeof i.socials === 'boolean' ? i.socials : base.socials,
  };
}

/** Panelin tarih alanı (İstanbul saati, "2026-12-15T18:00") ile kayıt (ISO) arasında çeviri. İstanbul 2016'dan beri UTC+3. */
export const untilToInput = (iso: string) => (iso ? new Date(new Date(iso).getTime() + 3 * 3600_000).toISOString().slice(0, 16) : '');
export const inputToUntil = (local: string) => (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local) ? new Date(`${local}:00+03:00`).toISOString() : '');
