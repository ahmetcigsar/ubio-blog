// Film, kitap ve müzik bilgilerini dış kaynaklardan arar.
// Müzikte kaynak (Spotify ya da YouTube) yönetim panelinde seçilir.
import { pt } from '../pt';
import { regionTag } from '../locale';
import { UserError } from './http';
import type { Locale, MediaKind, MediaSource } from '../../db/schema';
import { defaultLocale, locales } from '../i18n';
import { keyOf } from './keys';

export type SourceResult = {
  source: MediaSource;
  sourceId: string;
  kind: MediaKind;
  title: string;
  creator: string | null;
  year: number | null;
  imageUrl: string | null;
  externalUrl: string | null;
};

export class SourceError extends UserError {}
const noKey = (name: string) => new SourceError(pt('{name} has no key yet. Add it under System → Integrations.', { name }));

const yearOf = (v?: string | null) => (v && /^\d{4}/.test(v) ? Number(v.slice(0, 4)) : null);

async function getJson<T>(url: string | URL, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new SourceError(pt('The source did not respond ({status}).', { status: res.status }));
  return (await res.json()) as T;
}

// --- TMDB ---

function tmdb(pathname: string, params: Record<string, string>) {
  const key = keyOf('TMDB_API_KEY');
  if (!key) throw noKey('TMDB');
  const url = new URL(`https://api.themoviedb.org/3${pathname}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  // Hem v3 anahtarı hem v4 okuma belirteci desteklenir.
  const bearer = key.length > 60;
  if (!bearer) url.searchParams.set('api_key', key);
  return getJson<any>(url, bearer ? { headers: { Authorization: `Bearer ${key}` } } : undefined);
}

const fromTmdb = (r: any, type: 'movie' | 'tv'): SourceResult => ({
  source: 'tmdb',
  sourceId: `${type}/${r.id}`,
  kind: type === 'tv' ? 'series' : 'film',
  title: r.title ?? r.name,
  creator: null,
  year: yearOf(r.release_date ?? r.first_air_date),
  imageUrl: r.poster_path ? `https://image.tmdb.org/t/p/w780${r.poster_path}` : null,
  externalUrl: `https://www.themoviedb.org/${type}/${r.id}`,
});

async function searchTmdb(q: string): Promise<SourceResult[]> {
  // Paylaşımdan gelen "movie/123" ya da IMDb kimliği doğrudan çözülür.
  const direct = q.match(/^(movie|tv)\/(\d+)$/);
  if (direct) return [fromTmdb(await tmdb(`/${direct[1]}/${direct[2]}`, { language: regionTag(defaultLocale()) }), direct[1] as 'movie' | 'tv')];
  const imdb = q.match(/\b(tt\d{5,})\b/)?.[1];
  if (imdb) {
    const f = await tmdb(`/find/${imdb}`, { external_source: 'imdb_id', language: regionTag(defaultLocale()) });
    return [...(f.movie_results ?? []).map((r: any) => fromTmdb(r, 'movie')), ...(f.tv_results ?? []).map((r: any) => fromTmdb(r, 'tv'))];
  }
  // "Başlık (1957)" biçiminde yıl verilirse sonuçlar o yıla göre süzülür.
  const y = q.match(/\((\d{4})\)\s*$/)?.[1];
  const query = y ? q.replace(/\(\d{4}\)\s*$/, '').trim() : q;
  const data = await tmdb('/search/multi', { query, language: regionTag(defaultLocale()), include_adult: 'false' });
  const all = (data.results as any[])
    .filter((r) => r.media_type === 'movie' || r.media_type === 'tv')
    .slice(0, 10)
    .map((r) => fromTmdb(r, r.media_type));
  if (!y) return all;
  const sameYear = all.filter((r) => r.year === Number(y));
  return sameYear.length ? sameYear : all;
}

/** İçe aktarılan bir film için en iyi eşleşme (başlık ve yıl). */
export async function bestTmdbMatch(title: string, year: number | null) {
  const results = await searchTmdb(year ? `${title} (${year})` : title);
  return results.find((r) => !year || r.year === year) ?? null;
}

/** Kayıt sırasında yönetmen / yaratıcı bilgisini tamamlar. */
export async function tmdbCreator(sourceId: string) {
  if (!/^(movie|tv)\/\d+$/.test(sourceId) || !keyOf('TMDB_API_KEY')) return null;
  try {
    const d = await tmdb(`/${sourceId}`, { append_to_response: 'credits', language: regionTag(defaultLocale()) });
    const names: string[] = sourceId.startsWith('tv')
      ? (d.created_by ?? []).map((p: any) => p.name)
      : (d.credits?.crew ?? []).filter((p: any) => p.job === 'Director').map((p: any) => p.name);
    return names.slice(0, 3).join(', ') || null;
  } catch {
    return null;
  }
}

export type TmdbDetails = {
  /** Türler, dile göre: { tr: [...], en: [...], de: [...] } */
  genres: Record<Locale, string[]>;
  runtime: number | null;
  /** Türkçe özet (kaydın kendi sütunu). */
  overview: string | null;
  /** Diğer açık dillerin başlık ve özeti: { en: { title, overview } } */
  i18n: Record<Locale, { title?: string; overview?: string }>;
};

/** TMDB'nin dil parametresi: bölgeli kod (en-US, zh-CN); bilinmeyende dil kodu (de, pt-BR). */
const tmdbLanguage = regionTag;

/** Detay sayfası için ek bilgiler: türler, süre, kısa özet ve diğer dillerdeki başlık.
 *  Sitenin her açık dili için bir istek atılır (Türkçe ve İngilizce her zaman). */
/** Kaydın TMDB'deki diğer afişleri (düzenleyicide "Başka afiş seç"): önce varsayılan dil ve İngilizce, sonra dilsizler.
 *  En çok 30 adres; anahtar yoksa ya da kayıt TMDB'den değilse boş. */
export async function tmdbPosters(sourceId: string): Promise<string[]> {
  if (!/^(movie|tv)\/\d+$/.test(sourceId) || !keyOf('TMDB_API_KEY')) return [];
  const langs = [...new Set([defaultLocale().split('-')[0], 'en', 'null'])].join(',');
  const data = await tmdb(`/${sourceId}/images`, { include_image_language: langs }).catch(() => null);
  const posters = (data?.posters ?? []) as { file_path?: string }[];
  return [...new Set(posters.map((p) => p.file_path).filter((f): f is string => typeof f === 'string' && /^\/[\w.-]+$/.test(f)))].slice(0, 30).map((f) => `https://image.tmdb.org/t/p/w780${f}`);
}

export async function tmdbDetails(sourceId: string): Promise<TmdbDetails | null> {
  if (!/^(movie|tv)\/\d+$/.test(sourceId) || !keyOf('TMDB_API_KEY')) return null;
  try {
    const codes = [...new Set([defaultLocale(), 'en', ...locales()])];
    const data = await Promise.all(codes.map((l) => tmdb(`/${sourceId}`, { language: tmdbLanguage(l) }).catch(() => null)));
    const tr = data[0];
    if (!tr) return null;
    const names = (d: any): string[] => (d?.genres ?? []).map((g: any) => g.name).filter(Boolean).slice(0, 4);
    const clip = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 1200) : null);
    const runtime = Number(data.map((d) => d?.runtime ?? d?.episode_run_time?.[0]).find((v) => v) ?? NaN);
    const genres: Record<Locale, string[]> = {};
    const i18n: TmdbDetails['i18n'] = {};
    codes.forEach((code, i) => {
      const d = data[i];
      if (!d) return;
      genres[code] = names(d);
      if (code === defaultLocale()) return;
      const overview = clip(d.overview);
      // TMDB çevirisi olmayan dilde özgün başlığı döndürür: özet de yoksa bu dilde başlık tutulmaz.
      // (İngilizcede özgün başlık çoğu zaman zaten İngilizce başlıktır; eskisi gibi her zaman alınır.)
      const original = d.original_title ?? d.original_name;
      const title = clip(d.title ?? d.name);
      const keepTitle = title && (code === 'en' || overview || title !== original);
      const entry = { ...(keepTitle ? { title: title! } : {}), ...(overview ? { overview } : {}) };
      if (Object.keys(entry).length) i18n[code] = entry;
    });
    return {
      genres,
      runtime: Number.isFinite(runtime) && runtime > 0 ? Math.round(runtime) : null,
      overview: clip(tr.overview),
      i18n,
    };
  } catch {
    return null;
  }
}

/** TMDB ayrıntılarını kayda işler: özet ve türler yenilenir, diğer dillerdeki başlık yalnızca boşsa ve
 *  özgün başlıktan farklıysa yazılır; elle girilen not ve başlıklar korunur. */
export function mergeTmdbI18n(current: Record<Locale, { title?: string; overview?: string; note?: string }> | null | undefined, d: TmdbDetails, title: string) {
  const out: Record<Locale, { title?: string; overview?: string; note?: string }> = {};
  for (const [code, entry] of Object.entries(current ?? {})) {
    const { overview: _, ...rest } = entry;
    if (Object.keys(rest).length) out[code] = { ...rest };
  }
  for (const [code, entry] of Object.entries(d.i18n)) {
    const next = { ...out[code] };
    if (entry.overview) next.overview = entry.overview;
    if (!next.title && entry.title && entry.title !== title) next.title = entry.title;
    if (Object.keys(next).length) out[code] = next;
  }
  return out;
}

/** TMDB bağlantısı kalkan kayıttan kaynağın özetleri silinir; elle girilen başlık ve not kalır. */
export function dropOverviews(current: Record<Locale, { title?: string; overview?: string; note?: string }> | null | undefined) {
  const out: Record<Locale, { title?: string; note?: string }> = {};
  for (const [code, { overview: _, ...rest }] of Object.entries(current ?? {})) if (Object.keys(rest).length) out[code] = rest;
  return out;
}

// --- Open Library ---

async function searchOpenLibrary(q: string): Promise<SourceResult[]> {
  const url = new URL('https://openlibrary.org/search.json');
  url.searchParams.set('q', q);
  url.searchParams.set('limit', '10');
  url.searchParams.set('fields', 'key,title,author_name,first_publish_year,cover_i');
  const data = await getJson<{ docs: any[] }>(url);
  return data.docs.map((d) => ({
    source: 'openlibrary',
    sourceId: d.key,
    kind: 'book',
    title: d.title,
    creator: (d.author_name ?? []).slice(0, 2).join(', ') || null,
    year: d.first_publish_year ?? null,
    imageUrl: d.cover_i ? `https://covers.openlibrary.org/b/id/${d.cover_i}-L.jpg` : null,
    externalUrl: `https://openlibrary.org${d.key}`,
  }));
}

// --- Spotify ---

let spotifyToken: { id: string; value: string; expires: number } | undefined;
export const spotifyGet = (pathname: string) => spotify(pathname);

async function spotify(pathname: string) {
  const id = keyOf('SPOTIFY_CLIENT_ID');
  const secret = keyOf('SPOTIFY_CLIENT_SECRET');
  if (!id || !secret) throw noKey('Spotify');
  if (!spotifyToken || spotifyToken.id !== id || spotifyToken.expires < Date.now()) {
    const tok = await getJson<{ access_token: string; expires_in: number }>('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: { Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString('base64')}` },
      body: new URLSearchParams({ grant_type: 'client_credentials' }),
    });
    spotifyToken = { id, value: tok.access_token, expires: Date.now() + (tok.expires_in - 60) * 1000 };
  }
  return getJson<any>(`https://api.spotify.com/v1${pathname}`, { headers: { Authorization: `Bearer ${spotifyToken.value}` } });
}

const fromSpotify = (o: any, type: 'album' | 'track'): SourceResult => {
  const album = type === 'track' ? o.album : o;
  return {
    source: 'spotify',
    sourceId: `${type}/${o.id}`,
    kind: 'music',
    title: o.name,
    creator: (o.artists ?? []).map((a: any) => a.name).join(', ') || null,
    year: yearOf(album?.release_date),
    imageUrl: album?.images?.[0]?.url ?? null,
    externalUrl: o.external_urls?.spotify ?? `https://open.spotify.com/${type}/${o.id}`,
  };
};

async function searchSpotify(q: string): Promise<SourceResult[]> {
  const link = q.match(/open\.spotify\.com\/(?:intl-[a-z]+\/)?(album|track)\/([A-Za-z0-9]+)/);
  if (link) {
    const type = link[1] as 'album' | 'track';
    return [fromSpotify(await spotify(`/${type}s/${link[2]}`), type)];
  }
  const data = await spotify(`/search?type=album,track&limit=6&q=${encodeURIComponent(q)}`);
  return [
    ...(data.albums?.items ?? []).filter(Boolean).map((a: any) => fromSpotify(a, 'album')),
    ...(data.tracks?.items ?? []).filter(Boolean).map((tr: any) => fromSpotify(tr, 'track')),
  ];
}

// --- YouTube ---

const fromYoutube = (id: string, s: any): SourceResult => ({
  source: 'youtube',
  sourceId: id,
  kind: 'music',
  title: s.title,
  creator: (s.channelTitle ?? '').replace(/ - Topic$/, '') || null,
  year: yearOf(s.publishedAt),
  imageUrl: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
  externalUrl: `https://www.youtube.com/watch?v=${id}`,
});

async function searchYoutube(q: string): Promise<SourceResult[]> {
  const key = keyOf('YOUTUBE_API_KEY');
  const id = q.match(/(?:youtu\.be\/|[?&]v=|\/shorts\/|\/embed\/)([\w-]{11})/)?.[1];
  if (id && !key) {
    // Anahtar yoksa yapıştırılan bağlantı oEmbed ile çözülür (arama yapılamaz).
    const o = await getJson<any>(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`);
    return [fromYoutube(id, { title: o.title, channelTitle: o.author_name })];
  }
  if (!key) throw new SourceError(pt('YouTube has no key yet (System → Integrations). Without one you can only paste links.'));
  const url = new URL(`https://www.googleapis.com/youtube/v3/${id ? 'videos' : 'search'}`);
  url.searchParams.set('part', 'snippet');
  url.searchParams.set('key', key);
  if (id) url.searchParams.set('id', id);
  else {
    url.searchParams.set('q', q);
    url.searchParams.set('type', 'video');
    url.searchParams.set('videoCategoryId', '10');
    url.searchParams.set('maxResults', '8');
  }
  const data = await getJson<{ items: any[] }>(url);
  return data.items.map((i) => fromYoutube(typeof i.id === 'string' ? i.id : i.id.videoId, i.snippet));
}

// --- IGDB (oyunlar; Twitch uygulamasının kimliğiyle) ---

let igdbToken: { id: string; value: string; expires: number } | undefined;

async function searchIgdb(q: string): Promise<SourceResult[]> {
  const id = keyOf('IGDB_CLIENT_ID');
  const secret = keyOf('IGDB_CLIENT_SECRET');
  if (!id || !secret) throw noKey('IGDB');
  if (!igdbToken || igdbToken.id !== id || igdbToken.expires < Date.now()) {
    const tok = await getJson<{ access_token: string; expires_in: number }>('https://id.twitch.tv/oauth2/token', {
      method: 'POST',
      body: new URLSearchParams({ client_id: id, client_secret: secret, grant_type: 'client_credentials' }),
    });
    igdbToken = { id, value: tok.access_token, expires: Date.now() + (tok.expires_in - 60) * 1000 };
  }
  // Yapıştırılan igdb.com bağlantısı doğrudan çözülür.
  const slug = q.match(/igdb\.com\/games\/([a-z0-9-]+)/)?.[1];
  const what = slug ? `where slug = "${slug}";` : `search "${q.replace(/["\\]/g, ' ')}";`;
  const games = await getJson<any[]>('https://api.igdb.com/v4/games', {
    method: 'POST',
    headers: { 'Client-ID': id, Authorization: `Bearer ${igdbToken.value}`, Accept: 'application/json' },
    body: `fields name,slug,first_release_date,cover.image_id,involved_companies.developer,involved_companies.company.name; ${what} limit 10;`,
  });
  return games.map((g) => ({
    source: 'igdb',
    sourceId: String(g.id),
    kind: 'game',
    title: g.name,
    creator: (g.involved_companies ?? []).filter((c: any) => c.developer).map((c: any) => c.company?.name).filter(Boolean).slice(0, 2).join(', ') || null,
    year: g.first_release_date ? new Date(g.first_release_date * 1000).getUTCFullYear() : null,
    imageUrl: g.cover?.image_id ? `https://images.igdb.com/igdb/image/upload/t_cover_big_2x/${g.cover.image_id}.jpg` : null,
    externalUrl: g.slug ? `https://www.igdb.com/games/${g.slug}` : null,
  }));
}

// --- Last.fm ---

export interface LastfmAlbum { title: string; artist: string; plays: number; url: string | null; imageUrl: string | null }

async function lastfm(params: Record<string, string>) {
  const key = keyOf('LASTFM_API_KEY');
  if (!key) throw noKey('Last.fm');
  const url = new URL('https://ws.audioscrobbler.com/2.0/');
  for (const [k, v] of Object.entries({ ...params, api_key: key, format: 'json' })) url.searchParams.set(k, v);
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  // Hata iletisi gövdededir (geçersiz anahtar, olmayan kullanıcı).
  const data = (await res.json().catch(() => null)) as any;
  if (!res.ok || data?.error) throw new SourceError(data?.message ? `Last.fm: ${String(data.message).slice(0, 200)}` : pt('The source did not respond ({status}).', { status: res.status }));
  return data;
}
export const pingLastfm = () => lastfm({ method: 'chart.gettopartists', limit: '1' });

/** Kullanıcının son yedi günde dinlediği albümler, en çok dinlenen önce. */
export async function lastfmWeek(user: string): Promise<LastfmAlbum[]> {
  const data = await lastfm({ method: 'user.gettopalbums', user, period: '7day', limit: '50' });
  return ([] as any[]).concat(data.topalbums?.album ?? []).map((a) => {
    const image = ([] as any[]).concat(a.image ?? []).map((i) => i['#text']).filter(Boolean).at(-1) as string | undefined;
    return { title: String(a.name ?? ''), artist: String(a.artist?.name ?? ''), plays: Number(a.playcount) || 0, url: a.url ?? null, imageUrl: image && /^https:/.test(image) ? image : null };
  });
}

export const SOURCES: Record<MediaKind, MediaSource[]> = {
  film: ['tmdb'],
  series: ['tmdb'],
  book: ['openlibrary'],
  music: ['spotify', 'youtube'],
  game: ['igdb'],
  other: [],
};

export async function searchSource(source: string, q: string): Promise<SourceResult[]> {
  const query = q.trim();
  if (query.length < 2) return [];
  switch (source) {
    case 'tmdb': return searchTmdb(query);
    case 'openlibrary': return searchOpenLibrary(query);
    case 'spotify': return searchSpotify(query);
    case 'youtube': return searchYoutube(query);
    case 'igdb': return searchIgdb(query);
    default: throw new SourceError(pt('Unknown source.'));
  }
}
