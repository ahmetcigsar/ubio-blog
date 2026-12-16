// Sistem sekmelerinin ortak sınıfları ve biçimlendiricileri.
import { panelTag, pt } from '@/lib/pt';
import { timeZone } from '../../../lib/time';

/** Satırları çizgiyle ayrılan kart. */
export const rows = 'divide-y overflow-hidden rounded-2xl border bg-card shadow-tile';

const num = (v: number, digits = 0) => v.toLocaleString(panelTag(), { maximumFractionDigits: digits });

export const when = (d: Date | number) =>
  new Intl.DateTimeFormat(panelTag(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: timeZone() }).format(d);

export const size = (n: number) =>
  n >= 1024 ** 3 ? `${num(n / 1024 ** 3, 1)} GB` : n >= 1024 ** 2 ? `${num(n / 1024 ** 2, 1)} MB` : `${num(Math.max(1, Math.round(n / 1024)))} KB`;

export function ago(ms: number) {
  const m = Math.round(ms / 60_000);
  if (m < 2) return pt('just now');
  if (m < 60) return pt('{m} min ago', { m });
  const h = Math.round(m / 60);
  return h < 48 ? pt('{h} h ago', { h }) : pt('{v1} {v1|day|days} ago', { v1: Math.round(h / 24) });
}

export function inFuture(ms: number) {
  const m = Math.round(ms / 60_000);
  if (m < 2) return pt('in a moment');
  if (m < 60) return pt('in {m} min', { m });
  const h = Math.round(m / 60);
  return h < 48 ? pt('in {h} h', { h }) : pt('in {v1} {v1|day|days}', { v1: Math.round(h / 24) });
}

export function duration(s: number) {
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return d ? pt('{d} d {h} h', { d, h }) : h ? pt('{h} h {m} min', { h, m }) : pt('{n} min', { n: Math.max(1, m) });
}
