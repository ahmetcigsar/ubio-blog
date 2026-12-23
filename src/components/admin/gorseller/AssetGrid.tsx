import { pt } from '@/lib/pt';
import { Check, CircleDashed, Copy, MessageSquareOff, Play } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useHold } from '@/components/admin/useHold';
import { zonedDay } from '../../../lib/time';
import { clock, monthName, pixels, size, Thumb } from './shared';
import { isPicture, type Asset } from './types';
import type { Look, TileSize } from './view';

const COLUMNS: Record<TileSize, string> = {
  s: 'grid-cols-3 sm:grid-cols-[repeat(auto-fill,minmax(7rem,1fr))] gap-2',
  m: 'grid-cols-2 sm:grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-3',
  l: 'grid-cols-1 sm:grid-cols-[repeat(auto-fill,minmax(16rem,1fr))] gap-4',
};
/** Özgün oranlı yerleşimde satırın yaklaşık yüksekliği (rem). */
const ROW: Record<TileSize, number> = { s: 6.5, m: 10, l: 15 };
const nameOf = (a: Asset) => a.alt || a.name || pt('Image without alt text');

interface Section { key: string; title: string; items: Asset[] }
/** Tarih sırasında aylara, "Kopyalar"da birbirine benzeyen kümelere ayrılır; öteki sıralarda tek bölümdür. */
function sectionsOf(items: Asset[], by: 'month' | 'alike' | null): Section[] {
  if (!by) return [{ key: 'all', title: '', items }];
  const list: Section[] = [];
  const known = new Map<string, string>();
  for (const a of items) {
    const key = by === 'month' ? zonedDay(new Date(a.createdAt)).slice(0, 7) : (known.get(a.id) ?? a.id);
    if (by === 'alike') for (const o of a.alike) known.set(o.id, key);
    const last = list.at(-1);
    if (last?.key === key) last.items.push(a);
    else list.push({ key, title: by === 'month' ? monthName(key) : a.alike.every((o) => o.same) ? pt('The same file {n} times', { n: a.alike.length + 1 }) : pt('{n} similar images', { n: a.alike.length + 1 }), items: [a] });
  }
  return list;
}

export interface GridProps {
  items: Asset[];
  look: Look;
  by: 'month' | 'alike' | null;
  selecting: boolean;
  selected: Set<string>;
  /** Ayrıntısı açık olan görsel. */
  openId: string | null;
  /** Klavye imlecinin durduğu görsel. */
  cursorId: string | null;
  /** Düz tıklama açar; seçim sürerken, ⌘/Ctrl ya da Shift ile seçer. */
  onOpen: (a: Asset) => void;
  onToggle: (a: Asset, range: boolean) => void;
}

/** Görsellerin listesi: kare, özgün oranlı ya da satır satır. */
export function AssetGrid(props: GridProps) {
  const { items, by, look } = props;
  // Telefonda görsele basılı tutmak seçimi başlatır; sonrasında dokunmak seçer.
  const hold = useHold(
    (el) => { const id = el.closest<HTMLElement>('[data-asset]')?.dataset.asset; return items.find((a) => a.id === id); },
    (a) => props.onToggle(a, false),
  );
  return (
    <div className="grid gap-6 pointer-coarse:[-webkit-touch-callout:none]" {...hold}>
      {sectionsOf(items, by).map((s) => (
        <section key={s.key} aria-label={s.title || undefined}>
          {s.title && <h2 className="mb-2 text-sm font-semibold">{s.title}</h2>}
          {look.layout === 'list' ? (
            <ul className="overflow-hidden rounded-lg border bg-card shadow-tile">{s.items.map((a) => <Row key={a.id} a={a} {...props} />)}</ul>
          ) : look.layout === 'ratio' ? (
            <ul className="flex flex-wrap gap-2">
              {s.items.map((a) => {
                // Çok geniş ve çok uzun görseller satırı bozmasın diye oran sınırlanır.
                const ratio = Math.min(3, Math.max(0.5, a.width && a.height ? a.width / a.height : a.kind === 'video' ? 16 / 9 : 1));
                return (
                  <li key={a.id} className="group/tile relative min-w-0" style={{ flexGrow: ratio * 100, flexBasis: `${ratio * ROW[look.size]}rem` }}>
                    <span className="block" style={{ paddingBottom: `${100 / ratio}%` }} />
                    <Tile a={a} {...props} className="absolute inset-0 size-full" />
                  </li>
                );
              })}
              {/* Son satırdaki görseller satırı doldurmak için büyümesin. */}
              <li aria-hidden="true" className="h-0" style={{ flexGrow: 10_000, flexBasis: 0 }} />
            </ul>
          ) : (
            <ul className={cn('grid', COLUMNS[look.size])}>
              {s.items.map((a) => (
                <li key={a.id} className="group/tile relative min-w-0 [content-visibility:auto] [contain-intrinsic-size:auto_12rem]"><Tile a={a} {...props} className="aspect-square w-full" /></li>
              ))}
            </ul>
          )}
        </section>
      ))}
    </div>
  );
}

const pressed = (e: React.MouseEvent, a: Asset, { selecting, onOpen, onToggle }: GridProps) => (selecting || e.metaKey || e.ctrlKey || e.shiftKey ? onToggle(a, e.shiftKey) : onOpen(a));

/** Görselin üzerindeki küçük uyarılar: kullanılmıyor, alt metni yok, kopyası var. */
const flagsOf = (a: Asset) => [
  !a.uses.length && { key: 'unused', Icon: CircleDashed, text: pt('Not in use') },
  !a.alt && isPicture(a) && { key: 'alt', Icon: MessageSquareOff, text: pt('No alt text') },
  a.alike.length > 0 && { key: 'copy', Icon: Copy, text: pt('Copy ##duplicate') },
].filter((f): f is { key: string; Icon: typeof Copy; text: string } => Boolean(f));

function Mark({ a, on, selecting, onToggle, className }: { a: Asset; on: boolean; className?: string } & Pick<GridProps, 'selecting' | 'onToggle'>) {
  return (
    <button
      type="button"
      // Görselin kendisi de dokununca seçilir: işaret küçük kalabilir.
      data-kucuk
      role="checkbox"
      aria-checked={on}
      aria-label={pt('Select {name}', { name: nameOf(a) })}
      tabIndex={selecting ? -1 : 0}
      onClick={(e) => onToggle(a, e.shiftKey)}
      className={cn(
        'grid size-6 place-items-center rounded-md border-2 border-white/90 text-white shadow outline-none transition-opacity focus-visible:opacity-100 focus-visible:ring-[3px] focus-visible:ring-ring/60 pointer-coarse:size-7',
        on ? 'bg-primary' : 'bg-black/40',
        on || selecting ? 'opacity-100' : 'opacity-0 group-hover/tile:opacity-100 pointer-coarse:hidden',
        className,
      )}
    >
      {on && <Check className="size-4" />}
    </button>
  );
}

function Tile({ a, className, ...p }: GridProps & { a: Asset; className?: string }) {
  const on = p.selected.has(a.id);
  const flags = flagsOf(a);
  const facts = [pixels(a), a.bytes ? size(a.bytes) : ''].filter(Boolean).join(' · ');
  return (
    <>
      <button
        type="button"
        data-asset={a.id}
        onClick={(e) => pressed(e, a, p)}
        aria-label={[nameOf(a), ...flags.map((f) => f.text)].join(', ')}
        aria-pressed={p.selecting ? on : undefined}
        aria-current={p.openId === a.id || undefined}
        style={{ backgroundColor: a.color ?? undefined }}
        className={cn('relative block scroll-mt-20 scroll-mb-6 touch-manipulation overflow-hidden rounded-lg bg-muted text-start outline-none select-none', className)}
      >
        <Thumb asset={a} className="size-full" />
        {!a.thumb && <span className="absolute inset-x-3 bottom-8 line-clamp-2 text-center text-xs break-all text-muted-foreground">{a.name ?? a.alt}</span>}
        {a.kind === 'video' && (
          <span className="tnum absolute end-2 top-2 flex items-center gap-1 rounded-full bg-black/60 px-1.5 py-0.5 text-2xs font-medium text-white"><Play className="size-3 fill-current" />{a.duration ? clock(a.duration) : ''}</span>
        )}
        {/* Ad, ölçü ve boyut üzerine gelince görünür. */}
        <span className="pointer-events-none absolute inset-x-0 bottom-0 grid gap-0.5 bg-linear-to-t from-black/75 to-transparent px-2.5 pt-8 pb-2 text-white opacity-0 transition-opacity group-focus-within/tile:opacity-100 group-hover/tile:opacity-100 pointer-coarse:hidden">
          <span className="truncate pe-12 text-xs font-medium">{a.name ?? a.alt}</span>
          <span className="tnum truncate pe-12 text-2xs text-white/80">{facts}</span>
        </span>
        {flags.length > 0 && (
          <span className="absolute end-2 bottom-2 flex gap-1">
            {flags.map(({ key, Icon, text }) => <span key={key} title={text} className="grid size-5 place-items-center rounded-full bg-black/55 text-white"><Icon className="size-3" /></span>)}
          </span>
        )}
        {/* Çerçeve görselin içindedir: ekran dışındaki kutular kırpılırken kenarı kesilmez. */}
        <span className={cn('pointer-events-none absolute inset-0 rounded-lg ring-1 ring-black/10 ring-inset dark:ring-white/10', (on || p.openId === a.id) && 'ring-[3px] ring-primary dark:ring-primary', !on && p.cursorId === a.id && 'ring-[3px] ring-ring/60 dark:ring-ring/60', on && 'bg-primary/20')} />
        <span className="pointer-events-none absolute inset-0 rounded-lg ring-ring ring-inset [button:focus-visible>&]:ring-[3px]" />
      </button>
      <Mark a={a} on={on} selecting={p.selecting} onToggle={p.onToggle} className="absolute start-2 top-2" />
    </>
  );
}

function Row({ a, ...p }: GridProps & { a: Asset }) {
  const on = p.selected.has(a.id);
  return (
    <li className={cn('group/tile relative flex items-center gap-3 border-b px-3 py-2 last:border-b-0 [content-visibility:auto] [contain-intrinsic-size:auto_3.75rem]', on ? 'bg-primary/10' : p.openId === a.id ? 'bg-accent' : p.cursorId === a.id && 'bg-muted')}>
      <Mark a={a} on={on} selecting={p.selecting} onToggle={p.onToggle} className="absolute start-5.5 top-1/2 z-10 -translate-y-1/2" />
      <button type="button" data-asset={a.id} onClick={(e) => pressed(e, a, p)} aria-pressed={p.selecting ? on : undefined} aria-current={p.openId === a.id || undefined} className="flex min-w-0 flex-1 scroll-my-20 items-center gap-3 rounded-md text-start text-sm outline-none select-none focus-visible:ring-[3px] focus-visible:ring-ring/60">
        <Thumb asset={a} className="size-11 shrink-0 rounded-md" />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{a.name || nameOf(a)}</span>
          <span className={cn('block truncate text-xs', a.alt || !isPicture(a) ? 'text-muted-foreground' : 'text-caution')}>{a.alt || (isPicture(a) ? pt('No alt text') : '')}</span>
        </span>
        <span className="hidden w-40 shrink-0 truncate text-xs text-muted-foreground md:block">{a.uses[0] ? `${a.uses[0].label}${a.uses.length > 1 ? ` +${a.uses.length - 1}` : ''}` : pt('Not in use')}</span>
        <span className="tnum hidden w-24 shrink-0 text-end text-xs text-muted-foreground sm:block">{pixels(a) || (a.duration ? clock(a.duration) : '')}</span>
        <span className="tnum w-16 shrink-0 text-end text-xs text-muted-foreground">{a.bytes ? size(a.bytes) : ''}</span>
      </button>
    </li>
  );
}
