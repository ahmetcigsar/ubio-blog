// Listelerde klavye (Gelen kutusu, Yazılar, Kayıtlar): j/k satırda gezinir, x seçer (Shift ile aralık), ↵ ya da o açar,
// / aramaya gider, Esc seçimi temizler. Yazı alanındayken ve bir menü ya da pencere açıkken tuşlar onlarındır.
import { useEffect, useRef, useState } from 'react';

export interface ListKeys<T> {
  items: T[];
  enabled?: boolean;
  /** Satırın sayfadaki öğesi (imleç görünür kalsın diye kaydırılır). */
  rowSelector: (item: T) => string;
  onOpen: (item: T) => void;
  onToggle?: (item: T, range: boolean) => void;
  onClear?: () => void;
  onSearch?: () => void;
  /** Ek tuşlar (örn. n: yeni fikir); true dönerse tuş işlenmiş sayılır. */
  extra?: (key: string, e: KeyboardEvent) => boolean;
}

export function useListKeys<T>(o: ListKeys<T>) {
  const [cursor, setCursor] = useState(-1);
  // Tuş dinleyicisi bir kez kurulur; her çizimde en güncel seçenekleri okur.
  const opts = useRef(o);
  opts.current = o;
  const at = useRef(cursor);
  at.current = cursor;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const { items, enabled = true, onOpen, onToggle, onClear, onSearch, extra } = opts.current;
      if (!enabled || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) {
        if (e.key === 'Escape' && t.tagName !== 'SELECT') t.blur();
        return;
      }
      if (document.querySelector('[role="menu"],[role="dialog"],[role="alertdialog"]')) return;
      const k = e.key;
      const c = at.current;
      if (k === 'j' || k === 'k') {
        e.preventDefault();
        setCursor(items.length ? Math.min(items.length - 1, Math.max(0, c < 0 ? (k === 'j' ? 0 : items.length - 1) : c + (k === 'j' ? 1 : -1))) : -1);
      } else if (k === '/' && onSearch) {
        e.preventDefault();
        onSearch();
      } else if (k === 'Escape') {
        onClear?.();
        setCursor(-1);
      } else if (extra?.(k, e)) {
        // işlendi
      } else if (c >= 0 && items[c]) {
        if (k === 'x' && onToggle) {
          e.preventDefault();
          onToggle(items[c]!, e.shiftKey);
        } else if (k === 'Enter' || k === 'o') {
          e.preventDefault();
          onOpen(items[c]!);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    const item = o.items[cursor];
    if (cursor >= 0 && item) document.querySelector(o.rowSelector(item))?.scrollIntoView({ block: 'nearest' });
    if (cursor >= o.items.length) setCursor(o.items.length - 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cursor, o.items]);

  return { cursor, setCursor };
}
