// Medya kütüphanesinin görünüm tercihi: yerleşim, küçük resim boyu ve aylara ayırma. Bu tarayıcıda bir çerezde durur;
// sunucu sayfayı aynı tercihle çizer (bkz. media.astro), açılışta yerleşim değişmez.
export type Layout = 'square' | 'ratio' | 'list';
export type TileSize = 's' | 'm' | 'l';
export interface Look { layout: Layout; size: TileSize; months: boolean }

export const LAYOUTS: Layout[] = ['square', 'ratio', 'list'];
export const SIZES: TileSize[] = ['s', 'm', 'l'];
export const LOOK_COOKIE = 'medya_gorunum';

/** "ratio.m.1" → görünüm; tanınmayan parça varsayılana döner. */
export function readLook(value: string | undefined): Look {
  const [layout, size, months] = (value ?? '').split('.');
  return { layout: LAYOUTS.find((l) => l === layout) ?? 'square', size: SIZES.find((s) => s === size) ?? 'm', months: months !== '0' };
}
export const saveLook = (l: Look) => {
  document.cookie = `${LOOK_COOKIE}=${l.layout}.${l.size}.${l.months ? 1 : 0}; path=/; max-age=31536000; SameSite=Lax`;
};
