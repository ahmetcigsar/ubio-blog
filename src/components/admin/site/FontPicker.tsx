import { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown, Loader2, Search, X } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/admin/ui/popover';
import { FONT_CATEGORIES, FONTS, fontById, searchFonts, SYSTEM_FAMILY, SYSTEM_STACK, type FontCategory } from '@/lib/fonts';
import { pt } from '@/lib/pt';
import { cn } from '@/lib/utils';
import widths from '@/lib/font-names.json';
import names from '@/assets/fonts/names.svg?url';

export const OWN_STACK = "'Mona Sans Variable', 'Site Sans Fallback', ui-sans-serif, system-ui, sans-serif";

type Choice = { id: string; label: string };

/** Ailenin adı kendi harfleriyle: katalogdakiler hazır çizimdir (bkz. scripts/font-names.mjs), yazı tipi indirilmez. */
export function FontName({ id, label, className }: { id: string; label: string; className?: string }) {
  const font = fontById(id);
  if (!font) return <span className={cn('truncate leading-[1.3]', className)} style={{ fontFamily: id === SYSTEM_FAMILY ? SYSTEM_STACK : OWN_STACK, fontWeight: 600 }}>{label}</span>;
  return (
    <span className={cn('block min-w-0', className)}>
      <svg aria-hidden="true" className="max-w-full" fill="currentColor" style={{ width: `${widths[font.id as keyof typeof widths]}em`, height: '1.3em' }}><use href={`${names}#${font.id}`} /></svg>
      <span className="sr-only">{font.name}</span>
    </span>
  );
}

/** Yazı tipi listesi: arama alanı, tür süzgeci ve adları kendi harfleriyle yazılmış aileler. `top` katalogdan önce gelen
 *  seçeneklerdir (varsayılan, sistem yazısı), `first` listenin başında duran tür. Odak arama alanında kalır; oklar listede gezdirir, Enter seçer. */
export function FontList({ value, top, onPick, first, shown = true, listClass }: { value: string; top: Choice[]; onPick: (id: string) => void; first?: FontCategory; shown?: boolean; listClass?: string }) {
  const [kind, setKind] = useState<FontCategory | null>(null);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState('');
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const searching = query.trim() !== '';
  const all = [...FONT_CATEGORIES].sort((a, b) => Number(b.key === first) - Number(a.key === first)).filter((c) => !kind || c.key === kind).map((c) => ({ label: c.label, items: FONTS.filter((f) => f.category === c.key).map((f): Choice => ({ id: f.id, label: f.name })) }));
  // Arama bütün türlerde yapılır, seçili süzgeç daraltır. Aramasız listede her türün kendi başlığı vardır.
  const groups: { label: string; items: Choice[] }[] = searching
    ? [{ label: '', items: searchFonts(query, kind).map((f) => ({ id: f.id, label: f.name })) }]
    : [...(kind ? [] : [{ label: '', items: top }]), ...all];
  const flat = groups.flatMap((g) => g.items);

  /** Seçeneği listenin içinde görünür yapar; sayfa kaymaz. */
  const show = (option: string, middle = false) => {
    const box = list.current;
    const item = box?.querySelector<HTMLElement>(`[data-font="${option}"]`);
    if (!box || !item) return;
    const at = item.getBoundingClientRect().top - box.getBoundingClientRect().top;
    if (middle) box.scrollTop += at - (box.clientHeight - item.offsetHeight) / 2;
    else if (at < 0) box.scrollTop += at;
    else if (at + item.offsetHeight > box.clientHeight) box.scrollTop += at + item.offsetHeight - box.clientHeight;
  };
  // Liste görününce seçili aile ortadadır; süzülünce baştan başlar.
  useEffect(() => {
    if (!shown) return;
    const frame = requestAnimationFrame(() => show(value, true));
    return () => cancelAnimationFrame(frame);
  }, [shown]);
  const narrow = (next: { kind?: FontCategory | null; query?: string }) => {
    if (next.kind !== undefined) setKind(next.kind);
    if (next.query !== undefined) setQuery(next.query);
    setActive('');
    if (list.current) list.current.scrollTop = 0;
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape' && query) {
      // Önce arama temizlenir; ikinci Escape açılır kutuyu kapatır.
      e.preventDefault();
      return narrow({ query: '' });
    }
    if (e.key === 'Enter') {
      // Form gönderilmez.
      e.preventDefault();
      const pick = flat.find((f) => f.id === active) ?? (searching ? flat[0] : undefined);
      if (pick) onPick(pick.id);
      return;
    }
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step || !flat.length) return;
    e.preventDefault();
    const from = flat.findIndex((f) => f.id === (active || value));
    const next = flat[from < 0 ? (step > 0 ? 0 : flat.length - 1) : (from + step + flat.length) % flat.length]!;
    setActive(next.id);
    show(next.id);
  };
  const chip = 'min-h-7 pointer-coarse:min-h-10 pointer-coarse:px-3 cursor-pointer rounded-full border px-2.5 text-xs text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/60 aria-pressed:border-primary aria-pressed:bg-primary/10 aria-pressed:font-medium aria-pressed:text-primary pointer-coarse:min-h-9 pointer-coarse:px-3';
  const label = pt('Search {n} typefaces', { n: FONTS.length });
  return (
    // `data-gecici`: buradaki alanlar ayar değildir, yazmak formu değiştirilmiş saymaz (bkz. scripts/admin-forms).
    <div className="flex min-h-0 flex-col gap-2.5" data-gecici>
      <div className="relative">
        <Search aria-hidden="true" className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <input ref={input} type="text" role="combobox" aria-expanded="true" aria-autocomplete="list" aria-controls={`${id}-list`} aria-activedescendant={active ? `${id}-${active}` : undefined}
          value={query} onChange={(e) => narrow({ query: e.target.value })} onKeyDown={onKey} aria-label={label} placeholder={label} autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="search"
          className="min-h-10 w-full rounded-lg border border-field bg-background ps-9 pe-10 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/60 pointer-coarse:min-h-11 pointer-coarse:text-base" />
        {query && (
          <button type="button" aria-label={pt('Clear search')} title={pt('Clear search')} onClick={() => { narrow({ query: '' }); input.current?.focus(); }}
            className="absolute end-1 top-1/2 grid size-8 -translate-y-1/2 cursor-pointer place-items-center rounded-md text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/60"><X aria-hidden="true" className="size-4" /></button>
        )}
      </div>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={pt('Kind of typeface')}>
        <button type="button" className={chip} aria-pressed={!kind} onClick={() => narrow({ kind: null })}>{pt('All')}</button>
        {FONT_CATEGORIES.map((c) => <button key={c.key} type="button" className={chip} aria-pressed={kind === c.key} onClick={() => narrow({ kind: kind === c.key ? null : c.key })}>{c.label}</button>)}
      </div>
      <div ref={list} id={`${id}-list`} role="listbox" aria-label={pt('Typefaces')} tabIndex={-1} className={cn('min-h-0 overflow-y-auto rounded-lg border bg-background p-1 [scrollbar-width:thin]', listClass)}>
        {groups.map((g, i) => g.items.length > 0 && (
          <div key={g.label || i} role="group" aria-label={g.label || undefined}>
            {g.label && !kind && <p aria-hidden="true" className="px-2.5 pt-3 pb-1 text-xs font-medium text-muted-foreground">{g.label}</p>}
            {g.items.map((f) => (
              <div key={f.id} id={`${id}-${f.id}`} role="option" aria-selected={value === f.id} data-font={f.id} data-active={active === f.id || undefined} onClick={() => { setActive(f.id); onPick(f.id); }}
                className="flex min-h-10 cursor-pointer items-center gap-2 rounded-md px-2.5 text-lg transition-colors hover:bg-accent aria-selected:bg-primary/10 data-active:ring-2 data-active:ring-ring/60 data-active:ring-inset pointer-coarse:min-h-11">
                <FontName id={f.id} label={f.label} className="flex-1" />
                {value === f.id && <Check aria-hidden="true" className="size-4 shrink-0 text-primary" strokeWidth={3} />}
              </div>
            ))}
          </div>
        ))}
        {!flat.length && <p className="px-3 py-8 text-center text-sm text-muted-foreground">{pt('No results.')}</p>}
      </div>
      <p className="sr-only" role="status">{searching ? pt('{n} typefaces found', { n: flat.length }) : ''}</p>
    </div>
  );
}

/** Açılır kutudaki liste (Ayrıntı bölümü). Geniş ekranda seçince açık kalır: yandaki önizlemeye bakıp başkası denenir. */
export function FontPicker({ value, top, onPick, first, loading, labelledBy, id }: { value: string; top: Choice[]; onPick: (id: string) => void; first?: FontCategory; loading: boolean; labelledBy: string; id: string }) {
  const [open, setOpen] = useState(false);
  const label = fontById(value)?.name ?? top.find((x) => x.id === value)?.label ?? '';
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger id={id} aria-labelledby={`${labelledBy} ${id}`} className="flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-lg border border-input bg-control px-3 text-start text-lg outline-none transition-colors hover:bg-accent/50 focus-visible:ring-[3px] focus-visible:ring-ring/60">
        <FontName id={value} label={label} className="flex-1" />
        {loading ? <Loader2 role="img" aria-label={pt('Getting ready')} className="size-4 shrink-0 animate-spin text-muted-foreground" /> : <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />}
      </PopoverTrigger>
      <PopoverContent className="flex w-[max(var(--radix-popover-trigger-width),20rem)] max-w-[calc(100vw-1.5rem)] flex-col overflow-hidden p-2.5" onEscapeKeyDown={(e) => {
        // Arama doluyken Escape kutuyu kapatmaz, yalnızca aramayı temizler.
        if ((e.target as HTMLInputElement).value) e.preventDefault();
      }} onOpenAutoFocus={(e) => {
        // Dokunmatik ekranda arama kendiliğinden odaklanmaz: klavye listenin önüne açılmasın.
        if (!matchMedia('(pointer: coarse)').matches) return;
        e.preventDefault();
        (e.currentTarget as HTMLElement).focus();
      }}>
        <FontList value={value} top={top} first={first} listClass="max-h-80" onPick={(next) => {
          onPick(next);
          if (!matchMedia('(min-width: 48rem) and (pointer: fine)').matches) setOpen(false);
        }} />
      </PopoverContent>
    </Popover>
  );
}
