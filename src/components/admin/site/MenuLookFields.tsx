import { createElement, useEffect, useMemo, useState, type KeyboardEvent } from 'react';
import { Pipette, Search, Shapes } from 'lucide-react';
import { pt } from '@/lib/pt';
import { cn } from '@/lib/utils';
import { isHex, MENU_TONES, type MenuIcon, type MenuLook } from '@/lib/menu';
import { accentTones } from '@/lib/maintenance';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/admin/ui/dialog';

type LibraryIcon = [name: string, nodes: MenuIcon['nodes'], aliases: string];
/** Aranmadan önce en başta gösterilen ikonlar: bir menüde en çok işe yarayanlar. */
const COMMON = ('house user users mail phone message-circle pen-line file-text newspaper book-open library bookmark film clapperboard tv popcorn music headphones mic disc-3 gamepad-2 camera image palette briefcase graduation-cap code terminal laptop folder archive calendar clock map-pin globe link send rss heart star sparkles coffee utensils plane bike dumbbell leaf sun moon shopping-bag gift trophy list chart-column search info circle-question-mark').split(' ');
const PAGE = 120;
/** Sitenin hazır renklerinin paneldeki adları. */
const TONE_LABEL: Record<(typeof MENU_TONES)[number], string> = { get watch() { return pt('Pink'); }, get read() { return pt('Green'); }, get listen() { return pt('Purple'); }, get write() { return pt('Blue'); }, get signal() { return pt('Cyan'); } };

/** Rengin paneldeki karşılığı; özel renk sitedeki gibi düzene göre okunaklı tona çekilir. */
export function toneColor(tone: string) {
  if (!isHex(tone)) return `var(--${tone})`;
  const { light, dark } = accentTones({ accent: 'custom', customColor: tone });
  return `light-dark(${light}, ${dark})`;
}

export const IconMark = ({ icon, className, color }: { icon: MenuIcon; className?: string; color?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className} style={color ? { color } : undefined}>
    {icon.nodes.map(([tag, attrs], i) => createElement(tag, { key: i, ...attrs }))}
  </svg>
);

/** Menü ögesinin rengi ve ikonu. `own`: renk seçilmemişken geçerli bölüm rengi (sayfa ve bağlantılarda yoktur). */
export default function MenuLookFields({ value, own, onChange }: { value: MenuLook; own?: string; onChange: (v: MenuLook) => void }) {
  const [picking, setPicking] = useState(false);
  const tone = value.tone ?? own;
  const custom = isHex(value.tone);
  const swatch = (on: boolean) => cn('grid size-8 shrink-0 place-items-center rounded-full border-2 pointer-coarse:size-11', on ? 'border-foreground' : 'border-transparent hover:border-border');
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="field content-start">
        <span className="label">{pt('Icon')}</span>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn ghost small" onClick={() => setPicking(true)}>
            {value.icon ? <IconMark icon={value.icon} className="size-4" color={tone && toneColor(tone)} /> : <Shapes className="size-4" />}
            {value.icon ? pt('Change the icon') : pt('Choose an icon')}
          </button>
          {value.icon && <button type="button" className="btn ghost small" onClick={() => onChange({ ...value, icon: undefined })}>{pt('Remove the icon')}</button>}
        </div>
      </div>
      <div className="field content-start">
        <span className="label">{pt('Colour')}</span>
        <div className="flex flex-wrap items-center gap-1">
          {MENU_TONES.map((t) => (
            <button key={t} type="button" aria-pressed={tone === t} aria-label={TONE_LABEL[t]} title={TONE_LABEL[t]} onClick={() => onChange({ ...value, tone: t })} className={swatch(tone === t)}>
              <span className="size-5 rounded-full" style={{ background: `var(--${t})` }} />
            </button>
          ))}
          <label title={pt('Custom colour')} className={cn(swatch(custom), 'relative cursor-pointer focus-within:ring-[3px] focus-within:ring-ring/60')}>
            <span className="grid size-5 place-items-center rounded-full border" style={custom ? { background: toneColor(value.tone!), borderColor: 'transparent' } : undefined}>{!custom && <Pipette className="size-3 text-muted-foreground" aria-hidden="true" />}</span>
            <input type="color" aria-label={pt('Custom colour')} value={custom ? value.tone : '#3654f5'} onChange={(e) => onChange({ ...value, tone: e.target.value.toLowerCase() })} className="absolute inset-0 size-full cursor-pointer opacity-0" />
          </label>
          {value.tone && <button type="button" className="btn ghost small ms-1" onClick={() => onChange({ ...value, tone: undefined })}>{own ? pt('Use its own colour') : pt('Remove the colour')}</button>}
        </div>
      </div>
      <IconPicker open={picking} current={value.icon?.name} onClose={() => setPicking(false)} onPick={(icon) => { onChange({ ...value, icon }); setPicking(false); }} />
    </div>
  );
}

/** Lucide kitaplığında arama. Kitaplık yalnızca pencere ilk açıldığında indirilir. */
function IconPicker({ open, current, onPick, onClose }: { open: boolean; current?: string; onPick: (icon: MenuIcon) => void; onClose: () => void }) {
  const [library, setLibrary] = useState<LibraryIcon[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [q, setQ] = useState('');
  const [limit, setLimit] = useState(PAGE);

  useEffect(() => {
    if (!open) return;
    setQ('');
    setLimit(PAGE);
    // Sunucu derlemesine girmez: kitaplık yalnızca tarayıcıda gerekir.
    if (!import.meta.env.SSR && !library) {
      setFailed(false);
      import('virtual:lucide').then((m) => {
        const rank = new Map(COMMON.map((name, i) => [name, i]));
        setLibrary([...m.default].sort((a, b) => (rank.get(a[0]) ?? 999) - (rank.get(b[0]) ?? 999)));
      }).catch(() => setFailed(true));
    }
  }, [open]);

  const found = useMemo(() => {
    const terms = q.toLowerCase().split(/[\s-]+/).filter(Boolean);
    if (!library || !terms.length) return library ?? [];
    // Adı aranan sözcükle başlayanlar önce gelir.
    return library.filter(([name, , aliases]) => terms.every((t) => `${name} ${aliases}`.includes(t))).sort((a, b) => Number(b[0].startsWith(terms[0]!)) - Number(a[0].startsWith(terms[0]!)));
  }, [library, q]);

  // Enter ilk sonucu seçer; olay satırın "Enter kapatır" kuralına ulaşmaz.
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    if (q.trim() && found[0]) onPick({ name: found[0][0], nodes: found[0][1] });
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="flex max-h-[min(40rem,85dvh)] flex-col gap-3 sm:max-w-xl">
        <DialogTitle>{pt('Choose an icon')}</DialogTitle>
        <DialogDescription>{pt('From the open-source Lucide library. Icon names are in English: music, film, coffee.')}</DialogDescription>
        <div className="field relative">
          <Search className="pointer-events-none absolute start-3 top-1/2 z-10 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <input type="search" value={q} onChange={(e) => { setQ(e.target.value); setLimit(PAGE); }} onKeyDown={onKeyDown} aria-label={pt('Search for an icon')} placeholder={pt('Search for an icon')} autoComplete="off" autoCapitalize="off" spellCheck={false} style={{ paddingInlineStart: '2.25rem' }} />
        </div>
        <div className="min-h-56 flex-1 overflow-y-auto overscroll-contain" aria-busy={!library && !failed}>
          {failed && <p role="alert" className="py-8 text-center text-sm text-muted-foreground">{pt('The icons could not be loaded. Close this window and try again.')}</p>}
          {library && !found.length && <p className="py-8 text-center text-sm text-muted-foreground">{pt('No results.')}</p>}
          <div className="grid grid-cols-[repeat(auto-fill,minmax(2.75rem,1fr))] gap-1 p-0.5">
            {found.slice(0, limit).map(([name, nodes]) => (
              <button key={name} type="button" title={name} aria-label={name} aria-pressed={name === current} onClick={() => onPick({ name, nodes })} className={cn('grid aspect-square place-items-center rounded-lg hover:bg-accent', name === current && 'bg-accent ring-2 ring-foreground')}>
                <IconMark icon={{ name, nodes }} className="size-5" />
              </button>
            ))}
          </div>
          {found.length > limit && <button type="button" className="btn ghost small mx-auto mt-3 flex" onClick={() => setLimit((n) => n + PAGE * 2)}>{pt('Show more')}</button>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
