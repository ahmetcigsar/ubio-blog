// Medya kütüphanesinin sunucuyla paylaştığı biçimler (bkz. lib/server/images → MediaAsset).
export type Place = 'post' | 'page' | 'link' | 'download' | 'newsletter' | 'site';
export interface Use { label: string; href?: string; place: Place; /** Buradan kendiliğinden çıkarılamaz (bülten, site ayarları). */ fixed?: boolean }
export type Kind = 'image' | 'svg' | 'video' | 'audio' | 'pdf';
export interface Asset {
  id: string;
  kind: Kind;
  url: string;
  thumb: string;
  preview: string;
  original: string;
  name: string | null;
  alt: string;
  /** Diğer dillerdeki alt metinler. */
  alts: Record<string, string>;
  width: number | null;
  height: number | null;
  bytes: number | null;
  color: string | null;
  /** Odak noktası (yüzde); seçilmemişse null. */
  focus: [number, number] | null;
  tags: string[];
  /** Yazıya eklenirken altına yazılan altyazı ve kaynak; kullanım izni yalnızca kütüphanede görünür. */
  caption: string;
  credit: string;
  creditUrl: string;
  license: string;
  /** Video süresi (saniye). */
  duration: number | null;
  createdAt: string;
  editable: boolean;
  /** Geri dönülebilen önceki sürümler, en yenisi önce. */
  versions: { v: number; at: number; width: number | null; height: number | null; bytes: number | null }[];
  /** Kütüphanedeki aynı (`same`) ya da benzer görseller. */
  alike: { id: string; name: string | null; thumb: string; width: number | null; height: number | null; bytes: number | null; same: boolean }[];
  uses: Use[];
}
export type Filter = 'all' | 'used' | 'unused' | 'noalt' | 'dupes';
export type Shape = 'landscape' | 'portrait' | 'square';
/** Görünümün yanında açılan süzgeçler; boş metin "hepsi" demektir. */
export interface Filters { kind: Kind | ''; month: string; shape: Shape | ''; place: Place | ''; tag: string }
export const NO_FILTERS: Filters = { kind: '', month: '', shape: '', place: '', tag: '' };
export type Sort = 'new' | 'old' | 'large' | 'name';
export interface Page {
  items: Asset[];
  total: number;
  more: boolean;
  counts: Record<Filter, number>;
  tags: { tag: string; n: number }[];
  /** Yükleme yapılan aylar ("2026-12"), en yenisi önce. */
  months: { month: string; n: number }[];
  kinds: { kind: Kind; n: number }[];
  bytes: number;
  /** Henüz taranmamış eski görsel sayısı (büyüklüğü bilinmiyor). */
  pending: number;
  trash: number;
}
export interface Trashed { id: string; kind: Kind; name: string | null; alt: string; bytes: number | null; deletedAt: string; daysLeft: number }
export interface Health {
  running: { done: number; total: number } | null;
  last: { at: number; checked: number; problems: { id: string; label: string; original: boolean; variants: number }[] } | null;
}
export interface Stats {
  bytes: number;
  pending: number;
  kinds: { kind: Kind; n: number; bytes: number }[];
  largest: { id: string; kind: Kind; name: string | null; alt: string; thumb: string; bytes: number }[];
  unused: { n: number; bytes: number };
  copies: { n: number; bytes: number };
  trash: { n: number; bytes: number };
  versions: { n: number; bytes: number };
}
/** Altyazı ve kaynak, yazıdaki görselin altında duracağı biçimde: "Galata'da akşam · Fotoğraf: …" */
export const captionOf = (a: Partial<Pick<Asset, 'caption' | 'credit'>>) => [a.caption, a.credit].filter(Boolean).join(' · ').replace(/"/g, "'");
/** Dosyanın Markdown'ı: video ve ses de aynı yazımla eklenir (oynatıcıya çevrilir), PDF bağlantı olur. */
export function assetMarkdown(a: Pick<Asset, 'kind' | 'alt' | 'name'> & Partial<Pick<Asset, 'caption' | 'credit'>>, url: string) {
  const text = (v: string) => v.replace(/[[\]]/g, '');
  if (a.kind === 'pdf') return `[${text(a.alt || a.name || 'PDF')}](${url})`;
  const caption = captionOf(a);
  return `![${text(a.alt)}](${url}${caption ? ` "${caption}"` : ''})`;
}
export const isPicture = (a: { kind: Kind }) => a.kind === 'image' || a.kind === 'svg';
/** Dosya seçicinin kabul ettiği türler. */
export const IMAGE_ACCEPT = 'image/jpeg,image/png,image/webp,image/avif,image/gif';
export const MEDIA_ACCEPT = `${IMAGE_ACCEPT},image/svg+xml,video/mp4,video/webm,audio/mpeg,audio/mp4,audio/x-m4a,audio/ogg,audio/wav,application/pdf,.m4a`;
