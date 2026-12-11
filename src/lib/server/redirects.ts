// Adresi değişen sayfaların eski adresleri: ziyaretçi ve arama motorları 301 ile yenisine gider.
import { eq } from 'drizzle-orm';
import { db, schema } from '../../db';
import { DEFAULT_LOCALE, isLocale } from '../i18n';

const { redirects } = schema;

export function addRedirect(from: string, to: string) {
  if (!from || !to || from === to) return;
  // Yeni adres bir zamanlar başka bir yere yönleniyorduysa artık gerçek bir sayfadır.
  db.delete(redirects).where(eq(redirects.fromPath, to)).run();
  // Daha eski adresler zincir oluşturmasın: doğrudan yeni adrese çevrilir.
  db.update(redirects).set({ toPath: to }).where(eq(redirects.toPath, from)).run();
  db.insert(redirects).values({ fromPath: from, toPath: to }).onConflictDoUpdate({ target: redirects.fromPath, set: { toPath: to } }).run();
}

/** Silinen bir sayfaya giden yönlendirmeler de kaldırılır (yoksa 404'e yönlendirirdi). */
export function dropRedirectsTo(to: string) {
  db.delete(redirects).where(eq(redirects.toPath, to)).run();
}

/** Bir adres yeniden gerçek bir sayfa olduğunda oradan çıkan eski yönlendirme kaldırılır. */
export function dropRedirectsFrom(from: string) {
  db.delete(redirects).where(eq(redirects.fromPath, from)).run();
}

export const findRedirect = (from: string) => db.select({ to: redirects.toPath }).from(redirects).where(eq(redirects.fromPath, from)).get()?.to ?? null;

/** Bulunamayan adresin gideceği yer. Tam eşleşme yoksa ön ek denenir: adresi değişen bir kategorinin
 *  kayıt sayfaları (/eski-ad/kayit) tek bir yönlendirme satırıyla yeni adrese (/yeni-ad/kayit) taşınır. */
export function resolveRedirect(pathname: string) {
  const exact = findRedirect(pathname);
  if (exact) return exact;
  // Dil ön eki (/en, /de) varsa kategori adresi ikinci parçadır.
  const segs = pathname.split('/').filter(Boolean);
  const head = segs[0] && segs[0] !== DEFAULT_LOCALE && isLocale(segs[0]) ? 2 : 1;
  if (segs.length <= head) return null;
  const from = `/${segs.slice(0, head).join('/')}`;
  const base = findRedirect(from);
  return base ? base + pathname.slice(from.length) : null;
}
