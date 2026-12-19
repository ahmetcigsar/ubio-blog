// Bağlantılar panelinin ortak parçaları: taslak biçimi, marka simgesi, küçük tıklama çizgisi ve QR indirme.
import { panelLocale, panelTag, pt } from '@/lib/pt';
import { useMemo } from 'react';
import { CirclePlay, Heading2, LayoutGrid, Mail, MailPlus, Newspaper, Rss, type LucideIcon } from 'lucide-react';
import type { LinkRow } from '@/lib/server/links';
import { describeLink, type Social } from '@/lib/social';
import { Button } from '@/components/admin/ui/button';
import { QR_MARGIN, qrMatrix, qrSvg } from '@/lib/qr';
import { cn } from '@/lib/utils';

export const field = 'h-9 w-full rounded-md border border-input bg-card px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25';
export const label = 'text-[0.8125rem] font-medium text-muted-foreground';
export const hint = 'text-xs text-muted-foreground';

export type DraftKind = 'auto' | 'social' | 'button' | 'heading' | 'embed';
export type Place = 'home' | 'footer' | 'contact' | 'about' | 'links';
export const PLACES: Place[] = ['links', 'home', 'footer', 'contact', 'about'];

/** Düzenlenen satır. `i18n`: diğer dillerdeki ad, açıklama ve adres. Zaman sınırları gün ve (isteğe bağlı) saat olarak ayrı tutulur. */
export interface Draft {
  id: number | null;
  kind: DraftKind;
  url: string;
  label: string;
  note: string;
  i18n: Record<string, { label?: string; note?: string; url?: string }>;
  icon: string;
  imageId: string;
  /** Seçilen görselin önizleme adresi. */
  image: string | null;
  featured: boolean;
  badge: boolean;
  hideOn: Place[];
  slug: string;
  followers: string;
  startDay: string;
  startTime: string;
  endDay: string;
  endTime: string;
}

const isDraftKind = (k: string): k is DraftKind => ['auto', 'social', 'button', 'heading', 'embed'].includes(k);

export const toDraft = (l?: LinkRow, kind: DraftKind = 'auto'): Draft => ({
  id: l?.id ?? null,
  kind: l && isDraftKind(l.kind) ? l.kind : kind,
  url: l?.url ?? '',
  label: l?.label ?? '',
  note: l?.note ?? '',
  i18n: structuredClone(l?.i18n ?? {}),
  icon: l?.icon ?? '',
  imageId: l?.imageId ?? '',
  image: l?.image ?? null,
  featured: l?.featured ?? false,
  badge: l?.isNew ?? false,
  hideOn: [...(l?.hideOn ?? [])],
  slug: l?.slug ?? '',
  followers: l?.followers == null ? '' : String(l.followers),
  startDay: l?.startsOn?.slice(0, 10) ?? '',
  startTime: l?.startsOn?.slice(11) ?? '',
  endDay: l?.endsOn?.slice(0, 10) ?? '',
  endTime: l?.endsOn?.slice(11) ?? '',
});

const moment = (day: string, time: string) => (day ? (time ? `${day}T${time}` : day) : '');
/** Sunucuya giden biçim (bkz. /api/admin/link). */
export const toPayload = (d: Draft) => ({
  id: d.id, kind: d.kind, url: d.url, label: d.label, note: d.note, i18n: d.i18n, icon: d.icon, imageId: d.imageId, featured: d.featured, badge: d.badge,
  hideOn: d.hideOn, slug: d.slug, followers: d.followers.replace(/[.,\s]/g, '') || null, startsOn: moment(d.startDay, d.startTime), endsOn: moment(d.endDay, d.endTime),
});

/** Satır bir bağlantı mı (hesap ya da düğme). */
export const isLink = (l: { kind: string }) => l.kind === 'auto' || l.kind === 'social' || l.kind === 'button';
export const onSite = (l: LinkRow) => !l.hidden && l.window === 'open';
export const describe = (l: { id: number; label: string; url: string; followers: number | null; kind?: string | null; icon?: string | null }) => describeLink(l, panelLocale());

/** Bağlantı olmayan satırların adı, açıklaması ve simgesi. */
export function rowMeta(kind: string): { name: string; hint: string; icon: LucideIcon } {
  switch (kind) {
    case 'heading': return { name: pt('Heading'), hint: pt('Groups the buttons below it'), icon: Heading2 };
    case 'embed': return { name: pt('Player'), hint: pt('Loads only when the visitor presses play'), icon: CirclePlay };
    case 'latest': return { name: pt('Latest post'), hint: pt('The newest post, with its cover'), icon: Newspaper };
    case 'sections': return { name: pt('Sections'), hint: pt('One row for each section in the menu'), icon: LayoutGrid };
    case 'contact': return { name: pt('Contact'), hint: pt('A row that opens the contact page'), icon: Mail };
    case 'newsletter': return { name: pt('Newsletter form'), hint: pt('The sign-up form; shown while the newsletter is on'), icon: MailPlus };
    default: return { name: 'RSS', hint: pt('A row that opens the post feed'), icon: Rss };
  }
}

/** Tıklamanın geldiği ve bağlantının gösterildiği yerlerin adları. */
export function placeName(place: string) {
  switch (place) {
    case 'links': return pt('Links page');
    case 'home': return pt('Home page');
    case 'footer': return pt('Menu and footer');
    case 'contact': return pt('Contact page');
    case 'about': return pt('About page');
    case 'short': return pt('Short address');
    default: return pt('Elsewhere');
  }
}

export function BrandIcon({ s, size = 'md' }: { s: Social; size?: 'sm' | 'md' }) {
  return (
    <span
      className={cn('grid shrink-0 place-items-center rounded-full', size === 'sm' ? 'size-8' : 'size-9')}
      style={{ background: s.color ? `color-mix(in srgb, ${s.color} 16%, transparent)` : 'var(--muted)', color: s.color ?? 'var(--foreground)' }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 24 24" className="size-4" fill="currentColor"><path d={s.icon.path} /></svg>
    </span>
  );
}

/** Son 30 günün günlük tıklamaları: küçük sütunlar. */
export function Sparkline({ values, className }: { values: number[]; className?: string }) {
  const top = Math.max(1, ...values);
  const w = 100 / values.length;
  return (
    <svg viewBox="0 0 100 24" preserveAspectRatio="none" className={cn('h-6 w-full text-signal', className)} role="img" aria-label={pt('Clicks per day, last 30 days')}>
      {values.map((v, i) => (
        <rect key={i} x={i * w + w * 0.15} width={w * 0.7} y={v ? 24 - Math.max(2, (v / top) * 24) : 23} height={v ? Math.max(2, (v / top) * 24) : 1} rx="0.6" fill="currentColor" opacity={v ? 1 : 0.25} />
      ))}
    </svg>
  );
}

export const shortDay = (day: string) => new Intl.DateTimeFormat(panelTag(), { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${day.slice(0, 10)}T00:00:00Z`)) + (day.length > 10 ? ` ${day.slice(11)}` : '');

const saveFile = (name: string, href: string) => {
  const a = document.createElement('a');
  a.href = href;
  a.download = name;
  a.click();
};

const qrSrc = (url: string) => `data:image/svg+xml,${encodeURIComponent(qrSvg(url))}`;
export function QrImage({ url }: { url: string }) {
  const src = useMemo(() => qrSrc(url), [url]);
  return <img src={src} alt={pt('QR code')} className="size-24 shrink-0 rounded-lg border" />;
}

/** Bir adresin QR kodu: SVG ve PNG olarak iner. Sitenin kendisi çizer; adres hiçbir yere gönderilmez. */
export function QrButtons({ url, name, preview = false }: { url: string; name: string; preview?: boolean }) {
  const src = useMemo(() => qrSrc(url), [url]);
  const png = () => {
    const m = qrMatrix(url);
    const n = m.length + QR_MARGIN * 2;
    const px = Math.ceil(1200 / n);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = n * px;
    const c = canvas.getContext('2d')!;
    c.fillStyle = '#fff';
    c.fillRect(0, 0, n * px, n * px);
    c.fillStyle = '#000';
    m.forEach((row, y) => row.forEach((dark, x) => dark && c.fillRect((x + QR_MARGIN) * px, (y + QR_MARGIN) * px, px, px)));
    saveFile(`${name}.png`, canvas.toDataURL('image/png'));
  };
  return (
    <>
      {preview && <QrImage url={url} />}
      <Button type="button" size="sm" variant="outline" onClick={png}>{pt('Download {type}', { type: 'PNG' })}</Button>
      <Button type="button" size="sm" variant="outline" onClick={() => saveFile(`${name}.svg`, src)}>{pt('Download {type}', { type: 'SVG' })}</Button>
    </>
  );
}
