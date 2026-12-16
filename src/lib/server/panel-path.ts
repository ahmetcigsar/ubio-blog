// Panel adresinin ayarı (Güvenlik → Panel adresi). Değer `settings` tablosunda `adminPath` anahtarındadır; yoksa /admin.
// Adres değişince eski adres oturumu olmayan herkese 404 verir; unutulursa sunucu açılırken günlüğe yazılır.
import { pt } from '../pt';
import { ADMIN_SEGMENT_PATTERN, DEFAULT_ADMIN_SEGMENT, LEGACY_ADMIN, adminBase, setAdminBase } from '../admin-path';
import { allLanguages, reservedSegments } from '../i18n';
import { defaultLocale } from '../locale';
import { categorySlug, listCategories } from './categories';
import { setSetting } from './content';
import { env } from './env';
import { UserError } from './http';
import { listCustomPages } from './pages';
import { getSetting } from './site-settings';

const KEY = 'adminPath';

export class PanelPathError extends UserError {}

/** Kayıtlı adres sözcüğü: "admin", "ofis"… Bozuk bir değer varsayılana düşer. */
export function adminSegment() {
  const v = getSetting(KEY);
  return v && ADMIN_SEGMENT_PATTERN.test(v) ? v : DEFAULT_ADMIN_SEGMENT;
}

/** Bellekteki adresi ayarla eşitler; ara katman her istekte çağırır (tek satırlık okuma). */
export function syncAdminBase() {
  try {
    setAdminBase(adminSegment());
  } catch {
    // Veritabanı henüz hazır değilse (ilk göçten önce) varsayılan adres kalır.
  }
  return adminBase();
}

/** Sunucu açılırken panelin adresi günlüğe yazılır: değiştirilen adresi unutan kişi buradan bulur. */
export function announcePanelPath() {
  const base = syncAdminBase();
  if (base !== `/${DEFAULT_ADMIN_SEGMENT}`) console.log(`[panel] Admin panel: ${env.siteUrl}${base}`);
}

/** Girilen metni adres sözcüğüne indirger: baştaki ve sondaki / ile boşluklar atılır, harfler küçültülür. */
export const cleanSegment = (input: unknown) => String(input ?? '').trim().replace(/^\/+|\/+$/g, '').toLowerCase();

/** Adresin kullanılabilir olup olmadığı: sitenin kendi adresleri, kategoriler ve sayfalar ayrılmıştır. */
function check(segment: string) {
  if (!ADMIN_SEGMENT_PATTERN.test(segment))
    throw new PanelPathError(pt('The address must be 3–40 characters; it can contain only lowercase letters, digits and hyphens, and cannot start or end with a hyphen.'));
  if (`/${segment}` === LEGACY_ADMIN) throw new PanelPathError(pt('“yonetim” is the panel’s old address and cannot be used; choose another one.'));
  // Panelin şimdiki adresi ve varsayılanı da ayrılmış sözcüklerdendir; onlar burada engel değildir.
  const own = new Set([DEFAULT_ADMIN_SEGMENT, adminSegment()]);
  const reserved = [defaultLocale(), ...allLanguages().map((l) => l.code)].some((l) => !own.has(segment) && reservedSegments(l).has(segment));
  if (reserved) throw new PanelPathError(pt('“{segment}” is the address of one of the site’s own pages; choose another one.', { segment }));
  const cat = listCategories().find((c) => [defaultLocale(), ...allLanguages().map((l) => l.code)].some((l) => categorySlug(c, l) === segment));
  if (cat) throw new PanelPathError(pt('The address “{segment}” is used by the collection “{title}”.', { segment, title: cat.title }));
  if (listCustomPages().some((p) => p.slug === segment)) throw new PanelPathError(pt('There is a page at “{segment}” (Panel → Pages).', { segment }));
}

/** Yeni adresi kaydeder ve hemen geçerli kılar. Değişmediyse false döner. */
export function saveAdminSegment(input: unknown) {
  const segment = cleanSegment(input);
  check(segment);
  if (segment === adminSegment()) return false;
  setSetting(KEY, segment === DEFAULT_ADMIN_SEGMENT ? '' : segment);
  setAdminBase(segment);
  return true;
}
