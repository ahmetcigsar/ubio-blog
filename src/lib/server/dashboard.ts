// Yönetim panelinin istatistikleri: Özet (/yonetim) ve İstatistikler (/yonetim/istatistikler). Yalnızca veritabanında zaten duran bilgiler kullanılır:
// sayfa görüntüleme ve tıklama sayaçları, yazılar, kayıtlar, yorumlar, mesajlar, aboneler ve hareket kaydı.
// Ziyaretçiye ait yeni hiçbir şey toplanmaz.
import { downloadsOn } from './downloads';
import { downloadsTotal } from './download-stats';
import { pt } from '../pt';
import { adm } from '../admin-path';
import { sqliteOffset, zoned, zonedParts } from '../time';
import { backupStatus } from './backup';
import { turnstileMode } from './security';
import { errorsSince } from './error-log';
import { and, count, desc, eq, gte, isNotNull, isNull, lt, lte, ne, sql, type SQL } from 'drizzle-orm';
import type { SQLiteColumn, SQLiteTable } from 'drizzle-orm/sqlite-core';
import { db, schema } from '../../db';
import { allLanguages, defaultLocale, locales, nativeName, path, prefix, type Locale, type RouteKey } from '../i18n';
import { analyzeSeo } from '../seo-analysis';
import { focusKeywordPool } from './admin';
import { listAllLinks, siteIdentity, yearOf } from './content';
import { env } from './env';
import { lastScan } from './seo-scan';
import { moduleOn } from './modules';
import { clicksByDay, clicksByLink, dayOf, daysAgo, counterDays, viewsByDay, viewsByPath, viewsOfPaths, viewsTotal } from './traffic';
import { postTitleOptions } from './seo-config';
import { audienceCount, growth } from './subscribers';

const { posts, postTranslations, comments, messages, subscribers, links, auditLog, images } = schema;
const DAY = 86_400_000;
/** Bütün dillerin kodları (kapalılar dahil: eski adreslerin sayaçları da adlandırılsın). */
const codes = () => allLanguages().map((l) => l.code);
/** Adresin dili: ön ekinden (/en/…, /de/…); ön eksizse varsayılan dil. */
const localeOfPath = (p: string) => codes().find((l) => l !== defaultLocale() && (p === prefix(l) || p.startsWith(`${prefix(l)}/`))) ?? defaultLocale();
/** Dile göre sayaç: dil sırasıyla, her dil için bir satır. */
const byLanguage = (count: (l: Locale) => number) => allLanguages().map((l) => ({ code: l.code, name: nativeName(l.code), enabled: l.enabled, n: count(l.code) }));

/** Unix saniyesi tutan sütunun sitenin saat dilimine göre günü (dilimin şu anki farkıyla; bkz. time.sqliteOffset). */
const istDay = (col: SQLiteColumn) => sql<string>`date(${col}, 'unixepoch', ${sqliteOffset()})`;
/** Gün aralığının (bugün dahil son `days` gün) başlangıç anı. */
const since = (days: number) => zoned(`${daysAgo(days - 1)}T00:00:00`);
const pct = (cur: number, prev: number) => (prev > 0 ? Math.round(((cur - prev) / prev) * 100) : null);
const fill = (rows: { day: string; n: number }[], days: number) => {
  const map = new Map(rows.map((r) => [r.day, r.n]));
  return Array.from({ length: days }, (_, i) => map.get(daysAgo(days - 1 - i)) ?? 0);
};
/** Kayıtları gün gün sayar (son `days` gün, boş günler sıfır). */
function perDay(table: SQLiteTable, col: SQLiteColumn, days: number, where?: SQL) {
  const d = istDay(col);
  const rows = db.select({ day: d, n: count() }).from(table).where(and(where, gte(col, since(days)))).groupBy(d).all();
  return fill(rows, days);
}
/** Küçük çizgi grafik için günlük seriyi en çok ~30 noktaya toplar. */
function compress(series: number[]) {
  const step = Math.max(1, Math.ceil(series.length / 30));
  const out: number[] = [];
  for (let end = series.length; end > 0; end -= step) out.unshift(series.slice(Math.max(0, end - step), end).reduce((a, b) => a + b, 0));
  return out;
}

// --- Aralık: adresteki ?days= değeri ---

export const RANGES = [7, 30, 90, 365] as const;
export type Range = (typeof RANGES)[number];
export const rangeOf = (url: URL): Range => RANGES.find((r) => String(r) === url.searchParams.get('days')) ?? 30;
export const periodLabel = (range: number) => (range === 365 ? pt('1 year') : pt('{range} days', { range }));

// --- Dönem rakamları: Özet'in ve İstatistikler'in üst sırası ---

export interface Kpi {
  key: string;
  label: string;
  value: number;
  /** Önceki eş döneme göre yüzde değişim; karşılaştırılacak veri yoksa boş. */
  change: number | null;
  spark: number[];
  href: string;
  note?: string;
}

export function kpis(range: number): Kpi[] {
  // Sayaçlar 400 günden eskisini sildiği için bir yıllık görünümde önceki yıl eksiktir: karşılaştırma yapılmaz.
  const comparable = range * 2 <= counterDays();
  const split = (series: number[], ok = true) => {
    const cur = series.slice(-range);
    const value = cur.reduce((a, b) => a + b, 0);
    const prev = series.slice(0, -range).reduce((a, b) => a + b, 0);
    return { value, change: ok ? pct(value, prev) : null, spark: compress(cur) };
  };
  const views = split(viewsByDay(range * 2).map((d) => d.n), comparable);
  const clicks = split(clicksByDay(range * 2).map((d) => d.n), comparable);
  const subs = split(perDay(subscribers, subscribers.confirmedAt, range * 2, isNotNull(subscribers.confirmedAt)));
  const talk = split(perDay(comments, comments.createdAt, range * 2, and(ne(comments.status, 'spam'), eq(comments.isAuthor, false))));
  const mail = perDay(messages, messages.createdAt, range, eq(messages.spam, false)).reduce((a, b) => a + b, 0);
  return [
    { key: 'write', label: pt('Views'), href: adm(`/stats?days=${range}#h-ziyaret`), ...views },
    { key: 'signal', label: pt('Link clicks'), href: adm('/links'), ...clicks },
    { key: 'read', label: pt('New subscribers'), href: adm('/subscribers'), ...subs },
    { key: 'watch', label: pt('Comments'), href: adm('/inbox'), ...talk, note: mail ? pt('+ {n} {n|message|messages}', { n: mail }) : undefined },
  ];
}

// --- Yarım kalan taslak ---

/** Son 30 günde üstünde çalışılan en yeni taslak (Özet'te "kaldığın yerden devam et"); başlığı yoksa gösterilmez. */
export function latestDraft(): { id: number; title: string; updatedAt: Date } | null {
  const row = db.select({ id: posts.id, updatedAt: posts.updatedAt }).from(posts)
    .where(and(eq(posts.status, 'draft'), isNull(posts.deletedAt), gte(posts.updatedAt, new Date(Date.now() - 30 * DAY)))).orderBy(desc(posts.updatedAt)).limit(1).get();
  if (!row) return null;
  const titles = db.select({ locale: postTranslations.locale, title: postTranslations.title }).from(postTranslations).where(eq(postTranslations.postId, row.id)).all().filter((t) => t.title.trim());
  const title = (titles.find((t) => t.locale === defaultLocale()) ?? titles[0])?.title;
  return title ? { ...row, title } : null;
}

// --- Adres → okunur ad ---

const NAMES: Partial<Record<RouteKey, string>> = { get home() { return pt('Home page'); }, get posts() { return pt('Posts'); }, get about() { return pt('About'); }, get contact() { return pt('Contact'); }, get links() { return pt('Links'); }, get year() { return pt('Year in review'); }, get privacy() { return pt('Privacy'); }, get search() { return pt('Search'); } };

/** Sayaçtaki adresleri yazı başlıklarına ve sayfa adlarına çevirir. */
export function pageNamer() {
  const postTitles = new Map(db.select({ slug: postTranslations.slug, locale: postTranslations.locale, title: postTranslations.title }).from(postTranslations).all().map((r) => [path(r.locale, 'posts', r.slug), r.title]));
  const langs = codes();
  // Varsayılan dil dışındaki sayfalar dil koduyla işaretlenir: "Yazılar (EN)".
  const tagged = (name: string, l: Locale) => (l === defaultLocale() ? name : `${name} (${l.toUpperCase()})`);
  return (p: string) => {
    if (postTitles.has(p)) return postTitles.get(p)!;
    for (const [key, name] of Object.entries(NAMES) as [RouteKey, string][]) {
      for (const locale of langs) {
        const base = path(locale, key);
        if (p === base) return tagged(name, locale);
        if (key !== 'home' && p.startsWith(`${base}/`)) return `${name} › ${p.slice(base.length + 1)}`;
      }
    }
    return p;
  };
}

// --- Ziyaret özeti: toplam, günlük ortalama, en yoğun gün, haftanın günleri ---

export function trafficSummary(range: number) {
  const days = viewsByDay(range);
  const total = days.reduce((a, d) => a + d.n, 0);
  const busiest = days.reduce<{ day: string; n: number } | null>((a, d) => (d.n > 0 && (!a || d.n > a.n) ? d : a), null);
  // Haftanın günlerine göre ortalama (Pazartesi = 0): her gün dönemde kaç kez geçtiyse ona bölünür.
  const sums = Array.from({ length: 7 }, () => 0);
  const seen = Array.from({ length: 7 }, () => 0);
  for (const d of days) {
    const w = (new Date(`${d.day}T12:00:00Z`).getUTCDay() + 6) % 7;
    sums[w]! += d.n;
    seen[w]!++;
  }
  const comparable = range * 2 <= counterDays();
  return {
    days,
    total,
    average: total / range,
    busiest,
    pages: [...viewsByPath(range).values()].filter((n) => n > 0).length,
    change: comparable ? pct(total, viewsTotal(range, range)) : null,
    weekdays: sums.map((n, i) => (seen[i] ? n / seen[i]! : 0)),
  };
}

// --- Sayfalar: dönemdeki görüntüleme, pay ve önceki döneme göre değişim ---

export function pageTable(range: number, name: (p: string) => string, limit = 25) {
  const cur = viewsByPath(range);
  const prev = range * 2 <= counterDays() ? viewsByPath(range, range) : null;
  const total = [...cur.values()].reduce((a, b) => a + b, 0);
  const rows = [...cur]
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([p, n]) => ({ path: p, name: name(p), n, share: total ? (n / total) * 100 : 0, prev: prev ? prev.get(p) ?? 0 : null }))
    .map((r) => ({ ...r, change: r.prev === null ? null : pct(r.n, r.prev), isNew: r.prev === 0 }));
  return { rows: rows.slice(0, limit), more: Math.max(0, rows.length - limit), total };
}

// --- Yükselenler ve düşenler: önceki eş döneme göre en çok değişen sayfalar ---

export function movers(range: number, name: (p: string) => string, limit = 6) {
  const cur = viewsByPath(range);
  const prev = viewsByPath(range, range);
  const paths = new Set([...cur.keys(), ...prev.keys()]);
  const rows = [...paths].map((p) => {
    const n = cur.get(p) ?? 0;
    const was = prev.get(p) ?? 0;
    return { path: p, name: name(p), n, prev: was, delta: n - was, isNew: was === 0 };
  });
  return {
    up: rows.filter((r) => r.n >= 3 && r.delta > 0).sort((a, b) => b.delta - a.delta || b.n - a.n).slice(0, limit),
    down: rows.filter((r) => r.prev >= 3 && r.delta < 0).sort((a, b) => a.delta - b.delta || b.prev - a.prev).slice(0, limit),
  };
}

// --- Trafik nereye gidiyor: bölüm ve dil payı ---

export function trafficSplit(range: number) {
  const under = (p: string, base: string) => p === base || p.startsWith(`${base}/`);
  const parts = new Map<string, number>();
  const perLang = new Map<Locale, number>();
  const langs = codes();
  let total = 0;
  for (const [p, n] of viewsByPath(range)) {
    total += n;
    const l = localeOfPath(p);
    perLang.set(l, (perLang.get(l) ?? 0) + n);
    const hit = langs.some((l) => under(p, path(l, 'posts'))) ? 'write' : 'other';
    parts.set(hit, (parts.get(hit) ?? 0) + n);
  }
  return {
    total,
    // `key` renk tonudur (bkz. TrafficSplit.astro).
    sections: [
      { key: 'write', label: pt('Posts'), n: parts.get('write') ?? 0 },
      { key: 'signal', label: pt('Other pages'), n: parts.get('other') ?? 0 },
    ],
    /** Dil başına görüntüleme (dil sırasıyla). */
    langs: byLanguage((l) => perLang.get(l) ?? 0),
  };
}

// --- Son yazıların performansı: ilk 7 gün ---

const plusDays = (day: string, n: number) => dayOf(new Date(zoned(`${day}T12:00:00`).getTime() + n * DAY));
const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

export function postPerformance(range: number, limit = Infinity) {
  const now = new Date();
  const today = dayOf(now);
  const rows = db
    .select({ id: posts.id, publishedAt: posts.publishedAt, notifiedCount: posts.notifiedCount, locale: postTranslations.locale, slug: postTranslations.slug, title: postTranslations.title })
    .from(posts)
    .innerJoin(postTranslations, eq(postTranslations.postId, posts.id))
    .where(and(eq(posts.status, 'published'), lte(posts.publishedAt, now)))
    .all();
  const byPost = new Map<number, { id: number; publishedAt: Date; notifiedCount: number | null; title: string; paths: string[] }>();
  for (const r of rows) {
    const e = byPost.get(r.id) ?? { id: r.id, publishedAt: r.publishedAt!, notifiedCount: r.notifiedCount, title: r.title, paths: [] };
    if (r.locale === defaultLocale()) e.title = r.title;
    e.paths.push(path(r.locale, 'posts', r.slug));
    byPost.set(r.id, e);
  }
  const all = [...byPost.values()].sort((a, b) => b.publishedAt.getTime() - a.publishedAt.getTime());
  const hits = new Map<string, { day: string; n: number }[]>();
  for (const v of viewsOfPaths(all.flatMap((p) => p.paths))) (hits.get(v.path) ?? hits.set(v.path, []).get(v.path)!).push(v);
  const commentCounts = new Map(db.select({ id: comments.postId, n: count() }).from(comments).where(eq(comments.status, 'approved')).groupBy(comments.postId).all().map((r) => [r.id, r.n]));
  const rangeStart = daysAgo(range - 1);
  const oldest = daysAgo(counterDays() - 1);

  const stats = all.map((p) => {
    const first = dayOf(p.publishedAt);
    const last = plusDays(first, 6);
    const days = p.paths.flatMap((x) => hits.get(x) ?? []);
    return {
      ...p,
      firstWeek: days.filter((d) => d.day >= first && d.day <= last).reduce((a, d) => a + d.n, 0),
      /** İlk haftası henüz bitmedi: sayı büyümeye devam ediyor. */
      ongoing: last >= today,
      /** İlk haftası sayaç geçmişinin dışında kalan eski yazı. */
      tracked: first >= oldest,
      inRange: days.filter((d) => d.day >= rangeStart).reduce((a, d) => a + d.n, 0),
      /** Sayaç geçmişindeki (son 400 gün) bütün görüntülemeler. */
      total: days.reduce((a, d) => a + d.n, 0),
      comments: commentCounts.get(p.id) ?? 0,
    };
  });
  const baseline = median(stats.filter((s) => s.tracked && !s.ongoing).map((s) => s.firstWeek));
  return { posts: stats.slice(0, limit), baseline };
}

// --- Bağlantılar: dönem içindeki tıklamalar ---

export function linkPerformance(range: number) {
  const cur = clicksByLink(range);
  const prev = range * 2 <= counterDays() ? clicksByLink(range, range) : null;
  return listAllLinks()
    // Ara başlıklar ve hazır bloklar tıklanmaz: yalnızca adresi olan satırlar (bağlantılar ve oynatıcılar).
    .filter((l) => l.url)
    .map((l) => {
      let host = '';
      try { host = new URL(l.url).hostname.replace(/^www\./, ''); } catch { host = l.url; }
      const n = cur.get(l.id) ?? 0;
      return { id: l.id, label: l.label, host, hidden: l.hidden, n, change: prev ? pct(n, prev.get(l.id) ?? 0) : null, total: l.clicks };
    })
    .filter((l) => l.n > 0 || l.total > 0)
    .sort((a, b) => b.n - a.n || b.total - a.total);
}

// --- Kitle: aboneler, duyurular, mesaj yanıtları ---

export function audience() {
  const subs = db.select({ locale: subscribers.locale, confirmedAt: subscribers.confirmedAt, stoppedAt: subscribers.stoppedAt }).from(subscribers).all();
  const confirmed = subs.filter((s) => s.confirmedAt && !s.stoppedAt);
  const weeks = 12;
  const weekly = Array.from({ length: weeks }, () => 0);
  for (const s of confirmed) {
    const ago = Math.floor((Date.now() - s.confirmedAt!.getTime()) / (7 * DAY));
    if (ago < weeks) weekly[weeks - 1 - ago]!++;
  }
  const lastAnnounce = db
    .select({ title: postTranslations.title, n: posts.notifiedCount, at: posts.notifiedAt })
    .from(posts)
    .innerJoin(postTranslations, and(eq(postTranslations.postId, posts.id), eq(postTranslations.locale, defaultLocale())))
    .where(and(isNotNull(posts.notifiedAt), sql`${posts.notifiedCount} > 0`))
    .orderBy(desc(posts.notifiedAt))
    .get();
  // Mesajlar: son 90 gündekilerin yanıtlanma oranı ve ortalama yanıt süresi.
  const recent = db.select({ createdAt: messages.createdAt, repliedAt: messages.repliedAt }).from(messages).where(and(gte(messages.createdAt, since(90)), eq(messages.spam, false))).all();
  const replied = recent.filter((m) => m.repliedAt);
  const replyHours = replied.length ? replied.reduce((a, m) => a + (m.repliedAt!.getTime() - m.createdAt.getTime()), 0) / replied.length / 3_600_000 : null;
  return {
    confirmed: confirmed.length,
    pending: subs.filter((s) => !s.confirmedAt && !s.stoppedAt).length,
    // Onaylanmayan istek yedi günde silindiği için oran kayıtlardan değil sayaçtan hesaplanır.
    confirmRate: growth(90).confirmRate,
    /** Onaylı aboneler, dil başına (dil sırasıyla). */
    langs: byLanguage((l) => confirmed.filter((s) => s.locale === l).length),
    weekly,
    lastAnnounce: lastAnnounce ? { title: lastAnnounce.title, n: lastAnnounce.n ?? 0, at: lastAnnounce.at! } : null,
    messages: { total: recent.length, replied: replied.length, replyHours },
  };
}

// --- Etkinlik takvimi: son 53 hafta, yazılar ---

export function activity() {
  const weeks = 53;
  const today = zoned(`${dayOf()}T12:00:00`);
  // Pazartesi başlayan haftalar; son sütun bu hafta.
  const weekday = (today.getUTCDay() + 6) % 7;
  const start = new Date(today.getTime() - ((weeks - 1) * 7 + weekday) * DAY);
  const startDay = dayOf(start);
  const now = new Date();
  const postDays = db
    .select({ day: istDay(posts.publishedAt), n: count() })
    .from(posts)
    .where(and(eq(posts.status, 'published'), lte(posts.publishedAt, now), gte(posts.publishedAt, zoned(`${startDay}T00:00:00`))))
    .groupBy(istDay(posts.publishedAt))
    .all();
  const perPost = new Map(postDays.map((r) => [r.day, r.n]));
  const todayKey = dayOf();
  const days = Array.from({ length: weeks * 7 }, (_, i) => {
    const day = dayOf(new Date(start.getTime() + i * DAY));
    const posts = perPost.get(day) ?? 0;
    return { day, future: day > todayKey, posts, total: posts };
  });

  // Yazı serisi: en az bir yazı yayımlanan art arda haftalar. Bu hafta henüz boşsa seri geçen haftadan sayılır.
  const postWeeks = Array.from({ length: weeks }, (_, w) => days.slice(w * 7, w * 7 + 7).some((d) => d.posts > 0));
  let current = 0;
  for (let w = weeks - 1 - (postWeeks[weeks - 1] ? 0 : 1); w >= 0 && postWeeks[w]; w--) current++;
  let longest = 0;
  let run = 0;
  for (const has of postWeeks) longest = Math.max(longest, (run = has ? run + 1 : 0));
  // En çok yazılan gün (bütün yazılar).
  const byWeekday = Array.from({ length: 7 }, () => 0);
  for (const r of db.select({ at: posts.publishedAt }).from(posts).where(and(eq(posts.status, 'published'), lte(posts.publishedAt, now))).all()) {
    const p = zonedParts(r.at!);
    byWeekday[(new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay() + 6) % 7]!++;
  }
  const best = Math.max(...byWeekday);
  return {
    days,
    max: Math.max(1, ...days.map((d) => d.total)),
    totals: { posts: days.reduce((a, d) => a + d.posts, 0) },
    streak: { current, longest },
    bestWeekday: best > 0 ? byWeekday.indexOf(best) : null,
  };
}

// --- İçerik sağlığı: dikkat isteyenler ---

export interface HealthIssue {
  key: string;
  label: string;
  n: number;
  href: string;
  tone: 'caution' | 'destructive';
}

export function health(): HealthIssue[] {
  const now = new Date();
  const rows = db
    .select({ post: posts, tr: postTranslations, cover: images })
    .from(posts)
    .innerJoin(postTranslations, eq(postTranslations.postId, posts.id))
    .leftJoin(images, eq(images.id, posts.coverImageId))
    .where(eq(posts.status, 'published'))
    .all();
  const langsOf = new Map<number, Set<string>>();
  const noCover = new Set<number>();
  const noKeyword = new Set<number>();
  const lowSeo = new Set<number>();
  const host = new URL(env.siteUrl).hostname;
  const names = new Map<Locale, string>();
  const siteName = (l: Locale) => names.get(l) ?? names.set(l, siteIdentity(l).name).get(l)!;
  const pool = focusKeywordPool();
  for (const { post, tr, cover } of rows) {
    (langsOf.get(post.id) ?? langsOf.set(post.id, new Set()).get(post.id)!).add(tr.locale);
    if (!post.coverImageId) noCover.add(post.id);
    const l = tr.locale;
    const kw = (tr.focusKeyword ?? '').split(',')[0]?.trim().toLocaleLowerCase(l) ?? '';
    if (!kw) { noKeyword.add(post.id); continue; }
    // Puan yazı listesindekiyle aynı hesaptır; odak kelimesi olmayan yazılar ayrıca sayılır.
    const score = analyzeSeo({
      ...postTitleOptions(),
      // Analiz yalnızca Türkçe küçük harf kurallarını ayırır; diğer diller İngilizce gibi işlenir.
      locale: l as Parameters<typeof analyzeSeo>[0]['locale'], siteName: siteName(l), host, keyword: tr.focusKeyword ?? '', title: tr.title, seoTitle: tr.seoTitle ?? '',
      seoDescription: tr.seoDescription ?? '', excerpt: tr.excerpt ?? '', summary: tr.summary ?? '', slug: tr.slug, path: path(l, 'posts', tr.slug),
      body: tr.body, tags: tr.tags, cover: cover ? { alt: cover.alt ?? '' } : null,
      usedElsewhere: pool.filter((k) => k.postId !== post.id && k.locale === l && k.keyword.toLocaleLowerCase(l) === kw).map((k) => k.title),
    }).score;
    if (score < 50) lowSeo.add(post.id);
  }
  // Sitede açık dillerden birinde metni olmayan yayındaki yazılar.
  const open = locales();
  const untranslated = [...langsOf.values()].filter((s) => open.some((l) => !s.has(l))).length;
  const staleDrafts = db.select({ n: count() }).from(posts).where(and(eq(posts.status, 'draft'), lt(posts.updatedAt, new Date(now.getTime() - 30 * DAY)))).get()?.n ?? 0;
  const oldPending = db.select({ n: count() }).from(comments).where(and(eq(comments.status, 'pending'), lt(comments.createdAt, new Date(now.getTime() - 3 * DAY)))).get()?.n ?? 0;
  const failedLogins = db.select({ n: count() }).from(auditLog).where(and(eq(auditLog.action, 'giris-hatali'), gte(auditLog.createdAt, new Date(now.getTime() - 7 * DAY)))).get()?.n ?? 0;
  const staleFollowers = db.select({ n: count() }).from(links).where(and(isNotNull(links.followers), eq(links.hidden, false), sql`coalesce(${links.followersUpdatedAt}, 0) < ${Math.floor((now.getTime() - 30 * DAY) / 1000)}`)).get()?.n ?? 0;

  // SEO modülü: son taramanın önemli sorunları ve Google'ın dizine almadığı ya da sorunlu bulduğu adresler.
  const seoOn = moduleOn('seo');
  const scanBad = seoOn ? (lastScan()?.issues.filter((i) => i.severity === 'bad').length ?? 0) : 0;
  const indexFail = seoOn ? (db.select({ n: count() }).from(schema.indexStatus).where(eq(schema.indexStatus.verdict, 'FAIL')).get()?.n ?? 0) : 0;
  const backup = backupStatus();
  const issues: HealthIssue[] = [
    { key: 'backup', label: backup.lastError ? pt('The database cannot be backed up') : pt('The last database backup is older than 26 hours'), n: backup.stale ? 1 : 0, href: adm('/system?section=backup'), tone: 'destructive' },
    { key: 'errors', label: pt('server errors in the last 24 hours'), n: errorsSince(86_400_000), href: adm('/system?section=status#hatalar'), tone: 'caution' },
    { key: 'turnstile', label: pt('No Turnstile key: the comment, contact and sign-up forms are closed'), n: turnstileMode() === 'missing' ? 1 : 0, href: adm('/system?section=integrations#e-turnstile'), tone: 'destructive' },
    { key: 'scan', label: pt('serious problems in the SEO scan (broken links, duplicate titles…)'), n: scanBad, href: adm('/seo?section=overview#tarama'), tone: 'destructive' },
    { key: 'index', label: pt('addresses Google found a problem with'), n: indexFail, href: adm('/seo?section=search-console'), tone: 'destructive' },
    { key: 'seo', label: pt('posts with a weak SEO score'), n: lowSeo.size, href: adm('/posts?status=published'), tone: 'destructive' },
    { key: 'login', label: pt('failed sign-in attempts in the last 7 days'), n: failedLogins, href: adm('/security'), tone: 'destructive' },
    { key: 'pending', label: pt('comments waiting for more than 3 days'), n: oldPending, href: adm('/inbox'), tone: 'caution' },
    { key: 'translation', label: pt('posts missing a translation'), n: untranslated, href: adm('/posts?status=untranslated'), tone: 'caution' },
    { key: 'keyword', label: pt('posts without a focus keyword'), n: noKeyword.size, href: adm('/posts?status=published'), tone: 'caution' },
    { key: 'cover', label: pt('posts without a cover image'), n: noCover.size, href: adm('/posts?status=published'), tone: 'caution' },
    { key: 'drafts', label: pt('drafts untouched for more than 30 days'), n: staleDrafts, href: adm('/posts?status=draft'), tone: 'caution' },
    { key: 'followers', label: pt('links with a follower count older than 30 days'), n: staleFollowers, href: adm('/links'), tone: 'caution' },
  ];
  return issues.filter((i) => i.n > 0);
}

// --- Özet: Nabız ---

/** Özet'in karşılama kartları: görüntüleme, yorum, yazı ve abone; son 14 günün serileriyle. */
export function overview() {
  const now = new Date();
  const year = yearOf(now);
  const yearStart = zoned(`${year}-01-01T00:00:00`);
  const sum7 = (s: number[], from: number) => s.slice(from, from + 7).reduce((a, b) => a + b, 0);
  const week = (s: number[]) => ({ week: sum7(s, 7), change: pct(sum7(s, 7), sum7(s, 0)), series: s });
  const n = (q: { n: number } | undefined) => q?.n ?? 0;

  const views = viewsByDay(14).map((d) => d.n);
  const visitorComments = and(ne(comments.status, 'spam'), eq(comments.isAuthor, false));
  const commentSeries = perDay(comments, comments.createdAt, 14, visitorComments);
  const subSeries = perDay(subscribers, subscribers.confirmedAt, 14, isNotNull(subscribers.confirmedAt));

  const live = and(eq(posts.status, 'published'), isNull(posts.deletedAt), lte(posts.publishedAt, now));
  return {
    views: { ...week(views), today: views[13] ?? 0 },
    comments: {
      ...week(commentSeries),
      total: n(db.select({ n: count() }).from(comments).where(and(eq(comments.status, 'approved'), eq(comments.isAuthor, false))).get()),
    },
    posts: {
      total: n(db.select({ n: count() }).from(posts).where(live).get()),
      year: n(db.select({ n: count() }).from(posts).where(and(live, gte(posts.publishedAt, yearStart))).get()),
      drafts: n(db.select({ n: count() }).from(posts).where(and(eq(posts.status, 'draft'), isNull(posts.deletedAt))).get()),
      scheduled: n(db.select({ n: count() }).from(posts).where(and(eq(posts.status, 'published'), isNull(posts.deletedAt), gte(posts.publishedAt, now))).get()),
    },
    // Modül kapalıyken Özet'te yeri yoktur.
    downloads: downloadsOn() ? { week: downloadsTotal(7), total: n(db.select({ n: count() }).from(schema.downloads).where(isNull(schema.downloads.deletedAt)).get()) } : null,
    subscribers: {
      ...week(subSeries),
      total: audienceCount(),
    },
  };
}
