import { useEffect, useRef, type MouseEvent, type PointerEvent } from 'react';

const HOLD_MS = 450;

/**
 * Dokunmatikte basılı tutma: kaba verilir, `find` parmağın altındaki öğeyi bulur. Parmak kayarsa (sayfa kaydırma) iptal
 * olur; basılı tutmanın sonundaki dokunuş tıklama sayılmaz. Liste satırlarında bunu SwipeRow yapar.
 */
export function useHold<T>(find: (target: Element) => T | undefined, run: (item: T) => void) {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const from = useRef({ x: 0, y: 0 });
  const held = useRef(false);
  const touch = useRef(false);
  useEffect(() => () => clearTimeout(timer.current), []);
  const stop = () => clearTimeout(timer.current);
  return {
    onPointerDown: (e: PointerEvent) => {
      stop();
      held.current = false;
      touch.current = e.pointerType === 'touch';
      const item = touch.current ? find(e.target as Element) : undefined;
      if (item === undefined) return;
      from.current = { x: e.clientX, y: e.clientY };
      timer.current = setTimeout(() => {
        held.current = true;
        navigator.vibrate?.(12);
        run(item);
      }, HOLD_MS);
    },
    onPointerMove: (e: PointerEvent) => void (Math.hypot(e.clientX - from.current.x, e.clientY - from.current.y) > 8 && stop()),
    onPointerUp: stop,
    onPointerCancel: stop,
    onContextMenu: (e: MouseEvent) => void (touch.current && e.preventDefault()),
    onClickCapture: (e: MouseEvent) => {
      if (!held.current) return;
      held.current = false;
      e.preventDefault();
      e.stopPropagation();
    },
  };
}
