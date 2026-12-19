import { pt } from '@/lib/pt';
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface SlashItem { id: string; label: string; hint?: string; icon: LucideIcon; keywords: string }

const fold = (s: string) => s.toLocaleLowerCase('tr').replace(/ı/g, 'i').normalize('NFD').replace(/[̀-ͯ]/g, '');
export const filterSlash = (items: SlashItem[], query: string) => {
  const q = fold(query.trim());
  return q ? items.filter((i) => fold(`${i.label} ${i.keywords}`).includes(q)) : items;
};

/** Boş satırda "/" yazınca açılan blok menüsü (Notion, Ghost, Gutenberg gibi). Klavye düzenleyicide kalır:
 *  oklar, Enter ve Esc textarea'dan yönetilir; menü yalnızca gösterir ve fareyle seçtirir. */
export function SlashMenu({ items, index, at, onPick, onHover }: {
  items: SlashItem[];
  index: number;
  at: { top: number; left: number };
  onPick: (item: SlashItem) => void;
  onHover: (i: number) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current?.querySelector<HTMLElement>(`[data-i="${index}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [index]);
  // Menü sayfanın altına taşacaksa imlecin üstünde açılır.
  const below = at.top - window.scrollY < window.innerHeight - 320;
  return createPortal(
    <div
      ref={list}
      role="listbox"
      aria-label={pt('Insert a block')}
      className="absolute z-50 max-h-72 w-64 overflow-y-auto rounded-xl border bg-popover p-1.5 text-popover-foreground shadow-pop"
      style={below ? { top: at.top + 28, left: at.left } : { top: at.top - 8, left: at.left, transform: 'translateY(-100%)' }}
      onMouseDown={(e) => e.preventDefault()}
    >
      {items.length === 0 && <p className="px-3 py-2 text-sm text-muted-foreground">{pt('No matching block')}</p>}
      {items.map((it, i) => (
        <button
          key={it.id}
          type="button"
          role="option"
          aria-selected={i === index}
          data-i={i}
          onMouseEnter={() => onHover(i)}
          onClick={() => onPick(it)}
          className={cn('flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-start text-sm', i === index && 'bg-accent')}
        >
          <span className="grid size-7 shrink-0 place-items-center rounded-md border bg-card text-muted-foreground"><it.icon className="size-3.5" /></span>
          <span className="min-w-0 flex-1 truncate">{it.label}</span>
          {it.hint && <span className="shrink-0 text-xs text-muted-foreground">{it.hint}</span>}
        </button>
      ))}
    </div>,
    document.body,
  );
}
