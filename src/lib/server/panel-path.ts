// Panel adresinin ayarı (Güvenlik → Panel adresi). Değer `settings` tablosunda `adminPath` anahtarındadır; yoksa /admin.
// Adres değişince eski adres oturumu olmayan herkese 404 verir; unutulursa sunucu açılırken günlüğe yazılır.
import { ADMIN_SEGMENT_PATTERN, DEFAULT_ADMIN_SEGMENT, INTERNAL_ADMIN, adminBase, setAdminBase } from '../admin-path';
import { allLanguages, reservedSegments } from '../i18n';
import { DEFAULT_LOCALE } from '../locale';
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
  if (base !== `/${DEFAULT_ADMIN_SEGMENT}`) console.log(`[panel] Yönetim paneli: ${env.siteUrl}${base}`);
}

/** Girilen metni adres sözcüğüne indirger: baştaki ve sondaki / ile boşluklar atılır, harfler küçültülür. */
export const cleanSegment = (input: unknown) => String(input ?? '').trim().replace(/^\/+|\/+$/g, '').toLowerCase();

/** Adresin kullanılabilir olup olmadığı: sitenin kendi adresleri, kategoriler ve sayfalar ayrılmıştır. */
function check(segment: string) {
  if (!ADMIN_SEGMENT_PATTERN.test(segment))
    throw new PanelPathError('Adres 3–40 karakter olmalı; yalnızca küçük harf, rakam ve tire içerebilir, tireyle başlayıp bitemez.');
  if (`/${segment}` === INTERNAL_ADMIN) throw new PanelPathError('“yonetim” panelin eski adresidir ve kullanılamaz; başka bir adres seçin.');
  // Panelin şimdiki adresi ve varsayılanı da ayrılmış sözcüklerdendir; onlar burada engel değildir.
  const own = new Set([DEFAULT_ADMIN_SEGMENT, adminSegment()]);
  const reserved = [DEFAULT_LOCALE, ...allLanguages().map((l) => l.code)].some((l) => !own.has(segment) && reservedSegments(l).has(segment));
  if (reserved) throw new PanelPathError(`“${segment}” sitenin kendi sayfalarından birinin adresi; başka bir adres seçin.`);
  const cat = listCategories().find((c) => [DEFAULT_LOCALE, ...allLanguages().map((l) => l.code)].some((l) => categorySlug(c, l) === segment));
  if (cat) throw new PanelPathError(`“${segment}” adresi “${cat.title}” kategorisinde kullanılıyor.`);
  if (listCustomPages().some((p) => p.slug === segment)) throw new PanelPathError(`“${segment}” adresinde bir sayfa var (Panel → Sayfalar).`);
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
