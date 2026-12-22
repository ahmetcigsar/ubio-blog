// Medya kütüphanesinin parçalarında ortak küçük şeyler: alan biçimi, tür simgeleri, tarih ve süre yazımı.
import { FileText, Film, Music } from 'lucide-react';
import { formatBytes } from '@/lib/downloads';
import { panelTag, pt } from '@/lib/pt';
import { cn } from '@/lib/utils';
import { timeZone } from '../../../lib/time';
import type { Asset, Kind } from './types';

export const control = 'h-9 rounded-md border border-input bg-card px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25';
export const heading = 'text-[0.8125rem] font-medium text-muted-foreground';
export const size = (n: number) => formatBytes(n, panelTag());
export const count = (n: number) => n.toLocaleString(panelTag());
export const when = (at: string | number, short = false) =>
  new Intl.DateTimeFormat(panelTag(), { dateStyle: short ? 'medium' : 'long', timeStyle: 'short', timeZone: timeZone() }).format(new Date(at));
/** "2026-12" → "Aralık 2026" */
export const monthName = (month: string) => new Intl.DateTimeFormat(panelTag(), { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}-15T00:00:00Z`));
/** 75 → "1:15" */
export const clock = (s: number) => (s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}` : String(Math.floor(s / 60))) + `:${String(s % 60).padStart(2, '0')}`;
export const pixels = (a: { width: number | null; height: number | null }) => (a.width && a.height ? `${a.width} × ${a.height}` : '');

export const KIND_NAME: Record<Kind, string> = {
  get image() { return pt('Images'); },
  get svg() { return pt('Vector drawings (SVG)'); },
  get video() { return pt('Videos'); },
  get audio() { return pt('Audio files'); },
  get pdf() { return pt('PDF documents'); },
};
const KIND_ICON: Partial<Record<Kind, typeof Film>> = { video: Film, audio: Music, pdf: FileText };

/** Dosyanın küçük resmi: görsel ya da videonun kapak karesi; yoksa türünün simgesi. */
export function Thumb({ asset, className, fit = 'cover' }: { asset: Pick<Asset, 'kind' | 'thumb'> & Partial<Pick<Asset, 'color' | 'focus'>>; className?: string; fit?: 'cover' | 'contain' }) {
  const Icon = KIND_ICON[asset.kind];
  if (!asset.thumb && Icon) return <span className={cn('grid place-items-center bg-muted text-muted-foreground', className)}><Icon className="size-1/3 max-h-8 min-h-4 min-w-4 max-w-8" /></span>;
  return (
    <img
      src={asset.thumb}
      alt=""
      loading="lazy"
      decoding="async"
      className={cn(fit === 'cover' ? 'object-cover' : 'object-contain', className)}
      style={{ backgroundColor: asset.color ?? undefined, objectPosition: asset.focus ? `${asset.focus[0]}% ${asset.focus[1]}%` : undefined }}
    />
  );
}
