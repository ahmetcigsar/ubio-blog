import { pt } from '@/lib/pt';
import { useRef, useState } from 'react';
import { Loader2, RotateCcw, RotateCw } from 'lucide-react';
import { Button } from '@/components/admin/ui/button';
import { Segmented } from '@/components/admin/ui/segmented';
import type { Asset } from './types';

/** Kırpma alanı, görselin eni ve boyunun kesri olarak (0–1). */
interface Rect { x: number; y: number; w: number; h: number }
/** Sunucuya giden kırpma alanı: görselin kesri olarak (ölçüyü sunucu dosyadan okur). */
export interface Crop { x: number; y: number; width: number; height: number }

const RATIOS = [
  { value: 'free', get label() { return pt('Free ##crop'); }, ratio: 0 },
  { value: '1', label: '1:1', ratio: 1 },
  { value: '4:3', label: '4:3', ratio: 4 / 3 },
  { value: '3:2', label: '3:2', ratio: 3 / 2 },
  { value: '16:9', label: '16:9', ratio: 16 / 9 },
];
const clamp = (n: number, min = 0, max = 1) => Math.min(max, Math.max(min, n));
const CORNERS = ['nw', 'ne', 'sw', 'se'] as const;
type Corner = (typeof CORNERS)[number];

/** Görseli kırpma ve döndürme: alan görselin üzerinde sürüklenerek seçilir. Döndürme hemen uygulanır (yeni sürüm);
 *  kırpma "Uygula" ile. İşlemi sunucu yapar: sonuç görselin kullanıldığı her yerde görünür. */
export function CropEditor({ asset, busy, onApply, onRotate, onCancel }: { asset: Asset; busy: boolean; onApply: (crop: Crop) => void; onRotate: (angle: 90 | 270) => void; onCancel: () => void }) {
  const [rect, setRect] = useState<Rect | null>(null);
  const [ratio, setRatio] = useState('free');
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ mode: 'new' | 'move' | Corner; px: number; py: number; rect: Rect } | null>(null);
  // Kayıtlı ölçüsü olmayan eski görselde önizlemenin kendi ölçüsü kullanılır (oran aynıdır).
  const [shown, setShown] = useState<{ w: number; h: number } | null>(null);
  const W = asset.width ?? shown?.w ?? 1;
  const H = asset.height ?? shown?.h ?? 1;
  const wanted = RATIOS.find((r) => r.value === ratio)?.ratio ?? 0;

  const point = (e: React.PointerEvent) => {
    const b = box.current!.getBoundingClientRect();
    return [clamp((e.clientX - b.left) / b.width), clamp((e.clientY - b.top) / b.height)] as const;
  };
  /** Sabit köşeden imlece uzanan alan; oran seçiliyse yükseklik genişliğe uyar ve görselin içinde kalır. */
  const span = (ax: number, ay: number, px: number, py: number): Rect => {
    let w = Math.abs(px - ax);
    let h = Math.abs(py - ay);
    if (wanted) {
      h = (w * W) / (wanted * H);
      const room = py < ay ? ay : 1 - ay;
      if (h > room) {
        h = room;
        w = (h * wanted * H) / W;
      }
    }
    return { x: px < ax ? ax - w : ax, y: py < ay ? ay - h : ay, w, h };
  };

  const down = (e: React.PointerEvent) => {
    if (busy) return;
    const [px, py] = point(e);
    const corner = (e.target as HTMLElement).dataset.corner as Corner | undefined;
    const inside = rect && px >= rect.x && px <= rect.x + rect.w && py >= rect.y && py <= rect.y + rect.h;
    drag.current = { mode: corner ?? (inside ? 'move' : 'new'), px, py, rect: rect ?? { x: px, y: py, w: 0, h: 0 } };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Yakalanamayan işaretçi: sürükleme kutunun içinde yine izlenir.
    }
    e.preventDefault();
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const [px, py] = point(e);
    if (d.mode === 'move') return setRect({ ...d.rect, x: clamp(d.rect.x + px - d.px, 0, 1 - d.rect.w), y: clamp(d.rect.y + py - d.py, 0, 1 - d.rect.h) });
    if (d.mode === 'new') return setRect(span(d.px, d.py, px, py));
    // Köşeden boyutlandırma: karşı köşe sabit kalır.
    const ax = d.mode.endsWith('w') ? d.rect.x + d.rect.w : d.rect.x;
    const ay = d.mode.startsWith('n') ? d.rect.y + d.rect.h : d.rect.y;
    setRect(span(ax, ay, px, py));
  };
  const up = () => {
    drag.current = null;
    // Tıklayıp bırakmak (alan çizmeden) seçimi kaldırır.
    const b = box.current?.getBoundingClientRect();
    setRect((r) => (r && b && r.w * b.width >= 12 && r.h * b.height >= 12 ? r : null));
  };

  const pixels = rect ? { width: Math.round(rect.w * W), height: Math.round(rect.h * H) } : null;

  return (
    <div className="grid gap-3">
      <div className="grid place-items-center overflow-hidden rounded-lg border bg-muted">
        <div ref={box} className="relative w-fit touch-none select-none overflow-hidden" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} style={{ cursor: busy ? 'progress' : 'crosshair' }}>
          <img src={asset.preview} alt="" draggable={false} onLoad={(e) => setShown({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} className="block max-h-[55dvh] max-w-full" />
          {rect && (
            <div className="absolute border border-white shadow-[0_0_0_9999px_rgb(0_0_0/0.55)]" style={{ left: `${rect.x * 100}%`, top: `${rect.y * 100}%`, width: `${rect.w * 100}%`, height: `${rect.h * 100}%`, cursor: 'move' }}>
              {CORNERS.map((c) => (
                <span
                  key={c}
                  data-corner={c}
                  className="absolute size-3.5 rounded-sm border border-black/40 bg-white"
                  style={{ [c.startsWith('n') ? 'top' : 'bottom']: -7, [c.endsWith('w') ? 'left' : 'right']: -7, cursor: c === 'nw' || c === 'se' ? 'nwse-resize' : 'nesw-resize' }}
                />
              ))}
            </div>
          )}
        </div>
      </div>
      <p className="text-xs text-muted-foreground" aria-live="polite">
        {pixels && asset.width ? pt('{width} × {height} pixels', { width: pixels.width, height: pixels.height }) : pt('Drag on the image to choose the area to keep.')}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Segmented value={ratio} options={RATIOS.map((r) => ({ value: r.value, label: r.label }))} onChange={(v) => (setRatio(v), setRect(null))} label={pt('Aspect ratio')} />
        <Button type="button" variant="outline" size="icon-sm" onClick={() => onRotate(270)} disabled={busy} aria-label={pt('Rotate left')} title={pt('Rotate left')}><RotateCcw /></Button>
        <Button type="button" variant="outline" size="icon-sm" onClick={() => onRotate(90)} disabled={busy} aria-label={pt('Rotate right')} title={pt('Rotate right')}><RotateCw /></Button>
        <span className="ms-auto flex gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={onCancel} disabled={busy}>{pt('Cancel')}</Button>
          <Button type="button" size="sm" onClick={() => rect && onApply({ x: rect.x, y: rect.y, width: rect.w, height: rect.h })} disabled={busy || !rect}>{busy && <Loader2 className="animate-spin" />}{pt('Crop')}</Button>
        </span>
      </div>
    </div>
  );
}
