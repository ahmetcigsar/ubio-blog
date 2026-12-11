// Yönetim panelinin istatistikleri: Özet (/yonetim) ve İstatistikler (/yonetim/istatistikler). Yalnızca veritabanında zaten duran bilgiler kullanılır:
// sayfa görüntüleme ve tıklama sayaçları, yazılar, kayıtlar, yorumlar, mesajlar, aboneler ve hareket kaydı.
// Ziyaretçiye ait yeni hiçbir şey toplanmaz.
import { and, count, desc, eq, gte, isNotNull, isNull, lt, lte, ne, sql, type SQL } from 'drizzle-orm';
import type { SQLiteColumn, SQLiteTable } from 'drizzle-orm/sqlite-core';
import { db, schema } from '../../db';
import { routes, path, type Locale, type RouteKey } from '../i18n';
import { analyzeSeo } from '../seo-analysis';
import { focusKeywordPool } from './admin';
import { listAllLinks, siteIdentity, yearOf } from './content';
import { env } from './env';
import { sectionOf, type Section } from './media';
import { clicksByDay, clicksByLink, dayOf, daysAgo, RETENTION_DAYS, viewsByDay, viewsByPath, viewsOfPaths, viewsTotal } from './traffic';

const { posts, postTranslations, mediaItems, comments, messages, subscribers, links, auditLog, images } = schema;
const DAY = 86_400_000;

/** Unix saniyesi tutan sütunun İstanbul saatine göre günü (Türkiye yıl boyu UTC+3). */
const istDay = (col: SQLiteColumn) => sql<string>`date(${col}, 'unixepoch', '+3 hours')`;
/** Gün aralığının (bugün dahil son `days` gün) başlangıç anı. */
const since = (days: number) => new Date(`${daysAgo(days - 1)}T00:00:00+03:00`);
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

// --- Aralık: adresteki ?gun= değeri ---

export const RANGES = [7, 30, 90, 365] as const;
export type Range = (typeof RANGES)[number];
export const rangeOf = (url: URL): Range => RANGES.find((r) => String(r) === url.searchParams.get('gun')) ?? 30;
export const periodLabel = (range: number) => (range === 365 ? '1 yıl' : `${range} gün`);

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
  const comparable = range * 2 <= RETENTION_DAYS;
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
  const mail = perDay(messages, messages.createdAt, range).reduce((a, b) => a + b, 0);
  return [
    { key: 'write', label: 'Görüntüleme', href: `/yonetim/istatistikler?gun=${range}#h-ziyaret`, ...views },
    { key: 'signal', label: 'Bağlantı tıklaması', href: '/yonetim/baglantilar', ...clicks },
    { key: 'read', label: 'Yeni abone', href: '/yonetim/aboneler', ...subs },
    { key: 'watch', label: 'Yorum', href: '/yonetim/gelen', ...talk, note: mail ? `+ ${mail} mesaj` : undefined },
  ];
}

// --- Adres → okunur ad ---

const NAMES: Partial<Record<RouteKey, string>> = { home: 'Ana sayfa', posts: 'Yazılar', watched: 'İzlediklerim', read: 'Okuduklarım', listened: 'Dinlediklerim', about: 'Hakkımda', contact: 'İletişim', links: 'Bağlantılar', year: 'Yıl özeti', privacy: 'Gizlilik', search: 'Arama', now: 'Şu sıralar', stats: 'İstatistik', lists: 'Listeler' };

/** Sayaçtaki adresleri yazı ve kayıt başlıklarına, bölüm adlarına çevirir. */
export function pageNamer() {
  const postTitles = new Map(db.select({ slug: postTranslations.slug, locale: postTranslations.locale, title: postTranslations.title }).from(postTranslations).all().map((r) => [`${routes.posts[r.locale]}/${r.slug}`, r.title]));
  const mediaTitles = new Map(db.select({ slug: mediaItems.slug, title: mediaItems.title }).from(mediaItems).all().map((r) => [r.slug, r.title]));
  return (p: string) => {
    if (postTitles.has(p)) return postTitles.get(p)!;
    for (const [key, name] of Object.entries(NAMES) as [RouteKey, string][]) {
      for (const locale of ['tr', 'en'] as const) {
        const base = routes[key][locale];
        if (p === base) return locale === 'en' && key !== 'home' ? `${name} (EN)` : locale === 'en' ? 'Ana sayfa (EN)' : name;
        if (key !== 'home' && p.startsWith(`${base}/`)) return mediaTitles.get(p.slice(base.length + 1)) ?? `${name} › ${p.slice(base.length + 1)}`;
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
  const comparable = range * 2 <= RETENTION_DAYS;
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
  const prev = range * 2 <= RETENTION_DAYS ? viewsByPath(range, range) : null;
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

// --- En çok görüntülenen kayıtlar: film, dizi, kitap ve müzik sayfaları ---

const MEDIA_ROUTES: [Section, 'watch' | 'read' | 'listen'][] = [['watched', 'watch'], ['read', 'read'], ['listened', 'listen']];

export function mediaViews(range: number, name: (p: string) => string, limit = 8) {
  const out = new Map<string, { slug: string; name: string; tone: string; n: number; path: string }>();
  for (const [p, n] of viewsByPath(range)) {
    for (const [sec, tone] of MEDIA_ROUTES) {
      for (const l of ['tr', 'en'] as const) {
        const base = `${routes[sec][l]}/`;
        if (!p.startsWith(base) || p.slice(base.length).includes('/')) continue;
        // İki dildeki adres aynı kayda gider: sayılar kayıt başına toplanır.
        const slug = p.slice(base.length);
        const e = out.get(slug) ?? { slug, name: name(`${routes[sec].tr}/${slug}`), tone, n: 0, path: `${routes[sec].tr}/${slug}` };
        e.n += n;
        out.set(slug, e);
      }
    }
  }
  return [...out.values()].sort((a, b) => b.n - a.n).slice(0, limit);
}

// --- Trafik nereye gidiyor: bölüm ve dil payı ---

const SECTION_OF_ROUTE: Partial<Record<RouteKey, 'write' | Section>> = { posts: 'write', watched: 'watched', read: 'read', listened: 'listened' };

export function trafficSplit(range: number) {
  const parts = { write: 0, watched: 0, read: 0, listened: 0, other: 0 };
  const langs = { tr: 0, en: 0 };
  for (const [p, n] of viewsByPath(range)) {
    langs[p === '/en' || p.startsWith('/en/') ? 'en' : 'tr'] += n;
    let hit: keyof typeof parts = 'other';
    for (const [key, sec] of Object.entries(SECTION_OF_ROUTE) as [RouteKey, 'write' | Section][]) {
      if ((['tr', 'en'] as const).some((l) => p === routes[key][l] || p.startsWith(`${routes[key][l]}/`))) hit = sec;
    }
    parts[hit] += n;
  }
  const total = langs.tr + langs.en;
  return {
    total,
    sections: [
      { key: 'write', label: 'Yazılar', n: parts.write },
      { key: 'watch', label: 'İzlediklerim', n: parts.watched },
      { key: 'read', label: 'Okuduklarım', n: parts.read },
      { key: 'listen', label: 'Dinlediklerim', n: parts.listened },
      { key: 'signal', label: 'Diğer sayfalar', n: parts.other },
    ],
    langs,
  };
}

// --- Son yazıların performansı: ilk 7 gün ---

const plusDays = (day: string, n: number) => dayOf(new Date(new Date(`${day}T12:00:00+03:00`).getTime() + n * DAY));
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
    if (r.locale === 'tr') e.title = r.title;
    e.paths.push(path(r.locale as Locale, 'posts', r.slug));
    byPost.set(r.id, e);
  }
  const all = [...byPost.values()].sort((a, b) => b.publishedAt.getTime() - a.publishedAt.getTime());
  const hits = new Map<string, { day: string; n: number }[]>();
  for (const v of viewsOfPaths(all.flatMap((p) => p.paths))) (hits.get(v.path) ?? hits.set(v.path, []).get(v.path)!).push(v);
  const commentCounts = new Map(db.select({ id: comments.postId, n: count() }).from(comments).where(eq(comments.status, 'approved')).groupBy(comments.postId).all().map((r) => [r.id, r.n]));
  const rangeStart = daysAgo(range - 1);
  const oldest = daysAgo(RETENTION_DAYS - 1);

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
  const prev = range * 2 <= RETENTION_DAYS ? clicksByLink(range, range) : null;
  return listAllLinks()
    .map((l) => {
      let host = '';
      try { host = new URL(l.url).hostname.replace(/^www\./, ''); } catch { host = l.url; }
      const n = cur.get(l.id) ?? 0;
      return { id: l.id, label: l.labelTr, host, hidden: l.hidden, n, change: prev ? pct(n, prev.get(l.id) ?? 0) : null, total: l.clicks };
    })
    .filter((l) => l.n > 0 || l.total > 0)
    .sort((a, b) => b.n - a.n || b.total - a.total);
}

// --- Kitle: aboneler, duyurular, mesaj yanıtları ---

export function audience() {
  const subs = db.select({ locale: subscribers.locale, confirmedAt: subscribers.confirmedAt, createdAt: subscribers.createdAt }).from(subscribers).all();
  const confirmed = subs.filter((s) => s.confirmedAt);
  // Onay oranı: kaydı iki günden eski olanlar üzerinden (yeni kayıtların onaylamaya vakti olsun).
  const settled = subs.filter((s) => s.createdAt.getTime() < Date.now() - 2 * DAY);
  const weeks = 12;
  const weekly = Array.from({ length: weeks }, () => 0);
  for (const s of confirmed) {
    const ago = Math.floor((Date.now() - s.confirmedAt!.getTime()) / (7 * DAY));
    if (ago < weeks) weekly[weeks - 1 - ago]!++;
  }
  const lastAnnounce = db
    .select({ title: postTranslations.title, n: posts.notifiedCount, at: posts.notifiedAt })
    .from(posts)
    .innerJoin(postTranslations, and(eq(postTranslations.postId, posts.id), eq(postTranslations.locale, 'tr')))
    .where(and(isNotNull(posts.notifiedAt), sql`${posts.notifiedCount} > 0`))
    .orderBy(desc(posts.notifiedAt))
    .get();
  // Mesajlar: son 90 gündekilerin yanıtlanma oranı ve ortalama yanıt süresi.
  const recent = db.select({ createdAt: messages.createdAt, repliedAt: messages.repliedAt }).from(messages).where(gte(messages.createdAt, since(90))).all();
  const replied = recent.filter((m) => m.repliedAt);
  const replyHours = replied.length ? replied.reduce((a, m) => a + (m.repliedAt!.getTime() - m.createdAt.getTime()), 0) / replied.length / 3_600_000 : null;
  return {
    confirmed: confirmed.length,
    pending: subs.length - confirmed.length,
    confirmRate: settled.length ? Math.round((settled.filter((s) => s.confirmedAt).length / settled.length) * 100) : null,
    langs: { tr: confirmed.filter((s) => s.locale === 'tr').length, en: confirmed.filter((s) => s.locale === 'en').length },
    weekly,
    lastAnnounce: lastAnnounce ? { title: lastAnnounce.title, n: lastAnnounce.n ?? 0, at: lastAnnounce.at! } : null,
    messages: { total: recent.length, replied: replied.length, replyHours },
  };
}

// --- Etkinlik takvimi: son 53 hafta, yazı ve kayıtlar ---

export function activity() {
  const weeks = 53;
  const today = new Date(`${dayOf()}T12:00:00+03:00`);
  // Pazartesi başlayan haftalar; son sütun bu hafta.
  const weekday = (today.getUTCDay() + 6) % 7;
  const start = new Date(today.getTime() - ((weeks - 1) * 7 + weekday) * DAY);
  const startDay = dayOf(start);
  const now = new Date();
  const postDays = db
    .select({ day: istDay(posts.publishedAt), n: count() })
    .from(posts)
    .where(and(eq(posts.status, 'published'), lte(posts.publishedAt, now), gte(posts.publishedAt, new Date(`${startDay}T00:00:00+03:00`))))
    .groupBy(istDay(posts.publishedAt))
    .all();
  const mediaDays = db
    .select({ day: istDay(mediaItems.consumedAt), kind: mediaItems.kind, n: count() })
    .from(mediaItems)
    .where(and(eq(mediaItems.status, 'done'), gte(mediaItems.consumedAt, new Date(`${startDay}T00:00:00+03:00`))))
    .groupBy(istDay(mediaItems.consumedAt), mediaItems.kind)
    .all();
  const cell = new Map<string, { posts: number; watched: number; read: number; listened: number }>();
  const at = (d: string) => cell.get(d) ?? cell.set(d, { posts: 0, watched: 0, read: 0, listened: 0 }).get(d)!;
  for (const r of postDays) at(r.day).posts += r.n;
  for (const r of mediaDays) at(r.day)[sectionOf(r.kind)] += r.n;

  const todayKey = dayOf();
  const days = Array.from({ length: weeks * 7 }, (_, i) => {
    const day = dayOf(new Date(start.getTime() + i * DAY));
    const c = cell.get(day) ?? { posts: 0, watched: 0, read: 0, listened: 0 };
    return { day, future: day > todayKey, ...c, total: c.posts + c.watched + c.read + c.listened };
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
    byWeekday[(new Date(r.at!.getTime() + 3 * 3_600_000).getUTCDay() + 6) % 7]!++;
  }
  const best = Math.max(...byWeekday);
  return {
    days,
    max: Math.max(1, ...days.map((d) => d.total)),
    totals: days.reduce((a, d) => ({ posts: a.posts + d.posts, media: a.media + d.watched + d.read + d.listened }), { posts: 0, media: 0 }),
    streak: { current, longest },
    bestWeekday: best > 0 ? byWeekday.indexOf(best) : null,
  };
}

// --- Bu yılın tüketimi ---

export function consumption(year = yearOf(new Date())) {
  const from = new Date(`${year}-01-01T00:00:00+03:00`);
  const items = db
    .select({ kind: mediaItems.kind, rating: mediaItems.rating, runtime: mediaItems.runtime, times: mediaItems.times, genres: mediaItems.genres, favorite: mediaItems.favorite, consumedAt: mediaItems.consumedAt, creator: mediaItems.creator })
    .from(mediaItems)
    .where(and(eq(mediaItems.status, 'done'), gte(mediaItems.consumedAt, from)))
    .all();
  const months = Array.from({ length: 12 }, () => ({ watched: 0, read: 0, listened: 0 }));
  const genres = new Map<string, number>();
  const creators: Record<Section, Map<string, number>> = { watched: new Map(), read: new Map(), listened: new Map() };
  let minutes = 0;
  let ratingSum = 0;
  let rated = 0;
  for (const it of items) {
    const m = Number(new Intl.DateTimeFormat('en', { month: 'numeric', timeZone: 'Europe/Istanbul' }).format(it.consumedAt)) - 1;
    months[m]![sectionOf(it.kind)]++;
    if (it.kind === 'film' && it.runtime) minutes += it.runtime * it.times;
    if (it.rating) { ratingSum += it.rating / 2; rated++; }
    for (const g of it.genres?.tr ?? []) genres.set(g, (genres.get(g) ?? 0) + 1);
    const c = creators[sectionOf(it.kind)];
    for (const who of (it.creator ?? '').split(',').map((x) => x.trim()).filter(Boolean)) c.set(who, (c.get(who) ?? 0) + 1);
  }
  const top = (m: Map<string, number>, n: number) => [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'tr')).slice(0, n).map(([name, n]) => ({ name, n }));
  const of = (s: Section) => items.filter((i) => sectionOf(i.kind) === s).length;
  return {
    year,
    counts: { watched: of('watched'), read: of('read'), listened: of('listened') },
    films: items.filter((i) => i.kind === 'film').length,
    hours: Math.round(minutes / 60),
    average: rated ? ratingSum / rated : null,
    favorites: items.filter((i) => i.favorite).length,
    genres: top(genres, 8),
    creators: { watched: top(creators.watched, 3), read: top(creators.read, 3), listened: top(creators.listened, 3) },
    months,
    monthMax: Math.max(1, ...months.map((m) => m.watched + m.read + m.listened)),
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
  const locales = new Map<number, Set<string>>();
  const noCover = new Set<number>();
  const noKeyword = new Set<number>();
  const lowSeo = new Set<number>();
  const host = new URL(env.siteUrl).hostname;
  const names = { tr: siteIdentity('tr').name, en: siteIdentity('en').name };
  const pool = focusKeywordPool();
  for (const { post, tr, cover } of rows) {
    (locales.get(post.id) ?? locales.set(post.id, new Set()).get(post.id)!).add(tr.locale);
    if (!post.coverImageId) noCover.add(post.id);
    const l = tr.locale as Locale;
    const kw = (tr.focusKeyword ?? '').split(',')[0]?.trim().toLocaleLowerCase(l) ?? '';
    if (!kw) { noKeyword.add(post.id); continue; }
    // Puan yazı listesindekiyle aynı hesaptır; odak kelimesi olmayan yazılar ayrıca sayılır.
    const score = analyzeSeo({
      locale: l, siteName: names[l], host, keyword: tr.focusKeyword ?? '', title: tr.title, seoTitle: tr.seoTitle ?? '',
      seoDescription: tr.seoDescription ?? '', excerpt: tr.excerpt ?? '', slug: tr.slug, path: `${routes.posts[l]}/${tr.slug}`,
      body: tr.body, tags: tr.tags, cover: cover ? { alt: cover.alt ?? '' } : null,
      usedElsewhere: pool.filter((k) => k.postId !== post.id && k.locale === l && k.keyword.toLocaleLowerCase(l) === kw).map((k) => k.title),
    }).score;
    if (score < 50) lowSeo.add(post.id);
  }
  const untranslated = [...locales.values()].filter((s) => s.size < 2).length;
  const staleDrafts = db.select({ n: count() }).from(posts).where(and(eq(posts.status, 'draft'), lt(posts.updatedAt, new Date(now.getTime() - 30 * DAY)))).get()?.n ?? 0;
  const noImage = db.select({ n: count() }).from(mediaItems).where(and(eq(mediaItems.status, 'done'), isNull(mediaItems.imageId))).get()?.n ?? 0;
  const oldPending = db.select({ n: count() }).from(comments).where(and(eq(comments.status, 'pending'), lt(comments.createdAt, new Date(now.getTime() - 3 * DAY)))).get()?.n ?? 0;
  const failedLogins = db.select({ n: count() }).from(auditLog).where(and(eq(auditLog.action, 'giris-hatali'), gte(auditLog.createdAt, new Date(now.getTime() - 7 * DAY)))).get()?.n ?? 0;
  const staleFollowers = db.select({ n: count() }).from(links).where(and(isNotNull(links.followers), eq(links.hidden, false), sql`coalesce(${links.followersUpdatedAt}, 0) < ${Math.floor((now.getTime() - 30 * DAY) / 1000)}`)).get()?.n ?? 0;

  const issues: HealthIssue[] = [
    { key: 'seo', label: 'SEO puanı zayıf yazı', n: lowSeo.size, href: '/yonetim/yazilar?durum=yayinda', tone: 'destructive' },
    { key: 'login', label: 'son 7 günde hatalı giriş denemesi', n: failedLogins, href: '/yonetim/guvenlik', tone: 'destructive' },
    { key: 'pending', label: '3 günden uzun bekleyen yorum', n: oldPending, href: '/yonetim/gelen', tone: 'caution' },
    { key: 'translation', label: 'çevirisi eksik yazı', n: untranslated, href: '/yonetim/yazilar?durum=ceviri', tone: 'caution' },
    { key: 'keyword', label: 'odak kelimesi olmayan yazı', n: noKeyword.size, href: '/yonetim/yazilar?durum=yayinda', tone: 'caution' },
    { key: 'cover', label: 'kapak görseli olmayan yazı', n: noCover.size, href: '/yonetim/yazilar?durum=yayinda', tone: 'caution' },
    { key: 'drafts', label: '30 günden uzun dokunulmamış taslak', n: staleDrafts, href: '/yonetim/yazilar?durum=taslak', tone: 'caution' },
    { key: 'media', label: 'görseli olmayan kayıt', n: noImage, href: '/yonetim/medya', tone: 'caution' },
    { key: 'followers', label: 'takipçi sayısı 30 günden eski bağlantı', n: staleFollowers, href: '/yonetim/baglantilar', tone: 'caution' },
  ];
  return issues.filter((i) => i.n > 0);
}
