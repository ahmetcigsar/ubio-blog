import { pt } from '@/lib/pt';
import { useRef, useState } from 'react';
import { CopyPlus, Loader2, RotateCcw, RotateCw } from 'lucide-react';
import { Button } from '@/components/admin/ui/button';
import { Segmented } from '@/components/admin/ui/segmented';
import type { Asset } from './types';

/** Kırpma alanı, görselin (döndürülmüş hâlinin) eni ve boyunun kesri olarak (0–1). */
interface Rect { x: number; y: number; w: number; h: number }
/** Sunucuya giden düzenleme: önce döndürülür, sonra kırpılır. */
export interface Edit { rotate?: 90 | 180 | 270; crop?: { x: number; y: number; width: number; height: number } }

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

/** Görseli kırpma ve döndürme: alan görselin üzerinde sürüklenerek seçilir, döndürme önizlemede görünür. Hiçbir şey
 *  kaydedilene kadar değişmez; "Kaydet" görselin kullanıldığı her yerde geçerli olur, "Kopya olarak kaydet" özgün
 *  görsele dokunmadan yenisini ekler. İşlemi sunucu yapar. */
export function CropEditor({ asset, busy, onApply, onCancel }: { asset: Asset; busy: boolean; onApply: (edit: Edit, copy: boolean) => void; onCancel: () => void }) {
  const [rect, setRect] = useState<Rect | null>(null);
  const [ratio, setRatio] = useState('free');
  const [angle, setAngle] = useState<0 | 90 | 180 | 270>(0);
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ mode: 'new' | 'move' | Corner; px: number; py: number; rect: Rect } | null>(null);
  // Kayıtlı ölçüsü olmayan eski görselde önizlemenin kendi ölçüsü kullanılır (oran aynıdır).
  const [shown, setShown] = useState<{ w: number; h: number } | null>(null);
  const turned = angle === 90 || angle === 270;
  const w0 = asset.width ?? shown?.w ?? 1;
  const h0 = asset.height ?? shown?.h ?? 1;
  const [W, H] = turned ? [h0, w0] : [w0, h0];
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
  /** Oran seçilince görselin ortasında o orandaki en büyük alan işaretlenir. */
  const chooseRatio = (value: string) => {
    setRatio(value);
    const r = RATIOS.find((x) => x.value === value)?.ratio ?? 0;
    if (!r) return setRect(null);
    const w = Math.min(1, (r * H) / W);
    const h = Math.min(1, W / (r * H));
    setRect({ x: (1 - w) / 2, y: (1 - h) / 2, w, h });
  };
  const turn = (by: 90 | 270) => {
    setAngle((a) => ((a + by) % 360) as typeof a);
    setRect(null);
    setRatio('free');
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

  const pixels = { width: Math.round((rect?.w ?? 1) * W), height: Math.round((rect?.h ?? 1) * H) };
  const full = rect && rect.w > 0.999 && rect.h > 0.999;
  const edit: Edit = { ...(angle ? { rotate: angle } : {}), ...(rect && !full ? { crop: { x: rect.x, y: rect.y, width: rect.w, height: rect.h } } : {}) };
  const changed = Boolean(edit.rotate || edit.crop);

  return (
    <div className="grid gap-3">
      <div className="grid place-items-center overflow-hidden rounded-lg border bg-muted">
        <div
          ref={box}
          className="relative touch-none select-none overflow-hidden"
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          style={{ cursor: busy ? 'progress' : 'crosshair', aspectRatio: `${W} / ${H}`, width: `min(100%, calc(55dvh * ${W / H}))` }}
        >
          {/* Döndürülen görselin eni kutunun boyu, boyu kutunun enidir. */}
          <img
            src={asset.preview}
            alt=""
            draggable={false}
            onLoad={(e) => setShown({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
            className="absolute top-1/2 left-1/2 max-w-none"
            style={{ width: turned ? `${(H / W) * 100}%` : '100%', height: turned ? `${(W / H) * 100}%` : '100%', transform: `translate(-50%, -50%) rotate(${angle}deg)` }}
          />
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
      <div className="flex flex-wrap items-center gap-2">
        <Segmented value={ratio} options={RATIOS.map((r) => ({ value: r.value, label: r.label }))} onChange={chooseRatio} label={pt('Aspect ratio')} />
        <Button type="button" variant="outline" size="icon-sm" onClick={() => turn(270)} disabled={busy} aria-label={pt('Rotate left')} title={pt('Rotate left')}><RotateCcw /></Button>
        <Button type="button" variant="outline" size="icon-sm" onClick={() => turn(90)} disabled={busy} aria-label={pt('Rotate right')} title={pt('Rotate right')}><RotateCw /></Button>
        <p className="tnum min-w-0 flex-1 text-xs text-muted-foreground" aria-live="polite">
          {changed && asset.width ? pt('{width} × {height} pixels', pixels) : pt('Drag on the image to choose the area to keep.')}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t pt-4">
        <p className="min-w-48 flex-1 text-xs text-muted-foreground">{asset.uses.length ? pt('Saving changes the image in every place it is used. The earlier version is kept for 45 days.') : pt('The earlier version is kept for 45 days.')}</p>
        <Button type="button" variant="ghost" size="sm" onClick={onCancel} disabled={busy}>{pt('Cancel')}</Button>
        <Button type="button" variant="outline" size="sm" onClick={() => onApply(edit, true)} disabled={busy || !changed}><CopyPlus />{pt('Save as a copy')}</Button>
        <Button type="button" size="sm" onClick={() => onApply(edit, false)} disabled={busy || !changed}>{busy && <Loader2 className="animate-spin" />}{pt('Save')}</Button>
      </div>
    </div>
  );
}
