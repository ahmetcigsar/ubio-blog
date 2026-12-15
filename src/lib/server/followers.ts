// Takipçi sayılarını açık API'si olan platformlardan günde bir kez çeker.
// YouTube (YOUTUBE_API_KEY gerekir), Bluesky, GitHub ve Spotify (sanatçı sayfası, Spotify anahtarlarıyla).
// Instagram, X, TikTok ve LinkedIn sayıları herkese açık bir API ile verilmediğinden elle girilir.
import { panelLocale, pt } from '../pt';
import { eq } from 'drizzle-orm';
import { db, schema } from '../../db';
import { describeLink } from '../social';
import { getSettings, setSetting } from './content';
import { env } from './env';
import { spotifyGet } from './sources';

const EVERY_MS = 24 * 3600_000;

async function json(url: string, init?: RequestInit) {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(pt('{hostname} answered {status}', { hostname: new URL(url).hostname, status: res.status }));
  return res.json() as Promise<any>;
}

/** Desteklenen platformlar için sayı; desteklenmiyorsa null. */
export async function fetchFollowers(url: string): Promise<number | null> {
  const s = describeLink({ id: 0, label: '', url, followers: null }, panelLocale());
  const handle = s.handle?.replace(/^@/, '');
  if (!handle) return null;
  switch (s.platform) {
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
      if (!env.youtubeKey) return null;
      const u = new URL('https://www.googleapis.com/youtube/v3/channels');
      u.searchParams.set('part', 'statistics');
      u.searchParams.set('key', env.youtubeKey);
      if (s.handle?.startsWith('@')) u.searchParams.set('forHandle', s.handle);
      else if (/^UC[\w-]{22}$/.test(handle)) u.searchParams.set('id', handle);
      else return null;
      const d = await json(u.toString());
      const st = d.items?.[0]?.statistics;
      return st && !st.hiddenSubscriberCount ? Number(st.subscriberCount) : null;
    }
    case 'spotify': {
      const id = url.match(/open\.spotify\.com\/(?:intl-[a-z]+\/)?artist\/([A-Za-z0-9]+)/)?.[1];
      if (!id || !env.spotify.id) return null;
      const d = await spotifyGet(`/artists/${id}`);
      return typeof d.followers?.total === 'number' ? d.followers.total : null;
    }
    default:
      return null;
  }
}

/** Platform sayıyı otomatik veriyor mu (panelde göstermek için). */
export function autoFollowers(url: string) {
  const p = describeLink({ id: 0, label: '', url, followers: null }, panelLocale()).platform;
  if (p === 'youtube') return Boolean(env.youtubeKey);
  if (p === 'spotify') return /\/artist\//.test(url) && Boolean(env.spotify.id);
  return p === 'bluesky' || p === 'github';
}

export async function refreshFollowers() {
  const rows = db.select().from(schema.links).all();
  let updated = 0;
  const errors: string[] = [];
  for (const l of rows) {
    if (!autoFollowers(l.url)) continue;
    try {
      const n = await fetchFollowers(l.url);
      if (n === null) continue;
      db.update(schema.links).set({ followers: n, followersUpdatedAt: new Date() }).where(eq(schema.links.id, l.id)).run();
      updated++;
    } catch (err) {
      errors.push(`${l.label}: ${(err as Error).message}`);
    }
  }
  setSetting('followersLastRun', String(Date.now()));
  setSetting('followersLastError', errors.join('; ').slice(0, 300));
  return { updated, errors };
}

export function startFollowerSchedule() {
  const g = globalThis as { __followerTimer?: NodeJS.Timeout };
  if (g.__followerTimer || env.dev) return;
  const tick = () => {
    const last = Number(getSettings().followersLastRun || 0);
    if (Date.now() - last < EVERY_MS) return;
    refreshFollowers().catch((err) => console.error('[followers] could not be updated:', err));
  };
  g.__followerTimer = setInterval(tick, 3600_000);
  g.__followerTimer.unref();
  setTimeout(tick, 90_000).unref();
}
