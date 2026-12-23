import { pt } from '@/lib/pt';
import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { LibraryDialog } from '@/components/admin/post/LibraryDialog';
import { LOGIN_PHOTOS_MAX, type LoginPhoto } from '@/lib/login-look';
import { cn } from '@/lib/utils';

export type Shot = LoginPhoto & { url: string };

/** "Fotoğraf" tasarımının görselleri: kütüphaneden seçilir ya da orada yüklenir, seçilenin odak noktası üstüne tıklanarak
 *  işaretlenir. Değer formun gizli alanıyla gider; `photoShow` yalnızca önizleme içindir (bkz. scripts/login-look). */
export default function LoginPhotos({ initial }: { initial: Shot[] }) {
  const [shots, setShots] = useState(initial);
  const [at, setAt] = useState(0);
  const [adding, setAdding] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const first = useRef(true);
  const shot = shots[at];
  // Kaydet çubuğu ve önizleme `input` olayını dinler.
  useEffect(() => {
    if (first.current) return void (first.current = false);
    field.current?.dispatchEvent(new Event('input', { bubbles: true }));
  }, [shots, at]);

  const focus = (x: number, y: number) => {
    const clamp = (v: number) => Math.min(100, Math.max(0, Math.round(v)));
    setShots(shots.map((s, i) => (i === at ? { ...s, x: clamp(x), y: clamp(y) } : s)));
  };
  const point = (e: MouseEvent<HTMLButtonElement>) => {
    // Klavyeyle basılınca konum yoktur; ok tuşları kullanılır.
    if (!e.detail) return;
    const box = e.currentTarget.getBoundingClientRect();
    focus(((e.clientX - box.left) / box.width) * 100, ((e.clientY - box.top) / box.height) * 100);
  };
  const nudge = (e: KeyboardEvent) => {
    const step = ({ ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, -5], ArrowDown: [0, 5] } as Record<string, [number, number]>)[e.key];
    if (!step || !shot) return;
    e.preventDefault();
    focus(shot.x + step[0], shot.y + step[1]);
  };

  return (
    <div className="grid gap-3">
      <input ref={field} type="hidden" name="photos" value={JSON.stringify(shots.map(({ id, x, y }) => ({ id, x, y })))} />
      <input type="hidden" name="photoShow" value={at} />
      <ul className="flex flex-wrap gap-2">
        {shots.map((s, i) => (
          <li key={s.id}>
            <button type="button" aria-pressed={i === at} aria-label={pt('Picture {n}', { n: i + 1 })} onClick={() => setAt(i)}
              className={cn('block h-14 w-20 overflow-hidden rounded-lg border-2 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/45', i === at ? 'border-primary' : 'border-transparent opacity-70 hover:opacity-100')}>
              <img src={s.url} alt="" className="size-full object-cover" style={{ objectPosition: `${s.x}% ${s.y}%` }} />
            </button>
          </li>
        ))}
        {shots.length < LOGIN_PHOTOS_MAX && (
          <li>
            <button type="button" onClick={() => setAdding(true)} className="grid h-14 min-w-20 place-items-center rounded-lg border border-dashed border-input px-3 text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/45">
              <span className="flex items-center gap-1.5 text-[0.8125rem] font-medium"><Plus className="size-4" />{pt('Add a picture')}</span>
            </button>
          </li>
        )}
      </ul>
      {shot && (
        <div className="grid justify-items-start gap-2">
          <button type="button" onClick={point} onKeyDown={nudge} aria-label={pt('Focus point: {x}% across, {y}% down. Move it with the arrow keys.', { x: shot.x, y: shot.y })}
            className="relative block max-w-full cursor-crosshair overflow-hidden rounded-lg border outline-none focus-visible:ring-[3px] focus-visible:ring-ring/45">
            <img src={shot.url} alt="" draggable={false} className="block max-h-56 w-auto max-w-full" />
            <span className="pointer-events-none absolute size-7 -translate-1/2 rounded-full border-2 border-white bg-white/25 shadow-[0_0_0_1px_rgb(0_0_0/0.5)]" style={{ left: `${shot.x}%`, top: `${shot.y}%` }} />
          </button>
          <p className="text-xs text-muted-foreground">{pt('Click the part that should stay visible when the picture is cropped, for example on a phone.')}</p>
          <button type="button" className="btn ghost small" onClick={() => { setShots(shots.filter((_, i) => i !== at)); setAt(Math.max(0, at - 1)); }}><Trash2 className="size-3.5" />{pt('Remove this picture')}</button>
        </div>
      )}
      <LibraryDialog open={adding} purpose="background" onCancel={() => setAdding(false)}
        onPick={(img) => {
          const same = shots.findIndex((s) => s.id === img.id);
          if (same < 0) setShots([...shots, { id: img.id, x: 50, y: 50, url: img.preview }]);
          setAt(same < 0 ? shots.length : same);
          setAdding(false);
        }} />
    </div>
  );
}
