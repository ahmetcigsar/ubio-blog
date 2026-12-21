import { panelTag, pt } from '@/lib/pt';
import { useRef, useState } from 'react';
import { Star } from 'lucide-react';
import { arrowKey, cn } from '@/lib/utils';
import { ratingMax, ratingText, type ReviewScale } from '@/lib/reviews';

/**
 * Puan: beş yıldız, yarım adımlı; değer 1–10 (sitede de böyle saklanır). onChange yoksa yalnızca gösterir.
 * Yıldızın sol yarısı yarım, sağ yarısı tam puan verir; aynı puana yeniden tıklamak puanı kaldırır.
 * Klavyede tek sekme durağıdır: ok tuşları yarım yıldız artırıp azaltır, Home/End en düşük ve en yüksek puanı verir,
 * Delete puanı kaldırır. `scale` yalnızca okunan metni belirler ("4,5 / 5" ya da "9 / 10"): yarım yıldız 10 üzerinden bir puandır.
 */
export function Rating({ value, onChange, size = 'sm', scale = 'stars', label, className }: {
  value: number | null; onChange?: (v: number | null) => void; size?: 'sm' | 'lg'; scale?: ReviewScale; label?: string; className?: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const shown = hover ?? value ?? 0;
  // Dokunmatik ekranda küçük yıldızlar büyür ki parmakla isabet ettirilebilsin.
  const px = size === 'lg' ? 'size-7' : 'size-4 pointer-coarse:size-6';
  const group = useRef<HTMLSpanElement>(null);
  // Sekme durağı seçili puandır; puan yoksa ilk yarım yıldız.
  const stop = value ?? 1;
  const text = (v: number) => `${ratingText(v, scale, panelTag())} / ${ratingMax(scale)}`;
  const onKey = (e: React.KeyboardEvent) => {
    if (!onChange) return;
    const cur = value ?? 0;
    let next: number | null | undefined;
    const key = arrowKey(e.key);
    if (key === 'ArrowRight' || e.key === 'ArrowUp') next = Math.min(10, cur + 1);
    else if (key === 'ArrowLeft' || e.key === 'ArrowDown') next = cur <= 1 ? null : cur - 1;
    else if (e.key === 'Home') next = 1;
    else if (e.key === 'End') next = 10;
    else if (e.key === 'Delete' || e.key === 'Backspace') next = null;
    if (next === undefined) return;
    e.preventDefault();
    e.stopPropagation();
    onChange(next);
    setHover(null);
    requestAnimationFrame(() => group.current?.querySelector<HTMLButtonElement>(`[data-v="${next ?? 1}"]`)?.focus());
  };

  return (
    <span
      className={cn('inline-flex items-center text-[color:var(--sun)]', size === 'lg' ? 'gap-1' : 'gap-px', className)}
      role={onChange ? 'radiogroup' : 'img'}
      aria-label={`${label ? `${label}: ` : ''}${value ? text(value) : pt('No rating')}`}
      onMouseLeave={() => setHover(null)}
      onKeyDown={onKey}
      ref={group}
    >
      {[1, 2, 3, 4, 5].map((i) => {
        const fill = shown >= i * 2 ? 100 : shown === i * 2 - 1 ? 50 : 0;
        return (
          <span key={i} className={cn('relative', px)}>
            <Star className={cn('absolute inset-0 text-muted-foreground/35', px)} strokeWidth={1.75} />
            <span className="absolute inset-y-0 start-0 overflow-hidden" style={{ width: `${fill}%` }}>
              <Star className={px} fill="currentColor" strokeWidth={1.75} />
            </span>
            {onChange &&
              [i * 2 - 1, i * 2].map((v, half) => (
                <button
                  key={v}
                  type="button"
                  role="radio"
                  aria-checked={value === v}
                  data-v={v}
                  tabIndex={v === stop ? 0 : -1}
                  aria-label={text(v)}
                  // Önizleme yalnızca fare ve klavye içindir: dokunuşta "üzerinde" durumu kalkmadığından
                  // puan silinse bile yıldızlar dolu görünürdü.
                  onPointerEnter={(e) => e.pointerType === 'mouse' && setHover(v)}
                  onFocus={(e) => e.currentTarget.matches(':focus-visible') && setHover(v)}
                  onBlur={() => setHover(null)}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onChange(value === v ? null : v);
                  }}
                  className={cn('absolute inset-y-0 w-1/2 cursor-pointer rounded-sm focus-visible:outline-2 focus-visible:outline-ring pointer-coarse:-inset-y-2', half ? 'end-0' : 'start-0')}
                />
              ))}
          </span>
        );
      })}
    </span>
  );
}
