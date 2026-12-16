// Otomatik eşitleme: Letterboxd günlüğü (herkese açık RSS) ve Last.fm'de son yedi günde dinlenen albümler günde bir
// kayıtlara eklenir. Eklenen her satırın kimliği saklanır: panelden silinen kayıt yeniden eklenmez.
import { pt } from '../pt';
import { fromInputDate } from '../format';
import { getSettings, setSetting } from './content';
import { UserError } from './http';
import { addDrafts, type Draft } from './importer';
import { lastfmWeek } from './sources';

const DAY = 86_400_000;
const SEEN_MAX = 600;
export const LASTFM_MIN_PLAYS = 5;

export interface SyncConfig { letterboxd: string; lastfm: string; minPlays: number }
const json = <T>(key: string, fallback: T): T => {
  try {
    return (JSON.parse(getSettings()[key] || 'null') as T) ?? fallback;
  } catch {
    return fallback;
  }
};
export const syncConfig = (): SyncConfig => ({ letterboxd: '', lastfm: '', minPlays: LASTFM_MIN_PLAYS, ...json<Partial<SyncConfig>>('mediaSync', {}) });
export const syncOn = () => Boolean(syncConfig().letterboxd || syncConfig().lastfm);

export function saveSyncConfig(input: { letterboxd?: string; lastfm?: string; minPlays?: string }) {
  const name = (v: string | undefined) => (v ?? '').trim().replace(/^.*(?:letterboxd\.com|last\.fm\/user)\//, '').replace(/^@/, '').replace(/\/.*$/, '');
  const next = { letterboxd: name(input.letterboxd).toLowerCase(), lastfm: name(input.lastfm), minPlays: Math.min(Math.max(Math.round(Number(input.minPlays)) || LASTFM_MIN_PLAYS, 1), 100) };
  for (const v of [next.letterboxd, next.lastfm]) if (v && !/^[\w-]{2,40}$/.test(v)) throw new UserError(pt('Enter only the user name, without spaces.'));
  setSetting('mediaSync', JSON.stringify(next));
  setSetting('mediaSyncError', '');
}

const unescape = (v: string) => v.replace(/^<!\[CDATA\[([\s\S]*)\]\]>$/, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0*39;|&apos;/g, "'").replace(/&amp;/g, '&');

/** Letterboxd RSS'i. Günlük ve yorum satırları alınır; listeler (film adı olmayan satırlar) atlanır. */
export function parseLetterboxd(xml: string): { id: string; draft: Draft }[] {
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].flatMap(([, item]) => {
    const tag = (name: string) => {
      const m = item!.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`));
      return m ? unescape(m[1]!.trim()) : '';
    };
    const title = tag('letterboxd:filmTitle');
    const id = tag('guid');
    if (!title || !id) return [];
    const stars = Number(tag('letterboxd:memberRating'));
    const movie = tag('tmdb:movieId');
    const tv = tag('tmdb:tvId');
    // Açıklamada afiş ve yorum vardır; yorum yazılmamışsa yalnızca "Watched on …" satırı.
    const review = tag('description').replace(/<br\s*\/?>|<\/p>/gi, '\n').replace(/<[^>]+>/g, '').replace(/^\s*This review may contain spoilers\.?\s*/i, '').trim();
    return [{
      id,
      draft: {
        kind: 'film',
        title: title.slice(0, 300),
        creator: null,
        year: Number(tag('letterboxd:filmYear')) || null,
        rating: stars > 0 && stars <= 5 ? Math.round(stars * 2) : null,
        consumedAt: fromInputDate(tag('letterboxd:watchedDate')) ?? (Date.parse(tag('pubDate')) ? new Date(tag('pubDate')) : new Date()),
        note: review && !/^Watched on /.test(review) ? unescape(review).slice(0, 1000) : null,
        externalUrl: /^https:\/\/letterboxd\.com\//.test(tag('link')) ? tag('link') : null,
        isbn: null,
        status: 'done',
        times: tag('letterboxd:rewatch') === 'Yes' ? 2 : 1,
        sourceId: /^\d+$/.test(movie) ? `movie/${movie}` : /^\d+$/.test(tv) ? `tv/${tv}` : null,
      },
    }];
  });
}

async function letterboxdItems(user: string) {
  const res = await fetch(`https://letterboxd.com/${encodeURIComponent(user)}/rss/`, { signal: AbortSignal.timeout(15_000), headers: { Accept: 'application/rss+xml, application/xml' } });
  if (res.status === 404) throw new UserError(pt('Letterboxd has no user named “{user}”.', { user }));
  if (!res.ok) throw new UserError(pt('Letterboxd did not respond ({status}).', { status: res.status }));
  return parseLetterboxd(await res.text());
}

async function lastfmItems(user: string, minPlays: number) {
  return (await lastfmWeek(user))
    .filter((a) => a.title && a.plays >= minPlays)
    .map((a) => ({
      id: `lastfm:${a.artist}|${a.title}`.toLowerCase(),
      draft: { kind: 'music', title: a.title.slice(0, 300), creator: a.artist || null, year: null, rating: null, consumedAt: new Date(), note: null, externalUrl: a.url, isbn: null, status: 'done', times: 1, imageUrl: a.imageUrl } satisfies Draft,
    }));
}

let running = false;
/** Tanımlı hesapların yeni satırlarını ekler. Bir hesap hata verirse diğeri yine işlenir. */
export async function syncNow() {
  if (running) throw new UserError(pt('A sync is already running.'));
  running = true;
  try {
    const c = syncConfig();
    const seen = new Set(json<string[]>('mediaSyncSeen', []));
    const errors: string[] = [];
    let added = 0;
    let updated = 0;
    for (const read of [c.letterboxd && (() => letterboxdItems(c.letterboxd)), c.lastfm && (() => lastfmItems(c.lastfm, c.minPlays))]) {
      if (!read) continue;
      try {
        const fresh = (await read()).filter((i) => !seen.has(i.id));
        const r = addDrafts(fresh.map((i) => i.draft));
        added += r.added;
        updated += r.updated;
        for (const i of fresh) seen.add(i.id);
      } catch (err) {
        if (!(err instanceof UserError)) console.error('[sync]', err);
        errors.push(err instanceof UserError ? err.message : pt('Could not connect.'));
      }
    }
    setSetting('mediaSyncSeen', JSON.stringify([...seen].slice(-SEEN_MAX)));
    setSetting('mediaSyncAt', String(Date.now()));
    setSetting('mediaSyncError', errors.join(' · ').slice(0, 300));
    return { added, updated, errors };
  } finally {
    running = false;
  }
}

export const syncStatus = () => ({ lastAt: Number(getSettings().mediaSyncAt) || null, error: getSettings().mediaSyncError || null });

/** Saatlik turdan çağrılır; günde bir çalışır. */
export async function syncTick(now = Date.now()) {
  if (!syncOn() || running || now - (syncStatus().lastAt ?? 0) < DAY) return;
  await syncNow();
}
