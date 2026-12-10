/** Kayıt bölümleri: film ve dizi tek bölümde ("İzlediklerim") toplanır. */
export type Kind = 'film' | 'series' | 'book' | 'music';
export type Group = 'film' | 'book' | 'music';
export type Source = 'tmdb' | 'openlibrary' | 'spotify' | 'youtube' | 'manual';

export const groupOf = (k: Kind): Group => (k === 'book' ? 'book' : k === 'music' ? 'music' : 'film');

export const GROUPS: Record<Group, {
  label: string; short: string; tone: string; square: boolean; creator: string; date: string; placeholder: string; empty: string; sources: Source[];
}> = {
  film: {
    label: 'İzlediklerim', short: 'Film ya da dizi', tone: 'watch', square: false, creator: 'Yönetmen', date: 'İzlediğim tarih',
    placeholder: 'Film ya da dizi adı, IMDb bağlantısı…', empty: 'Henüz film ya da dizi eklemediniz.', sources: ['tmdb'],
  },
  book: {
    label: 'Okuduklarım', short: 'Kitap', tone: 'read', square: false, creator: 'Yazar', date: 'Bitirdiğim tarih',
    placeholder: 'Kitap adı ya da yazar…', empty: 'Henüz kitap eklemediniz.', sources: ['openlibrary'],
  },
  music: {
    label: 'Dinlediklerim', short: 'Müzik', tone: 'listen', square: true, creator: 'Sanatçı', date: 'Dinlediğim tarih',
    placeholder: 'Albüm, şarkı ya da bağlantı…', empty: 'Henüz müzik eklemediniz.', sources: ['spotify', 'youtube'],
  },
};

export const SOURCE_LABEL: Record<Source, string> = { tmdb: 'TMDB', openlibrary: 'Open Library', spotify: 'Spotify', youtube: 'YouTube', manual: 'Elle' };
