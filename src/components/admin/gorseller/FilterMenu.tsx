import { pt } from '@/lib/pt';
import { useState } from 'react';
import { ListFilter, SlidersHorizontal, X } from 'lucide-react';
import { Button } from '@/components/admin/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/admin/ui/popover';
import { Segmented } from '@/components/admin/ui/segmented';
import { cn } from '@/lib/utils';
import { control, heading, KIND_NAME, monthName } from './shared';
import { NO_FILTERS, type Filters, type Page, type Place, type Shape, type Sort } from './types';
import type { Look } from './view';

export const SHAPE_NAME: Record<Shape, string> = {
  get landscape() { return pt('Landscape'); },
  get portrait() { return pt('Portrait ##orientation'); },
  get square() { return pt('Square ##orientation'); },
};
export const PLACE_NAME: Record<Place, string> = {
  get post() { return pt('Posts'); },
  get page() { return pt('Pages'); },
  get link() { return pt('Links'); },
  get download() { return pt('Downloads'); },
  get newsletter() { return pt('Newsletter'); },
  get site() { return pt('Site settings'); },
};
const SORTS: { value: Sort; label: string }[] = [
  { value: 'new', get label() { return pt('Newest first'); } },
  { value: 'old', get label() { return pt('Oldest first'); } },
  { value: 'large', get label() { return pt('Largest first'); } },
  { value: 'name', get label() { return pt('By name'); } },
];

function Choice({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }) {
  return (
    <label className="grid gap-1">
      <span className={heading}>{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} className={cn(control, 'w-full', value && 'border-primary')}>
        <option value="">{pt('All')}</option>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </label>
  );
}

/** Süzgeçler: tür, ay, yön, kullanıldığı yer ve etiket. Yalnızca kütüphanede karşılığı olanlar gösterilir. */
export function FilterMenu({ value, page, disabled, onChange, onTags }: { value: Filters; page: Page; disabled: boolean; onChange: (f: Filters) => void; onTags: () => void }) {
  const [open, setOpen] = useState(false);
  const n = Object.values(value).filter(Boolean).length;
  const set = (patch: Partial<Filters>) => onChange({ ...value, ...patch });
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" disabled={disabled} className={cn('font-normal', n > 0 && 'border-primary text-primary')} aria-label={n ? pt('Filters ({n} on)', { n }) : pt('Filters')}><ListFilter /><span className="hidden sm:inline">{pt('Filters')}</span>{n > 0 && <span className="tnum">{n}</span>}</Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="grid gap-3" aria-label={pt('Filters')}>
        {page.kinds.length > 1 && <Choice label={pt('Type')} value={value.kind} onChange={(v) => set({ kind: v as Filters['kind'] })} options={page.kinds.map((k) => ({ value: k.kind, label: `${KIND_NAME[k.kind]} (${k.n})` }))} />}
        <Choice label={pt('Uploaded in')} value={value.month} onChange={(month) => set({ month })} options={page.months.map((m) => ({ value: m.month, label: `${monthName(m.month)} (${m.n})` }))} />
        <Choice label={pt('Orientation')} value={value.shape} onChange={(v) => set({ shape: v as Filters['shape'] })} options={(Object.keys(SHAPE_NAME) as Shape[]).map((s) => ({ value: s, label: SHAPE_NAME[s] }))} />
        <Choice label={pt('Used in')} value={value.place} onChange={(v) => set({ place: v as Filters['place'] })} options={(Object.keys(PLACE_NAME) as Place[]).map((p) => ({ value: p, label: PLACE_NAME[p] }))} />
        {(page.tags.length > 0 || value.tag) && <Choice label={pt('Tag')} value={value.tag} onChange={(tag) => set({ tag })} options={page.tags.map((t) => ({ value: t.tag, label: `${t.tag} (${t.n})` }))} />}
        <div className="flex items-center justify-between gap-2 border-t pt-3">
          <Button variant="ghost" size="sm" disabled={!n} onClick={() => onChange(NO_FILTERS)}>{pt('Clear filters')}</Button>
          {page.tags.length > 0 && <Button variant="ghost" size="sm" onClick={() => (setOpen(false), onTags())}>{pt('Manage tags')}</Button>}
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** Açık süzgeçler araç çubuğunun altında durur; her biri tek tıkla kalkar. */
export function FilterChips({ value, onChange }: { value: Filters; onChange: (f: Filters) => void }) {
  const chips = ([
    ['kind', value.kind && KIND_NAME[value.kind]],
    ['month', value.month && monthName(value.month)],
    ['shape', value.shape && SHAPE_NAME[value.shape]],
    ['place', value.place && pt('Used in: {place}', { place: PLACE_NAME[value.place] })],
    ['tag', value.tag && `#${value.tag}`],
  ] as const).filter(([, label]) => label);
  if (!chips.length) return null;
  return (
    <ul className="mb-3 flex flex-wrap gap-1.5">
      {chips.map(([key, label]) => (
        <li key={key}>
          <button type="button" onClick={() => onChange({ ...value, [key]: '' })} aria-label={pt('Remove the filter: {name}', { name: label })} className="flex h-7 items-center gap-1 rounded-full border border-primary/40 bg-primary/10 ps-3 pe-2 text-xs font-medium outline-none hover:bg-primary/15 focus-visible:ring-[3px] focus-visible:ring-ring/40">
            {label}<X className="size-3.5 text-muted-foreground" />
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Görünüm: sıra, yerleşim, küçük resim boyu ve aylara ayırma. */
export function ViewMenu({ look, sort, disabled, onLook, onSort }: { look: Look; sort: Sort; disabled: boolean; onLook: (l: Look) => void; onSort: (s: Sort) => void }) {
  const byDate = sort === 'new' || sort === 'old';
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" disabled={disabled} className="font-normal" aria-label={pt('View')}><SlidersHorizontal /><span className="hidden sm:inline">{pt('View')}</span></Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="grid gap-3" aria-label={pt('View')}>
        <label className="grid gap-1">
          <span className={heading}>{pt('Sort')}</span>
          <select value={sort} onChange={(e) => onSort(e.target.value as Sort)} className={cn(control, 'w-full')}>
            {SORTS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
        </label>
        <div className="grid gap-1">
          <span className={heading}>{pt('Layout')}</span>
          <Segmented value={look.layout} onChange={(layout) => onLook({ ...look, layout })} label={pt('Layout')} options={[{ value: 'square', label: pt('Square') }, { value: 'ratio', label: pt('Uncropped') }, { value: 'list', label: pt('List ##layout') }]} className="justify-self-start" />
        </div>
        {look.layout !== 'list' && (
          <div className="grid gap-1">
            <span className={heading}>{pt('Thumbnail size')}</span>
            <Segmented value={look.size} onChange={(s) => onLook({ ...look, size: s })} label={pt('Thumbnail size')} options={[{ value: 's', label: pt('Small') }, { value: 'm', label: pt('Medium ##size') }, { value: 'l', label: pt('Large') }]} className="justify-self-start" />
          </div>
        )}
        <label className={cn('flex items-center gap-2 text-sm', !byDate && 'opacity-50')}>
          <input type="checkbox" checked={look.months} disabled={!byDate} onChange={(e) => onLook({ ...look, months: e.target.checked })} className="size-4 accent-[var(--primary)]" />
          {pt('Separate by month')}
        </label>
      </PopoverContent>
    </Popover>
  );
}
