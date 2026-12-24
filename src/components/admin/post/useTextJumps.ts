import { type RefObject, useRef } from 'react';
import { LONG_SENTENCE } from '@/lib/seo-analysis';
import { moveSection, restorePart } from './blocks';
import type { Edit } from './editing';
import type { PaneArea } from './MarkdownPane';
import { placesOf } from './seo-places';

/** Ayarlar panelinden metne: SEO bulgusunun yerine gitmek ve anahattan bölüm taşımak (yazı ve sayfa düzenleyicisi). */
export function useTextJumps({ locale, body, keyword, ownTitle, areas, jump, setBody }: {
  locale: string;
  body: string;
  keyword: string;
  /** Arama başlığı ayrıca yazılmamış: başlıkla ilgili bulgular yazının başlığını anlatır. */
  ownTitle: boolean;
  areas: RefObject<Record<string, PaneArea | null>>;
  /** Yazı alanını açıp verilen aralığı seçer. */
  jump: (from: number, to?: number) => void;
  /** Yazı alanı açık değilken metni değiştirir. */
  setBody: (body: string) => void;
}) {
  const turn = useRef<Record<string, number>>({});
  const onShowCheck = (check: string) => {
    const places = placesOf(check, body, keyword, locale, LONG_SENTENCE);
    if (!places.length || (places === 'title' && !ownTitle)) return null;
    return () => {
      if (places === 'title') return document.querySelector<HTMLElement>(`[lang="${locale}"] [data-yazi-baslik]`)?.focus();
      const i = (turn.current[check] ?? 0) % places.length;
      turn.current[check] = i + 1;
      jump(...(places as [number, number][])[i]!);
    };
  };
  /** Yazı alanı açıksa onunla (geri alma geçmişine girer), değilse taslakta değiştirir. */
  const apply = (edit: Edit) => {
    const el = areas.current?.[locale];
    if (el) {
      el.replace(edit.start, edit.end, edit.text, { select: [edit.cursor - edit.start, edit.cursor - edit.start], still: true });
      el.reveal(edit.cursor);
    } else setBody(body.slice(0, edit.start) + edit.text + body.slice(edit.end));
    return edit.cursor;
  };
  const onMove = (index: number, to: number) => {
    const edit = moveSection(areas.current?.[locale]?.value ?? body, index, to);
    return edit ? apply(edit) : null;
  };
  /** Eski sürümün tek bölümünü metne koyar; geri alınabilir. */
  const onRestorePart = (old: string, index: number) => {
    const edit = restorePart(areas.current?.[locale]?.value ?? body, old, index);
    return edit ? apply(edit) : null;
  };
  return { onShowCheck, onMove, onRestorePart };
}
