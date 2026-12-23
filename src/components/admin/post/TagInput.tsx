import { pt } from '@/lib/pt';
import { useRef, useState } from 'react';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { plainCommas } from '@/lib/words';

const MAX = 8;

/** Çip biçiminde etiket girişi (WordPress ve Ghost gibi): Enter ya da virgül ekler, ⌫ sonuncuyu siler,
 *  yazarken sitedeki etiketler önerilir. Değer, sunucunun beklediği virgüllü metindir. */
export function TagInput({ value, onChange, pool, locale }: { value: string; onChange: (v: string) => void; pool: string[]; locale: string }) {
  const tags = value.split(',').map((t) => t.trim().toLocaleLowerCase(locale)).filter(Boolean);
  const [text, setText] = useState('');
  const [active, setActive] = useState(0);
  const [picked, setPicked] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const typing = text.trim().toLocaleLowerCase(locale);
  const used = new Set(tags);
  const suggestions = tags.length >= MAX ? [] : pool.filter((t) => !used.has(t) && (!typing || t.includes(typing))).sort((a, b) => Number(b.startsWith(typing)) - Number(a.startsWith(typing))).slice(0, 8);
  const set = (next: string[]) => onChange([...new Set(next)].slice(0, MAX).join(', '));
  const add = (t: string) => {
    const g = t.trim().toLocaleLowerCase(locale).replace(/[,،，、]/g, '').slice(0, 40);
    if (g && !used.has(g) && tags.length < MAX) set([...tags, g]);
    setText('');
    setActive(0);
    setPicked(false);
  };

  return (
    <div className="grid gap-1.5">
      <div
        className="flex min-h-9 flex-wrap items-center gap-1 rounded-md border border-field bg-card px-1.5 py-1 shadow-xs focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/60"
        onClick={() => input.current?.focus()}
      >
        {tags.map((t) => (
          <span key={t} className="flex items-center gap-0.5 rounded-full bg-muted py-0.5 pe-1 ps-2 text-xs pointer-coarse:py-0 pointer-coarse:ps-3 pointer-coarse:pe-0 pointer-coarse:text-sm">
            {t}
            <button type="button" onClick={() => set(tags.filter((x) => x !== t))} className="grid size-4 place-items-center rounded-full text-muted-foreground pointer-coarse:size-10 hover:bg-background hover:text-foreground" aria-label={pt('Remove the tag {t}', { t })}>
              <X className="size-3 pointer-coarse:size-4" />
            </button>
          </span>
        ))}
        <input
          ref={input}
          value={text}
          disabled={tags.length >= MAX}
          onChange={(e) => {
            const v = plainCommas(e.target.value);
            // Virgülle yapıştırılan liste tek seferde eklenir.
            if (v.includes(',')) {
              const parts = v.split(',');
              const last = parts.pop()!;
              set([...tags, ...parts.map((p) => p.trim().toLocaleLowerCase(locale)).filter(Boolean)]);
              setText(last);
            } else setText(v);
            setActive(0);
            setPicked(false);
          }}
          onKeyDown={(e) => {
            // Japonca, Çince ve Korece klavyede Enter önce yazılan sözcüğü onaylar.
            if (e.nativeEvent.isComposing) return;
            if (e.key === 'Enter') {
              e.preventDefault();
              // Oklarla bir öneri seçildiyse o, yoksa yazılan metin eklenir.
              add(picked && suggestions[active] ? suggestions[active]! : text);
            } else if (e.key === 'Backspace' && !text && tags.length) set(tags.slice(0, -1));
            else if (e.key === 'ArrowDown' && suggestions.length) (e.preventDefault(), setPicked(true), setActive(picked ? (active + 1) % suggestions.length : 0));
            else if (e.key === 'ArrowUp' && suggestions.length) (e.preventDefault(), setPicked(true), setActive((active - 1 + suggestions.length) % suggestions.length));
            else if (e.key === 'Tab' && typing && suggestions[active]) (e.preventDefault(), add(suggestions[active]!));
          }}
          onBlur={() => text.trim() && add(text)}
          placeholder={tags.length ? '' : pt('Type a tag, Enter')}
          aria-label={pt('Add a tag')}
          className="h-6 pointer-coarse:h-10 min-w-24 flex-1 bg-transparent px-1 text-sm outline-none disabled:hidden"
        />
      </div>
      {suggestions.length > 0 && (
        <span className="flex flex-wrap items-center gap-1" aria-label={pt('Suggested tags')}>
          <span className="text-xs text-muted-foreground">{typing ? pt('Matching:') : pt('Suggestions:')}</span>
          {suggestions.map((t, i) => (
            <button key={t} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => add(t)} className={cn('rounded-full border border-dashed px-2 py-0.5 text-xs pointer-coarse:h-10 pointer-coarse:px-3.5 text-muted-foreground hover:border-solid hover:text-foreground', picked && i === active && 'border-solid text-foreground')}>
              + {t}
            </button>
          ))}
        </span>
      )}
      {tags.length >= MAX && <span className="text-xs text-muted-foreground">{pt('At most {MAX} tags.', { MAX })}</span>}
    </div>
  );
}
