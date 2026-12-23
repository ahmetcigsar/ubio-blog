// SEO sayfasının bölümlerinin ortak sınıfları ve biçimlendiricileri.
import { panelTag } from '@/lib/pt';
import { timeZone } from '../../../lib/time';
import { CircleAlert, CircleCheck, CircleX } from 'lucide-react';

export const card = 'rounded-2xl border bg-card p-5 shadow-tile sm:p-6';
export const panel = 'overflow-hidden rounded-2xl border bg-card shadow-tile';
export const grid = 'grid gap-5 lg:grid-cols-2';
export const TONE = { good: 'var(--success)', ok: 'var(--caution)', bad: 'var(--destructive)' } as const;
export const ICON = { good: CircleCheck, ok: CircleAlert, bad: CircleX } as const;

export const when = (d: Date | null) => (d ? new Intl.DateTimeFormat(panelTag(), { dateStyle: 'medium', timeStyle: 'short', timeZone: timeZone() }).format(d) : '—');
export const day = (d: Date | null) => (d ? new Intl.DateTimeFormat(panelTag(), { dateStyle: 'medium', timeZone: timeZone() }).format(d) : '—');
export const pct = (v: number) => `${(v * 100).toLocaleString(panelTag(), { maximumFractionDigits: 1 })}%`;
export const num = (v: number, digits = 1) => v.toLocaleString(panelTag(), { maximumFractionDigits: digits });

/** Önceki döneme göre değişim; `lowerBetter`: ortalama sıra gibi küçüğü iyi olan değerler. */
export function delta(cur: number, prev: number, lowerBetter = false) {
  if (!prev) return null;
  const d = (cur - prev) / prev;
  const good = lowerBetter ? d < 0 : d > 0;
  return { text: `${d > 0 ? '+' : ''}${Math.round(d * 100)}%`, tone: Math.abs(d) < 0.005 ? 'var(--muted-foreground)' : good ? 'var(--success)' : 'var(--destructive)' };
}

/** Küçük çizgi grafik için SVG noktaları (0–1 arası değerler; `invert`: sıra gibi küçüğü üstte). */
export function sparkPoints(values: (number | null)[], w = 100, h = 24, invert = false) {
  const known = values.filter((v): v is number => v !== null);
  if (known.length < 2) return '';
  const min = Math.min(...known);
  const max = Math.max(...known);
  const span = max - min || 1;
  return values
    .map((v, i) => (v === null ? null : `${((i / (values.length - 1)) * w).toFixed(2)},${(invert ? ((v - min) / span) * h : h - ((v - min) / span) * h).toFixed(2)}`))
    .filter(Boolean)
    .join(' ');
}
