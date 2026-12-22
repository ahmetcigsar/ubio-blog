// Girişin kısa ömürlü durumu (`auth_state` tablosu): deneme sınırları, passkey sınamaları, paroladan sonraki ikinci adım
// ve hatırlanan cihazlar. Bellekte tutulsaydı sunucu yeniden başlayınca, Cloudflare'de ise site her boşta kaldığında
// silinirdi: bekleyen bir saldırgan yeni deneme hakkı kazanır, yavaş onaylanan passkey boşa giderdi.
import { and, asc, count, eq, gt, lt } from 'drizzle-orm';
import { db, schema } from '../../db';
import { hmac, ipLimiter } from './security';

const { authState } = schema;
export type StateKind = (typeof authState.$inferSelect)['kind'];

// Anahtar özetlenir: sınırların anahtarındaki IP adresi düz saklanmaz.
const keyOf = (kind: StateKind, key: string) => hmac(`${kind}:${key}`);

/** Sınır kayıtlarının üst sayısı: çok sayıda adresten gelen istekler tabloyu şişiremez, dolunca en eskiler düşer. Diğer
 *  türler bu yolla silinmez. */
const MAX_LIMITS = 20_000;
let lastSweep = 0;
function sweep(now: number) {
  if (now - lastSweep < 60_000) return;
  lastSweep = now;
  db.delete(authState).where(lt(authState.expiresAt, now)).run();
  const n = db.select({ n: count() }).from(authState).where(eq(authState.kind, 'limit')).get()?.n ?? 0;
  if (n <= MAX_LIMITS) return;
  const edge = db.select({ at: authState.expiresAt }).from(authState).where(eq(authState.kind, 'limit')).orderBy(asc(authState.expiresAt)).limit(1).offset(n - Math.floor(MAX_LIMITS * 0.9)).get();
  if (edge) db.delete(authState).where(and(eq(authState.kind, 'limit'), lt(authState.expiresAt, edge.at))).run();
}

export function putState(kind: StateKind, key: string, value: string, ttlMs: number) {
  const now = Date.now();
  sweep(now);
  const row = { value, expiresAt: now + ttlMs };
  db.insert(authState).values({ key: keyOf(kind, key), kind, ...row }).onConflictDoUpdate({ target: authState.key, set: row }).run();
}
/** Süresi dolmamış değer; yoksa null. */
export const getState = (kind: StateKind, key: string) =>
  db.select({ v: authState.value }).from(authState).where(and(eq(authState.key, keyOf(kind, key)), gt(authState.expiresAt, Date.now()))).get()?.v ?? null;
/** Okur ve siler: ikinci kez okunamaz. */
export function takeState(kind: StateKind, key: string) {
  const v = getState(kind, key);
  dropState(kind, key);
  return v;
}
export const dropState = (kind: StateKind, key: string) => void db.delete(authState).where(eq(authState.key, keyOf(kind, key))).run();
/** Türün bütün kayıtlarını siler; süresi dolmamış olanların sayısını döndürür. */
export const dropAll = (kind: StateKind) => db.delete(authState).where(eq(authState.kind, kind)).returning({ at: authState.expiresAt }).all().filter((r) => r.at > Date.now()).length;
export const countState = (kind: StateKind) => db.select({ n: count() }).from(authState).where(and(eq(authState.kind, kind), gt(authState.expiresAt, Date.now()))).get()?.n ?? 0;

const hitsOf = (key: string, windowMs: number, now: number) => (getState('limit', key) ?? '').split(',').map(Number).filter((t) => t && now - t < windowMs);
/** rateLimit'in kalıcı karşılığı: girişle ilgili sınırlar ile sitenin, sayfaların ve indirmelerin parola denemeleri
 *  bununla sayılır. Sınır doluyken yazma yapılmaz. */
export function loginLimit(key: string, max: number, windowMs: number) {
  const now = Date.now();
  const hits = hitsOf(key, windowMs, now);
  if (hits.length >= max) return false;
  putState('limit', key, [...hits, now].join(','), windowMs);
  return true;
}
export const loginLimitIp = ipLimiter(loginLimit, (key, max, windowMs) => hitsOf(key, windowMs, Date.now()).length >= max);
