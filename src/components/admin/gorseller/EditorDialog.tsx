import { pt } from '@/lib/pt';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/admin/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/admin/ui/dialog';
import { CropEditor, type Edit } from './CropEditor';
import type { Asset } from './types';

/** Görsel üzerinde çalışılan geniş pencere: kırpma ve döndürme ya da odak noktası. */
export function EditorDialog({ asset, mode, busy, onEdit, onFocus, onClose }: { asset: Asset; mode: 'crop' | 'focus'; busy: boolean; onEdit: (edit: Edit, copy: boolean) => void; onFocus: (focus: [number, number] | null) => void; onClose: () => void }) {
  const pick = (e: React.MouseEvent<HTMLImageElement>) => {
    const b = e.currentTarget.getBoundingClientRect();
    onFocus([Math.round(((e.clientX - b.left) / b.width) * 100), Math.round(((e.clientY - b.top) / b.height) * 100)]);
  };
  const at = asset.focus ?? [50, 50];
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{mode === 'crop' ? pt('Crop and rotate') : pt('Focus point')}</DialogTitle>
          <DialogDescription>{mode === 'crop' ? pt('Drag on the image to choose the area to keep.') : pt('Click the part of the image that must stay visible. Covers and share cards are cropped around this point.')}</DialogDescription>
        </DialogHeader>
        {mode === 'crop' ? (
          <CropEditor key={asset.preview} asset={asset} busy={busy} onApply={onEdit} onCancel={onClose} />
        ) : (
          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_11rem]">
            <div className="grid place-items-center overflow-hidden rounded-lg border bg-muted">
              {/* Kutu görselin kendisi kadardır: tıklanan yerin yüzdesi görselin yüzdesidir. */}
              <div className="relative w-fit">
                <img src={asset.preview} alt="" onClick={pick} className="block max-h-[60dvh] max-w-full cursor-crosshair" />
                <span className="pointer-events-none absolute size-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-primary/70 shadow" style={{ left: `${at[0]}%`, top: `${at[1]}%` }} aria-hidden="true" />
              </div>
            </div>
            <div className="grid content-start gap-3">
              {/* Kırpılmış hâller seçilen noktayla hemen görünür. */}
              <div className="grid grid-cols-3 items-start gap-2 sm:grid-cols-1" aria-hidden="true">
                {['aspect-[16/9]', 'aspect-square', 'aspect-[3/4] sm:w-1/2'].map((ratio) => (
                  <img key={ratio} src={asset.preview} alt="" className={`w-full rounded-md border object-cover ${ratio}`} style={{ objectPosition: `${at[0]}% ${at[1]}%` }} />
                ))}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="button" size="sm" onClick={onClose}>{busy && <Loader2 className="animate-spin" />}{pt('Done')}</Button>
                {asset.focus && <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => onFocus(null)}>{pt('Back to the centre')}</Button>}
              </div>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
