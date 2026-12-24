import { pt } from '@/lib/pt';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, X } from 'lucide-react';
import type { EditorHandle } from './cm/handle';

/** Büyük-küçük harf farkı gözetmeden (Türkçe kurallarıyla) bütün eşleşmelerin başlangıçları. */
export function findAll(text: string, needle: string): number[] {
  if (!needle) return [];
  const hay = text.toLocaleLowerCase('tr');
  const n = needle.toLocaleLowerCase('tr');
  // Türkçe küçük harfe çevirme uzunluğu değiştirmez (İ → i), konumlar özgün metinde de geçerlidir.
  if (hay.length !== text.length) return [];
  const out: number[] = [];
  for (let i = hay.indexOf(n); i >= 0; i = hay.indexOf(n, i + Math.max(1, n.length))) out.push(i);
  return out;
}

/** Bul ve değiştir (⌘F): eşleşme sayısı, önceki/sonraki, tekini ya da hepsini değiştirme. */
export function FindBar({ area, value, onClose }: { area: React.RefObject<EditorHandle | null>; value: string; onClose: () => void }) {
  const [find, setFind] = useState(() => {
    const el = area.current;
    const sel = el ? el.value.slice(el.selectionStart, el.selectionEnd) : '';
    return sel.includes('\n') ? '' : sel;
  });
  const [replace, setReplace] = useState('');
  const [current, setCurrent] = useState(-1);
  const input = useRef<HTMLInputElement>(null);
  const hits = useMemo(() => findAll(value, find), [value, find]);

  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);

  // Bütün eşleşmeler metinde işaretlenir, üstünde durulan daha belirgindir.
  useEffect(() => {
    area.current?.mark('arama', hits.map((h, i) => ({ from: h, to: h + find.length, className: i === current ? 'cm-bulunan cm-bulunan-simdi' : 'cm-bulunan' })));
  }, [area, hits, find, current]);
  useEffect(() => {
    const el = area.current;
    return () => el?.mark('arama', []);
  }, [area]);

  /** Eşleşmeyi seçer ve görünür yere kaydırır; odak arama kutusunda kalır ki yazmaya devam edilebilsin. */
  const show = (i: number, focusArea = false) => {
    const el = area.current;
    if (!el || !hits.length) return;
    const k = ((i % hits.length) + hits.length) % hits.length;
    setCurrent(k);
    el.setSelectionRange(hits[k]!, hits[k]! + find.length);
    el.reveal(hits[k]!);
    if (focusArea) el.focus();
  };
  const step = (dir: 1 | -1) => {
    const el = area.current;
    if (!el || !hits.length) return;
    // Sıradaki eşleşme imlecin konumuna göre bulunur (düzenleyicide imleç kıpırdamış olabilir).
    const at = el.selectionStart;
    let k: number;
    if (current >= 0 && hits[current] === at) k = current + dir;
    else if (dir === 1) k = hits.findIndex((h) => h >= at);
    else {
      k = -1;
      for (let i = hits.length - 1; i >= 0; i--) if (hits[i]! < at) { k = i; break; }
    }
    show(k === -1 ? (dir === 1 ? 0 : hits.length - 1) : k);
  };
  const replaceOne = () => {
    const el = area.current;
    if (!el || !hits.length) return;
    const k = current >= 0 && current < hits.length ? current : 0;
    el.replace(hits[k]!, hits[k]! + find.length, replace);
    input.current?.focus();
  };
  const replaceAll = () => {
    const el = area.current;
    if (!el || !hits.length) return;
    // Tek bir ekleme olarak yazılır: ⌘Z hepsini birden geri alır.
    let out = '';
    let last = 0;
    for (const h of hits) {
      out += el.value.slice(last, h) + replace;
      last = h + find.length;
    }
    out += el.value.slice(last);
    el.replace(0, el.value.length, out);
    input.current?.focus();
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      area.current?.focus();
    }
    if (e.key === 'Enter' && e.currentTarget === input.current) {
      e.preventDefault();
      step(e.shiftKey ? -1 : 1);
    }
  };
  const box = 'h-8 min-w-0 flex-1 rounded-md border border-field bg-control px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/60';
  const btn = 'grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-40';
  const text = 'h-8 shrink-0 rounded-md border px-2.5 text-sm hover:bg-accent disabled:opacity-40';

  return (
    <div className="mt-2 grid gap-1.5 rounded-lg border bg-card p-1.5" role="search" aria-label={pt('Find and replace')} onKeyDown={onKey}>
      <div className="flex items-center gap-1.5">
        <input ref={input} value={find} onChange={(e) => { setFind(e.target.value); setCurrent(-1); }} dir="auto" placeholder={pt('Find')} aria-label={pt('Find')} className={box} />
        <span className="tnum w-16 shrink-0 text-center text-xs text-muted-foreground" aria-live="polite">
          {find ? (hits.length ? `${current >= 0 ? current + 1 : '–'} / ${hits.length}` : pt('none')) : ''}
        </span>
        <button type="button" className={btn} onClick={() => step(-1)} disabled={!hits.length} aria-label={pt('Previous')} title={pt('Previous (⇧↵)')}><ChevronUp className="size-4" /></button>
        <button type="button" className={btn} onClick={() => step(1)} disabled={!hits.length} aria-label={pt('Next')} title={pt('Next (↵)')}><ChevronDown className="size-4" /></button>
        <button type="button" className={btn} onClick={() => { onClose(); area.current?.focus(); }} aria-label={pt('Close')} title={pt('Close (esc)')}><X className="size-4" /></button>
      </div>
      <div className="flex items-center gap-1.5">
        <input value={replace} onChange={(e) => setReplace(e.target.value)} dir="auto" placeholder={pt('Replace')} aria-label={pt('Replace with')} className={box} />
        <button type="button" className={text} onClick={replaceOne} disabled={!hits.length}>{pt('Replace')}</button>
        <button type="button" className={text} onClick={replaceAll} disabled={!hits.length}>{pt('All')}</button>
      </div>
      {hits.length > 0 && current >= 0 && (
        <button type="button" className="justify-self-start px-1 text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline" onClick={() => show(current, true)}>
          {pt('Go to the text')}
        </button>
      )}
    </div>
  );
}
