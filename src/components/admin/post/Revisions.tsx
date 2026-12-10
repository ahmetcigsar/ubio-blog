import { useEffect, useState } from 'react';
import { Loader2, RotateCcw } from 'lucide-react';
import { Button } from '@/components/admin/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/admin/ui/dialog';
import { cn } from '@/lib/utils';
import type { Locale } from './Settings';

interface Item { id: number; locale: Locale; title: string; words: number; createdAt: string }
interface Full { id: number; locale: Locale; title: string; body: string }

const when = (iso: string) => new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));

/** Sürüm geçmişi: her yayımlamada ve düzenleme sırasında belirli aralıklarla saklanan eski metinler.
 *  Geri yükleme metni düzenleyiciye koyar; kalıcı olması için kaydetmek gerekir. */
export function Revisions({ postId, open, onOpenChange, onRestore }: { postId: number; open: boolean; onOpenChange: (v: boolean) => void; onRestore: (l: Locale, r: Full) => void }) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [selected, setSelected] = useState<Full | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setItems(null);
    setSelected(null);
    setError('');
    fetch(`/api/yonetim/surum?yazi=${postId}`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((j: { items: Item[] }) => setItems(j.items))
      .catch(() => setError('Sürümler yüklenemedi.'));
  }, [open, postId]);

  const pick = async (id: number) => {
    setLoading(true);
    try {
      const r = await fetch(`/api/yonetim/surum?id=${id}`);
      if (!r.ok) throw new Error();
      setSelected((await r.json()) as Full);
    } catch {
      setError('Sürüm açılamadı.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Sürüm geçmişi</DialogTitle>
          <DialogDescription>Yayımlarken ve düzenlerken saklanan eski metinler. Dil başına son 30 sürüm tutulur.</DialogDescription>
        </DialogHeader>
        {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
        {!items && !error && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />Yükleniyor…</p>}
        {items && items.length === 0 && <p className="text-sm text-muted-foreground">Henüz saklanmış bir sürüm yok. İlk sürüm, metni değiştirip kaydettiğinizde oluşur.</p>}
        {items && items.length > 0 && (
          <div className="grid gap-4 sm:grid-cols-[15rem_minmax(0,1fr)]">
            <ul className="grid max-h-[55dvh] content-start gap-1 overflow-y-auto pr-1">
              {items.map((it) => (
                <li key={it.id}>
                  <button
                    type="button"
                    onClick={() => pick(it.id)}
                    aria-current={selected?.id === it.id}
                    className={cn('grid w-full gap-0.5 rounded-lg px-3 py-2 text-left text-sm hover:bg-accent', selected?.id === it.id && 'bg-accent')}
                  >
                    <span className="flex items-center justify-between gap-2 font-medium">
                      <span className="tnum">{when(it.createdAt)}</span>
                      <span className="rounded border px-1.5 text-[0.7rem] text-muted-foreground uppercase">{it.locale}</span>
                    </span>
                    <span className="truncate text-xs text-muted-foreground">{it.title} · {it.words} kelime</span>
                  </button>
                </li>
              ))}
            </ul>
            <div className="grid min-h-48 content-start gap-3">
              {loading && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />Açılıyor…</p>}
              {!loading && !selected && <p className="text-sm text-muted-foreground">Metnini görmek için soldan bir sürüm seçin.</p>}
              {!loading && selected && (
                <>
                  <h3 className="text-base font-semibold">{selected.title}</h3>
                  <pre className="max-h-[42dvh] overflow-y-auto rounded-lg border bg-muted/50 p-3 font-sans text-sm leading-relaxed whitespace-pre-wrap">{selected.body}</pre>
                  <div>
                    <Button size="sm" onClick={() => onRestore(selected.locale, selected)}><RotateCcw />Bu sürümü düzenleyiciye yükle</Button>
                  </div>
                </>
              )}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
