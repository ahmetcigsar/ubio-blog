import { panelTag, pt } from '@/lib/pt';
import { useEffect, useMemo, useState } from 'react';
import { Check, MessageSquareText, Trash2, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/components/admin/api';
import { cn } from '@/lib/utils';
import type { DraftNoteItem } from '@/lib/server/draft-notes';
import type { EditorHandle } from './cm/handle';
import { findQuote } from './note-place';

/** Gizli önizleme bağlantısından bırakılan notlar. Düzenleyici açıkken arada bir ve pencereye dönünce tazelenir. */
export function useDraftNotes(kind: 'post' | 'page', id: number | null, on: boolean) {
  const [notes, setNotes] = useState<DraftNoteItem[]>([]);
  useEffect(() => {
    if (!id) return;
    const load = () => document.visibilityState === 'visible' && void api<{ items: DraftNoteItem[] }>(`/api/admin/draft-note?${kind}=${id}`).then((j) => setNotes(j.items)).catch(() => undefined);
    load();
    if (!on) return;
    const timer = setInterval(load, 60_000);
    addEventListener('focus', load);
    return () => {
      clearInterval(timer);
      removeEventListener('focus', load);
    };
  }, [kind, id, on]);
  const resolve = async (n: DraftNoteItem, resolved: boolean) => {
    try {
      await api(`/api/admin/draft-note?id=${n.id}`, { method: 'PATCH', json: { resolved } });
      setNotes((all) => all.map((x) => (x.id === n.id ? { ...x, resolved } : x)));
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  const remove = async (n: DraftNoteItem) => {
    try {
      await api(`/api/admin/draft-note?id=${n.id}`, { method: 'DELETE' });
      setNotes((all) => all.filter((x) => x.id !== n.id));
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  return { notes, resolve, remove };
}
export type DraftNotesState = ReturnType<typeof useDraftNotes>;

/** Açık notların alıntılarını metinde işaretler. */
export function useNoteMarks(area: EditorHandle | null, body: string, notes: DraftNoteItem[], locale: string) {
  useEffect(() => {
    if (!area) return;
    const timer = setTimeout(() => {
      const src = area.value;
      area.mark('not', notes.filter((n) => n.locale === locale && !n.resolved && n.quote).flatMap((n) => {
        const hit = findQuote(src, n.quote!);
        return hit ? [{ from: hit[0], to: hit[1], className: 'cm-not', title: `${n.name}: ${n.body}` }] : [];
      }));
    }, 200);
    return () => clearTimeout(timer);
  }, [area, body, notes, locale]);
}

const when = (iso: string) => new Intl.DateTimeFormat(panelTag(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));

/** Ayarlar panelindeki not listesi: alıntıya basınca metinde oraya gidilir. */
export function DraftNotes({ state, locale, locales, body, onJump, onLocale }: {
  state: DraftNotesState;
  locale: string;
  /** Birden çok dilli sitede notun dili yazılır. */
  locales: number;
  body: string;
  onJump: (from: number, to: number) => void;
  onLocale: (l: string) => void;
}) {
  const [done, setDone] = useState(false);
  const { notes, resolve, remove } = state;
  const closed = notes.filter((n) => n.resolved);
  const shown = done ? notes : notes.filter((n) => !n.resolved);
  const places = useMemo(() => new Map(notes.filter((n) => n.quote && n.locale === locale).map((n) => [n.id, findQuote(body, n.quote!)])), [notes, body, locale]);
  const act = 'grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground';
  return (
    <div className="grid gap-2" data-taslak-notlari>
      {!notes.length && <p className="text-xs text-muted-foreground">{pt('People who open the preview link can leave notes on the text; they appear here.')}</p>}
      {notes.length > 0 && !shown.length && <p className="text-xs text-muted-foreground">{pt('All notes are resolved.')}</p>}
      {shown.length > 0 && (
        <ul className="grid gap-2">
          {shown.map((n) => {
            const at = places.get(n.id);
            const elsewhere = n.locale !== locale;
            return (
              <li key={n.id} className={cn('grid gap-1.5 rounded-lg border px-3 py-2 text-sm', n.resolved && 'opacity-60')}>
                {n.quote && (at || elsewhere
                  ? <button type="button" onClick={() => (elsewhere ? onLocale(n.locale) : onJump(at![0], at![1]))} title={elsewhere ? pt('Open the text in this language') : pt('Show in the text')} className="line-clamp-2 rounded-md border bg-muted/50 px-2 py-1 text-start text-xs text-muted-foreground hover:text-foreground pointer-coarse:min-h-10">{n.quote}</button>
                  : <span className="grid gap-0.5"><span className="line-clamp-2 rounded-md border bg-muted/50 px-2 py-1 text-xs text-muted-foreground line-through">{n.quote}</span><span className="text-2xs text-muted-foreground">{pt('This passage is no longer in the text.')}</span></span>)}
                <p className="break-words whitespace-pre-line">{n.body}</p>
                <div className="flex items-center gap-1">
                  <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{n.name}, {when(n.createdAt)}{locales > 1 && <span className="ms-1.5 uppercase">{n.locale}</span>}</span>
                  <button type="button" className={act} onClick={() => resolve(n, !n.resolved)} title={n.resolved ? pt('Reopen') : pt('Mark as resolved')} aria-label={n.resolved ? pt('Reopen') : pt('Mark as resolved')}>{n.resolved ? <Undo2 className="size-4" /> : <Check className="size-4" />}</button>
                  <button type="button" className={cn(act, 'hover:text-destructive')} onClick={() => remove(n)} title={pt('Delete note')} aria-label={pt('Delete note')}><Trash2 className="size-4" /></button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {closed.length > 0 && <button type="button" onClick={() => setDone(!done)} className="dokun justify-self-start text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">{done ? pt('Hide resolved notes') : pt('Show {n} resolved {n|note|notes}', { n: closed.length })}</button>}
    </div>
  );
}

/** Editör başlığındaki sayaç: bekleyen not varsa ayarlardaki listeye götürür. */
/** Ayarlardaki not listesine kaydırır; ayarlar yeni açılıyorsa çizilmesini bekler. Panel yanda da pencerede de olabilir: görünen seçilir. */
const showNotes = () =>
  setTimeout(() => {
    const list = [...document.querySelectorAll<HTMLElement>('[data-taslak-notlari]')].find((el) => el.offsetParent);
    list?.parentElement?.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, 350);

export function NotesBadge({ state, onOpen, className }: { state: DraftNotesState; onOpen: () => void; className?: string }) {
  const n = state.notes.filter((x) => !x.resolved).length;
  if (!n) return null;
  return (
    <button type="button" onClick={() => { onOpen(); showNotes(); }} title={pt('{n} {n|note|notes} on the draft', { n })} aria-label={pt('{n} {n|note|notes} on the draft', { n })} className={cn('h-8 items-center gap-1.5 rounded-md border bg-control px-2.5 text-sm hover:bg-accent', className ?? 'flex')}>
      <MessageSquareText className="size-4" /><span className="tnum">{n}</span>
    </button>
  );
}
