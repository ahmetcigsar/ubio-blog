// Dikey listelerde tutamaçtan sürükleyerek sıralama (fare ve dokunmatik). Satırın ortası geçilince yer değişir;
// ekran kenarına doğru ilerleyince sayfa kayar. Klavyede tutamaç odaktayken ok tuşları satırı bir taşır.
// Bırakınca sıra değiştiyse `onDone` yeni kimlik sırasıyla çağrılır.
import { useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';

export function useDragSort<T>(items: T[], idOf: (item: T) => number, setItems: (fn: (items: T[]) => T[]) => void, onDone: (ids: number[]) => void) {
  const [dragId, setDragId] = useState<number | null>(null);
  const rows = useRef(new Map<number, HTMLElement>());
  const startY = useRef(0);
  const before = useRef<number[]>([]);

  const reorder = (list: T[], from: number, to: number) => {
    const next = [...list];
    const [it] = next.splice(from, 1);
    next.splice(to, 0, it!);
    return next;
  };

  const handle = (id: number, index: number) => ({
    onPointerDown: (e: ReactPointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      e.preventDefault();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Yakalanamazsa sürükleme imleç tutamaçtayken yine çalışır.
      }
      startY.current = e.clientY;
      before.current = items.map(idOf);
      setDragId(id);
    },
    onPointerMove: (e: ReactPointerEvent<HTMLElement>) => {
      if (dragId === null) return;
      const y = e.clientY;
      if (y < 90 && y < startY.current - 24) window.scrollBy(0, -12);
      else if (y > window.innerHeight - 140 && y > startY.current + 24) window.scrollBy(0, 12);
      setItems((list) => {
        const from = list.findIndex((x) => idOf(x) === dragId);
        let to = from;
        list.forEach((x, i) => {
          const r = rows.current.get(idOf(x))?.getBoundingClientRect();
          if (!r) return;
          if (i < from && y < r.top + r.height / 2) to = Math.min(to, i);
          if (i > from && y > r.top + r.height / 2) to = Math.max(to, i);
        });
        return to === from ? list : reorder(list, from, to);
      });
    },
    onPointerUp: () => {
      if (dragId === null) return;
      setDragId(null);
      const ids = items.map(idOf);
      if (ids.join() !== before.current.join()) onDone(ids);
    },
    onPointerCancel: () => setDragId(null),
    onKeyDown: (e: ReactKeyboardEvent<HTMLElement>) => {
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      const to = e.key === 'ArrowUp' ? index - 1 : index + 1;
      if (to < 0 || to >= items.length) return;
      e.preventDefault();
      const next = reorder(items, index, to);
      setItems(() => next);
      onDone(next.map(idOf));
      const target = e.currentTarget;
      requestAnimationFrame(() => target.focus());
    },
  });

  const rowRef = (id: number) => (el: HTMLElement | null) => {
    if (el) rows.current.set(id, el);
    else rows.current.delete(id);
  };

  return { dragId, handle, rowRef };
}

/** Tutamaç düğmesinin ortak görünümü: dokunmatikte 40 piksel, sayfa kaydırmasını engeller. */
export const HANDLE_CLASS = 'grid h-11 w-8 shrink-0 touch-none place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/60 focus-visible:outline-none';
