// Medya kütüphanesinin sunucuyla paylaştığı biçimler (bkz. lib/server/images → MediaAsset).
export interface Use { label: string; href?: string; /** Buradan kendiliğinden çıkarılamaz (bülten, site ayarları). */ fixed?: boolean }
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
  createdAt: string;
  /** Kayıt kapağı: sitede alt metni kaydın adıdır, alt metin denetimine girmez. */
  cover: boolean;
  editable: boolean;
  /** Kütüphanede aynı dosyadan başka kaç tane var. */
  twins: number;
  uses: Use[];
}
export type Filter = 'content' | 'covers' | 'files' | 'unused' | 'noalt' | 'dupes' | 'all';
export type Sort = 'new' | 'old' | 'large' | 'name';
export interface Page {
  items: Asset[];
  total: number;
  more: boolean;
  counts: Record<Filter, number>;
  tags: { tag: string; n: number }[];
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
export const isPicture = (a: { kind: Kind }) => a.kind === 'image' || a.kind === 'svg';
/** Dosya seçicinin kabul ettiği türler. */
export const IMAGE_ACCEPT = 'image/jpeg,image/png,image/webp,image/avif,image/gif';
export const MEDIA_ACCEPT = `${IMAGE_ACCEPT},image/svg+xml,video/mp4,video/webm,audio/mpeg,audio/mp4,audio/x-m4a,audio/ogg,audio/wav,application/pdf,.m4a`;
