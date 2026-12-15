import { pt } from '@/lib/pt';
import { api } from '@/components/admin/api';
import { useEffect, useRef, useState } from 'react';
import { Loader2, Search } from 'lucide-react';
import { Button } from '@/components/admin/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/admin/ui/dialog';
import type { Uploaded } from './ImageDialog';

interface Item extends Uploaded { thumb: string; width: number | null; height: number | null }

/** Daha önce yüklenmiş görsellerden seçim: yazıya ya da kapağa yeniden yüklemeden eklenir. */
export function LibraryDialog({ open, purpose, onPick, onCancel }: { open: boolean; purpose: 'body' | 'cover' | 'social'; onPick: (img: Uploaded) => void; onCancel: () => void }) {
  const [items, setItems] = useState<Item[]>([]);
  const [more, setMore] = useState(false);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Eski bir isteğin yanıtı yenisinin üzerine yazmasın.
  const turn = useRef(0);

  const load = async (query: string, offset: number) => {
    const mine = ++turn.current;
    setBusy(true);
    setError('');
    try {
      const json = await api(`/api/admin/image?q=${encodeURIComponent(query)}&offset=${offset}`, {}, pt('The images could not be loaded.'));
      if (mine !== turn.current) return;
      setItems((prev) => (offset ? [...prev, ...json.items] : json.items));
      setMore(Boolean(json.more));
    } catch (e) {
      if (mine === turn.current) setError((e as Error).message);
    } finally {
      if (mine === turn.current) setBusy(false);
    }
  };

  useEffect(() => {
    if (!open) {
      // Kapanınca arama sıfırlanır: bir sonraki açılış bütün görsellerle başlasın.
      setQ('');
      return;
    }
    const t = setTimeout(() => load(q, 0), q ? 250 : 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, q]);

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onCancel()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{purpose === 'cover' ? pt('Choose a cover image') : purpose === 'social' ? pt('Choose an image for the share card') : pt('Add an image from the library')}</DialogTitle>
          <DialogDescription>{pt('Images you uploaded before. A selected image is not uploaded again; the same file is used.')}</DialogDescription>
        </DialogHeader>
        <label className="relative block">
          <Search className="pointer-events-none absolute top-1/2 start-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={pt('Search alt text')}
            aria-label={pt('Search images')}
            className="h-9 w-full rounded-md border border-input bg-card pe-3 ps-9 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25"
          />
        </label>
        {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
        <div className="max-h-[55dvh] overflow-y-auto overscroll-contain">
          {items.length === 0 && !busy && !error ? (
            <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">{q ? pt('No images match the search.') : pt('No images uploaded yet.')}</p>
          ) : (
            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {items.map((it) => (
                <li key={it.id}>
                  <button
                    type="button"
                    onClick={() => onPick({ id: it.id, url: it.url, preview: it.preview, alt: it.alt })}
                    className="group block w-full overflow-hidden rounded-lg border bg-muted text-start hover:border-ring focus-visible:border-ring focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/25"
                  >
                    <img src={it.thumb} alt={it.alt} loading="lazy" className="aspect-[3/2] w-full object-cover" />
                    <span className="block truncate bg-card px-2 py-1.5 text-xs text-muted-foreground group-hover:text-foreground">{it.alt || pt('No alt text')}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {busy && <p className="flex items-center justify-center gap-2 py-4 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> {pt('Uploading…')}</p>}
          {more && !busy && <div className="grid place-items-center py-3"><Button variant="outline" size="sm" onClick={() => load(q, items.length)}>{pt('More')}</Button></div>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
