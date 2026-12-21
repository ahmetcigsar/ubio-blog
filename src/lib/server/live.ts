// Şu anda sitede olanlar (Özet ve İstatistikler → Şu anda sitede). Yalnızca bellekte tutulur, veritabanına hiçbir şey yazılmaz.
// Ziyaretçi, IP ve tarayıcısının rastgele bir anahtarla alınmış özetiyle ayırt edilir: anahtar sunucu her açıldığında
// değişir ve hiçbir yere yazılmaz, özet de en geç yarım saat sonra silinir. Böylece aynı kişinin iki sekmesi bir sayılır.
// Ziyaretçinin geldiği site (yalnızca alan adı) ve ülkesi de yalnızca sitede kaldığı sürece bellekte durur.
// Cloudflare'de site boştayken bellekten atılabilir; açık sayfalar dakikada bir haber verdiği için liste yeniden dolar.
import { createHmac, randomBytes } from 'node:crypto';
import { countryLabel } from '../device';
import { pageNamer } from './dashboard';
import { pagePath, referrerHost } from './traffic';

/** Açık sayfa dakikada bir haber verir (fx.ts). Bu süre sessiz kalan gitmiş sayılır (tarayıcı kapandı, bağlantı koptu). */
const GONE_MS = 130_000;
/** Uydurma isteklerle bellek şişirilemesin. */
const MAX = 5_000;
const PAGES = 6;
const GROUPS = 5;
/** Dakika dakika gösterilen geçmiş (Google Analytics'teki "son 30 dakika" gibi). */
export const MINUTES = 30;

interface Visitor { path: string; phone: boolean; at: number; source: string | null; country: string | null }
const present = new Map<string, Visitor>();
/** Dakika numarası → o dakika sitede olanların anahtarları. Son `MINUTES` dakika tutulur. */
const minutes = new Map<number, Set<string>>();
// Cloudflare modül yüklenirken rastgele sayı üretmeye izin vermez: ilk kullanımda üretilir.
let secret: Buffer | undefined;
const visitorKey = (ip: string, ua: string) => createHmac('sha256', (secret ??= randomBytes(32))).update(`${ip}\n${ua}`).digest('base64url');
const minuteOf = (t: number) => Math.floor(t / 60_000);

function sweep(now: number) {
  for (const [k, v] of present) if (now - v.at > GONE_MS) present.delete(k);
  const oldest = minuteOf(now) - MINUTES + 1;
  for (const m of minutes.keys()) if (m < oldest) minutes.delete(m);
}

function seen(key: string, m: number) {
  let set = minutes.get(m);
  if (!set) minutes.set(m, (set = new Set()));
  if (set.size < MAX) set.add(key);
}

/** Gelinen site: yönlendirenin alan adı ya da bağlantıdaki utm_source. Yoksa null (doğrudan gelmiş). */
export function sourceOf(raw: unknown) {
  if (typeof raw !== 'string' || !raw) return null;
  return referrerHost(raw) ?? (/^[\w.-]{1,40}$/.test(raw) ? raw.toLowerCase() : null);
}

/**
 * Ziyaretçi bu sayfada: sayfa açılınca, öne gelince ve açık kaldıkça. `source`: gelinen site (yalnızca ilk sayfada
 * bilinir; sitede gezinirken korunur). `country`: iki harfli ülke kodu (Cloudflare arkasında).
 */
export function markPresent(ip: string, ua: string, rawPath: string, extra: { source?: unknown; country?: string | null } = {}, now = Date.now()) {
  const path = pagePath(rawPath);
  if (!path) return;
  const key = visitorKey(ip, ua);
  const before = present.get(key);
  if (!before && present.size >= MAX) {
    sweep(now);
    if (present.size >= MAX) return;
  }
  present.set(key, { path, phone: /Mobi|Android/i.test(ua), at: now, source: sourceOf(extra.source) ?? before?.source ?? null, country: extra.country ?? before?.country ?? null });
  // Haberler dakikada bir gelir: aradaki dakikalarda da sitedeydi (bir dakika atlanıp çizelgede boşluk görünmesin).
  const to = minuteOf(now);
  const from = before && now - before.at <= GONE_MS ? Math.max(minuteOf(before.at) + 1, to - 2) : to;
  for (let m = from; m <= to; m++) seen(key, m);
}

/** Ziyaretçi sayfadan ayrıldı. Bu arada başka bir sayfaya geçtiyse (ya da başka sekmedeyse) yerinde kalır. */
export function markGone(ip: string, ua: string, rawPath: string) {
  const key = visitorKey(ip, ua);
  if (present.get(key)?.path === pagePath(rawPath)) present.delete(key);
}

export interface LiveVisitors {
  total: number;
  phones: number;
  pages: { path: string; name: string; n: number }[];
  /** Listeye sığmayan sayfa sayısı. */
  more: number;
  /** Son `MINUTES` dakikada sitede olan (farklı) ziyaretçi sayısı. */
  recent: number;
  /** Her dakika sitede olanlar; en eskiden şimdiye, son değer bu dakika. */
  perMinute: number[];
  /** Şu anda sitede olanların geldiği siteler; `label` null ise doğrudan gelmiş. */
  sources: { label: string | null; n: number }[];
  /** Ülkeler (bayrak ve ad); yalnızca ülke biliniyorsa (Cloudflare arkasında) dolar. */
  countries: { label: string; n: number }[];
}

const top = <K>(counts: Map<K, number>, limit: number) => [...counts].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]))).slice(0, limit);
const tally = <K>(counts: Map<K, number>, k: K) => counts.set(k, (counts.get(k) ?? 0) + 1);

/** Şu anda sitede olanlar: toplam, cihaz, en kalabalık sayfalar, gelinen siteler, ülkeler ve son yarım saat. */
export function liveVisitors(now = Date.now()): LiveVisitors {
  sweep(now);
  const cur = minuteOf(now);
  const all = new Set(present.keys());
  const perMinute = Array.from({ length: MINUTES }, (_, i) => {
    const set = minutes.get(cur - MINUTES + 1 + i);
    set?.forEach((k) => all.add(k));
    // Bu dakika: henüz haber vermemiş olsa da sitede sayılanlar da.
    return i === MINUTES - 1 ? new Set([...(set ?? []), ...present.keys()]).size : (set?.size ?? 0);
  });
  const pages = new Map<string, number>();
  const sources = new Map<string | null, number>();
  const countries = new Map<string, number>();
  let phones = 0;
  for (const v of present.values()) {
    tally(pages, v.path);
    tally(sources, v.source);
    if (v.country) tally(countries, v.country);
    if (v.phone) phones++;
  }
  const name = present.size ? pageNamer() : () => '';
  const sortedPages = top(pages, Infinity);
  return {
    total: present.size,
    phones,
    pages: sortedPages.slice(0, PAGES).map(([path, n]) => ({ path, name: name(path), n })),
    more: Math.max(0, sortedPages.length - PAGES),
    recent: all.size,
    perMinute,
    sources: top(sources, GROUPS).map(([label, n]) => ({ label, n })),
    countries: top(countries, GROUPS).map(([code, n]) => ({ label: countryLabel(code) ?? code, n })),
  };
}

/** Yalnızca testler için: bellekteki her şeyi siler. */
export function resetLive() {
  present.clear();
  minutes.clear();
}
