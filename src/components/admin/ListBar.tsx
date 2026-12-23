// Listelerin ortak üst satırı (Yazılar, Sayfalar, İndirmeler, Gelen kutusu, Medya): arama, süzgeç ve durum sekmeleri
// her listede aynı yerde ve aynı biçimdedir.
// - Telefonda arama ile süzgeç düğmesi tek satırdır; süzgeçler alttan açılan sayfadadır.
// - Geniş ekranda hepsi tek satırdır: solda sekmeler, sağda arama, süzgeçler ve görünüm seçimi. Sığmazsa arama alta iner.
// - Birden çok süzgeç `sheet` ile tek düğmenin altındadır; yalnızca sıralama varsa `inline` ile açıkta durur.
import { Fragment, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { ListFilter, Search } from 'lucide-react';
import { Button } from '@/components/admin/ui/button';
import { Popover, PopoverClose, PopoverContent, PopoverTrigger } from '@/components/admin/ui/popover';
import { panelTag, pt } from '@/lib/pt';
import { cn } from '@/lib/utils';

/** Süzgeç seçme kutusu: satır içinde kısa, telefonda alttan açılan sayfada parmak boyunda. */
export const filterSelect = 'h-9 min-w-0 rounded-md border border-input bg-control px-2 text-ui outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/60 pointer-coarse:h-11 [[data-alt-sayfa]_&]:w-full';

export interface ListSearch {
  value: string;
  onChange: (value: string) => void;
  label: string;
  inputRef?: RefObject<HTMLInputElement | null>;
  disabled?: boolean;
  /** Aramayı sunucu yapıyorsa Enter ile gönderilir. */
  onSubmit?: () => void;
}

export function ListBar({ search, tabs, extra, sheet, inline, active = 0, onClear, tools, className }: {
  search?: ListSearch;
  /** Durum sekmeleri (FilterTabs). */
  tabs?: ReactNode;
  /** Satırın sonundaki görünüm seçimi. */
  extra?: ReactNode;
  /** Süzgeç düğmesinin açtığı pencerenin alanları (FilterField); telefonda alttan açılır. */
  sheet?: ReactNode;
  /** Geniş ekranda düğme yerine aramanın yanında duran tek süzgeç. */
  inline?: ReactNode;
  /** Açık süzgeç sayısı: düğmede görünür. */
  active?: number;
  onClear?: () => void;
  /** Aramanın yanında her genişlikte duran düğmeler. */
  tools?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('mb-3 flex flex-wrap items-center gap-2 sm:mb-4', className)}>
      {tabs && <div className="order-2 flex max-w-full min-w-0 max-sm:w-full sm:order-1">{tabs}</div>}
      <div className={cn('order-1 flex min-w-0 flex-1 items-center gap-2 max-sm:basis-full sm:order-2 sm:justify-end', search && 'sm:basis-80')}>
        {search && (
          <form role="search" className={cn('relative min-w-0 flex-1', tabs && 'lg:max-w-72')} onSubmit={(e) => { e.preventDefault(); search.onSubmit?.(); }}>
            <Search className="pointer-events-none absolute top-1/2 start-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <input
              ref={search.inputRef} type="search" value={search.value} onChange={(e) => search.onChange(e.target.value)} disabled={search.disabled}
              placeholder={search.label} aria-label={search.label} autoComplete="off" enterKeyHint="search"
              className="h-9 w-full rounded-md border border-input bg-control pe-3 ps-9 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/60 disabled:opacity-60 pointer-coarse:h-11"
            />
          </form>
        )}
        {sheet && (
          <div className={cn('shrink-0', inline && 'sm:hidden')}>
            <FilterButton active={active} onClear={onClear} labelled>{sheet}</FilterButton>
          </div>
        )}
        {inline && <div className="hidden shrink-0 items-center gap-2 sm:flex">{inline}</div>}
        {tools}
        {extra && <div className="shrink-0">{extra}</div>}
      </div>
    </div>
  );
}

/** Süzgeç düğmesi ve penceresi: telefonda alttan açılan sayfa, geniş ekranda düğmenin altında kutu. */
export function FilterButton({ active, onClear, disabled, labelled, children }: { active: number; onClear?: () => void; disabled?: boolean; /** Geniş ekranda düğmede "Süzgeç" yazar. */ labelled?: boolean; children: ReactNode }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" disabled={disabled} className={cn('relative px-3 font-normal pointer-coarse:h-11', active > 0 && 'border-primary text-primary')} aria-label={active ? pt('Filters ({n} on)', { n: active }) : pt('Filters')}>
          <ListFilter />
          {labelled && <span className="max-sm:hidden">{pt('Filters')}</span>}
          {active > 0 && <span className="tnum text-ui font-semibold">{active}</span>}
        </Button>
      </PopoverTrigger>
      <PopoverContent sheet align="end" sideOffset={6} className="grid w-80 gap-3 text-sm" aria-label={pt('Filters')} onOpenAutoFocus={(e) => { if (matchMedia('(pointer: coarse)').matches) e.preventDefault(); }}>
        <p className="text-base font-semibold sm:hidden">{pt('Filters')}</p>
        {children}
        <div className="flex items-center gap-2 border-t pt-3">
          {onClear && <Button variant="ghost" size="sm" disabled={!active} onClick={onClear}>{pt('Clear filters')}</Button>}
          <PopoverClose asChild><Button size="sm" className="ms-auto">{pt('Done')}</Button></PopoverClose>
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** Süzgeç penceresindeki adlı alan. */
export function FilterField({ label, children }: { label: string; children: ReactNode }) {
  return <label className="grid gap-1"><span className="text-xs text-muted-foreground">{label}</span>{children}</label>;
}

export interface FilterTab<T extends string> { key: T; label: ReactNode; count?: number; icon?: ReactNode; /** Sayı dikkat çeker (bekleyen işler). */ alert?: boolean }

const TAB = 'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md px-3 text-sm font-medium whitespace-nowrap transition-colors pointer-coarse:h-10';
export const tabClass = (on: boolean) => cn(TAB, on ? 'bg-selected text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground');

/** Durum sekmeleri: tek satır, sığmayınca yana kayar. `children`: sekmelerin sonuna eklenen menü. */
export function FilterTabs<T extends string>({ label, value, onChange, tabs, children }: { label: string; value: T; onChange: (key: T) => void; tabs: FilterTab<T>[]; children?: ReactNode }) {
  return (
    <div className="yana-kay flex max-w-full min-w-0 gap-1 rounded-lg bg-muted p-1 max-sm:w-full" role="group" aria-label={label}>
      {tabs.map((t) => (
        <button key={t.key} type="button" aria-pressed={value === t.key} onClick={() => onChange(t.key)} className={tabClass(value === t.key)}>
          {t.icon}{t.label}
          {t.count !== undefined && <span className={cn('tnum text-xs', t.alert && t.count > 0 ? 'font-semibold text-caution' : 'text-muted-foreground')}>{t.count.toLocaleString(panelTag())}</span>}
        </button>
      ))}
      {children}
    </div>
  );
}

/** Uzun liste parça parça çizilir: sona yaklaşınca sonraki bölüm eklenir. `need`: klavye imlecinin görünmesi gereken satır. */
export function useChunk(total: number, need = 0, step = 40) {
  const [size, setSize] = useState(step);
  const end = useRef<HTMLLIElement>(null);
  const limit = Math.max(size, need);
  const more = total > limit;
  useEffect(() => {
    if (!more || !end.current) return;
    const watch = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && setSize(limit + step), { rootMargin: '800px' });
    watch.observe(end.current);
    return () => watch.disconnect();
  }, [more, limit, step]);
  return { limit, end: more ? <li ref={end} className="grid gap-3 p-4" aria-hidden="true">{[0, 1].map((i) => <Fragment key={i}><span className="iskelet h-4 w-2/3" /><span className="iskelet h-3 w-1/3" /></Fragment>)}</li> : null };
}

/** Boş liste ya da sonuçsuz arama: ne olduğunu ve ne yapılacağını söyler. */
export function EmptyState({ icon, title, text, children, busy }: { icon?: ReactNode; title: ReactNode; text?: ReactNode; children?: ReactNode; busy?: boolean }) {
  return (
    <div className="grid justify-items-center rounded-2xl border border-dashed px-6 py-12 text-center sm:py-16" role="status" aria-busy={busy}>
      {icon && <span className="ikon-kutu ton-primary mb-3 size-12 rounded-2xl [&>svg]:size-6" aria-hidden="true">{icon}</span>}
      <p className="font-medium">{title}</p>
      {text && <p className="mt-1 max-w-sm text-sm text-pretty text-muted-foreground">{text}</p>}
      {children && <div className="mt-5 flex flex-wrap justify-center gap-2">{children}</div>}
    </div>
  );
}

/** Liste yüklenirken satırların yerini tutar. */
export function ListSkeleton({ n = 6 }: { n?: number }) {
  return (
    <div className="liste" role="status" aria-busy="true">
      <span className="sr-only">{pt('Loading…')}</span>
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="flex items-center gap-3 border-b px-4 py-3.5 last:border-b-0">
          <span className="iskelet size-10 shrink-0" />
          <span className="grid flex-1 gap-2"><span className="iskelet h-4 w-2/3" /><span className="iskelet h-3 w-2/5" /></span>
        </div>
      ))}
    </div>
  );
}

/** Görsel ızgarası yüklenirken. */
export function GridSkeleton({ n = 8 }: { n?: number }) {
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4" role="status" aria-busy="true">
      <span className="sr-only">{pt('Loading…')}</span>
      {Array.from({ length: n }, (_, i) => <span key={i} className="iskelet aspect-[3/2]" />)}
    </div>
  );
}
