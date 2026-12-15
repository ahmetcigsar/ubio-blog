// Telefonda kaydırarak işlem: satır sağa kaydırılınca `right`, sola kaydırılınca `left` çalışır. Yalnızca dokunmatikte;
// yatay hareket netleşince satır parmağı izler, dikey harekette sayfa kayar. Kaydırmanın sonundaki dokunuş tıklama sayılmaz.
import { useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface SwipeAction { label: string; tone: string; run: () => void }

const THRESHOLD = 88;

export function SwipeRow({ right, left, children, className }: { right?: SwipeAction; left?: SwipeAction; children: ReactNode; className?: string }) {
  const [dx, setDx] = useState(0);
  const start = useRef<{ x: number; y: number; id: number; locked: boolean | null } | null>(null);
  const swiped = useRef(false);

  const down = (e: ReactPointerEvent) => {
    if (e.pointerType !== 'touch' || (!right && !left)) return;
    start.current = { x: e.clientX, y: e.clientY, id: e.pointerId, locked: null };
    swiped.current = false;
  };
  const move = (e: ReactPointerEvent) => {
    const s = start.current;
    if (!s || s.id !== e.pointerId) return;
    const x = e.clientX - s.x;
    const y = e.clientY - s.y;
    if (s.locked === null && Math.hypot(x, y) > 8) s.locked = Math.abs(x) > Math.abs(y);
    if (!s.locked) return;
    swiped.current = true;
    setDx(Math.max(left ? -160 : 0, Math.min(right ? 160 : 0, x)));
  };
  const up = () => {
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
        className="relative bg-card"
        style={{ transform: dx ? `translateX(${dx}px)` : undefined, transition: dx ? 'none' : 'transform 0.2s', touchAction: 'pan-y' }}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onClickCapture={(e) => {
          if (swiped.current) {
            e.preventDefault();
            e.stopPropagation();
            swiped.current = false;
          }
        }}
      >
        {children}
      </div>
    </div>
  );
}
