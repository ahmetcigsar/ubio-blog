// Medya kütüphanesinin süzgeçleri adres satırından okunur: sayfa (media.astro, ?filter=) ile listeyi veren uç
// (/api/admin/images, ?f=) aynı kuralları kullanır. Tanınmayan değer yok sayılır.
import { MEDIA_FILTERS, MEDIA_KINDS, MEDIA_PLACES, MEDIA_SHAPES, MEDIA_SORTS, type MediaQuery, type VideoInfo } from './images';

const oneOf = <T extends string>(list: readonly T[], v: string | null) => list.find((x) => x === v);

/** ?q=<ara>&<görünüm>=<all|used|unused|noalt|dupes>&sort=&tag=&kind=&month=2026-12&shape=&place= */
export const mediaQuery = (p: URLSearchParams, view: 'f' | 'filter') => ({
  q: p.get('q') ?? '',
  filter: oneOf(MEDIA_FILTERS, p.get(view)) ?? 'all',
  sort: oneOf(MEDIA_SORTS, p.get('sort')) ?? 'new',
  tag: p.get('tag') || undefined,
  kind: oneOf(MEDIA_KINDS, p.get('kind')),
  month: /^\d{4}-\d{2}$/.test(p.get('month') ?? '') ? p.get('month')! : undefined,
  shape: oneOf(MEDIA_SHAPES, p.get('shape')),
  place: oneOf(MEDIA_PLACES, p.get('place')),
}) satisfies MediaQuery;

/** Yüklenen videonun tarayıcıda okunan bilgileri: `poster` (JPEG, en çok 5 MB), `duration`, `width`, `height`. */
export async function videoInfo(form: FormData): Promise<VideoInfo> {
  const poster = form.get('poster');
  const n = (k: string) => Number(form.get(k)) || null;
  return {
    poster: poster instanceof File && poster.size > 0 && poster.size < 5_000_000 ? new Uint8Array(await poster.arrayBuffer()) : null,
    duration: n('duration'), width: n('width'), height: n('height'),
  };
}
