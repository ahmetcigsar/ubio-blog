// Çerezsiz, kişisel veri tutmayan sayaçlar: sayfa görüntülemeleri ve bağlantı tıklamaları.
// Yalnızca "hangi adres, hangi gün, kaç kez" saklanır; IP, tarayıcı ya da ziyaretçi kimliği yazılmaz.
// Sayım tarayıcıdan gelen küçük bir bildirimle yapılır (bkz. fx.ts): sayfalar önbellekten sunulsa da sayılır,
// betik çalıştırmayan botlar sayılmaz.
import { and, desc, eq, gte, inArray, lt, sql, sum } from 'drizzle-orm';
import { db, schema } from '../../db';
import { toInputDate } from '../format';
import { locales, path, ROUTE_KEYS } from '../i18n';

const { pageViews, linkClicks, links } = schema;

/** İstanbul saatine göre gün: 2026-12-10 */
export const dayOf = (d = new Date()) => toInputDate(d);
/** Sayaçların sakladığı en uzun geçmiş (gün): daha eskisi her gün silinir. */
export const RETENTION_DAYS = 400;
export const daysAgo = (n: number) => dayOf(new Date(Date.now() - n * 86_400_000));
/** `days` günlük dönemin, `offset` gün önce biten aralığa göre sorgu koşulu (offset 0: bugün dahil son `days` gün). */
const between = (col: typeof pageViews.day | typeof linkClicks.day, days: number, offset = 0) =>
  and(gte(col, daysAgo(days - 1 + offset)), offset ? lt(col, daysAgo(offset - 1)) : undefined);

const BOT = /bot|crawl|spider|slurp|headless|lighthouse|preview|monitor|curl|wget|python|scrapy|facebookexternalhit/i;
export const looksLikeBot = (ua: string | null) => !ua || BOT.test(ua);

/** Sitenin bölüm adresleri (bütün açık dillerde). Sayaç yalnızca bunların altındaki sayfaları sayar.
 *  Diller panelden açılıp kapatıldığından her seferinde hesaplanır (diller ve sözlükler bellekte). */
const bases = () => locales().flatMap((l) => [path(l, 'home'), ...ROUTE_KEYS.map((k) => path(l, k))]).filter((b) => b !== '/');
const knownPath = (p: string) => p === '/' || bases().some((b) => p === b || p.startsWith(`${b}/`));
/** Bir günde ilk kez görülen adres sayısının üst sınırı: uydurma adreslerle tablo şişirilemesin. */
const NEW_PATHS_PER_DAY = 3000;
let newToday = { day: '', n: 0 };

let lastPrune = 0;
/** Sayfa görüntülemesini sayar; adres sitenin bir sayfası değilse (ya da günlük sınır dolduysa) false döner. */
export function recordView(rawPath: string): boolean {
  const p = rawPath.replace(/(.)\/$/, '$1');
  // Yalnızca sitenin kendi sayfa adresleri: harf, rakam, tire ve eğik çizgi (büyük harf yalnızca pt-BR gibi dil kodları için).
  if (!/^\/[a-zA-Z0-9\-/]{0,180}$/.test(p) || !knownPath(p)) return false;
  const day = dayOf();
  if (newToday.day !== day) newToday = { day, n: 0 };
  if (!db.select({ n: pageViews.n }).from(pageViews).where(and(eq(pageViews.path, p), eq(pageViews.day, day))).get()) {
    if (newToday.n >= NEW_PATHS_PER_DAY) return false;
    newToday.n++;
  }
  db.insert(pageViews).values({ path: p, day, n: 1 }).onConflictDoUpdate({ target: [pageViews.path, pageViews.day], set: { n: sql`${pageViews.n} + 1` } }).run();
  // Günde bir kez: bir yıldan eski günlük sayılar silinir.
  if (Date.now() - lastPrune > 86_400_000) {
    lastPrune = Date.now();
    db.delete(pageViews).where(lt(pageViews.day, daysAgo(RETENTION_DAYS))).run();
    db.delete(linkClicks).where(lt(linkClicks.day, daysAgo(RETENTION_DAYS))).run();
  }
  return true;
}

export function recordClick(linkId: number) {
  if (!Number.isInteger(linkId) || linkId <= 0) return;
  const hit = db.update(links).set({ clicks: sql`${links.clicks} + 1` }).where(eq(links.id, linkId)).returning({ id: links.id }).get();
  if (!hit) return;
  db.insert(linkClicks).values({ linkId, day: dayOf(), n: 1 }).onConflictDoUpdate({ target: [linkClicks.linkId, linkClicks.day], set: { n: sql`${linkClicks.n} + 1` } }).run();
}

/** Son `days` günün günlük toplamları (boş günler sıfırla doldurulur), eskiden yeniye. */
export function viewsByDay(days = 30) {
  const rows = db
    .select({ day: pageViews.day, n: sum(pageViews.n) })
    .from(pageViews)
    .where(gte(pageViews.day, daysAgo(days - 1)))
    .groupBy(pageViews.day)
    .all();
  const map = new Map(rows.map((r) => [r.day, Number(r.n ?? 0)]));
  return Array.from({ length: days }, (_, i) => {
    const day = daysAgo(days - 1 - i);
    return { day, n: map.get(day) ?? 0 };
  });
}

/** Son `days` günde en çok görüntülenen adresler. */
export function topPages(days = 30, limit = 8) {
  return db
    .select({ path: pageViews.path, n: sum(pageViews.n) })
    .from(pageViews)
    .where(gte(pageViews.day, daysAgo(days - 1)))
    .groupBy(pageViews.path)
    .orderBy(desc(sum(pageViews.n)))
    .limit(limit)
    .all()
    .map((r) => ({ path: r.path, n: Number(r.n ?? 0) }));
}

/** Son `days` günde adres başına görüntüleme (yazı listesinde yazı başına sayı için). */
export function viewsByPath(days = 30, offset = 0) {
  const rows = db.select({ path: pageViews.path, n: sum(pageViews.n) }).from(pageViews).where(between(pageViews.day, days, offset)).groupBy(pageViews.path).all();
  return new Map(rows.map((r) => [r.path, Number(r.n ?? 0)]));
}

export const viewsTotal = (days: number, offset = 0) =>
  Number(
    db
      .select({ n: sum(pageViews.n) })
      .from(pageViews)
      .where(and(gte(pageViews.day, daysAgo(days - 1 + offset)), offset ? lt(pageViews.day, daysAgo(offset - 1)) : undefined))
      .get()?.n ?? 0,
  );

/** Bağlantı başına son `days` gündeki tıklama sayısı. */
export function clicksByLink(days = 30, offset = 0) {
  const rows = db
    .select({ linkId: linkClicks.linkId, n: sum(linkClicks.n) })
    .from(linkClicks)
    .where(between(linkClicks.day, days, offset))
    .groupBy(linkClicks.linkId)
    .all();
  return new Map(rows.map((r) => [r.linkId, Number(r.n ?? 0)]));
}

/** Son `days` günün günlük bağlantı tıklamaları (boş günler sıfırla doldurulur), eskiden yeniye. */
export function clicksByDay(days = 30) {
  const rows = db.select({ day: linkClicks.day, n: sum(linkClicks.n) }).from(linkClicks).where(gte(linkClicks.day, daysAgo(days - 1))).groupBy(linkClicks.day).all();
  const map = new Map(rows.map((r) => [r.day, Number(r.n ?? 0)]));
  return Array.from({ length: days }, (_, i) => {
    const day = daysAgo(days - 1 - i);
    return { day, n: map.get(day) ?? 0 };
  });
}

/** Verilen adreslerin günlük görüntülemeleri (yazı başına ilk hafta hesabı için). */
export function viewsOfPaths(paths: string[]) {
  if (!paths.length) return [];
  return db.select({ path: pageViews.path, day: pageViews.day, n: pageViews.n }).from(pageViews).where(inArray(pageViews.path, paths)).all();
}
