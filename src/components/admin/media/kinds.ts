import { pt } from '@/lib/pt';
/** Paneldeki kayıt ekranlarının kategori bilgisi. Kategoriler sunucudan gelir (bkz. lib/server/categories). */
export type Kind = 'film' | 'series' | 'book' | 'music' | 'game' | 'other';
export type Source = 'tmdb' | 'openlibrary' | 'spotify' | 'youtube' | 'igdb' | 'manual';
export type CategorySource = 'tmdb' | 'openlibrary' | 'music' | 'igdb';
export type Tone = 'watch' | 'read' | 'listen' | 'write' | 'signal';

/** Bir kategorinin panelde gereken özellikleri. */
export interface Cat {
  id: number;
  title: string;
  tone: Tone;
  square: boolean;
  review: boolean;
  /** "Kim" alanının adı (Yönetmen, Yazar…); boşsa alan gösterilmez. */
  creator: string | null;
  source: CategorySource | null;
  /** Sitedeki Türkçe adresi: /izlediklerim */
  path: string;
  count: number;
}

export const TONE_LABEL: Record<Tone, string> = { get watch() { return pt('Pink'); }, get read() { return pt('Green'); }, get listen() { return pt('Purple'); }, get write() { return pt('Blue'); }, get signal() { return pt('Cyan'); } };
export const CATEGORY_SOURCE_LABEL: Record<CategorySource, string> = { get tmdb() { return pt('TMDB (films and series)'); }, get openlibrary() { return pt('Open Library (books)'); }, get music() { return pt('Spotify and YouTube (music)'); }, get igdb() { return pt('IGDB (games)'); } };
export const SOURCE_LABEL: Record<Source, string> = { tmdb: 'TMDB', openlibrary: 'Open Library', spotify: 'Spotify', youtube: 'YouTube', igdb: 'IGDB', get manual() { return pt('By hand'); } };

/** Kategorinin otomatik doldurma kaynakları; kaynağı olmayan kategoride kayıt elle girilir. */
export const sourcesOf = (c: Pick<Cat, 'source'>): Source[] =>
  c.source === 'tmdb' ? ['tmdb'] : c.source === 'openlibrary' ? ['openlibrary'] : c.source === 'music' ? ['spotify', 'youtube'] : c.source === 'igdb' ? ['igdb'] : [];

/** Elle girilen kaydın biçimi: kaynağı olan kategoride o kaynağın biçimi, diğerlerinde genel. */
export const defaultKind = (c: Pick<Cat, 'source'>): Kind => (c.source === 'tmdb' ? 'film' : c.source === 'openlibrary' ? 'book' : c.source === 'music' ? 'music' : c.source === 'igdb' ? 'game' : 'other');

export const SEARCH_PLACEHOLDER: Record<CategorySource, string> = {
  get tmdb() { return pt('Film or series name, IMDb link…'); },
  get openlibrary() { return pt('Book title or author…'); },
  get music() { return pt('Album, song or link…'); },
  get igdb() { return pt('Game title…'); },
};

/** Kayıt listesi açılınca gösterilecek bildirim (sayfa değişirken saklanır). */
export const FLASH_KEY = 'yonetim-bildirim';
/** Ekleme kutusunda doldurulan kayıt, "Ayrıntılar" ile tam forma taşınırken burada durur. */
export const DRAFT_KEY = 'yonetim-kayit-taslak';
