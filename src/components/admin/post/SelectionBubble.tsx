import { pt } from '@/lib/pt';
import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bold, Code, Heading2, Heading3, Link2, Quote, Strikethrough } from 'lucide-react';
import type { Format } from './markdown';

/** Yapışık üst çubukların bittiği yer (px). */
const BARS = 128;
export interface BubbleAt { top: number; bottom: number; left: number }

/** Metin seçilince üstünde beliren biçim balonu. Dokunmatikte açılmaz: orada telefonun kendi seçim menüsü çıkar ve biçim
 *  çubuğu zaten klavyenin üstündedir. */
export function SelectionBubble({ at, active, onFormat, onLink, children }: {
  at: BubbleAt;
  active: Set<Format>;
  onFormat: (f: Format) => void;
  onLink: () => void;
  /** Yapay zekâ menüsü. */
  children?: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  useLayoutEffect(() => {
    const w = ref.current!.offsetWidth;
    // Üstteki yapışık çubukların altında kalacaksa seçimin altında açılır.
    const above = at.top - 48 > BARS;
    // Seçim ekrandan taşacak kadar uzunsa çubukların hemen altında durur.
    const top = above ? at.top - 48 : at.bottom + 56 < window.innerHeight ? at.bottom + 8 : BARS;
    setPos({ top, left: Math.max(12, Math.min(at.left - w / 2, window.innerWidth - w - 12)) });
  }, [at]);
  // Seçim kaydırılıp görünmez olduysa balon da görünmez.
  const gone = at.bottom < BARS - 12 || at.top > window.innerHeight;
  const items: { format: Format; label: string; icon: typeof Bold }[] = [
    { format: 'bold', label: pt('Bold (⌘B)'), icon: Bold },
    { format: 'strike', label: pt('Strikethrough (⌘⇧X)'), icon: Strikethrough },
    { format: 'code', label: pt('Code (⌘E)'), icon: Code },
    { format: 'h2', label: pt('Heading (⌘⌥2)'), icon: Heading2 },
    { format: 'h3', label: pt('Subheading (⌘⌥3)'), icon: Heading3 },
    { format: 'quote', label: pt('Quote (⌘⇧9)'), icon: Quote },
  ];
  const btn = 'grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground aria-pressed:bg-accent aria-pressed:text-foreground';
  return createPortal(
    <div ref={ref} role="toolbar" aria-label={pt('Format the selection')} onMouseDown={(e) => e.preventDefault()} className="fixed z-40 flex items-center gap-0.5 rounded-lg border bg-popover p-1 text-popover-foreground shadow-pop" style={{ ...(pos ?? { top: 0, left: 0 }), visibility: pos && !gone ? undefined : 'hidden' }}>
      {items.map((t) => (
        <button key={t.format} type="button" title={t.label} aria-label={t.label} aria-pressed={active.has(t.format)} onClick={() => onFormat(t.format)} className={btn}>
          <t.icon className="size-4" />
        </button>
      ))}
      <button type="button" title={pt('Search and add a link (⌘K)')} aria-label={pt('Link')} aria-pressed={active.has('link')} onClick={onLink} className={btn}><Link2 className="size-4" /></button>
      {children}
    </div>,
    document.body,
  );
}
