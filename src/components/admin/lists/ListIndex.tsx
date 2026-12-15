// Panelde listeler: kapak kolajlı kartlar, yayın anahtarı, ⋯ menüsü (sitede gör, kopyala) ve sürükleyerek sıralama.
// Buradaki sıra sitedeki Listeler sayfasının sırasıdır.
import { adm } from '../../../lib/admin-path';
import { useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { toast } from 'sonner';
import { Copy, Eye, ExternalLink, GripVertical, ListOrdered, MoreHorizontal, Pencil, Plus } from 'lucide-react';
import { api } from '@/components/admin/api';
import { Button } from '@/components/admin/ui/button';
import { Switch } from '@/components/admin/ui/switch';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/admin/ui/dropdown-menu';
import { cn } from '@/lib/utils';

export interface ListCard { id: number; title: string; slug: string; published: boolean; count: number; covers: string[]; square: boolean; views: number; updated: string; tones: string[] }

export default function ListIndex({ initial, base }: { initial: ListCard[]; /** Listelerin sitedeki adresi: /lists · /listeler */ base: string }) {
  const [rows, setRows] = useState(initial);
  const [dragId, setDragId] = useState<number | null>(null);
  const cardRefs = useRef(new Map<number, HTMLLIElement>());
  const order = useRef<number[]>([]);
  const dragStartY = useRef(0);

  const saveOrder = async (ids: number[]) => {
    try {
      await api('/api/admin/list', { method: 'PATCH', json: { action: 'reorder', ids } }, 'Sıra kaydedilemedi.');
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  // --- Sürükleme: tutamaç parmağı izler; imleç hangi kartın üstündeyse kart o sıraya geçer (ızgarada da). ---
  const down = (e: ReactPointerEvent<HTMLButtonElement>, id: number) => {
    if (e.button !== 0) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // İşaretçi yakalanamazsa sürükleme yine de çalışır (imleç tutamaçtan çıkmadıkça).
    }
    order.current = rows.map((r) => r.id);
    dragStartY.current = e.clientY;
    setDragId(id);
  };
  const moveTo = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (dragId === null) return;
    // Parmak o yöne en az 24 piksel ilerlemişse: kenara yakın başlayan sürükleme sayfayı hemen kaydırmasın.
    if (e.clientY < 90 && e.clientY < dragStartY.current - 24) window.scrollBy(0, -12);
    else if (e.clientY > window.innerHeight - 140 && e.clientY > dragStartY.current + 24) window.scrollBy(0, 12);
    const over = [...cardRefs.current].find(([id, el]) => {
      if (id === dragId) return false;
      const r = el.getBoundingClientRect();
      return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
    });
    if (!over) return;
    setRows((list) => {
      const from = list.findIndex((r) => r.id === dragId);
      const to = list.findIndex((r) => r.id === over[0]);
      const next = [...list];
      const [it] = next.splice(from, 1);
      next.splice(to, 0, it!);
      return next;
    });
  };
  const up = () => {
    if (dragId === null) return;
    setDragId(null);
    const ids = rows.map((r) => r.id);
    if (ids.join() !== order.current.join()) void saveOrder(ids);
  };
  const key = (e: ReactKeyboardEvent, i: number) => {
    const to = e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? i - 1 : e.key === 'ArrowDown' || e.key === 'ArrowRight' ? i + 1 : null;
    if (to === null || to < 0 || to >= rows.length) return;
    e.preventDefault();
    const next = [...rows];
    const [it] = next.splice(i, 1);
    next.splice(to, 0, it!);
    setRows(next);
    void saveOrder(next.map((r) => r.id));
    requestAnimationFrame(() => (e.target as HTMLElement).focus());
  };

  const publish = async (row: ListCard, published: boolean) => {
    setRows((list) => list.map((r) => (r.id === row.id ? { ...r, published } : r)));
    try {
      await api('/api/admin/list', { method: 'PATCH', json: { action: 'publish', id: row.id, published } });
      toast.success(published ? `“${row.title}” yayında` : `“${row.title}” taslağa alındı`);
    } catch (e) {
      setRows((list) => list.map((r) => (r.id === row.id ? { ...r, published: !published } : r)));
      toast.error((e as Error).message);
    }
  };

  const duplicate = async (row: ListCard) => {
    try {
      const json = await api<{ id: number }>('/api/admin/list', { method: 'PATCH', json: { action: 'duplicate', id: row.id } }, 'Liste kopyalanamadı.');
      location.href = adm(`/lists/${json.id}`);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  if (rows.length === 0) {
    return (
      <div className="grid place-items-center rounded-2xl border border-dashed px-6 py-16 text-center">
        <ListOrdered className="size-8 text-muted-foreground" />
        <p className="mt-3 font-medium">Henüz liste yok</p>
        <p className="mt-1 max-w-sm text-sm text-muted-foreground">“En sevdiğim 10 film” gibi listeler, eklediğiniz kayıtlardan seçilip sıralanır.</p>
        <Button className="mt-5" asChild><a href={adm('/lists/new')}><Plus />İlk listeyi oluştur</a></Button>
      </div>
    );
  }

  return (
    <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {rows.map((row, i) => (
        <li
          key={row.id}
          ref={(el) => { if (el) cardRefs.current.set(row.id, el); else cardRefs.current.delete(row.id); }}
          className={cn('group relative flex min-w-0 flex-col overflow-hidden rounded-2xl border bg-card shadow-tile transition-shadow', dragId === row.id ? 'z-10 shadow-xl ring-2 ring-ring/40' : 'hover:shadow-md')}
        >
          <a href={adm(`/lists/${row.id}`)} className="relative block h-32 overflow-hidden no-underline" aria-label={`${row.title}: düzenle`}
            style={{ background: `linear-gradient(135deg, color-mix(in srgb, var(--${row.tones[0] ?? 'signal'}) 22%, var(--muted)), color-mix(in srgb, var(--${row.tones[1] ?? row.tones[0] ?? 'write'}) 14%, var(--card)))` }}>
            {row.covers.length > 0 ? (
              <span className="absolute inset-x-4 bottom-0 flex items-end" aria-hidden="true">
                {row.covers.map((src, k) => (
                  <img key={src} src={src} alt="" loading="lazy" draggable={false}
                    className={cn('w-16 rounded-t-lg object-cover shadow-lg ring-1 ring-black/10 transition-transform duration-300 group-hover:-translate-y-1', row.square ? 'aspect-square' : 'aspect-[2/3]', k > 0 && '-ml-5')}
                    style={{ zIndex: 4 - k, translate: `0 ${k % 2 ? 0.5 : 0}rem` }} />
                ))}
              </span>
            ) : (
              <span className="absolute inset-0 grid place-items-center text-muted-foreground"><ListOrdered className="size-7" /></span>
            )}
          </a>
          <button
            type="button"
            onPointerDown={(e) => down(e, row.id)}
            onPointerMove={moveTo}
            onPointerUp={up}
            onPointerCancel={up}
            onKeyDown={(e) => key(e, i)}
            aria-label={`${row.title}: sürükleyerek ya da ok tuşlarıyla sırala`}
            className={cn('absolute top-2 right-2 grid size-10 touch-none place-items-center rounded-full bg-background/75 text-muted-foreground backdrop-blur hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/40 focus-visible:outline-none', dragId === row.id ? 'cursor-grabbing' : 'cursor-grab')}
          >
            <GripVertical className="size-4" />
          </button>
          <span className="tnum absolute top-2 left-2 grid h-7 min-w-7 place-items-center rounded-full bg-background/75 px-2 text-xs font-semibold backdrop-blur" title="Listeler sayfasındaki sırası">{i + 1}</span>
          <div className="flex flex-1 flex-col gap-3 p-4">
            <div className="min-w-0">
              <a href={adm(`/lists/${row.id}`)} className="block truncate font-semibold text-foreground no-underline hover:underline">{row.title}</a>
              <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                <span><b className="tnum font-semibold text-foreground">{row.count}</b> kayıt</span>
                <span className="inline-flex items-center gap-1" title="Son 30 gün"><Eye className="size-3.5" /><b className="tnum font-semibold text-foreground">{row.views}</b> görüntüleme</span>
                <span>{row.updated}</span>
              </p>
            </div>
            <div className="mt-auto flex items-center gap-2 border-t pt-3">
              <label className="flex min-h-10 flex-1 cursor-pointer items-center gap-2.5 text-sm">
                <Switch checked={row.published} onCheckedChange={(v) => void publish(row, v)} aria-label={`${row.title}: yayında`} />
                <span className={row.published ? 'font-medium text-read' : 'text-muted-foreground'}>{row.published ? 'Yayında' : 'Taslak'}</span>
              </label>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" className="size-10" aria-label={`${row.title}: seçenekler`}><MoreHorizontal /></Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="min-w-44">
                  <DropdownMenuItem asChild><a href={adm(`/lists/${row.id}`)}><Pencil />Düzenle</a></DropdownMenuItem>
                  <DropdownMenuItem asChild><a href={`${base}/${row.slug}`} target="_blank" rel="noopener"><ExternalLink />{row.published ? 'Sitede gör' : 'Önizle'}</a></DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => void duplicate(row)}><Copy />Kopyasını oluştur</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}
