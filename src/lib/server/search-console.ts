// Google Search Console: hangi sorguda kaç kez görünüldüğü, tıklandığı ve ortalama sıra. Bir servis hesabıyla
// (GSC_SERVICE_ACCOUNT) günde bir kez çekilir ve `search_queries` tablosuna gün, sayfa ve sorgu başına yazılır.
// Google veriyi 2–3 gün gecikmeyle kesinleştirir: her çalışmada son eksik günler ve son üç gün yeniden çekilir.
import { createSign } from 'node:crypto';
import { and, desc, eq, gte, lt, sql } from 'drizzle-orm';
import { db, schema } from '../../db';
import { toInputDate } from '../format';
import { getSettings, setSetting } from './content';
import { env } from './env';
import { seoConfig } from './seo-config';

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
  if (!res.ok || !json.access_token) throw new Error(`Google oturumu açılamadı: ${json.error_description || json.error || res.status}`);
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
    if (res.status === 403) throw new Error(`Mülke erişim yok (${gscProperty()}). Servis hesabının e-postasını Search Console'da bu mülke kullanıcı olarak ekleyin.`);
    throw new Error(json.error?.message || `Search Console ${res.status} döndü.`);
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

/** Eksik günleri ve son üç günü çeker. Sonuç ve hata ayarlara yazılır. */
export async function syncSearchConsole() {
  const acc = gscAccount();
  if (!acc) throw new Error('GSC_SERVICE_ACCOUNT tanımlı değil.');
  try {
    const bearer = await accessToken(acc);
    const newest = db.select({ day: searchQueries.day }).from(searchQueries).orderBy(desc(searchQueries.day)).limit(1).get()?.day;
    // Google'da en yeni veri dünden öncesidir; son üç gün kesinleşene kadar yeniden çekilir.
    const end = Date.now() - DAY;
    const start = newest ? Math.min(new Date(newest).getTime() - 3 * DAY, end) : end - BACKFILL_DAYS * DAY;
    const days: string[] = [];
    for (let t = start; t <= end && days.length < PER_RUN_DAYS; t += DAY) days.push(dayOf(new Date(t)));
    let rows = 0;
    for (const d of days) rows += await fetchDay(d, bearer);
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
  };
}

/** Sunucu açıkken 12 saatte bir eşitler (geliştirmede çalışmaz; panelden elle çalıştırılabilir). */
export function startSearchConsoleSchedule() {
  const g = globalThis as { __gscTimer?: NodeJS.Timeout };
  if (g.__gscTimer || env.dev) return;
  const tick = () => {
    if (!gscAccount()) return;
    const last = Number(getSettings().gscLastRun || 0);
    if (Date.now() - last < EVERY_MS) return;
    syncSearchConsole().catch((err) => console.error('[search-console] eşitlenemedi:', (err as Error).message));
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

/** Fırsatlar: çok görünen ama az tıklanan sorgular (ilk iki sayfada, tıklanma oranı düşük). Başlık ve açıklamayı
 *  bu sorguya göre iyileştirmek ya da içeriği genişletmek en hızlı kazançtır. */
export function opportunities(days = 28, limit = 15) {
  const p = period(days);
  if (!p) return [];
  return db
    .select({ query: searchQueries.query, page: searchQueries.page, ...agg })
    .from(searchQueries)
    .where(within(p))
    .groupBy(searchQueries.query, searchQueries.page)
    .having(sql`sum(${searchQueries.impressions}) >= 20`)
    .all()
    .map(withCtr)
    .filter((r) => r.position <= 20 && r.ctr < 0.03)
    .sort((a, b) => b.impressions - a.impressions)
    .slice(0, limit);
}

/** Yazı düzenleyicisi için: adres başına son 90 günün en çok getiren sorguları. */
export function queriesForPaths(paths: string[], limit = 8): Record<string, QueryRow[]> {
  if (!paths.length) return {};
  return Object.fromEntries(paths.map((p) => [p, topQueries(90, limit, p)]));
}
