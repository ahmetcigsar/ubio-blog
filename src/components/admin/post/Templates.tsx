import { useEffect, useState } from 'react';
import { LayoutTemplate, Loader2, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/admin/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/admin/ui/dialog';

interface Template { id: string; name: string; body: string }

/** Şablonlar: kayıtlı Markdown metinleri ("İnceleme", "Haftalık notlar"…). Seçilen şablon imlecin yerine eklenir;
 *  o anki metin de yeni şablon olarak kaydedilebilir. */
export function Templates({ open, onOpenChange, body, onPick }: { open: boolean; onOpenChange: (v: boolean) => void; body: string; onPick: (t: Template) => void }) {
  const [items, setItems] = useState<Template[] | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    fetch('/api/yonetim/sablon')
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((j) => setItems(j.items))
      .catch(() => setItems([]));
  }, [open]);

  const call = async (init: RequestInit, url = '/api/yonetim/sablon') => {
    setBusy(true);
    try {
      const res = await fetch(url, init);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'İşlem yapılamadı.');
      setItems(json.items);
      return true;
    } catch (e) {
      toast.error((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const save = async () => {
    if (await call({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, body }) })) {
      toast.success('Şablon kaydedildi');
      setName('');
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Şablonlar</DialogTitle>
          <DialogDescription>Sık yazdığınız yazı iskeletleri. Seçtiğiniz şablon imlecin olduğu yere eklenir.</DialogDescription>
        </DialogHeader>
        {!items && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />Yükleniyor…</p>}
        {items && items.length === 0 && <p className="text-sm text-muted-foreground">Henüz şablon yok. Aşağıdan bu yazının metnini şablon olarak kaydedebilirsiniz.</p>}
        {items && items.length > 0 && (
          <ul className="grid max-h-[45dvh] gap-1 overflow-y-auto">
            {items.map((t) => (
              <li key={t.id} className="group flex items-center gap-2">
                <button type="button" onClick={() => onPick(t)} className="flex min-w-0 flex-1 items-center gap-3 rounded-lg px-3 py-2 text-left hover:bg-accent">
                  <LayoutTemplate className="size-4 shrink-0 text-muted-foreground" />
                  <span className="grid min-w-0">
                    <span className="truncate text-sm font-medium">{t.name}</span>
                    <span className="truncate text-xs text-muted-foreground">{t.body.replace(/\s+/g, ' ').slice(0, 90)}</span>
                  </span>
                </button>
                <button type="button" disabled={busy} onClick={() => call({ method: 'DELETE' }, `/api/yonetim/sablon?id=${encodeURIComponent(t.id)}`)} className="grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground opacity-0 group-hover:opacity-100 hover:bg-destructive/10 hover:text-destructive focus-visible:opacity-100" aria-label={`${t.name} şablonunu sil`}>
                  <Trash2 className="size-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="grid gap-2 border-t pt-4">
          <span className="text-[0.8125rem] font-medium text-muted-foreground">Bu yazının metnini şablon olarak kaydet</span>
          <div className="flex gap-2">
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Şablon adı (aynı ad varsa güncellenir)" className="h-9 min-w-0 flex-1 rounded-md border border-input bg-card px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25" />
            <Button size="sm" className="h-9" onClick={save} disabled={busy || !name.trim() || !body.trim()}>Kaydet</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
