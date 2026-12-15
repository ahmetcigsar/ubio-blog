import { pt } from '@/lib/pt';
import { Rich } from '@/components/admin/Rich';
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
          <DialogTitle>{pt('Image')}</DialogTitle>
          <DialogDescription>{pt('Alt text describes the image to people who cannot see it and to search engines; the caption appears below the image on the site.')}</DialogDescription>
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
            <span className="text-[0.8125rem] font-medium text-muted-foreground">{pt('Alt text')}</span>
            <input autoFocus value={alt} maxLength={200} onChange={(e) => setAlt(e.target.value)} placeholder={pt('What is in the image? Describe it briefly.')} className={field} />
          </label>
          <label className="grid gap-1.5">
            <span className="text-[0.8125rem] font-medium text-muted-foreground"><Rich text={pt('Caption <0>(optional)</0>')} tags={[<span className="font-normal" />]} /></span>
            <input value={caption} maxLength={300} onChange={(e) => setCaption(e.target.value)} className={field} />
          </label>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>{pt('Cancel')}</Button>
            <Button type="submit">{pt('Apply')}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
