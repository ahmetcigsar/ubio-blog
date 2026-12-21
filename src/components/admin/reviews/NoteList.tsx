import { pt } from '@/lib/pt';
import { useEffect, useRef, useState } from 'react';
import { GripVertical, Plus, X } from 'lucide-react';
import { REVIEW_LIMITS } from '@/lib/reviews';
import { cn } from '@/lib/utils';

/**
 * Artılar ya da eksiler: her madde ayrı bir satır. Enter yeni madde açar, boş maddede Backspace onu siler; maddeler
 * tutamaçtan sürüklenerek ya da Alt+↑/↓ ile sıralanır. Değer, sunucunun beklediği gibi satır satır yazılmış metindir
 * (bkz. lib/reviews → noteLines): sınırlar (madde sayısı ve uzunluğu) burada da görünür, kayıtta sessizce kesilmez.
 */
export function NoteList({ value, onChange, label, tone }: { value: string; onChange: (v: string) => void; label: string; tone: 'pro' | 'con' }) {
  // Maddeler burada tutulur: tek boş madde ile boş liste metin olarak aynıdır (''), yeni açılan boş madde kaybolmasın.
  // Değer dışarıdan değişirse (dil sekmesi, yedekten dönüş) liste ondan yeniden kurulur.
  const [items, setItems] = useState(() => (value === '' ? [] : value.split('\n')));
  if (items.join('\n') !== value) setItems(value === '' ? [] : value.split('\n'));
  const inputs = useRef<(HTMLInputElement | null)[]>([]);
  // Odaklanacak madde: satır çizildikten sonra (yeni satır henüz yokken odak verilemez).
  const focusAt = useRef<number | null>(null);
  useEffect(() => {
    if (focusAt.current === null) return;
    inputs.current[focusAt.current]?.focus();
    focusAt.current = null;
  });
  const [drag, setDrag] = useState<number | null>(null);
  const full = items.length >= REVIEW_LIMITS.notes;
  const set = (next: string[], focus?: number) => {
    setItems(next);
    if (focus !== undefined) focusAt.current = focus;
    onChange(next.join('\n'));
  };
  const move = (from: number, to: number) => {
    if (to < 0 || to >= items.length || from === to) return;
    const next = [...items];
    next.splice(to, 0, next.splice(from, 1)[0]!);
    set(next, to);
  };
  const onKey = (e: React.KeyboardEvent<HTMLInputElement>, i: number) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (!items[i]!.trim() || full) return;
      set([...items.slice(0, i + 1), '', ...items.slice(i + 1)], i + 1);
    } else if (e.key === 'Backspace' && items[i] === '') {
      e.preventDefault();
      set(items.filter((_, j) => j !== i), Math.max(0, i - 1));
    } else if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      move(i, i + (e.key === 'ArrowUp' ? -1 : 1));
    }
  };
  const mark = tone === 'pro' ? '+' : '−';

  return (
    <div className="grid content-start gap-1.5" role="group" aria-label={label}>
      <span className="flex justify-between">
        <span className="text-[0.8125rem] font-medium text-muted-foreground">{label}</span>
        <span className="tnum text-xs text-muted-foreground">{items.filter((x) => x.trim()).length} / {REVIEW_LIMITS.notes}</span>
      </span>
      {items.length > 0 && (
        <ul className="grid gap-1">
          {items.map((text, i) => (
            <li
              key={i}
              onDragOver={(e) => { if (drag !== null) e.preventDefault(); }}
              onDrop={(e) => { e.preventDefault(); if (drag !== null) move(drag, i); setDrag(null); }}
              className={cn('group flex items-center gap-1 rounded-md border bg-card pe-1 shadow-xs focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/25', drag === i && 'opacity-50')}
            >
              <span
                draggable
                onDragStart={(e) => { setDrag(i); e.dataTransfer.effectAllowed = 'move'; }}
                onDragEnd={() => setDrag(null)}
                className="flex h-9 w-6 shrink-0 cursor-grab items-center justify-center text-muted-foreground/60 hover:text-foreground"
                title={pt('Drag to reorder (or Alt+↑/↓)')}
                aria-hidden="true"
              >
                <GripVertical className="size-3.5" />
              </span>
              <span className={cn('w-3 shrink-0 text-center text-sm font-bold', tone === 'pro' ? 'text-[color:var(--read)]' : 'text-[color:var(--watch)]')} aria-hidden="true">{mark}</span>
              <input
                ref={(el) => { inputs.current[i] = el; }}
                value={text}
                maxLength={REVIEW_LIMITS.note}
                onChange={(e) => set(items.map((x, j) => (j === i ? e.target.value.replace(/\n/g, ' ') : x)))}
                onKeyDown={(e) => onKey(e, i)}
                onPaste={(e) => {
                  // Birden çok satır yapıştırılırsa her satır ayrı madde olur.
                  const lines = e.clipboardData.getData('text').split(/\r?\n/).map((x) => x.replace(/^\s*[-–•*+]\s+/, '').trim()).filter(Boolean);
                  if (lines.length < 2) return;
                  e.preventDefault();
                  const next = [...items.slice(0, i), ...(items[i]!.trim() ? [items[i]!] : []), ...lines, ...items.slice(i + 1)].slice(0, REVIEW_LIMITS.notes);
                  set(next, Math.min(next.length - 1, i + lines.length));
                }}
                aria-label={`${label} ${i + 1}`}
                className="h-9 min-w-0 flex-1 bg-transparent text-sm outline-none"
              />
              {text.length > REVIEW_LIMITS.note - 30 && <span className="tnum shrink-0 text-[0.6875rem] text-muted-foreground">{REVIEW_LIMITS.note - text.length}</span>}
              <button type="button" onClick={() => set(items.filter((_, j) => j !== i), Math.max(0, i - 1))} className="flex size-7 shrink-0 items-center justify-center rounded text-muted-foreground opacity-60 hover:bg-accent hover:text-foreground hover:opacity-100 focus-visible:opacity-100" aria-label={pt('Remove “{text}”', { text: text || String(i + 1) })}>
                <X className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <button
        type="button"
        disabled={full}
        onClick={() => set([...items.filter((x, j) => x.trim() || j !== items.length - 1), ''], items.filter((x, j) => x.trim() || j !== items.length - 1).length)}
        className="flex h-8 items-center gap-1.5 justify-self-start rounded-md px-2 text-sm text-muted-foreground hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-50"
      >
        <Plus className="size-3.5" />{full ? pt('At most {n} items', { n: REVIEW_LIMITS.notes }) : tone === 'pro' ? pt('Add a pro') : pt('Add a con')}
      </button>
    </div>
  );
}
