/** Paneldeki kayıt ekranlarının kategori bilgisi. Kategoriler sunucudan gelir (bkz. lib/server/categories). */
export type Kind = 'film' | 'series' | 'book' | 'music' | 'other';
export type Source = 'tmdb' | 'openlibrary' | 'spotify' | 'youtube' | 'manual';
export type CategorySource = 'tmdb' | 'openlibrary' | 'music';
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

export const TONE_LABEL: Record<Tone, string> = { watch: 'Pembe', read: 'Yeşil', listen: 'Mor', write: 'Mavi', signal: 'Camgöbeği' };
export const CATEGORY_SOURCE_LABEL: Record<CategorySource, string> = { tmdb: 'TMDB (film ve dizi)', openlibrary: 'Open Library (kitap)', music: 'Spotify ve YouTube (müzik)' };
export const SOURCE_LABEL: Record<Source, string> = { tmdb: 'TMDB', openlibrary: 'Open Library', spotify: 'Spotify', youtube: 'YouTube', manual: 'Elle' };

/** Kategorinin otomatik doldurma kaynakları; kaynağı olmayan kategoride kayıt elle girilir. */
export const sourcesOf = (c: Pick<Cat, 'source'>): Source[] =>
  c.source === 'tmdb' ? ['tmdb'] : c.source === 'openlibrary' ? ['openlibrary'] : c.source === 'music' ? ['spotify', 'youtube'] : [];

/** Elle girilen kaydın biçimi: kaynağı olan kategoride o kaynağın biçimi, diğerlerinde genel. */
export const defaultKind = (c: Pick<Cat, 'source'>): Kind => (c.source === 'tmdb' ? 'film' : c.source === 'openlibrary' ? 'book' : c.source === 'music' ? 'music' : 'other');

export const SEARCH_PLACEHOLDER: Record<CategorySource, string> = {
  tmdb: 'Film ya da dizi adı, IMDb bağlantısı…',
  openlibrary: 'Kitap adı ya da yazar…',
  music: 'Albüm, şarkı ya da bağlantı…',
};
