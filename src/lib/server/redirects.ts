// Yönlendirmeler ve 404 izleyici.
// - Kendiliğinden oluşanlar: adresi değişen yazı, kayıt ve kategorilerin eski adresleri (301). Yalnızca eski adres
//   artık bulunamadığında devreye girer.
// - Elle eklenenler (SEO → Yönlendirmeler): 301, 302, 307 ya da 410. Sayfa var olsa da önce bunlara bakılır.
import { pt } from '../pt';
import { toInternalAdmin } from '../admin-path';
import { UserError } from './http';
import { and, desc, eq, lt, sql } from 'drizzle-orm';
import { db, schema } from '../../db';
import { defaultLocale, isLocale, normalizePath } from '../i18n';
import { saveSeo, seoConfig, storedSeo } from './seo-config';
import { cleanPath, matchesPattern, wildcardMatches, wildcardTarget } from '../seo-rules';

const { redirects, notFoundLog } = schema;

export type RedirectCode = 301 | 302 | 307 | 410;
export const REDIRECT_CODES: RedirectCode[] = [301, 302, 307, 410];
export const REDIRECT_LABEL: Record<RedirectCode, string> = { get 301() { return pt('301 Permanent'); }, get 302() { return pt('302 Temporary'); }, get 307() { return pt('307 Temporary (keeps the method)'); }, get 410() { return pt('410 Removed'); } };
export type Redirect = typeof redirects.$inferSelect;
export interface Resolved { to: string; code: RedirectCode; from: string }

// Elle eklenen yönlendirmeler her istekte sorulur: bellekte tutulur, değişince tazelenir.
let manualCache: Map<string, Redirect> | null = null;
const manualMap = () => (manualCache ??= new Map(db.select().from(redirects).where(eq(redirects.manual, true)).all().map((r) => [r.fromPath, r])));
const refresh = () => void (manualCache = null);
/** Hedefler toplu değişince (varsayılan dil değişikliği) bellekteki liste boşaltılır. */
export const forgetRedirects = refresh;

export function addRedirect(from: string, to: string) {
  if (!from || !to || from === to) return;
  // Yeni adres bir zamanlar başka bir yere yönleniyorduysa artık gerçek bir sayfadır.
  db.delete(redirects).where(eq(redirects.fromPath, to)).run();
  // Daha eski adresler zincir oluşturmasın: doğrudan yeni adrese çevrilir.
  db.update(redirects).set({ toPath: to }).where(eq(redirects.toPath, from)).run();
  db.insert(redirects).values({ fromPath: from, toPath: to }).onConflictDoUpdate({ target: redirects.fromPath, set: { toPath: to, code: 301 } }).run();
  refresh();
}

/** Silinen bir sayfaya giden yönlendirmeler de kaldırılır (yoksa 404'e yönlendirirdi). */
export function dropRedirectsTo(to: string) {
  db.delete(redirects).where(and(eq(redirects.toPath, to), eq(redirects.manual, false))).run();
}

/** Bir adres yeniden gerçek bir sayfa olduğunda oradan çıkan eski (kendiliğinden oluşmuş) yönlendirme kaldırılır. */
export function dropRedirectsFrom(from: string) {
  db.delete(redirects).where(and(eq(redirects.fromPath, from), eq(redirects.manual, false))).run();
}

const findRedirect = (from: string) => db.select().from(redirects).where(eq(redirects.fromPath, from)).get() ?? null;
const resolved = (r: Redirect, to = r.toPath): Resolved => ({ to, code: (REDIRECT_CODES.includes(r.code as RedirectCode) ? r.code : 301) as RedirectCode, from: r.fromPath });

/** Elle eklenmiş yönlendirme: sayfa var olsa da uygulanır. Tam eşleşme yoksa `*` ile biten kaynaklar denenir
 *  (en uzun ön ek kazanır): `/eski/*` → `/yeni/*` adresin geri kalanını taşır, `/eski/*` → `/yeni` hepsini oraya götürür.
 *  `/eski/*` adresin kendisini (`/eski`) de kapsar. */
export function manualRedirect(pathname: string): Resolved | null {
  const map = manualMap();
  const r = map.get(pathname);
  if (r) return resolved(r);
  let best: Redirect | null = null;
  for (const row of map.values()) if (wildcardMatches(row.fromPath, pathname) && (!best || row.fromPath.length > best.fromPath.length)) best = row;
  return best ? resolved(best, wildcardTarget(best.fromPath, best.toPath, pathname)) : null;
}

/** Bulunamayan adresin gideceği yer. Tam eşleşme yoksa ön ek denenir: adresi değişen bir kategorinin
 *  kayıt sayfaları (/eski-ad/kayit) tek bir yönlendirme satırıyla yeni adrese (/yeni-ad/kayit) taşınır. */
export function resolveRedirect(pathname: string): Resolved | null {
  const exact = findRedirect(pathname);
  if (exact) return resolved(exact);
  // Dil ön eki (/en, /de) varsa kategori adresi ikinci parçadır.
  const segs = pathname.split('/').filter(Boolean);
  const head = segs[0] && segs[0] !== defaultLocale() && isLocale(segs[0]) ? 2 : 1;
  if (segs.length <= head) return null;
  const from = `/${segs.slice(0, head).join('/')}`;
  const base = findRedirect(from);
  // Ön ek yalnızca kendiliğinden oluşan (kategori adresi) yönlendirmelerde geçerlidir.
  return base && !base.manual && base.code !== 410 ? resolved(base, base.toPath + pathname.slice(from.length)) : null;
}

/** Yönlendirmenin kullanıldığını sayar. */
export function countHit(from: string) {
  db.update(redirects).set({ hits: sql`${redirects.hits} + 1`, lastHitAt: new Date() }).where(eq(redirects.fromPath, from)).run();
}

// --- Yönetim: SEO → Yönlendirmeler ---

export class RedirectError extends UserError {}

/** Kaynak adres (bkz. cleanPath); Latin dışı harfler istekle gelen adresteki gibi kodlanır. */
export const cleanSource = (raw: string) => normalizePath(cleanPath(raw));

/** Hedef: sitedeki bir yol ya da başka bir sitenin tam adresi. */
export function cleanTarget(raw: string) {
  const s = raw.trim().slice(0, 1000);
  if (!s) return '';
  if (/^https?:\/\//.test(s)) {
    try {
      return new URL(s).toString();
    } catch {
      throw new RedirectError(pt('The target address is not valid.'));
    }
  }
  return cleanSource(s);
}

export const listRedirects = () => db.select().from(redirects).orderBy(desc(redirects.manual), desc(redirects.createdAt)).all();

export function saveRedirect(input: { from?: unknown; to?: unknown; code?: unknown }, original?: string | null) {
  const from = cleanSource(String(input.from ?? ''));
  const code = Number(input.code) as RedirectCode;
  if (!REDIRECT_CODES.includes(code)) throw new RedirectError(pt('Choose the redirect type.'));
  const to = code === 410 ? '' : cleanTarget(String(input.to ?? ''));
  if (from === '/' ) throw new RedirectError(pt('The home page cannot be redirected.'));
  if (/^\/(admin|yonetim|api)(\/|$)/.test(from) || toInternalAdmin(from) !== null) throw new RedirectError(pt('Admin and API addresses cannot be redirected.'));
  if (code !== 410 && !to) throw new RedirectError(pt('Enter the target address.'));
  if (to === from) throw new RedirectError(pt('The source and target cannot be the same.'));
  if (from === '/*') throw new RedirectError(pt('The whole site cannot be redirected.'));
  if (to.endsWith('*') && !from.endsWith('*')) throw new RedirectError(pt('A * in the target can be used only if the source also ends with * (e.g. /old/* → /new/*).'));
  if (to.endsWith('*') && to.startsWith('http')) throw new RedirectError(pt('A * cannot be used in a target on another site.'));
  if (from.endsWith('*') && !to.startsWith('http') && to.replace(/\*$/, '').startsWith(from.slice(0, -1))) throw new RedirectError(pt('The target cannot be one of the addresses the source covers (it would loop).'));
  // Hedef başka bir yönlendirmenin kaynağıysa zincir olur: ziyaretçi iki kez yönlendirilir.
  const chain = to && !to.startsWith('http') && !to.endsWith('*') ? findRedirect(to) : null;
  if (chain && chain.fromPath !== original) throw new RedirectError(pt('The target address already redirects to {v1}; redirect straight there.', { v1: chain.toPath || pt('removed (410)') }));
  db.transaction((tx) => {
    if (original && original !== from) tx.delete(redirects).where(eq(redirects.fromPath, original)).run();
    tx.insert(redirects).values({ fromPath: from, toPath: to, code, manual: true })
      .onConflictDoUpdate({ target: redirects.fromPath, set: { toPath: to, code, manual: true } }).run();
    // Yönlendirilen adres artık 404 listesinde beklemesin.
    tx.delete(notFoundLog).where(eq(notFoundLog.path, from)).run();
  });
  if (from.endsWith('*')) purgeIgnored(from);
  refresh();
  return from;
}

export function deleteRedirect(from: string) {
  const row = findRedirect(from);
  if (!row) return null;
  db.delete(redirects).where(eq(redirects.fromPath, from)).run();
  refresh();
  return row;
}

// --- 404 izleyici ---

const LOG_LIMIT = 2000;
/** Bir günde ilk kez kaydedilen 404 adresi sınırı: uydurma adreslerle (ve tarayıcı kimliği taklit edilerek)
 *  liste gün içinde şişirilemesin. Zaten kayıtlı adreslerin sayacı artmaya devam eder. */
const NEW_PER_DAY = 500;
let newToday = { day: '', n: 0 };
let lastPrune = 0;

/** Açık arayan tarayıcılar ve betikler: arama motoru botları kaydedilir (onların gördüğü 404 önemlidir), bunlar edilmez. */
const SCANNER = /^$|curl|wget|python|go-http|scrapy|libwww|java\/|okhttp|nikto|sqlmap|zgrab|masscan|nmap|httpclient|axios|node-fetch|censys|expanse|seo-tarama/i;

/** Bulunamayan adresi kaydeder (SEO → 404 izleyici açıksa). Yok sayma kalıplarına uyan adresler (wp-login.php gibi
 *  açık taramaları) ve betik/tarayıcı istekleri kaydedilmez; liste sınırlıdır. */
export function logNotFound(pathname: string, referrer: string | null, userAgent: string | null = null) {
  const c = seoConfig();
  if (!c.monitor404) return;
  if (SCANNER.test(userAgent ?? '') || matchesPattern(pathname, c.ignore404)) return;
  const path = pathname.slice(0, 500);
  const ref = referrer?.slice(0, 500) || null;
  const day = new Date().toISOString().slice(0, 10);
  if (newToday.day !== day) newToday = { day, n: 0 };
  if (!db.select({ path: notFoundLog.path }).from(notFoundLog).where(eq(notFoundLog.path, path)).get()) {
    if (newToday.n >= NEW_PER_DAY) return;
    newToday.n++;
  }
  db.insert(notFoundLog).values({ path, referrer: ref })
    .onConflictDoUpdate({ target: notFoundLog.path, set: { hits: sql`${notFoundLog.hits} + 1`, lastSeenAt: new Date(), ...(ref ? { referrer: ref } : {}) } })
    .run();
  // En eski kayıtlar atılır (günde bir kez denetlenir).
  if (Date.now() - lastPrune > 86_400_000) {
    lastPrune = Date.now();
    const edge = db.select({ at: notFoundLog.lastSeenAt }).from(notFoundLog).orderBy(desc(notFoundLog.lastSeenAt)).limit(1).offset(LOG_LIMIT).get();
    if (edge) db.delete(notFoundLog).where(lt(notFoundLog.lastSeenAt, edge.at)).run();
  }
}

export const listNotFound = (limit = 500) => db.select().from(notFoundLog).orderBy(desc(notFoundLog.hits), desc(notFoundLog.lastSeenAt)).limit(limit).all();
export const deleteNotFound = (path: string) => db.delete(notFoundLog).where(eq(notFoundLog.path, path)).run();
export const clearNotFound = () => db.delete(notFoundLog).run();

/** Kalıplara uyan 404 kayıtlarını siler (kalıplar değişince geçmiş gürültü de temizlensin). */
export function purgeIgnored(patterns = storedSeo().ignore404) {
  const gone = db.select({ path: notFoundLog.path }).from(notFoundLog).all().filter((r) => matchesPattern(r.path, patterns));
  for (const r of gone) deleteNotFound(r.path);
  return gone.length;
}

/** Adresi yok sayma listesine ekler ve kaydını siler. */
export function ignoreNotFound(path: string) {
  const current = storedSeo().ignore404;
  if (!matchesPattern(path, current)) saveSeo({ ignore404: [current, path].filter(Boolean).join('\n') });
  deleteNotFound(path);
}
