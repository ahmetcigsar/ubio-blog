import { useState } from 'react';
import { Check, ChevronDown, Loader2 } from 'lucide-react';
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@/components/admin/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/admin/ui/popover';
import { FONT_CATEGORIES, FONTS, fontById, SYSTEM_FAMILY, SYSTEM_STACK, type FontCategory } from '@/lib/fonts';
import { pt } from '@/lib/pt';
import { cn } from '@/lib/utils';
import widths from '@/lib/font-names.json';
import names from '@/assets/fonts/names.svg?url';

export const OWN_STACK = "'Mona Sans Variable', 'Site Sans Fallback', ui-sans-serif, system-ui, sans-serif";

/** Ailenin adı kendi harfleriyle: katalogdakiler hazır çizimdir (bkz. scripts/font-names.mjs), yazı tipi indirilmez. */
export function FontName({ id, label, className }: { id: string; label: string; className?: string }) {
  const font = fontById(id);
  if (!font) return <span className={cn('truncate leading-[1.3]', className)} style={{ fontFamily: id === SYSTEM_FAMILY ? SYSTEM_STACK : OWN_STACK, fontWeight: 600 }}>{label}</span>;
  return (
    <span className={cn('block min-w-0', className)}>
      <svg aria-hidden="true" className="size-auto max-w-full text-foreground" fill="currentColor" style={{ width: `${widths[font.id as keyof typeof widths]}em`, height: '1.3em' }}><use href={`${names}#${font.id}`} /></svg>
      <span className="sr-only">{font.name}</span>
    </span>
  );
}

/** Yazı tipi seçici: arama, tür süzgeci ve adları kendi harfleriyle yazılmış liste. `top` katalogdan önce gelen
 *  seçeneklerdir (varsayılan, sistem yazısı). Geniş ekranda seçince açık kalır: yandaki önizlemeye bakıp başkası denenir. */
export function FontPicker({ value, top, onPick, loading, labelledBy, id }: { value: string; top: { id: string; label: string }[]; onPick: (id: string) => void; loading: boolean; labelledBy: string; id: string }) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<FontCategory | null>(null);
  const [search, setSearch] = useState('');
  const pick = (next: string) => {
    onPick(next);
    if (!matchMedia('(min-width: 48rem) and (pointer: fine)').matches) setOpen(false);
  };
  const focusList = (e: Event) => {
    const box = e.currentTarget as HTMLElement;
    // Dokunmatik ekranda arama kendiliğinden odaklanmaz: klavye listenin önüne açılmasın.
    if (matchMedia('(pointer: coarse)').matches) {
      e.preventDefault();
      box.focus();
    }
    // Kutunun yüksekliği belli olunca seçili aile listenin ortasına gelir.
    requestAnimationFrame(() => {
      const list = box.querySelector<HTMLElement>('[cmdk-list]');
      const item = list?.querySelector<HTMLElement>('[aria-selected="true"]');
      if (list && item) list.scrollTop += item.getBoundingClientRect().top - list.getBoundingClientRect().top - (list.clientHeight - item.offsetHeight) / 2;
    });
  };
  const label = fontById(value)?.name ?? top.find((x) => x.id === value)?.label ?? '';
  const list = [...(kind ? [] : top), ...FONTS.filter((f) => !kind || f.category === kind).map((f) => ({ id: f.id, label: f.name }))];
  const chip = 'min-h-7 cursor-pointer rounded-full border px-2.5 text-xs text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/45 aria-pressed:border-primary aria-pressed:bg-primary/10 aria-pressed:font-medium aria-pressed:text-primary pointer-coarse:min-h-9 pointer-coarse:px-3';
  return (
    <Popover open={open} onOpenChange={(on) => { setOpen(on); if (on) { setKind(null); setSearch(''); } }}>
      <PopoverTrigger id={id} aria-labelledby={`${labelledBy} ${id}`} className="flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-lg border border-input bg-card px-3 text-start text-lg outline-none transition-colors hover:bg-accent/60 focus-visible:ring-[3px] focus-visible:ring-ring/45">
        <FontName id={value} label={label} className="flex-1" />
        {loading ? <Loader2 role="img" aria-label={pt('Getting ready')} className="size-4 shrink-0 animate-spin text-muted-foreground" /> : <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />}
      </PopoverTrigger>
      <PopoverContent className="flex w-[max(var(--radix-popover-trigger-width),20rem)] max-w-[calc(100vw-1.5rem)] flex-col overflow-hidden p-0" onOpenAutoFocus={focusList}>
        <Command defaultValue={value} className="min-h-0 rounded-xl">
          <CommandInput value={search} onValueChange={setSearch} placeholder={pt('Search typefaces')} aria-label={pt('Search typefaces')} />
          <div className="flex flex-wrap gap-1.5 border-b p-2" role="group" aria-label={pt('Kind of typeface')}>
            <button type="button" className={chip} aria-pressed={!kind} onClick={() => setKind(null)}>{pt('All')}</button>
            {FONT_CATEGORIES.map((c) => <button key={c.key} type="button" className={chip} aria-pressed={kind === c.key} onClick={() => setKind(c.key)}>{c.label}</button>)}
          </div>
          <CommandList className="max-h-80 min-h-0 p-1">
            <CommandEmpty>{pt('No results.')}</CommandEmpty>
            {list.map((f) => (
              <CommandItem key={f.id} value={f.id} keywords={[f.label]} onSelect={() => pick(f.id)} className={cn('min-h-10 cursor-pointer rounded-md px-2.5 text-lg', value === f.id && 'bg-primary/10')}>
                <FontName id={f.id} label={f.label} className="flex-1" />
                {value === f.id && <><Check aria-hidden="true" className="size-4 text-primary" strokeWidth={3} /><span className="sr-only">{pt('Selected')}</span></>}
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
