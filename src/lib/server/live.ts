// Şu anda sitede olanlar (İstatistikler → Şu anda sitede). Yalnızca bellekte tutulur, veritabanına hiçbir şey yazılmaz.
// Ziyaretçi, IP ve tarayıcısının rastgele bir anahtarla alınmış özetiyle ayırt edilir: anahtar sunucu her açıldığında
// değişir ve hiçbir yere yazılmaz, özet de ziyaretçi ayrılınca silinir. Böylece aynı kişinin iki sekmesi bir sayılır.
// Cloudflare'de site boştayken bellekten atılabilir; açık sayfalar dakikada bir haber verdiği için liste yeniden dolar.
import { createHmac, randomBytes } from 'node:crypto';
import { pageNamer } from './dashboard';
import { pagePath } from './traffic';

/** Açık sayfa dakikada bir haber verir (fx.ts). Bu süre sessiz kalan gitmiş sayılır (tarayıcı kapandı, bağlantı koptu). */
const GONE_MS = 130_000;
/** Uydurma isteklerle bellek şişirilemesin. */
const MAX = 5_000;
const PAGES = 6;

const present = new Map<string, { path: string; phone: boolean; at: number }>();
// Cloudflare modül yüklenirken rastgele sayı üretmeye izin vermez: ilk kullanımda üretilir.
let secret: Buffer | undefined;
const visitorKey = (ip: string, ua: string) => createHmac('sha256', (secret ??= randomBytes(32))).update(`${ip}\n${ua}`).digest('base64url');

function sweep(now: number) {
  for (const [k, v] of present) if (now - v.at > GONE_MS) present.delete(k);
}

/** Ziyaretçi bu sayfada: sayfa açılınca, öne gelince ve açık kaldıkça. */
export function markPresent(ip: string, ua: string, rawPath: string, now = Date.now()) {
  const path = pagePath(rawPath);
  if (!path) return;
  const key = visitorKey(ip, ua);
  if (!present.has(key) && present.size >= MAX) {
    sweep(now);
    if (present.size >= MAX) return;
  }
  present.set(key, { path, phone: /Mobi|Android/i.test(ua), at: now });
}

/** Ziyaretçi sayfadan ayrıldı. Bu arada başka bir sayfaya geçtiyse (ya da başka sekmedeyse) yerinde kalır. */
export function markGone(ip: string, ua: string, rawPath: string) {
  const key = visitorKey(ip, ua);
  if (present.get(key)?.path === pagePath(rawPath)) present.delete(key);
}

export interface LiveVisitors { total: number; phones: number; pages: { path: string; name: string; n: number }[]; more: number }

/** Şu anda sitede olanlar: toplam, telefondakiler ve en kalabalık sayfalar. `more`: listeye sığmayan sayfa sayısı. */
export function liveVisitors(now = Date.now()): LiveVisitors {
  sweep(now);
  if (!present.size) return { total: 0, phones: 0, pages: [], more: 0 };
  const counts = new Map<string, number>();
  let phones = 0;
  for (const v of present.values()) {
    counts.set(v.path, (counts.get(v.path) ?? 0) + 1);
    if (v.phone) phones++;
  }
  const name = pageNamer();
  const pages = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return { total: present.size, phones, pages: pages.slice(0, PAGES).map(([path, n]) => ({ path, name: name(path), n })), more: Math.max(0, pages.length - PAGES) };
}
