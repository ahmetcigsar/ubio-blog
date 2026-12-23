// Yazı listesi ve takvimin ortak durum etiketleri, renkleri ve İstanbul saatine göre gün hesapları.
import { pt } from '@/lib/pt';
import { timeZone, zoned } from '../../../lib/time';
import type { PostState } from '@/lib/server/post-list';

export const LABEL: Record<PostState, string> = { get draft() { return pt('Draft'); }, get scheduled() { return pt('Scheduled'); }, get published() { return pt('Published'); }, get trash() { return pt('In the trash'); } };
export const TONE: Record<PostState, string> = { draft: 'var(--muted-foreground)', scheduled: 'var(--info)', published: 'var(--success)', trash: 'var(--destructive)' };
/** İstanbul saatine göre gün: 2026-12-13 */
export const isoDay = (d: Date) => new Intl.DateTimeFormat('sv-SE', { timeZone: timeZone(), year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
/** Takvimde yeni gün + eski saat (İstanbul, UTC+3; 2016'dan beri yaz saati yok). Tarihsiz taslak 09.00'a konur. */
export const onDay = (day: string, prev: string | null) => {
  const time = prev ? new Intl.DateTimeFormat('sv-SE', { timeZone: timeZone(), hour: '2-digit', minute: '2-digit' }).format(new Date(prev)) : '09:00';
  return zoned(`${day}T${time}:00`).toISOString();
};
