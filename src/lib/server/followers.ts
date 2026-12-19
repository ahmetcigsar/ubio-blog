// Takipçi sayılarını açık API'si olan platformlardan günde bir kez çeker.
// YouTube (YOUTUBE_API_KEY gerekir), Bluesky, GitHub, Mastodon ve Spotify (sanatçı sayfası, Spotify anahtarlarıyla).
// Instagram, X, TikTok ve LinkedIn sayıları herkese açık bir API ile verilmediğinden elle girilir.
// Sayının değiştiği günlerdeki değer `follower_history` tablosunda tutulur: panel büyümeyi buradan gösterir.
import { panelLocale, pt } from '../pt';
import { asc, eq, lt } from 'drizzle-orm';
import { db, schema } from '../../db';
import { describeLink } from '../social';
import { getSettings, isLinkRow, setSetting } from './content';
import { internal } from './external-links';
import { keyOf } from './keys';
import { spotifyGet } from './sources';
import { dayOf, daysAgo } from './traffic';

const EVERY_MS = 24 * 3600_000;

async function json(url: string, init?: RequestInit) {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(pt('{hostname} answered {status}', { hostname: new URL(url).hostname, status: res.status }));
  return res.json() as Promise<any>;
}

const { followerHistory } = schema;
/** Geçmişin saklandığı süre (gün). */
const HISTORY_DAYS = 800;

/** Sayıyı bugünün değeri olarak geçmişe yazar (aynı gün yeniden yazılırsa son değer kalır). */
export function recordFollowers(linkId: number, n: number) {
  db.insert(followerHistory).values({ linkId, day: dayOf(), n }).onConflictDoUpdate({ target: [followerHistory.linkId, followerHistory.day], set: { n } }).run();
}

/** Hesap başına geçmiş: `days` gün önceki değer (o günden önceki son kayıt; yoksa geçmişin ilk kaydı) ve o günden
 *  bugüne kayıtlı değerler. Panel "30 günde +120" satırını ve küçük çizgiyi buradan çizer. */
export function followerTrends(days = 30) {
  const cut = daysAgo(days);
  const out = new Map<number, { base: number | null; since: string | null; points: { day: string; n: number }[] }>();
  for (const r of db.select().from(followerHistory).orderBy(asc(followerHistory.day)).all()) {
    const e = out.get(r.linkId) ?? { base: null, since: null, points: [] };
    // Dönemden önceki son kayıt taban olur; dönem içinde başlayan geçmişte ilk kayıt.
    if (r.day <= cut || e.base === null) { e.base = r.n; e.since = r.day; }
    if (r.day > cut) e.points.push({ day: r.day, n: r.n });
    out.set(r.linkId, e);
  }
  return out;
}

/** Desteklenen platformlar için sayı; desteklenmiyorsa null. `icon`: simgesi elle seçilmiş platform. */
export async function fetchFollowers(url: string, icon: string | null = null): Promise<number | null> {
  const s = describeLink({ id: 0, label: '', url, followers: null, icon }, panelLocale());
  const handle = s.handle?.replace(/^@/, '');
  if (!handle) return null;
  switch (s.platform) {
    case 'mastodon': {
      // Her sunucunun kendi açık API'si vardır; adres sahibinin yazdığı sunucudur, iç ağa giden adres istenmez.
      const host = new URL(url).host;
      const lookup = `https://${host}/api/v1/accounts/lookup?acct=${encodeURIComponent(handle.split('@')[0]!)}`;
      if (await internal(lookup)) return null;
      const d = await json(lookup, { redirect: 'error' });
      return typeof d.followers_count === 'number' ? d.followers_count : null;
    }
    case 'bluesky': {
      const d = await json(`https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile?actor=${encodeURIComponent(handle)}`);
      return typeof d.followersCount === 'number' ? d.followersCount : null;
    }
    case 'github': {
      const d = await json(`https://api.github.com/users/${encodeURIComponent(handle)}`, {
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'personal-site' },
      });
      return typeof d.followers === 'number' ? d.followers : null;
    }
    case 'youtube': {
      const key = keyOf('YOUTUBE_API_KEY');
      if (!key) return null;
      const u = new URL('https://www.googleapis.com/youtube/v3/channels');
      u.searchParams.set('part', 'statistics');
      u.searchParams.set('key', key);
      if (s.handle?.startsWith('@')) u.searchParams.set('forHandle', s.handle);
      else if (/^UC[\w-]{22}$/.test(handle)) u.searchParams.set('id', handle);
      else return null;
      const d = await json(u.toString());
      const st = d.items?.[0]?.statistics;
      return st && !st.hiddenSubscriberCount ? Number(st.subscriberCount) : null;
    }
    case 'spotify': {
      const id = url.match(/open\.spotify\.com\/(?:intl-[a-z]+\/)?artist\/([A-Za-z0-9]+)/)?.[1];
      if (!id || !keyOf('SPOTIFY_CLIENT_ID')) return null;
      const d = await spotifyGet(`/artists/${id}`);
      return typeof d.followers?.total === 'number' ? d.followers.total : null;
    }
    default:
      return null;
  }
}

/** Platform sayıyı otomatik veriyor mu (panelde göstermek için). */
export function autoFollowers(url: string, icon: string | null = null) {
  const s = describeLink({ id: 0, label: '', url, followers: null, icon }, panelLocale());
  const p = s.platform;
  if (p === 'youtube') return Boolean(keyOf('YOUTUBE_API_KEY'));
  if (p === 'spotify') return /\/artist\//.test(url) && Boolean(keyOf('SPOTIFY_CLIENT_ID'));
  if (p === 'mastodon') return /^https:\/\//.test(url) && Boolean(s.handle);
  return p === 'bluesky' || p === 'github';
}

export async function refreshFollowers() {
  const rows = db.select().from(schema.links).all();
  let updated = 0;
  const errors: string[] = [];
  for (const l of rows) {
    // Düğme olarak seçilmiş bir adres (ör. bir YouTube videosu) hesap değildir.
    if (!isLinkRow(l) || l.kind === 'button' || !autoFollowers(l.url, l.icon)) continue;
    try {
      const n = await fetchFollowers(l.url, l.icon);
      if (n === null) continue;
      db.update(schema.links).set({ followers: n, followersUpdatedAt: new Date() }).where(eq(schema.links.id, l.id)).run();
      recordFollowers(l.id, n);
      updated++;
    } catch (err) {
      errors.push(`${l.label}: ${(err as Error).message}`);
    }
  }
  db.delete(followerHistory).where(lt(followerHistory.day, daysAgo(HISTORY_DAYS))).run();
  setSetting('followersLastRun', String(Date.now()));
  setSetting('followersLastError', errors.join('; ').slice(0, 300));
  return { updated, errors };
}

/** Günde bir (bkz. schedule). */
export async function followerTick() {
  const last = Number(getSettings().followersLastRun || 0);
  if (Date.now() - last < EVERY_MS) return;
  await refreshFollowers().catch((err) => console.error('[followers] could not be updated:', err));
}
