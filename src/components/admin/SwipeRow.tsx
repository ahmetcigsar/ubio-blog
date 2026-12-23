// Telefonda kaydırarak işlem: satır sağa kaydırılınca `right`, sola kaydırılınca `left` çalışır. Yalnızca dokunmatikte;
// yatay hareket netleşince satır parmağı izler, dikey harekette sayfa kayar. Kaydırmanın sonundaki dokunuş tıklama sayılmaz.
// Seçim: satıra basılı tutunca `onHold` çalışır; seçim sürerken (`onTap` verilince) dokunmak satırı açmaz, seçer.
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface SwipeAction { label: string; tone: string; run: () => void }

const THRESHOLD = 88;

/** Satırın içinde kendi işi olan öğe (menü düğmesi, seçim kutusu). */
const own = (t: EventTarget) => Boolean((t as HTMLElement).closest('[data-kendi], label, input'));
const HOLD_MS = 450;

export function SwipeRow({ right, left, onHold, onTap, children, className }: { right?: SwipeAction; left?: SwipeAction; onHold?: () => void; onTap?: () => void; children: ReactNode; className?: string }) {
  const [dx, setDx] = useState(0);
  const start = useRef<{ x: number; y: number; id: number; locked: boolean | null } | null>(null);
  const swiped = useRef(false);
  const touch = useRef(false);
  const hold = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(hold.current), []);

  // Satırdan açılan menüler sayfanın başka yerinde çizilir ama olayları React'te buraya da ulaşır: onlar satırın değildir.
  const inside = (e: { currentTarget: EventTarget; target: EventTarget }) => (e.currentTarget as HTMLElement).contains(e.target as Node);

  const down = (e: ReactPointerEvent) => {
    if (!inside(e)) return;
    touch.current = e.pointerType === 'touch';
    swiped.current = false;
    if (!touch.current) return;
    start.current = { x: e.clientX, y: e.clientY, id: e.pointerId, locked: null };
    clearTimeout(hold.current);
    // Satırdaki düğmeler (menü, seçim kutusu) kendi işini yapar.
    if (onHold && !own(e.target)) hold.current = setTimeout(() => {
      start.current = null;
      swiped.current = true;
      navigator.vibrate?.(12);
      onHold();
    }, HOLD_MS);
  };
  const move = (e: ReactPointerEvent) => {
    const s = start.current;
    if (!s || s.id !== e.pointerId) return;
    const x = e.clientX - s.x;
    const y = e.clientY - s.y;
    if (s.locked === null && Math.hypot(x, y) > 8) {
      clearTimeout(hold.current);
      s.locked = Math.abs(x) > Math.abs(y) && Boolean(right || left);
    }
    if (!s.locked) return;
    swiped.current = true;
    setDx(Math.max(left ? -160 : 0, Math.min(right ? 160 : 0, x)));
  };
  const up = () => {
    clearTimeout(hold.current);
    const s = start.current;
    start.current = null;
    if (s?.locked) {
      if (dx > THRESHOLD) right?.run();
      else if (dx < -THRESHOLD) left?.run();
    }
    setDx(0);
  };
  const action = dx > 0 ? right : dx < 0 ? left : undefined;

  return (
    <div className={cn('relative overflow-hidden', className)}>
      {action && (
        <div aria-hidden dir="ltr" className={cn('absolute inset-0 flex items-center px-5 text-sm font-semibold', dx > 0 ? 'justify-start' : 'justify-end')}
          style={{ background: `color-mix(in srgb, ${action.tone} ${Math.abs(dx) > THRESHOLD ? 24 : 12}%, var(--card))`, color: action.tone }}>
          {action.label}
        </div>
      )}
      <div
        className={cn('relative bg-card', onHold && 'pointer-coarse:select-none pointer-coarse:[-webkit-touch-callout:none]')}
        style={{ transform: dx ? `translateX(${dx}px)` : undefined, transition: dx ? 'none' : 'transform 0.2s', touchAction: 'pan-y' }}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onContextMenu={(e) => { if (onHold && touch.current) e.preventDefault(); }}
        onClickCapture={(e) => {
          if (!inside(e)) return;
          const tap = onTap && touch.current && !own(e.target);
          if (!swiped.current && !tap) return;
          e.preventDefault();
          e.stopPropagation();
          if (!swiped.current) onTap?.();
          swiped.current = false;
        }}
      >
        {children}
      </div>
    </div>
  );
}
