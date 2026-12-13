import { useEffect, useState } from 'react';
import { Button } from '@/components/admin/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/admin/ui/dialog';

const field = 'h-9 w-full rounded-md border border-input bg-card px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25';

/** Metindeki bir görselin alt metni ve altyazısı: Markdown'ı elle düzenlemeden. */
export function ImageSettings({ image, onApply, onClose }: {
  image: { alt: string; url: string; caption: string } | null;
  onApply: (v: { alt: string; caption: string }) => void;
  onClose: () => void;
}) {
  const [alt, setAlt] = useState('');
  const [caption, setCaption] = useState('');
  useEffect(() => {
    if (!image) return;
    setAlt(image.alt);
    setCaption(image.caption);
  }, [image]);
  return (
    <Dialog open={Boolean(image)} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Görsel</DialogTitle>
          <DialogDescription>Alt metin görseli göremeyenlere ve arama motorlarına anlatır; altyazı sitede görselin altında görünür.</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            onApply({ alt, caption });
          }}
        >
          {image && <img src={image.url} alt="" className="max-h-48 w-full rounded-lg border bg-muted object-contain" />}
          <label className="grid gap-1.5">
            <span className="text-[0.8125rem] font-medium text-muted-foreground">Alt metin</span>
            <input autoFocus value={alt} maxLength={200} onChange={(e) => setAlt(e.target.value)} placeholder="Görselde ne var? Kısaca anlatın." className={field} />
          </label>
          <label className="grid gap-1.5">
            <span className="text-[0.8125rem] font-medium text-muted-foreground">Altyazı <span className="font-normal">(isteğe bağlı)</span></span>
            <input value={caption} maxLength={300} onChange={(e) => setCaption(e.target.value)} className={field} />
          </label>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Vazgeç</Button>
            <Button type="submit">Uygula</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
