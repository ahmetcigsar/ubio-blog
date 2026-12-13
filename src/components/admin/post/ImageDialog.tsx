import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/admin/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/admin/ui/dialog';

/** caption: görselin altında görünen altyazı (yalnızca yazı gövdesine eklenen görselde). */
export interface Uploaded { id: string; url: string; preview: string; alt: string; caption?: string }

/** Görseli yükler (/api/yonetim/gorsel); hata iletisini fırlatır. */
export async function uploadImage(file: File, alt: string): Promise<{ id: string; url: string; preview: string }> {
  const body = new FormData();
  body.append('file', file);
  body.append('alt', alt);
  const res = await fetch('/api/yonetim/gorsel', { method: 'POST', body });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || 'Görsel yüklenemedi.');
  return json;
}

/** Görsel yüklemeden önce alt metni sorar; prompt() yerine önizlemeli bir pencere. */
export function ImageDialog({
  file,
  purpose,
  onDone,
  onCancel,
}: {
  file: File | null;
  purpose: 'body' | 'cover';
  onDone: (img: Uploaded) => void;
  onCancel: () => void;
}) {
  const [alt, setAlt] = useState('');
  const [caption, setCaption] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState('');

  useEffect(() => {
    setAlt('');
    setCaption('');
    setError('');
    setBusy(false);
    if (!file) return;
    const u = URL.createObjectURL(file);
    setPreview(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);

  const upload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) return;
    setBusy(true);
    setError('');
    const clean = alt.replace(/[[\]]/g, '').trim();
    try {
      const json = await uploadImage(file, clean);
      onDone({ id: json.id, url: json.url, preview: json.preview, alt: clean, caption: caption.trim() || undefined });
    } catch (err) {
      setError((err as Error).message || 'Görsel yüklenemedi.');
      setBusy(false);
    }
  };

  return (
    <Dialog open={Boolean(file)} onOpenChange={(o) => !o && !busy && onCancel()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={upload} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{purpose === 'cover' ? 'Kapak görseli' : 'Yazıya görsel ekle'}</DialogTitle>
            <DialogDescription>Görseli bir cümleyle anlatın. Ekran okuyucular ve arama motorları bu metni kullanır; süs görseliyse boş bırakın.</DialogDescription>
          </DialogHeader>
          {preview && <img src={preview} alt="" className="max-h-56 w-full rounded-lg border bg-muted object-contain" />}
          <input
            autoFocus
            value={alt}
            onChange={(e) => setAlt(e.target.value)}
            maxLength={200}
            placeholder="Örn. Kadıköy iskelesinde gün batımı"
            className="h-9 w-full rounded-md border border-input bg-card px-3 text-[0.9375rem] shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25"
            aria-label="Alt metin"
          />
          {purpose === 'body' && (
            <label className="grid gap-1.5">
              <span className="text-[0.8125rem] font-medium text-muted-foreground">Altyazı (isteğe bağlı)</span>
              <input
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                maxLength={200}
                placeholder="Görselin altında görünür; örn. kaynak ya da açıklama"
                className="h-9 w-full rounded-md border border-input bg-card px-3 text-[0.9375rem] shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25"
              />
            </label>
          )}
          {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>Vazgeç</Button>
            <Button type="submit" disabled={busy}>
              {busy && <Loader2 className="animate-spin" />}
              {busy ? 'Yükleniyor…' : 'Yükle'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
