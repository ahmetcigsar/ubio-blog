import { pt } from '@/lib/pt';
import { api } from '@/components/admin/api';
import { useEffect, useState } from 'react';
import { Loader2, WandSparkles } from 'lucide-react';
import { aiRequest, imageToBase64 } from './ai';
import { Button } from '@/components/admin/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/admin/ui/dialog';

/** caption: görselin altında görünen altyazı (yalnızca yazı gövdesine eklenen görselde). */
export interface Uploaded { id: string; url: string; preview: string; alt: string; caption?: string }

/** Görseli yükler (/api/admin/image); hata iletisini fırlatır. */
export async function uploadImage(file: File, alt: string): Promise<{ id: string; url: string; preview: string }> {
  const body = new FormData();
  body.append('file', file);
  body.append('alt', alt);
  const json = await api('/api/admin/image', { method: 'POST', body }, pt('The image could not be uploaded.'));
  return json;
}

/** Görsel yüklemeden önce alt metni sorar; prompt() yerine önizlemeli bir pencere. */
export function ImageDialog({
  file,
  purpose,
  onDone,
  onCancel,
  ai,
}: {
  file: File | null;
  purpose: 'body' | 'cover';
  onDone: (img: Uploaded) => void;
  onCancel: () => void;
  /** Yapay zekâ açıksa alt metin önerilir: metnin dili ve görselin bulunduğu yazının başlığı. */
  ai?: { locale: string; context?: string };
}) {
  const [suggesting, setSuggesting] = useState(false);
  const suggest = async () => {
    if (!file || !ai) return;
    setSuggesting(true);
    setError('');
    try {
      const image = await imageToBase64(file);
      const { alt: text } = await aiRequest<{ alt: string }>({ action: 'alt', image, mediaType: 'image/jpeg', locale: ai.locale, context: ai.context ?? '' });
      if (text) setAlt(text);
      else setError(pt('The image was judged decorative; you can leave the alt text empty.'));
    } catch (err) {
      setError((err as Error).message || pt('No suggestion could be fetched.'));
    } finally {
      setSuggesting(false);
    }
  };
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

  const upload = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!file) return;
    setBusy(true);
    setError('');
    const clean = alt.replace(/[[\]]/g, '').trim();
    try {
      const json = await uploadImage(file, clean);
      onDone({ id: json.id, url: json.url, preview: json.preview, alt: clean, caption: caption.trim() || undefined });
    } catch (err) {
      setError((err as Error).message || pt('The image could not be uploaded.'));
      setBusy(false);
    }
  };

  return (
    <Dialog open={Boolean(file)} onOpenChange={(o) => !o && !busy && onCancel()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={upload} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{purpose === 'cover' ? pt('Cover image') : pt('Add an image to the post')}</DialogTitle>
            <DialogDescription>{pt('Describe the image in one sentence. Screen readers and search engines use this text; leave it empty if the image is decorative.')}</DialogDescription>
          </DialogHeader>
          {preview && <img src={preview} alt="" className="max-h-56 w-full rounded-lg border bg-muted object-contain" />}
          <div className="flex gap-2">
          <input
            autoFocus
            value={alt}
            onChange={(e) => setAlt(e.target.value)}
            maxLength={200}
            placeholder={pt('E.g. Sunset at the ferry pier')}
            className="h-9 w-full rounded-md border border-input bg-card px-3 text-[0.9375rem] shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25"
            aria-label={pt('Alt text')}
          />
          {ai && (
            <Button type="button" variant="outline" size="sm" className="h-9 shrink-0" onClick={suggest} disabled={suggesting || busy} title={pt('Look at the image and suggest alt text (AI)')}>
              {suggesting ? <Loader2 className="animate-spin" /> : <WandSparkles />}{pt('Suggest')}
            </Button>
          )}
          </div>
          {purpose === 'body' && (
            <label className="grid gap-1.5">
              <span className="text-[0.8125rem] font-medium text-muted-foreground">{pt('Caption (optional)')}</span>
              <input
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                maxLength={200}
                placeholder={pt('Shown under the image; for example a credit or an explanation')}
                className="h-9 w-full rounded-md border border-input bg-card px-3 text-[0.9375rem] shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25"
              />
            </label>
          )}
          {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>{pt('Cancel')}</Button>
            <Button type="submit" disabled={busy}>
              {busy && <Loader2 className="animate-spin" />}
              {busy ? pt('Uploading…') : pt('Upload')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
