// Listelerde seçim yapılınca çıkan toplu işlem çubuğu (Yazılar, Sayfalar, Medya). Hiçbir genişlikte taşmaz:
// - Geniş ekranda içerik alanının ortasında tek satırdır; adlar sığmazsa önce `main` dışındaki düğmeler,
//   o da yetmezse hepsi yalnızca simgeye iner.
// - Telefonda alt sekme çubuğunun yerine geçer; düğmeler simge üstte, ad altta, parmakla rahat basılacak hücrelerdir.
import { Children, useLayoutEffect, useRef, type ComponentProps, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { pt } from '@/lib/pt';
import { cn } from '@/lib/utils';

const FOCUS = 'outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50';
/** Hücreler satırlara eşit dağılır: 5'e kadar tek satır, 6'da 3 + 3, sonrası dörderli. En dar telefonda 5 düğme de 3 + 2 dizilir. */
const columns = (n: number) => (n <= 5 ? n : n === 6 ? 3 : 4);

export function BulkBar({ count, onClear, clearLabel = pt('Clear'), extra, note, className, children }: {
  count: number;
  onClear: () => void;
  /** Çarpı düğmesinin adı; seçim kipi olan listede kipi kapatır. */
  clearLabel?: string;
  /** Sayının yanındaki düğme (örn. görünenlerin hepsini seçmek). */
  extra?: ReactNode;
  /** Sayının altındaki kısa açıklama. */
  note?: ReactNode;
  className?: string;
  children?: ReactNode;
}) {
  const bar = useRef<HTMLDivElement>(null);
  const items = Children.toArray(children);

  useLayoutEffect(() => {
    const el = bar.current!;
    const root = document.documentElement;
    const fit = () => {
      for (const level of ['false', 'true', 'tight']) {
        el.dataset.compact = level;
        if (el.scrollWidth <= el.clientWidth + 1) break;
      }
      // Bildirimler çubuğun üstünde açılır (ui/sonner.tsx); yoksa düğmeleri örterdi.
      root.style.setProperty('--bulk-lift', `${Math.ceil(innerHeight - el.parentElement!.getBoundingClientRect().top + 8)}px`);
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(el.parentElement!);
    return () => {
      watch.disconnect();
      root.style.removeProperty('--bulk-lift');
    };
  });

  // Araç çubuğu tek sekme durağıdır: içinde ok tuşlarıyla gezilir.
  const buttons = () => [...bar.current!.querySelectorAll<HTMLElement>('button:not(:disabled), a[href]')];
  const rove = (active?: Element | null) => {
    const list = buttons();
    const on = list.find((b) => b === active) ?? list[0];
    for (const b of list) b.tabIndex = b === on ? 0 : -1;
  };
  useLayoutEffect(() => rove(document.activeElement));
  const onKeyDown = (e: KeyboardEvent) => {
    const list = buttons();
    const at = list.indexOf(e.target as HTMLElement);
    if (at < 0) return;
    const step = getComputedStyle(bar.current!).direction === 'rtl' ? -1 : 1;
    const to = { ArrowRight: at + step, ArrowLeft: at - step, Home: 0, End: list.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    list[(to + list.length) % list.length]!.focus();
  };

  return (
    <div className={cn('pointer-events-none fixed start-0 end-0 bottom-[calc(0.5rem+env(safe-area-inset-bottom))] z-40 flex justify-center px-3 md:bottom-[calc(4.75rem+env(safe-area-inset-bottom))] lg:start-68 lg:bottom-6 lg:px-8', className)}>
      <div
        ref={bar}
        role="toolbar"
        aria-label={pt('Bulk actions')}
        onKeyDown={onKeyDown}
        onFocus={(e) => rove(e.target)}
        className="group/bulk pointer-events-auto w-full max-w-md rounded-[1.25rem] border bg-popover p-1.5 text-popover-foreground shadow-pop motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-4 md:flex md:w-auto md:max-w-full md:items-center"
      >
        <div className={cn('flex shrink-0 items-center gap-1 md:pe-3', items.length > 0 && 'max-md:border-b max-md:pb-0.5')}>
          <button type="button" onClick={onClear} aria-label={clearLabel} title={clearLabel} className={cn('grid size-11 touch-manipulation place-items-center rounded-xl text-muted-foreground transition-colors hover:bg-accent hover:text-foreground md:size-9 md:pointer-coarse:size-11', FOCUS)}><X className="size-4.5" aria-hidden="true" /></button>
          <span className="max-md:flex-1" aria-live="polite">
            <span className="tnum block text-sm font-semibold whitespace-nowrap">{pt('{size} selected', { size: count })}</span>
            {note && <span className="block text-xs leading-tight text-pretty text-muted-foreground md:max-w-48 md:group-data-[compact=tight]/bulk:sr-only">{note}</span>}
          </span>
          {extra}
        </div>
        {items.length > 0 && <div className="grid grid-cols-[repeat(var(--narrow),minmax(0,1fr))] gap-0.5 max-md:pt-1 min-[22.5rem]:grid-cols-[repeat(var(--cols),minmax(0,1fr))] md:flex md:shrink-0 md:items-center md:gap-0.5 md:border-s md:ps-1.5" style={{ '--cols': columns(items.length), '--narrow': items.length === 5 ? 3 : columns(items.length) } as CSSProperties}>
          {items}
        </div>}
      </div>
    </div>
  );
}

/** Çubuktaki düğme. `main`: yer daralsa da adı görünür kalır. Açılır menünün tetikleyicisi olarak da kullanılır (asChild). */
export function BulkAction({ icon, label, main, danger, href, className, ...props }: Omit<ComponentProps<'button'>, 'children'> & { icon: ReactNode; label: string; main?: boolean; danger?: boolean; /** İndirme bağlantısı. */ href?: string }) {
  const look = cn(
    'flex min-h-13 min-w-0 touch-manipulation flex-col items-center justify-center gap-1 rounded-xl px-0.5 py-1.5 text-center text-[0.6875rem] leading-tight font-medium min-[22.5rem]:text-xs transition-colors active:bg-accent disabled:pointer-events-none disabled:opacity-50 data-[state=open]:bg-accent [&>svg]:size-5 [&>svg]:shrink-0',
    'md:min-h-9 md:min-w-9 md:flex-row md:gap-1.5 md:px-2.5 md:py-1 md:text-sm md:whitespace-nowrap md:pointer-coarse:min-h-11 md:pointer-coarse:min-w-11 md:[&>svg]:size-4',
    danger ? 'text-destructive hover:bg-destructive/10 active:bg-destructive/10' : 'hover:bg-accent hover:text-accent-foreground',
    FOCUS,
    className,
  );
  const body = (
    <>
      {icon}
      <span className={cn('max-w-full wrap-anywhere hyphens-auto', 'md:group-data-[compact=tight]/bulk:sr-only', !main && 'md:group-data-[compact=true]/bulk:sr-only')}>{label}</span>
    </>
  );
  if (href) return <a href={href} download title={props.title ?? label} className={cn(look, 'no-underline')}>{body}</a>;
  return <button type="button" title={label} {...props} className={look}>{body}</button>;
}

/** Sayının yanındaki yazılı düğme ("Görünenlerin tümü"); çok dar yerde simgesi görünür. */
export function BulkExtra({ icon, label, ...props }: Omit<ComponentProps<'button'>, 'children' | 'className'> & { icon: ReactNode; label: string }) {
  return (
    <button type="button" title={label} {...props} className={cn('min-h-11 touch-manipulation rounded-xl px-3 text-sm leading-tight font-medium text-primary max-md:text-end md:whitespace-nowrap transition-colors hover:bg-accent md:min-h-9 md:pointer-coarse:min-h-11 md:group-data-[compact=tight]/bulk:min-w-9 md:group-data-[compact=tight]/bulk:px-2.5', FOCUS)}>
      <span className="hidden md:group-data-[compact=tight]/bulk:block [&>svg]:size-4" aria-hidden="true">{icon}</span>
      <span className="md:group-data-[compact=tight]/bulk:sr-only">{label}</span>
    </button>
  );
}
