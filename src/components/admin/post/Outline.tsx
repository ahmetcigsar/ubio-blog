import { panelTag, pt } from '@/lib/pt';
import { useMemo, useRef, useState } from 'react';
import { GripVertical } from 'lucide-react';
import { cn } from '@/lib/utils';
import { type Section, sections } from './blocks';
import { stats } from './editing';
import { readingMinutes } from './markdown';

/** Bölümün bir üst ya da alt komşusunun önündeki sıra: alt başlıklarıyla birlikte, kendi düzeyindeki bir bölümü atlayarak. */
function neighbour(heads: Section[], i: number, dir: -1 | 1): number | null {
  const own = heads[i]!;
  if (dir < 0) {
    for (let k = i - 1; k >= 0; k--) if (heads[k]!.level <= own.level) return k;
    return i > 0 ? 0 : null;
  }
  const next = heads.findIndex((h) => h.start >= own.end);
  if (next < 0) return null;
  const after = heads.findIndex((h) => h.start >= heads[next]!.end);
  return after < 0 ? heads.length : after;
}

/** Belge anahattı ve yazı bilgileri: başlığa tıklayınca metinde oraya gidilir, tutamacından sürükleyince bölüm taşınır. */
export function Outline({ body, onJump, onMove, goal, onGoal }: {
  body: string;
  onJump: (offset: number) => void;
  /** `index` numaralı bölümü `to` numaralı başlığın önüne taşır; bölümün yeni yerini döndürür. */
  onMove?: (index: number, to: number) => number | null;
  /** Kelime hedefi; `onGoal` verilmezse gösterilmez. */
  goal?: number | null;
  onGoal?: (n: number | null) => void;
}) {
  const heads = useMemo(() => sections(body), [body]);
  const st = useMemo(() => stats(body), [body]);
  const list = useRef<HTMLOListElement>(null);
  const [drag, setDrag] = useState<{ index: number; to: number } | null>(null);
  const cells: [string, number | string][] = [
    [pt('words ##outline'), st.words],
    [pt('min read'), st.words ? readingMinutes(st.words) : 0],
    [pt('paragraphs'), st.paragraphs],
    [pt('characters'), st.characters],
    [pt('images ##outline'), st.images],
    [pt('links ##outline'), st.links],
  ];
  // Ara başlıklar sırayla gelmeli: H3, kendinden önce H2 olmadan kullanılırsa uyarılır.
  const orphan = heads.findIndex((h, i) => h.level === 3 && !heads.slice(0, i).some((x) => x.level === 2));
  const move = (index: number, to: number) => {
    const at = onMove?.(index, to) ?? null;
    // Taşınan bölümün tutamacı odakta kalır: ok tuşlarıyla taşımaya devam edilebilir.
    if (at !== null) setTimeout(() => list.current?.querySelector<HTMLElement>(`[data-yer="${at}"]`)?.focus(), 60);
  };
  const target = (y: number) => {
    const rows = [...(list.current?.children ?? [])];
    const k = rows.findIndex((r) => {
      const b = r.getBoundingClientRect();
      return y < b.top + b.height / 2;
    });
    return k < 0 ? rows.length : k;
  };
  /** Bölümün kendi içine (alt başlıklarının arasına) bırakılamaz. */
  const allowed = (index: number, to: number) => {
    const s = heads[index]!;
    const at = to >= heads.length ? body.length : heads[to]!.start;
    return at < s.start || at > s.end;
  };
  const pct = goal ? Math.min(100, Math.round((st.words / goal) * 100)) : 0;
  return (
    <div className="grid gap-3">
      <dl className="grid grid-cols-3 gap-2">
        {cells.map(([k, v]) => (
          <div key={k} className="rounded-lg bg-muted/50 px-2.5 py-1.5">
            <dd className="tnum text-sm font-semibold">{typeof v === 'number' ? v.toLocaleString(panelTag()) : v}</dd>
            <dt className="text-2xs text-muted-foreground">{k}</dt>
          </div>
        ))}
      </dl>
      {onGoal && (
        <div className="grid gap-1.5">
          <label className="flex items-center justify-between gap-3 text-ui font-medium text-muted-foreground">
            {pt('Word goal')}
            <input
              type="number" inputMode="numeric" min={50} max={50000} step={50} defaultValue={goal ?? ''} key={goal ?? 'yok'} placeholder={pt('None ##goal')}
              onBlur={(e) => { const n = Math.round(Number(e.target.value)); onGoal(n > 0 ? Math.min(Math.max(n, 50), 50_000) : null); }}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
              className="tnum h-9 w-28 rounded-md border border-field bg-control px-3 text-end text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/60"
            />
          </label>
          {goal ? (
            <>
              <div className="h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label={pt('Word goal')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
                <div className={cn('h-full rounded-full', pct >= 100 ? 'bg-success' : 'bg-primary')} style={{ width: `${pct}%` }} />
              </div>
              <span className="tnum text-xs text-muted-foreground">{pct >= 100 ? pt('Goal reached') : pt('{n} {n|word|words} to go', { n: goal - st.words })}</span>
            </>
          ) : null}
        </div>
      )}
      {!body.trim() ? null : heads.length === 0 ? (
        <p className="text-xs text-muted-foreground">{pt('No headings. In long posts, sections with ## make reading easier; with three or more headings the site shows a table of contents.')}</p>
      ) : (
        <ol ref={list} className="grid gap-0.5 text-sm" aria-label={pt('Outline')}>
          {heads.map((h, i) => {
            const here = drag && allowed(drag.index, drag.to);
            return (
              <li key={h.start} className={cn('relative flex items-center rounded-md', drag?.index === i && 'bg-selected')}>
                {here && (drag.to === i || (drag.to === heads.length && i === heads.length - 1)) && <span className={cn('pointer-events-none absolute inset-x-0 h-0.5 rounded-full bg-primary', drag.to === i ? '-top-0.5' : '-bottom-0.5')} />}
                {onMove && heads.length > 1 && (
                  <button
                    type="button" data-yer={h.start}
                    title={pt('Drag, or press the up and down arrows, to move the section')} aria-label={pt('Move the section “{text}”', { text: h.text })}
                    onPointerDown={(e) => {
                      if (e.button !== 0) return;
                      e.preventDefault();
                      e.currentTarget.focus();
                      e.currentTarget.setPointerCapture(e.pointerId);
                      setDrag({ index: i, to: i });
                    }}
                    onPointerMove={(e) => drag && setDrag({ index: i, to: target(e.clientY) })}
                    onPointerUp={() => {
                      if (drag && allowed(drag.index, drag.to)) move(drag.index, drag.to);
                      setDrag(null);
                    }}
                    onPointerCancel={() => setDrag(null)}
                    onKeyDown={(e) => {
                      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
                      e.preventDefault();
                      const to = neighbour(heads, i, e.key === 'ArrowUp' ? -1 : 1);
                      if (to !== null) move(i, to);
                    }}
                    className="grid size-8 shrink-0 cursor-grab touch-none place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/60 focus-visible:outline-none"
                  >
                    <GripVertical className="size-4" />
                  </button>
                )}
                <span className="min-w-0 flex-1">
                  <button type="button" onClick={() => onJump(h.start)} className={cn('w-full truncate rounded-md px-2 py-1 text-start hover:bg-accent pointer-coarse:min-h-10', h.level === 3 ? 'ps-5 text-muted-foreground' : 'font-medium')} title={h.text}>
                    {h.text}
                  </button>
                  {i === orphan && <span className="block px-2 text-xs text-caution">{pt('A subheading that is not under a heading.')}</span>}
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
