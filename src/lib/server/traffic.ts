// Çerezsiz, kişisel veri tutmayan sayaçlar: sayfa görüntülemeleri ve bağlantı tıklamaları.
// Yalnızca "hangi adres, hangi gün, kaç kez" saklanır; IP, tarayıcı ya da ziyaretçi kimliği yazılmaz.
// Sayım tarayıcıdan gelen küçük bir bildirimle yapılır (bkz. fx.ts): sayfalar önbellekten sunulsa da sayılır,
// betik çalıştırmayan botlar sayılmaz.
import { and, desc, eq, gte, inArray, lt, sql, sum } from 'drizzle-orm';
import { db, schema } from '../../db';
import { CLICK_SOURCES, type ClickSource, type Locale } from '../../db/schema';
import { toInputDate } from '../format';
import { locales, normalizePath, path, ROUTE_KEYS } from '../i18n';
import { livePages, pagePaths } from './pages';
import { search } from './search';
import { keepDays } from './site-settings';
import { hmac, limitIp } from './security';

const { downloadSources, pageViews, linkClicks, linkClickSources, links, referrers, searchTerms } = schema;

/** İstanbul saatine göre gün: 2026-12-10 */
export const dayOf = (d = new Date()) => toInputDate(d);
/** Sayaçların sakladığı en uzun geçmiş (gün): daha eskisi her gün silinir. */
export const counterDays = () => keepDays('counters');
export const daysAgo = (n: number) => dayOf(new Date(Date.now() - n * 86_400_000));
/** `days` günlük dönemin, `offset` gün önce biten aralığa göre sorgu koşulu (offset 0: bugün dahil son `days` gün). */
const between = (col: typeof pageViews.day | typeof linkClicks.day, days: number, offset = 0) =>
  and(gte(col, daysAgo(days - 1 + offset)), offset ? lt(col, daysAgo(offset - 1)) : undefined);

const BOT = /bot|crawl|spider|slurp|headless|lighthouse|preview|monitor|curl|wget|python|scrapy|facebookexternalhit/i;
export const looksLikeBot = (ua: string | null) => !ua || BOT.test(ua);

/** Sitenin bölüm adresleri (bütün açık dillerde). Sayaç yalnızca bunların altındaki sayfaları sayar.
 *  Diller panelden açılıp kapatıldığından her seferinde hesaplanır (diller ve sözlükler bellekte). */
const bases = () => locales().flatMap((l) => [path(l, 'home'), ...ROUTE_KEYS.map((k) => path(l, k))]).filter((b) => b !== '/');
/** Panelden eklenen sayfalar kendi adresleriyle tanınır: kök düzeyindedirler, bir bölümün altında değil. */
const isSitePage = (p: string) => livePages().some((x) => Object.values(pagePaths(x)).includes(p));
const knownPath = (p: string) => p === '/' || bases().some((b) => p === b || p.startsWith(`${b}/`)) || isSitePage(p);
/** Bir günde ilk kez görülen adres sayısının üst sınırı: uydurma adreslerle tablo şişirilemesin. */
const NEW_PATHS_PER_DAY = 3000;
let newToday = { day: '', n: 0 };

/** Sitenin bir sayfasının adresi (sondaki eğik çizgi atılmış); değilse null. */
export function pagePath(rawPath: string) {
  if (rawPath.length > 1000) return null;
  const p = normalizePath(rawPath);
  // Yalnızca sitenin kendi sayfa adresleri: harf, rakam, tire ve eğik çizgi (büyük harf yalnızca pt-BR gibi dil kodları için);
  // Latin dışı harfler yüzde kodlamasıyla gelir.
  return /^\/(?:[a-zA-Z0-9\-/]|%[0-9A-F]{2}){0,500}$/.test(p) && knownPath(p) ? p : null;
}

let lastPrune = 0;
/** Sayfa görüntülemesini sayar; adres sitenin bir sayfası değilse (ya da günlük sınır dolduysa) false döner. */
export function recordView(rawPath: string): boolean {
  const p = pagePath(rawPath);
  if (!p) return false;
  const day = dayOf();
  if (newToday.day !== day) newToday = { day, n: 0 };
  if (!db.select({ n: pageViews.n }).from(pageViews).where(and(eq(pageViews.path, p), eq(pageViews.day, day))).get()) {
    if (newToday.n >= NEW_PATHS_PER_DAY) return false;
    newToday.n++;
  }
  db.insert(pageViews).values({ path: p, day, n: 1 }).onConflictDoUpdate({ target: [pageViews.path, pageViews.day], set: { n: sql`${pageViews.n} + 1` } }).run();
  // Günde bir kez: saklama süresi dolan günlük sayılar silinir.
  if (Date.now() - lastPrune > 86_400_000) {
    lastPrune = Date.now();
    const oldest = daysAgo(counterDays());
    for (const t of [pageViews, linkClicks, linkClickSources, referrers, searchTerms, downloadSources]) db.delete(t).where(lt(t.day, oldest)).run();
  }
  return true;
}

/** Ziyaretçinin tıklamasını sayar; aynı ziyaretçi (aynı bağlantı ve tarayıcı) aynı bağlantıya bir gün içinde yeniden
 *  tıklarsa sayılmaz: sayaç tek kişinin art arda tıklamasıyla şişmesin. Kimin tıkladığı saklanmaz: adres yalnızca
 *  bellekte, hız sınırı gibi tutulur (bkz. downloads countVisit). */
export function recordVisitClick(linkId: number, visitor: { ip: string; userAgent: string | null }, source?: unknown) {
  if (!Number.isInteger(linkId) || linkId <= 0) return;
  const browser = hmac(`tik:ua:${visitor.userAgent ?? ''}`).slice(0, 16);
  if (limitIp(`tik:${linkId}:${browser}`, visitor.ip, 1, 86_400_000)) recordClick(linkId, clickSource(source));
}

/** Tarayıcıdan gelen kaynak adı; tanınmayan değer "other" sayılır. */
export const clickSource = (v: unknown): ClickSource => (CLICK_SOURCES as readonly unknown[]).includes(v) ? (v as ClickSource) : 'other';

/** Tıklamayı toplam, gün ve geldiği yer (ana sayfa, alt bilgi, Bağlantılar sayfası, kısa adres…) olarak sayar. */
export function recordClick(linkId: number, source: ClickSource = 'other') {
  if (!Number.isInteger(linkId) || linkId <= 0) return;
  const hit = db.update(links).set({ clicks: sql`${links.clicks} + 1` }).where(eq(links.id, linkId)).returning({ id: links.id }).get();
  if (!hit) return;
  const day = dayOf();
  db.insert(linkClicks).values({ linkId, day, n: 1 }).onConflictDoUpdate({ target: [linkClicks.linkId, linkClicks.day], set: { n: sql`${linkClicks.n} + 1` } }).run();
  db.insert(linkClickSources).values({ linkId, day, source, n: 1 }).onConflictDoUpdate({ target: [linkClickSources.linkId, linkClickSources.day, linkClickSources.source], set: { n: sql`${linkClickSources.n} + 1` } }).run();
}

/** Uydurma alan adı ya da sözcüklerle tablo şişirilemesin: günde ilk kez görülen satır sayısı sınırlıdır. */
const NEW_ROWS_PER_DAY = 500;
const fresh = { referrers: { day: '', n: 0 }, searchTerms: { day: '', n: 0 } };
function roomFor(kind: keyof typeof fresh, day: string) {
  if (fresh[kind].day !== day) fresh[kind] = { day, n: 0 };
  return fresh[kind].n++ < NEW_ROWS_PER_DAY;
}

/** Yönlendiren sitenin alan adı: "https://www.news.example.com/x" → news.example.com. Alan adı değilse null. */
export function referrerHost(raw: unknown) {
  if (typeof raw !== 'string') return null;
  const host = raw.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/[/?#:].*$/, '').replace(/^(www|m|l|lm|out)\./, '');
  return host.length <= 100 && /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z][a-z0-9-]+$/.test(host) ? host : null;
}
/** Ziyaretçi gönderen site: yalnızca alan adı ve gün; açılan sayfa saklanmaz. */
export function recordReferrer(raw: unknown) {
  const host = referrerHost(raw);
  if (!host) return;
  const day = dayOf();
  if (!db.select({ n: referrers.n }).from(referrers).where(and(eq(referrers.host, host), eq(referrers.day, day))).get() && !roomFor('referrers', day)) return;
  db.insert(referrers).values({ host, day, n: 1 }).onConflictDoUpdate({ target: [referrers.host, referrers.day], set: { n: sql`${referrers.n} + 1` } }).run();
}

/** Sitede yapılan arama. Kişisel bilgi olabilecek sorgu (e-posta adresi, uzun numara) saklanmaz. */
export function recordSearch(raw: unknown, locale: Locale) {
  if (typeof raw !== 'string') return;
  const term = raw.replace(/\s+/g, ' ').trim().toLocaleLowerCase(locale);
  if (term.length < 2 || term.length > 60 || term.includes('@') || term.replace(/\D/g, '').length > 6) return;
  const day = dayOf();
  if (!db.select({ n: searchTerms.n }).from(searchTerms).where(and(eq(searchTerms.term, term), eq(searchTerms.day, day))).get() && !roomFor('searchTerms', day)) return;
  const results = search(locale, term).total;
  db.insert(searchTerms).values({ term, day, n: 1, results }).onConflictDoUpdate({ target: [searchTerms.term, searchTerms.day], set: { n: sql`${searchTerms.n} + 1`, results } }).run();
}

/** Son `days` günde en çok ziyaretçi gönderen siteler. */
export const topReferrers = (days = 30, limit = 10) =>
  db.select({ label: referrers.host, n: sum(referrers.n) }).from(referrers).where(gte(referrers.day, daysAgo(days - 1))).groupBy(referrers.host).orderBy(desc(sum(referrers.n)), referrers.host).limit(limit).all()
    .map((r) => ({ label: r.label, n: Number(r.n ?? 0) }));

/** Son `days` günde en çok aranan sözcükler. `results`: son aramada çıkan sonuç sayısı. */
export function topSearches(days = 30, limit = 10) {
  const map = new Map<string, { label: string; n: number; results: number }>();
  for (const r of db.select().from(searchTerms).where(gte(searchTerms.day, daysAgo(days - 1))).orderBy(searchTerms.day).all()) map.set(r.term, { label: r.term, n: (map.get(r.term)?.n ?? 0) + r.n, results: r.results });
  // Sonuç vermeyenler önce değil, sayıya göre; sayfada işaretlenir.
  return [...map.values()].sort((a, b) => b.n - a.n || a.label.localeCompare(b.label)).slice(0, limit);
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

/** Bağlantı başına son `days` günün günlük tıklamaları (boş günler sıfır), eskiden yeniye. */
export function clicksByLinkDay(days = 30) {
  const index = new Map(Array.from({ length: days }, (_, i) => [daysAgo(days - 1 - i), i]));
  const out = new Map<number, number[]>();
  for (const r of db.select().from(linkClicks).where(gte(linkClicks.day, daysAgo(days - 1))).all()) {
    const i = index.get(r.day);
    if (i === undefined) continue;
    const list = out.get(r.linkId) ?? Array.from({ length: days }, () => 0);
    list[i] = r.n;
    out.set(r.linkId, list);
  }
  return out;
}

/** Bağlantı başına son `days` günde tıklamaların geldiği yerler. */
export function clicksBySource(days = 30) {
  const rows = db
    .select({ linkId: linkClickSources.linkId, source: linkClickSources.source, n: sum(linkClickSources.n) })
    .from(linkClickSources)
    .where(gte(linkClickSources.day, daysAgo(days - 1)))
    .groupBy(linkClickSources.linkId, linkClickSources.source)
    .all();
  const out = new Map<number, Partial<Record<ClickSource, number>>>();
  for (const r of rows) out.set(r.linkId, { ...out.get(r.linkId), [r.source]: Number(r.n ?? 0) });
  return out;
}

/** Bir sayfanın (bütün dillerdeki adresleriyle) son `days` gündeki görüntülenmesi. */
export function viewsOfRoute(key: (typeof ROUTE_KEYS)[number], days = 30) {
  const paths = locales().map((l) => path(l, key));
  const since = daysAgo(days - 1);
  return Number(db.select({ n: sum(pageViews.n) }).from(pageViews).where(and(inArray(pageViews.path, paths), gte(pageViews.day, since))).get()?.n ?? 0);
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
