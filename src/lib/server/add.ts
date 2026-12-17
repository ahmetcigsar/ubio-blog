// Ekleme kutusu ("Ne eklemek istersiniz?"): yazılan metni ya da yapıştırılan bağlantıyı yorumlar ve bölümlerin
// kaynaklarında birlikte arar. Film, kitap, müzik ya da oyun bağlantısı yalnızca kendi kaynağında aranır; başka bir
// sitenin bağlantısı hiçbir yere sorulmaz (ondan yazı ya da fikir çıkar).
import { inArray } from 'drizzle-orm';
import { db, schema } from '../../db';
import type { CategorySource, MediaSource } from '../../db/schema';
import { pt } from '../pt';
import { listCategories } from './categories';
import { keyOf } from './keys';
import { interpretShare } from './share';
import { searchSource, SourceError, type SourceResult } from './sources';

export type FoundResult = SourceResult & { /** Arşivde zaten varsa kaydın kimliği. */ existingId: number | null };
export interface AddGroup {
  source: MediaSource;
  /** Bu kaynağı kullanan bölümler, menü sırasıyla. */
  sections: number[];
  results: FoundResult[];
  /** Kaynak aranamadıysa (anahtar yok, yanıt vermedi) nedeni. */
  error: string | null;
}
export interface AddLookup { /** Yazının ya da fikrin başlığı. */ title: string; link: string | null; groups: AddGroup[] }

/** Bundan uzun metin film ya da kitap adı değildir: kaynaklara gönderilmez. */
const MAX_QUERY = 100;
const PER_SOURCE = 5;
const WAIT = 6000;

/** Arşivde zaten olan sonuçlar işaretlenir: aynı film ya da kitap yanlışlıkla ikinci kez eklenmesin. */
export function markExisting(results: SourceResult[]): FoundResult[] {
  const ids = results.map((r) => r.sourceId).filter(Boolean);
  const { mediaItems: m } = schema;
  const have = ids.length ? db.select({ id: m.id, sourceId: m.sourceId, source: m.source }).from(m).where(inArray(m.sourceId, ids)).all() : [];
  return results.map((r) => ({ ...r, existingId: have.find((h) => h.sourceId === r.sourceId && h.source === r.source)?.id ?? null }));
}

/** Müzikte önce Spotify; anahtarı yoksa ve YouTube'unki varsa YouTube. */
const sourceOf = (s: CategorySource): MediaSource =>
  s !== 'music' ? s : !(keyOf('SPOTIFY_CLIENT_ID') && keyOf('SPOTIFY_CLIENT_SECRET')) && keyOf('YOUTUBE_API_KEY') ? 'youtube' : 'spotify';

/** Yapıştırılan metindeki adres; "imdb.com/title/…" gibi https'siz yazılan da tanınır. */
export function linkIn(text: string): string | null {
  const full = text.match(/https?:\/\/\S+/i)?.[0];
  if (full) return full;
  return /^[a-z\d-]+(\.[a-z\d-]+)+\/\S+$/i.test(text) ? `https://${text}` : null;
}

async function find(source: MediaSource, sections: number[], q: string, limit: number): Promise<AddGroup> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new SourceError(pt('The source did not answer in time.'))), WAIT);
    });
    const results = await Promise.race([searchSource(source, q), late]);
    return { source, sections, results: markExisting(results.slice(0, limit)), error: null };
  } catch (err) {
    if (!(err instanceof SourceError)) console.error('[add]', source, err);
    return { source, sections, results: [], error: err instanceof SourceError ? err.message : pt('The search failed. Try again shortly.') };
  } finally {
    clearTimeout(timer);
  }
}

export async function lookup(raw: string): Promise<AddLookup> {
  const text = raw.replace(/\s+/g, ' ').trim().slice(0, 500);
  const link = linkIn(text);
  const bySource = new Map<CategorySource, number[]>();
  for (const c of listCategories()) if (c.source) bySource.set(c.source, [...(bySource.get(c.source) ?? []), c.id]);

  if (link) {
    const intent = interpretShare({ text: text.includes(link) ? text : link });
    const host = new URL(link).hostname.replace(/^www\./, '');
    const title = text.replace(/https?:\/\/\S+/gi, '').trim();
    if (intent.tur === 'idea') return { title: title || host, link, groups: [] };
    const kind: CategorySource = intent.tur === 'film' ? 'tmdb' : intent.tur === 'book' ? 'openlibrary' : intent.tur === 'game' ? 'igdb' : 'music';
    const sections = bySource.get(kind);
    const source = kind === 'music' ? intent.kaynak ?? 'spotify' : kind;
    return { title: title || host, link, groups: sections && intent.q ? [await find(source, sections, intent.q, PER_SOURCE)] : [] };
  }
  if (text.length < 2 || text.length > MAX_QUERY) return { title: text, link: null, groups: [] };
  return { title: text, link: null, groups: await Promise.all([...bySource].map(([s, sections]) => find(sourceOf(s), sections, text, PER_SOURCE))) };
}
