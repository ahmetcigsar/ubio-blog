import { useRef } from 'react';
import { arrowKey, cn } from '@/lib/utils';

/** Birkaç seçenekten birini seçtiren düğme grubu. Radyo grubu gibi davranır: grup tek sekme durağıdır,
 *  seçenekler arasında ok tuşlarıyla (ve Home/End ile) gezilir. */
export function Segmented<T extends string>({ value, options, onChange, label: aria, className }: { value: T; options: { value: T; label: React.ReactNode }[]; onChange: (v: T) => void; label: string; className?: string }) {
  const group = useRef<HTMLDivElement>(null);
  const onKey = (e: React.KeyboardEvent) => {
    const i = options.findIndex((o) => o.value === value);
    const key = arrowKey(e.key);
    const step = key === 'ArrowRight' || key === 'ArrowDown' ? 1 : key === 'ArrowLeft' || key === 'ArrowUp' ? -1 : 0;
    let next = -1;
    if (step) next = (i + step + options.length) % options.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = options.length - 1;
    if (next < 0) return;
    e.preventDefault();
    onChange(options[next]!.value);
    group.current?.querySelectorAll<HTMLButtonElement>('[role=radio]')[next]?.focus();
  };
  return (
    <div ref={group} className={cn('yana-kay inline-flex max-w-full gap-0.5 rounded-lg bg-muted p-1', className)} role="radiogroup" aria-label={aria} onKeyDown={onKey}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          tabIndex={value === o.value ? 0 : -1}
          onClick={() => onChange(o.value)}
          className={cn('flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-[0.8125rem] font-medium transition-colors pointer-coarse:h-9', value === o.value ? 'bg-card text-foreground shadow-sm dark:bg-white/12' : 'text-muted-foreground hover:text-foreground')}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
