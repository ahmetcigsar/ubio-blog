// Panelin adresi. Sayfa dosyaları src/pages/yonetim altında durur (iç adres); ziyaretçinin gördüğü adres ayardan gelir:
// varsayılan /admin, Güvenlik sayfasından değiştirilir. Ara katman dış adresi iç adrese yeniden yazar (bkz. middleware).
// Bu dosya veritabanına dokunmaz: tarayıcıdaki panel bileşenleri de kullanır.

/** Sayfa dosyalarının durduğu yol. Adres çubuğunda görünmez. */
export const INTERNAL_ADMIN = '/yonetim';
export const DEFAULT_ADMIN_SEGMENT = 'admin';
/** Adres sözcüğünün biçimi: 3–40 karakter; küçük harf, rakam ve tire; tireyle başlamaz ve bitmez. */
export const ADMIN_SEGMENT_PATTERN = /^[a-z0-9](?:[a-z0-9-]{1,38})[a-z0-9]$/;

// Sunucuda süreç genelinde tek değer: açılışta, her istekte ve ayar kaydedilince eşitlenir (bkz. server/panel-path).
let base = `/${DEFAULT_ADMIN_SEGMENT}`;
export function setAdminBase(segment: string) {
  base = `/${segment}`;
}

/** Panelin kökü: /admin. Tarayıcıda <html data-admin> özniteliğinden okunur (bkz. layouts/Admin.astro). */
export const adminBase = (): string => (typeof document !== 'undefined' && document.documentElement.dataset.admin) || base;

/** Panel içi adres: adm('/yazilar') → /admin/yazilar · adm() → /admin */
export const adm = (sub = ''): string => adminBase() + sub;

/** Adres varsayılandan farklı mı: farklıysa ziyaretçiye giden hiçbir yanıtta geçmemelidir. */
export const isCustomAdmin = () => adminBase() !== `/${DEFAULT_ADMIN_SEGMENT}`;

const under = (pathname: string, root: string) => pathname === root || pathname.startsWith(`${root}/`);

/** Dış adresin iç karşılığı: /admin/yazilar → /yonetim/yazilar. Panel adresi değilse null. */
export function toInternalAdmin(pathname: string): string | null {
  const root = adminBase();
  return under(pathname, root) ? INTERNAL_ADMIN + pathname.slice(root.length) : null;
}

/** İç adresin (ya da eski /yonetim adresinin) dış karşılığı: /yonetim/yazilar → /admin/yazilar. Değilse null. */
export function fromInternalAdmin(pathname: string): string | null {
  return under(pathname, INTERNAL_ADMIN) ? adminBase() + pathname.slice(INTERNAL_ADMIN.length) : null;
}
