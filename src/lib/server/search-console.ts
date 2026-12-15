// Google Search Console: hangi sorguda kaç kez görünüldüğü, tıklandığı ve ortalama sıra. Bir servis hesabıyla
// (GSC_SERVICE_ACCOUNT) günde bir kez çekilir ve `search_queries` tablosuna gün, sayfa ve sorgu başına yazılır.
// Google veriyi 2–3 gün gecikmeyle kesinleştirir: her çalışmada son eksik günler ve son üç gün yeniden çekilir.
import { pt } from '../pt';
import { createSign } from 'node:crypto';
import { and, desc, eq, gte, inArray, lt, sql } from 'drizzle-orm';
import { db, schema } from '../../db';
import { toInputDate } from '../format';
import { isLocale, path } from '../i18n';
import { ctrCurve, foldQuery } from '../seo-rules';
import { getSettings, setSetting } from './content';
import { env } from './env';
import { seoConfig } from './seo-config';
import { startJob } from './seo-jobs';

const { searchQueries } = schema;
const DAY = 86_400_000;
/** Search Console'un sakladığı en uzun geçmiş: 16 ay. */
const RETENTION_DAYS = 480;
/** İlk bağlantıda geriye doğru çekilen gün sayısı; sonra her çalışmada en çok bu kadar gün. */
const BACKFILL_DAYS = 90;
const PER_RUN_DAYS = 30;
const EVERY_MS = 12 * 3600_000;

interface Account { client_email: string; private_key: string }

/** Ortam değişkenindeki servis hesabı (JSON ya da base64 JSON). */
export function gscAccount(): Account | null {
  const raw = env.gscServiceAccount;
  if (!raw) return null;
  for (const text of [raw, (() => { try { return Buffer.from(raw, 'base64').toString('utf8'); } catch { return ''; } })()]) {
    try {
      const j = JSON.parse(text) as Partial<Account>;
      if (j.client_email && j.private_key) return { client_email: j.client_email, private_key: j.private_key.replace(/\\n/g, '\n') };
    } catch {
      /* sıradaki biçim */
    }
  }
  return null;
}

/** Kullanılan mülk: ayarlardaki ya da sitenin alan adı mülkü. */
export const gscProperty = () => seoConfig().searchConsole || `sc-domain:${new URL(env.siteUrl).hostname}`;

const b64url = (v: string | Buffer) => Buffer.from(v).toString('base64url');
let token: { value: string; until: number } | null = null;

/** OAuth erişim belirteci (JWT ile; bir saat geçerli, bellekte tutulur). */
async function accessToken(acc: Account) {
  if (token && token.until > Date.now() + 60_000) return token.value;
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64url(JSON.stringify({ iss: acc.client_email, scope: 'https://www.googleapis.com/auth/webmasters.readonly', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }));
  const signature = createSign('RSA-SHA256').update(`${head}.${claim}`).sign(acc.private_key);
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${claim}.${b64url(signature)}` }),
    signal: AbortSignal.timeout(15_000),
  });
  const json = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error_description?: string; error?: string };
  if (!res.ok || !json.access_token) throw new Error(pt('Could not sign in to Google: {v1}', { v1: json.error_description || json.error || res.status }));
  token = { value: json.access_token, until: Date.now() + (json.expires_in ?? 3600) * 1000 };
  return token.value;
}

/** Tam adresi site içi yola çevirir (/yazilar/x); başka alan adına aitse null. */
function toPath(url: string) {
  try {
    const u = new URL(url);
    return u.hostname.replace(/^www\./, '') === new URL(env.siteUrl).hostname.replace(/^www\./, '') ? decodeURI(u.pathname) : null;
  } catch {
    return null;
  }
}

/** Bir günün verisini çeker ve o günün satırlarını yeniler. */
async function fetchDay(day: string, bearer: string) {
  const res = await fetch(`https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(gscProperty())}/searchAnalytics/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ startDate: day, endDate: day, dimensions: ['page', 'query'], rowLimit: 25_000, dataState: 'all' }),
    signal: AbortSignal.timeout(30_000),
  });
  const json = (await res.json().catch(() => ({}))) as { rows?: { keys: [string, string]; clicks: number; impressions: number; position: number }[]; error?: { message?: string } };
  if (!res.ok) {
    if (res.status === 403) throw new Error(pt('No access to the property ({gscProperty}). Add the service account’s email as a user of this property in Search Console.', { gscProperty: gscProperty() }));
    throw new Error(json.error?.message || pt('Search Console returned {status}.', { status: res.status }));
  }
  const rows = (json.rows ?? []).flatMap((r) => {
    const page = toPath(r.keys[0]);
    return page ? [{ day, page: page.slice(0, 500), query: r.keys[1].slice(0, 300), clicks: Math.round(r.clicks), impressions: Math.round(r.impressions), position: Math.round(r.position * 10) / 10 }] : [];
  });
  db.transaction((tx) => {
    tx.delete(searchQueries).where(eq(searchQueries.day, day)).run();
    for (let i = 0; i < rows.length; i += 500) tx.insert(searchQueries).values(rows.slice(i, i + 500)).onConflictDoNothing().run();
  });
  return rows.length;
}

const dayOf = (d: Date) => toInputDate(d);

/** Çekilmiş günlerin aralığı (veri olmayan günler de sayılır; yoksa her seferinde yeniden istenirdi). */
function fetchedRange(): { from: string; to: string } | null {
  try {
    const r = JSON.parse(getSettings().gscRange ?? 'null') as { from?: string; to?: string } | null;
    return r?.from && r.to ? { from: r.from, to: r.to } : null;
  } catch {
    return null;
  }
}

/** Çekilecek günler, en yeniden eskiye: önce son üç gün (kesinleşene kadar) ve aralığın sonrası, sonra geçmişe doğru
 *  doldurma (ilk bağlantıda 90 gün). Bir çalışmada en çok PER_RUN_DAYS gün: ilk eşitleme en güncel 30 günü getirir. */
export function daysToFetch(range: { from: string; to: string } | null, today = Date.now()) {
  const end = today - DAY;
  const floor = end - (BACKFILL_DAYS - 1) * DAY;
  // Aralık, bir çalışmada kapatılamayacak kadar eskiyse baştan başlanır (araya boşluk kalmasın).
  const r = range && end - new Date(range.to).getTime() <= (PER_RUN_DAYS - 3) * DAY ? range : null;
  const want: number[] = [];
  // 1) En yeni günler: aralığın son üç günü (kesinleşmemiş olabilir) ve sonrası; aralık yoksa bugünden geriye.
  const recentFrom = r ? Math.max(new Date(r.to).getTime() - 2 * DAY, floor) : floor;
  for (let t = end; t >= recentFrom; t -= DAY) want.push(t);
  // 2) Geçmişe doğru doldurma.
  if (r) for (let t = new Date(r.from).getTime() - DAY; t >= floor; t -= DAY) want.push(t);
  return { days: [...new Set(want.map((t) => dayOf(new Date(t))))].slice(0, PER_RUN_DAYS), fresh: !r };
}

/** Eksik günleri ve son üç günü çeker. Sonuç ve hata ayarlara yazılır. */
export async function syncSearchConsole() {
  const acc = gscAccount();
  if (!acc) throw new Error(pt('GSC_SERVICE_ACCOUNT is not set.'));
  try {
    const bearer = await accessToken(acc);
    const range = fetchedRange();
    const { days, fresh } = daysToFetch(range);
    let rows = 0;
    for (const d of days) rows += await fetchDay(d, bearer);
    if (days.length) {
      const all = [...days, ...(range && !fresh ? [range.from, range.to] : [])].sort();
      setSetting('gscRange', JSON.stringify({ from: all[0], to: all[all.length - 1] }));
    }
    db.delete(searchQueries).where(lt(searchQueries.day, dayOf(new Date(Date.now() - RETENTION_DAYS * DAY)))).run();
    setSetting('gscLastRun', String(Date.now()));
    setSetting('gscLastError', '');
    return { days: days.length, rows };
  } catch (err) {
    setSetting('gscLastRun', String(Date.now()));
    setSetting('gscLastError', (err as Error).message.slice(0, 300));
    throw err;
  }
}

/** Mülk değişince eski mülkün verisi silinir: iki mülkün sayıları karışmasın. */
export function resetSearchConsole() {
  db.delete(searchQueries).run();
  db.delete(schema.indexStatus).run();
  for (const k of ['gscRange', 'gscLastRun', 'gscLastError', 'gscInspectRun']) setSetting(k, '');
}

export function gscStatus() {
  const s = getSettings();
  const range = db.select({ first: sql<string | null>`min(${searchQueries.day})`, last: sql<string | null>`max(${searchQueries.day})` }).from(searchQueries).get();
  return {
    configured: Boolean(gscAccount()),
    email: gscAccount()?.client_email ?? null,
    property: gscProperty(),
    lastRun: s.gscLastRun ? new Date(Number(s.gscLastRun)) : null,
    lastError: s.gscLastError || null,
    first: range?.first ?? null,
    last: range?.last ?? null,
    /** Verinin kaç günü kapsadığı. */
    days: range?.first && range.last ? Math.round((new Date(range.last).getTime() - new Date(range.first).getTime()) / DAY) + 1 : 0,
  };
}

/** Sunucu açıkken 12 saatte bir eşitler (geliştirmede çalışmaz; panelden elle çalıştırılabilir). */
export function startSearchConsoleSchedule() {
  const g = globalThis as { __gscTimer?: NodeJS.Timeout };
  if (g.__gscTimer || env.dev) return;
  const tick = () => {
    if (!gscAccount()) return;
    const s = getSettings();
    // İşler seo-jobs üzerinden çalışır: panelden başlatılmış aynı iş sürüyorsa ikinci kez başlamaz.
    if (Date.now() - Number(s.gscLastRun || 0) >= EVERY_MS) {
      void startJob('eslestir', async () => {
        const r = await syncSearchConsole();
        return { message: pt('{days} {days|day|days} fetched, {rows} {rows|row|rows} written.', { days: r.days, rows: r.rows }) };
      });
    }
    // Dizin durumu günde bir kez, en eski denetlenenlerden başlayarak.
    else if (Date.now() - Number(s.gscInspectRun || 0) >= DAY) {
      void startJob('dizin', async () => {
        const r = await inspectIndex();
        return { message: pt('{done} {done|address|addresses} checked.', { done: r.done }) };
      });
    }
  };
  g.__gscTimer = setInterval(tick, 3600_000);
  g.__gscTimer.unref();
  setTimeout(tick, 120_000).unref();
}

// --- Raporlar ---

export interface QueryRow { query: string; clicks: number; impressions: number; ctr: number; position: number }
export interface PageRow { page: string; clicks: number; impressions: number; ctr: number; position: number }

/** Son `days` günün (en yeni veri gününe göre) sınırları; `offset` bir önceki dönem için. */
function period(days: number, offset = 0) {
  const last = db.select({ day: sql<string | null>`max(${searchQueries.day})` }).from(searchQueries).get()?.day;
  if (!last) return null;
  const end = new Date(last).getTime() - offset * days * DAY;
  return { from: dayOf(new Date(end - (days - 1) * DAY)), to: dayOf(new Date(end)) };
}
const within = (p: { from: string; to: string }) => and(gte(searchQueries.day, p.from), sql`${searchQueries.day} <= ${p.to}`);
// Ortalama sıra gösterim ağırlıklıdır (Search Console'un hesabı gibi).
const agg = {
  clicks: sql<number>`sum(${searchQueries.clicks})`,
  impressions: sql<number>`sum(${searchQueries.impressions})`,
  position: sql<number>`sum(${searchQueries.position} * ${searchQueries.impressions}) / max(sum(${searchQueries.impressions}), 1)`,
};
const withCtr = <T extends { clicks: number; impressions: number; position: number }>(r: T) => ({ ...r, ctr: r.impressions ? r.clicks / r.impressions : 0, position: Math.round(r.position * 10) / 10 });

export function gscTotals(days = 28) {
  const cur = period(days);
  if (!cur) return null;
  const prev = period(days, 1)!;
  const sum = (p: { from: string; to: string }) => withCtr(db.select(agg).from(searchQueries).where(within(p)).get() ?? { clicks: 0, impressions: 0, position: 0 });
  // Günlük tıklama ve gösterim (grafik için).
  const daily = db.select({ day: searchQueries.day, clicks: agg.clicks, impressions: agg.impressions }).from(searchQueries).where(within(cur)).groupBy(searchQueries.day).orderBy(searchQueries.day).all();
  return { period: cur, current: sum(cur), previous: sum(prev), daily };
}

export function topQueries(days = 28, limit = 20, page?: string): QueryRow[] {
  const p = period(days);
  if (!p) return [];
  return db
    .select({ query: searchQueries.query, ...agg })
    .from(searchQueries)
    .where(and(within(p), page ? eq(searchQueries.page, page) : undefined))
    .groupBy(searchQueries.query)
    .orderBy(desc(agg.clicks), desc(agg.impressions))
    .limit(limit)
    .all()
    .map(withCtr);
}

export function topPages(days = 28, limit = 20): PageRow[] {
  const p = period(days);
  if (!p) return [];
  return db.select({ page: searchQueries.page, ...agg }).from(searchQueries).where(within(p)).groupBy(searchQueries.page).orderBy(desc(agg.clicks), desc(agg.impressions)).limit(limit).all().map(withCtr);
}

/** Sorgu–sayfa çiftleri ve sitenin beklenen tıklanma oranı eğrisi (bkz. ctrCurve). */
function pairsWithCurve(days: number) {
  const p = period(days);
  if (!p) return null;
  const rows = db
    .select({ query: searchQueries.query, page: searchQueries.page, ...agg })
    .from(searchQueries)
    .where(within(p))
    .groupBy(searchQueries.query, searchQueries.page)
    .all()
    .map(withCtr);
  return { rows, expected: ctrCurve(rows) };
}

/** Fırsatlar: ilk iki sayfada görünen ama sırasına göre beklenenin yarısından az tıklanan aramalar. Beklenen oran
 *  sitenin kendi verisinden çıkar (veri azsa genel eğri). Başlığı ve açıklamayı bu sorguya göre yazmak en hızlı kazançtır. */
export function opportunities(days = 28, limit = 15) {
  const data = pairsWithCurve(days);
  if (!data) return [];
  return data.rows
    .filter((r) => r.impressions >= 20 && r.position <= 20)
    .map((r) => ({ ...r, expectedCtr: data.expected(r.position) }))
    .filter((r) => r.ctr < r.expectedCtr * 0.5)
    .sort((a, b) => b.impressions * (b.expectedCtr - b.ctr) - a.impressions * (a.expectedCtr - a.ctr))
    .slice(0, limit);
}

/** Başlığı zayıf sayfalar: bütün aramalarında sırasına göre beklenen tıklamanın %60'ından azını alanlar (en az 50
 *  gösterim). Sıra iyi ama tıklanmıyorsa sorun çoğunlukla arama başlığında ya da açıklamadadır. */
export function weakSnippets(days = 28, limit = 10) {
  const data = pairsWithCurve(days);
  if (!data) return [];
  const pages = new Map<string, { page: string; clicks: number; impressions: number; expected: number; posSum: number }>();
  for (const r of data.rows) {
    if (r.position > 20) continue;
    const x = pages.get(r.page) ?? { page: r.page, clicks: 0, impressions: 0, expected: 0, posSum: 0 };
    x.clicks += r.clicks;
    x.impressions += r.impressions;
    x.expected += r.impressions * data.expected(r.position);
    x.posSum += r.position * r.impressions;
    pages.set(r.page, x);
  }
  return [...pages.values()]
    .filter((x) => x.impressions >= 50 && x.clicks < x.expected * 0.6)
    .map((x) => ({ page: x.page, clicks: x.clicks, impressions: x.impressions, expected: Math.round(x.expected), ctr: x.impressions ? x.clicks / x.impressions : 0, position: Math.round((x.posSum / x.impressions) * 10) / 10 }))
    .sort((a, b) => b.expected - b.clicks - (a.expected - a.clicks))
    .slice(0, limit);
}

/** Yazı düzenleyicisi için: adres başına son 90 günün en çok getiren sorguları. */
export function queriesForPaths(paths: string[], limit = 8): Record<string, QueryRow[]> {
  if (!paths.length) return {};
  return Object.fromEntries(paths.map((p) => [p, topQueries(90, limit, p)]));
}

// --- İçgörüler: değer kaybı, kelime çakışması, odak kelime uyumu, sıra geçmişi ---

/** Değer kaybeden sayfalar: önceki döneme göre tıklaması en az %30 düşenler (önceki dönemde en az 5 tıklama). */
export function decaying(days = 28, limit = 15) {
  const cur = period(days);
  if (!cur) return [];
  const prev = period(days, 1)!;
  const sum = (p: { from: string; to: string }) =>
    new Map(db.select({ page: searchQueries.page, clicks: agg.clicks, impressions: agg.impressions }).from(searchQueries).where(within(p)).groupBy(searchQueries.page).all().map((r) => [r.page, r]));
  const now = sum(cur);
  return [...sum(prev).values()]
    .filter((b) => b.clicks >= 5)
    .map((b) => {
      const a = now.get(b.page);
      const clicks = a?.clicks ?? 0;
      return { page: b.page, clicks, previous: b.clicks, impressions: a?.impressions ?? 0, previousImpressions: b.impressions, change: (clicks - b.clicks) / b.clicks };
    })
    .filter((r) => r.change <= -0.3)
    .sort((a, b) => a.change - b.change || b.previous - a.previous)
    .slice(0, limit);
}

/** Kelime çakışması: aynı sorguda birden çok sayfanın göründüğü aramalar. Arama motoru hangisini göstereceğine karar
 *  veremez; sayfalardan biri asıl sayfa olmalı (içerik birleştirilir ya da diğerinden ona bağlantı verilir). */
export function cannibalized(days = 28, limit = 15) {
  const p = period(days);
  if (!p) return [];
  const rows = db
    .select({ query: searchQueries.query, page: searchQueries.page, ...agg })
    .from(searchQueries)
    .where(within(p))
    .groupBy(searchQueries.query, searchQueries.page)
    .having(sql`sum(${searchQueries.impressions}) >= 5`)
    .all()
    .map(withCtr);
  const byQuery = new Map<string, typeof rows>();
  for (const r of rows) byQuery.set(r.query, [...(byQuery.get(r.query) ?? []), r]);
  return [...byQuery.entries()]
    .filter(([, pages]) => pages.length > 1)
    .map(([query, pages]) => ({ query, impressions: pages.reduce((a, x) => a + x.impressions, 0), pages: pages.sort((a, b) => b.clicks - a.clicks || a.position - b.position) }))
    .sort((a, b) => b.impressions - a.impressions)
    .slice(0, limit);
}

/** Odak kelimesi olan yayındaki yazılar ve adresleri (son 90 günün verisiyle karşılaştırılır). */
function focusTargets() {
  const { posts, postTranslations } = schema;
  return db
    .select({ id: posts.id, locale: postTranslations.locale, title: postTranslations.title, slug: postTranslations.slug, keyword: postTranslations.focusKeyword })
    .from(postTranslations)
    .innerJoin(posts, eq(posts.id, postTranslations.postId))
    .where(eq(posts.status, 'published'))
    .all()
    .filter((r) => r.keyword?.trim() && isLocale(r.locale))
    .map((r) => ({ ...r, keyword: r.keyword!.split(',')[0]!.trim(), page: path(r.locale, 'posts', r.slug) }));
}

/** Odak kelime uyumsuzluğu: yazı aramada görünüyor ama hedeflediği kelimeyle hiç görünmüyor. Gerçekte getiren sorgu
 *  odak kelime yapılabilir ya da başlık ve metin hedeflenen kelimeye göre güçlendirilebilir. */
export function focusMismatches(limit = 15) {
  const p = period(90);
  if (!p) return [];
  const out: { id: number; title: string; keyword: string; page: string; impressions: number; top: QueryRow[] }[] = [];
  for (const t of focusTargets()) {
    const top = topQueries(90, 3, t.page);
    const impressions = db.select({ n: agg.impressions }).from(searchQueries).where(and(within(p), eq(searchQueries.page, t.page))).get()?.n ?? 0;
    if (impressions < 20) continue;
    // SQLite'ın lower() işlevi Türkçe harfleri küçültmez: karşılaştırma kodda yapılır (bkz. foldQuery).
    const kw = foldQuery(t.keyword);
    const hit = db.select({ query: searchQueries.query, n: agg.impressions }).from(searchQueries).where(and(within(p), eq(searchQueries.page, t.page))).groupBy(searchQueries.query).all().some((r) => r.n > 0 && foldQuery(r.query) === kw);
    if (!hit) out.push({ id: t.id, title: t.title, keyword: t.keyword, page: t.page, impressions, top });
  }
  return out.sort((a, b) => b.impressions - a.impressions).slice(0, limit);
}

export interface RankPoint { day: string; position: number }

/** Bir sayfanın bir sorgudaki günlük sırası (eskiden yeniye). */
export function rankHistory(page: string, query: string, days = 90): RankPoint[] {
  const p = period(days);
  if (!p) return [];
  // Aynı kelimenin farklı yazılışları ("Işık", "ışık", "isik" değil) tek seri olur; gün içinde gösterim ağırlıklı ortalama.
  const want = foldQuery(query);
  const byDay = new Map<string, { sum: number; weight: number }>();
  for (const r of db.select({ day: searchQueries.day, query: searchQueries.query, position: searchQueries.position, impressions: searchQueries.impressions }).from(searchQueries).where(and(within(p), eq(searchQueries.page, page))).all()) {
    if (foldQuery(r.query) !== want) continue;
    const w = Math.max(r.impressions, 1);
    const d = byDay.get(r.day) ?? { sum: 0, weight: 0 };
    byDay.set(r.day, { sum: d.sum + r.position * w, weight: d.weight + w });
  }
  return [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, v]) => ({ day, position: Math.round((v.sum / v.weight) * 10) / 10 }));
}

/** Odak kelimelerin sıra takibi: son 7 günün ortalama sırası ve 4 hafta önceki 7 günle farkı. */
export function trackedKeywords(days = 90) {
  const avg = (pts: RankPoint[]) => (pts.length ? Math.round((pts.reduce((a, x) => a + x.position, 0) / pts.length) * 10) / 10 : null);
  return focusTargets()
    .map((t) => {
      const points = rankHistory(t.page, t.keyword, days);
      const last = points.at(-1)?.day;
      const cutoff = (n: number) => (last ? dayOf(new Date(new Date(last).getTime() - n * DAY)) : '');
      const current = avg(points.filter((x) => x.day > cutoff(7)));
      const before = avg(points.filter((x) => x.day > cutoff(35) && x.day <= cutoff(28)));
      return { id: t.id, title: t.title, keyword: t.keyword, page: t.page, points, current, change: current !== null && before !== null ? Math.round((before - current) * 10) / 10 : null };
    })
    .sort((a, b) => (a.current ?? 999) - (b.current ?? 999));
}

// --- Dizin durumu (URL Inspection API) ---

export type Verdict = 'PASS' | 'NEUTRAL' | 'FAIL' | 'VERDICT_UNSPECIFIED';
export const VERDICT_LABEL: Record<string, string> = { get PASS() { return pt('Indexed'); }, get NEUTRAL() { return pt('Not indexed'); }, get FAIL() { return pt('Has a problem'); }, get VERDICT_UNSPECIFIED() { return pt('Unknown'); } };
/** Bir adres en erken bu kadar sonra yeniden denetlenir. */
const INSPECT_EVERY = 7 * DAY;
/** Bir çalışmada en çok bu kadar adres (Google'ın sınırı günde 2000, dakikada 600). */
const INSPECT_PER_RUN = 100;

/** Tek bir adresi Google'a sorar ve sonucu yazar. */
async function inspect(path: string, bearer: string) {
  const res = await fetch('https://searchconsole.googleapis.com/v1/urlInspection/index:inspect', {
    method: 'POST',
    headers: { Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ inspectionUrl: env.siteUrl + encodeURI(path), siteUrl: gscProperty() }),
    signal: AbortSignal.timeout(30_000),
  });
  const json = (await res.json().catch(() => ({}))) as {
    inspectionResult?: { indexStatusResult?: { verdict?: string; coverageState?: string; lastCrawlTime?: string; googleCanonical?: string; userCanonical?: string } };
    error?: { message?: string; status?: string };
  };
  if (res.status === 429) throw new Error(pt('The Google URL inspection limit was reached; it will be tried again tomorrow.'));
  if (res.status === 403) throw new Error(pt('No access to the property ({gscProperty}).', { gscProperty: gscProperty() }));
  const r = json.inspectionResult?.indexStatusResult;
  const row = {
    path,
    verdict: r?.verdict ?? null,
    coverage: r?.coverageState ?? null,
    lastCrawlAt: r?.lastCrawlTime ? new Date(r.lastCrawlTime) : null,
    googleCanonical: r?.googleCanonical ?? null,
    userCanonical: r?.userCanonical ?? null,
    error: res.ok ? null : (json.error?.message ?? `${res.status}`).slice(0, 300),
    checkedAt: new Date(),
  };
  db.insert(schema.indexStatus).values(row).onConflictDoUpdate({ target: schema.indexStatus.path, set: row }).run();
  return row;
}

/** Site haritasındaki adresleri sırayla denetler: hiç denetlenmemişler önce, sonra en eskiler. Haritadan çıkan
 *  adreslerin kaydı silinir. `paths` verilirse yalnızca onlar (yaşına bakılmadan). */
export async function inspectIndex(opts: { paths?: string[]; limit?: number } = {}) {
  const acc = gscAccount();
  if (!acc) throw new Error(pt('GSC_SERVICE_ACCOUNT is not set.'));
  const bearer = await accessToken(acc);
  const { sitemapEntries } = await import('./sitemap');
  const inMap = [...new Set(sitemapEntries().flatMap((e) => Object.values(e.loc).filter((p): p is string => Boolean(p))))];
  const known = new Map(db.select({ path: schema.indexStatus.path, at: schema.indexStatus.checkedAt }).from(schema.indexStatus).all().map((r) => [r.path, r.at.getTime()]));
  if (!opts.paths) for (const p of known.keys()) if (!inMap.includes(p)) db.delete(schema.indexStatus).where(eq(schema.indexStatus.path, p)).run();
  const queue = opts.paths ?? inMap.filter((p) => Date.now() - (known.get(p) ?? 0) > INSPECT_EVERY).sort((a, b) => (known.get(a) ?? 0) - (known.get(b) ?? 0));
  let done = 0;
  try {
    for (const p of queue.slice(0, opts.limit ?? INSPECT_PER_RUN)) {
      await inspect(p, bearer);
      done++;
    }
  } finally {
    setSetting('gscInspectRun', String(Date.now()));
  }
  return { done, left: Math.max(queue.length - done, 0) };
}

export function indexReport() {
  const rows = db.select().from(schema.indexStatus).all();
  const counts = { PASS: 0, NEUTRAL: 0, FAIL: 0, other: 0 };
  for (const r of rows) counts[(r.verdict === 'PASS' || r.verdict === 'NEUTRAL' || r.verdict === 'FAIL' ? r.verdict : 'other') as keyof typeof counts]++;
  const order: Record<string, number> = { FAIL: 0, NEUTRAL: 1 };
  const problems = rows.filter((r) => r.verdict !== 'PASS').sort((a, b) => (order[a.verdict ?? ''] ?? 2) - (order[b.verdict ?? ''] ?? 2) || a.path.localeCompare(b.path));
  // Google'ın seçtiği asıl adres bizimkinden farklıysa sayfa kopya sayılmış demektir.
  const canonicalDiff = rows.filter((r) => r.googleCanonical && r.userCanonical && r.googleCanonical !== r.userCanonical);
  return { total: rows.length, counts, problems, canonicalDiff, lastRun: Number(getSettings().gscInspectRun || 0) || null };
}

export const indexStatusOf = (paths: string[]) =>
  paths.length ? db.select().from(schema.indexStatus).where(inArray(schema.indexStatus.path, paths)).all() : [];

/** Yeni görünen aramalar: son `days` günde gösterim alan ama ondan önceki `lookback` günde hiç görünmeyen sorgular
 *  (Türkçe harf farkları aynı sayılır). Daha önceki veri yoksa (ilk eşitleme) boş döner: her şey "yeni" görünürdü. */
export function newQueries(days = 7, lookback = 90, limit = 15) {
  const cur = period(days);
  if (!cur) return [];
  const before = dayOf(new Date(new Date(cur.from).getTime() - lookback * DAY));
  const earlier = db.select({ query: searchQueries.query }).from(searchQueries).where(and(gte(searchQueries.day, before), lt(searchQueries.day, cur.from))).groupBy(searchQueries.query).all();
  if (!earlier.length) return [];
  const seen = new Set(earlier.map((r) => foldQuery(r.query)));
  const byQuery = new Map<string, QueryRow & { page: string }>();
  for (const r of db.select({ query: searchQueries.query, page: searchQueries.page, ...agg }).from(searchQueries).where(within(cur)).groupBy(searchQueries.query, searchQueries.page).all().map(withCtr)) {
    if (seen.has(foldQuery(r.query))) continue;
    const prev = byQuery.get(r.query);
    // Sorgu birden çok sayfada göründüyse en çok gösterim alan sayfa yazılır, sayılar toplanır.
    if (!prev) byQuery.set(r.query, r);
    else byQuery.set(r.query, { ...(r.impressions > prev.impressions ? r : prev), clicks: prev.clicks + r.clicks, impressions: prev.impressions + r.impressions });
  }
  return [...byQuery.values()].sort((a, b) => b.impressions - a.impressions).slice(0, limit);
}
