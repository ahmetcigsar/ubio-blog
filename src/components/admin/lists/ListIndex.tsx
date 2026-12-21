// Panelde listeler: kapak kolajlı kartlar ya da sıkışık satırlar, arama ve yayın süzgeci, yayın anahtarı,
// ⋯ menüsü (sitede gör, kopyala, sil) ve sürükleyerek sıralama. Buradaki sıra sitedeki Listeler sayfasının sırasıdır.
import { pt } from '@/lib/pt';
import { Rich } from '@/components/admin/Rich';
import { adm } from '../../../lib/admin-path';
import { useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { toast } from 'sonner';
import { Copy, Eye, ExternalLink, GripVertical, Heart, Languages, LayoutGrid, List, ListOrdered, MessageSquare, MoreHorizontal, Pencil, Plus, Search, Sparkles, Trash2, X } from 'lucide-react';
import { api } from '@/components/admin/api';
import { Button } from '@/components/admin/ui/button';
import { Switch } from '@/components/admin/ui/switch';
import { Segmented } from '@/components/admin/ui/segmented';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/admin/ui/dropdown-menu';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/admin/ui/alert-dialog';
import { arrowKey, cn } from '@/lib/utils';

export interface ListCard {
  id: number;
  title: string;
  /** Kısa açıklamanın başı. */
  intro: string;
  slug: string;
  published: boolean;
  /** Akıllı liste: kayıtlar kuraldan gelir. */
  smart: boolean;
  ranked: boolean;
  count: number;
  covers: string[];
  square: boolean;
  views: number;
  /** "Ben de sevdim" toplamı; modül kapalıysa boş. */
  likes: number | null;
  comments: number;
  updated: string;
  /** Listenin kendi adı olmayan diller. */
  untranslated: string[];
  tones: string[];
}
type Show = 'all' | 'published' | 'draft';
type View = 'cards' | 'rows';
const norm = (s: string) => s.toLocaleLowerCase('tr').replace(/ı/g, 'i').normalize('NFD').replace(/[̀-ͯ]/g, '');

export default function ListIndex({ initial, base, view: initialView = 'cards' }: { initial: ListCard[]; /** Listelerin sitedeki adresi: /lists · /listeler */ base: string; view?: View }) {
  const [rows, setRows] = useState(initial);
  const [dragId, setDragId] = useState<number | null>(null);
  const [query, setQuery] = useState('');
  const [show, setShow] = useState<Show>('all');
  const [view, setView] = useState<View>(initialView);
  const [deleting, setDeleting] = useState<ListCard | null>(null);
  const cardRefs = useRef(new Map<number, HTMLLIElement>());
  const order = useRef<number[]>([]);
  const dragStartY = useRef(0);

  // Arama ya da süzgeç açıkken sıralama kapalıdır: görünmeyen listelerin yeri belirsiz kalırdı.
  const filtering = Boolean(query.trim()) || show !== 'all';
  const visible = useMemo(() => {
    const q = norm(query.trim());
    return rows.filter((r) => (show === 'all' || r.published === (show === 'published')) && (!q || norm(`${r.title} ${r.intro}`).includes(q)));
  }, [rows, query, show]);
  const counts = useMemo(() => ({ all: rows.length, published: rows.filter((r) => r.published).length, draft: rows.filter((r) => !r.published).length }), [rows]);

  /** Sırayı kaydeder; bildirimdeki "Geri al" önceki sırayı geri yazar. */
  const saveOrder = async (ids: number[], before: ListCard[] | null) => {
    try {
      await api('/api/admin/list', { method: 'PATCH', json: { action: 'reorder', ids } }, pt('The order could not be saved.'));
      if (before) toast.success(pt('Order saved'), { action: { label: pt('Undo'), onClick: () => { setRows(before); void saveOrder(before.map((r) => r.id), null); } } });
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  const changeView = (v: View) => {
    setView(v);
    document.cookie = `liste-gorunum=${v}; path=/; max-age=31536000; samesite=lax`;
  };

  // --- Sürükleme: tutamaç parmağı izler; imleç hangi kartın üstündeyse kart o sıraya geçer (ızgarada da). ---
  const before = useRef<ListCard[]>([]);
  const down = (e: ReactPointerEvent<HTMLButtonElement>, id: number) => {
    if (e.button !== 0 || filtering) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // İşaretçi yakalanamazsa sürükleme yine de çalışır (imleç tutamaçtan çıkmadıkça).
    }
    order.current = rows.map((r) => r.id);
    before.current = rows;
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
    if (ids.join() !== order.current.join()) void saveOrder(ids, before.current);
  };
  const key = (e: ReactKeyboardEvent, i: number) => {
    if (filtering) return;
    const to = e.key === 'ArrowUp' || arrowKey(e.key) === 'ArrowLeft' ? i - 1 : e.key === 'ArrowDown' || arrowKey(e.key) === 'ArrowRight' ? i + 1 : null;
    if (to === null || to < 0 || to >= rows.length) return;
    e.preventDefault();
    const next = [...rows];
    const [it] = next.splice(i, 1);
    next.splice(to, 0, it!);
    setRows(next);
    void saveOrder(next.map((r) => r.id), null);
    requestAnimationFrame(() => (e.target as HTMLElement).focus());
  };

  const publish = async (row: ListCard, published: boolean) => {
    setRows((list) => list.map((r) => (r.id === row.id ? { ...r, published } : r)));
    try {
      await api('/api/admin/list', { method: 'PATCH', json: { action: 'publish', id: row.id, published } });
      toast.success(published ? pt('“{title}” is published', { title: row.title }) : pt('“{title}” is now a draft', { title: row.title }));
    } catch (e) {
      setRows((list) => list.map((r) => (r.id === row.id ? { ...r, published: !published } : r)));
      toast.error((e as Error).message);
    }
  };

  const duplicate = async (row: ListCard) => {
    try {
      const json = await api<{ id: number }>('/api/admin/list', { method: 'PATCH', json: { action: 'duplicate', id: row.id } }, pt('The list could not be copied.'));
      location.href = adm(`/lists/${json.id}`);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  /** Çöpe taşır; bildirimdeki "Geri al" listeyi aynı yerine geri koyar. */
  const remove = async (row: ListCard) => {
    setDeleting(null);
    const at = rows.findIndex((r) => r.id === row.id);
    try {
      await api(`/api/admin/list?id=${row.id}`, { method: 'DELETE' }, pt('The list could not be deleted.'));
      setRows((list) => list.filter((r) => r.id !== row.id));
      toast.success(pt('Moved to the trash: {title}', { title: row.title }), {
        duration: 10_000,
        action: {
          label: pt('Undo'),
          onClick: async () => {
            try {
              await api('/api/admin/list', { method: 'PATCH', json: { action: 'restore', id: row.id } }, pt('Could not be undone.'));
              setRows((list) => [...list.slice(0, at), row, ...list.slice(at)]);
            } catch (e) {
              toast.error((e as Error).message);
            }
          },
        },
      });
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  if (rows.length === 0) {
    return (
      <div className="grid place-items-center rounded-2xl border border-dashed px-6 py-16 text-center">
        <ListOrdered className="size-8 text-muted-foreground" />
        <p className="mt-3 font-medium">{pt('No lists yet')}</p>
        <p className="mt-1 max-w-sm text-sm text-muted-foreground">{pt('Lists such as “My 10 favourite films” are picked from your entries and put in order.')}</p>
        <Button className="mt-5" asChild><a href={adm('/lists/new')}><Plus />{pt('Create your first list')}</a></Button>
      </div>
    );
  }

  const control = 'h-10 sm:h-9 rounded-md border border-input bg-card px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25';
  const menu = (row: ListCard) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="size-10 shrink-0" aria-label={pt('{title}: options', { title: row.title })}><MoreHorizontal /></Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-44">
        <DropdownMenuItem asChild><a href={adm(`/lists/${row.id}`)}><Pencil />{pt('Edit')}</a></DropdownMenuItem>
        <DropdownMenuItem asChild><a href={`${base}/${row.slug}`} target="_blank" rel="noopener"><ExternalLink />{row.published ? pt('View on the site') : pt('Preview ##verb')}</a></DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void duplicate(row)}><Copy />{pt('Make a copy')}</DropdownMenuItem>
        <DropdownMenuItem variant="destructive" onSelect={() => setDeleting(row)}><Trash2 />{pt('Delete')}</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
  const badges = (row: ListCard) => (
    <>
      {row.smart && <span className="inline-flex items-center gap-1 rounded-full bg-accent px-2 py-0.5 text-[0.7rem] font-medium text-foreground" title={pt('Fills itself from a rule')}><Sparkles className="size-3" />{pt('Smart')}</span>}
      {row.untranslated.length > 0 && <span className="inline-flex items-center gap-1 text-caution" title={pt('No name in: {languages}', { languages: row.untranslated.join(', ') })}><Languages className="size-3.5" /><span className="sr-only">{pt('No name in: {languages}', { languages: row.untranslated.join(', ') })}</span></span>}
    </>
  );
  const stats = (row: ListCard) => (
    <>
      <span><Rich text={pt('<0>{count}</0> {count|entry|entries}', { count: row.count })} tags={[<b className="tnum font-semibold text-foreground" />]} /></span>
      <span className="inline-flex items-center gap-1" title={pt('Last 30 days')}><Eye className="size-3.5" /><Rich text={pt('<0>{views}</0> {views|view|views}', { views: row.views })} tags={[<b className="tnum font-semibold text-foreground" />]} /></span>
      {row.likes !== null && <span className="inline-flex items-center gap-1" title={pt('Reactions')}><Heart className="size-3.5" /><b className="tnum font-semibold text-foreground">{row.likes}</b><span className="sr-only">{pt('Reactions')}</span></span>}
      {row.comments > 0 && <span className="inline-flex items-center gap-1" title={pt('Comments')}><MessageSquare className="size-3.5" /><b className="tnum font-semibold text-foreground">{row.comments}</b><span className="sr-only">{pt('Comments')}</span></span>}
    </>
  );
  const handle = (row: ListCard, i: number, className: string) => (
    <button
      type="button"
      onPointerDown={(e) => down(e, row.id)}
      onPointerMove={moveTo}
      onPointerUp={up}
      onPointerCancel={up}
      onKeyDown={(e) => key(e, i)}
      disabled={filtering}
      aria-label={pt('{title}: drag to reorder, or use the arrow keys', { title: row.title })}
      title={filtering ? pt('Clear the search to reorder') : undefined}
      className={cn('grid touch-none place-items-center text-muted-foreground hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/40 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40', dragId === row.id ? 'cursor-grabbing' : 'cursor-grab', className)}
    >
      <GripVertical className="size-4" />
    </button>
  );

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-0 flex-1 sm:min-w-48">
          <Search className="pointer-events-none absolute top-1/2 start-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={pt('Search lists')} aria-label={pt('Search lists')} className={cn(control, 'w-full ps-9')} />
        </label>
        <Segmented label={pt('Show')} value={show} onChange={setShow}
          options={([['all', pt('All')], ['published', pt('Published')], ['draft', pt('Drafts')]] as const).map(([v, l]) => ({ value: v, label: <>{l}<span className="tnum text-xs text-muted-foreground">{counts[v]}</span></> }))} />
        <div className="inline-flex rounded-lg bg-muted p-0.5" role="radiogroup" aria-label={pt('View')}>
          {([['cards', LayoutGrid, pt('Cards')], ['rows', List, pt('List')]] as const).map(([v, Icon, label]) => (
            <button key={v} type="button" role="radio" aria-checked={view === v} aria-label={label} title={label} onClick={() => changeView(v)}
              className={cn('grid h-8 w-9 place-items-center rounded-md pointer-coarse:h-9', view === v ? 'bg-card text-foreground shadow-sm dark:bg-white/12' : 'text-muted-foreground hover:text-foreground')}>
              <Icon className="size-4" />
            </button>
          ))}
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="flex items-center gap-3 rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
          {pt('No lists match this search.')}
          <button type="button" className="ms-auto inline-flex items-center gap-1 hover:text-foreground" onClick={() => { setQuery(''); setShow('all'); }}><X className="size-3.5" />{pt('Clear filter')}</button>
        </div>
      ) : view === 'rows' ? (
        <ul className="overflow-hidden rounded-2xl border bg-card shadow-tile">
          {visible.map((row) => {
            const i = rows.indexOf(row);
            return (
              <li key={row.id} ref={(el) => { if (el) cardRefs.current.set(row.id, el); else cardRefs.current.delete(row.id); }}
                className={cn('flex items-center gap-3 border-b bg-card py-2 pe-2 ps-1 last:border-b-0', dragId === row.id && 'relative z-10 shadow-lg ring-2 ring-ring/40')}>
                {handle(row, i, 'h-10 w-8 shrink-0 rounded-md')}
                <span className="tnum w-6 shrink-0 text-center text-xs font-semibold text-muted-foreground" title={pt('Position on the Lists page')}>{i + 1}</span>
                <span className="flex w-14 shrink-0 items-end">
                  {row.covers.slice(0, 3).map((src, k) => <img key={src} src={src} alt="" loading="lazy" draggable={false} className={cn('w-7 rounded-sm object-cover ring-1 ring-black/10', row.square ? 'aspect-square' : 'aspect-[2/3]', k > 0 && '-ms-3')} style={{ zIndex: 3 - k }} />)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2"><a href={adm(`/lists/${row.id}`)} className="truncate font-medium text-foreground no-underline hover:underline">{row.title}</a>{badges(row)}</span>
                  <span className="flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">{stats(row)}<span className="hidden sm:inline">{row.updated}</span></span>
                </span>
                <Switch checked={row.published} onCheckedChange={(v) => void publish(row, v)} aria-label={pt('{title}: published', { title: row.title })} />
                {menu(row)}
              </li>
            );
          })}
        </ul>
      ) : (
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {visible.map((row) => {
            const i = rows.indexOf(row);
            return (
              <li
                key={row.id}
                ref={(el) => { if (el) cardRefs.current.set(row.id, el); else cardRefs.current.delete(row.id); }}
                className={cn('group relative flex min-w-0 flex-col overflow-hidden rounded-2xl border bg-card shadow-tile transition-shadow', dragId === row.id ? 'z-10 shadow-xl ring-2 ring-ring/40' : 'hover:shadow-md')}
              >
                <a href={adm(`/lists/${row.id}`)} className="relative block h-32 overflow-hidden no-underline" aria-label={pt('{title}: edit', { title: row.title })}
                  style={{ background: `linear-gradient(135deg, color-mix(in srgb, var(--${row.tones[0] ?? 'signal'}) 22%, var(--muted)), color-mix(in srgb, var(--${row.tones[1] ?? row.tones[0] ?? 'write'}) 14%, var(--card)))` }}>
                  {row.covers.length > 0 ? (
                    <span className="absolute inset-x-4 bottom-0 flex items-end" aria-hidden="true">
                      {row.covers.map((src, k) => (
                        <img key={src} src={src} alt="" loading="lazy" draggable={false}
                          className={cn('w-16 rounded-t-lg object-cover shadow-lg ring-1 ring-black/10 transition-transform duration-300 group-hover:-translate-y-1', row.square ? 'aspect-square' : 'aspect-[2/3]', k > 0 && '-ms-5')}
                          style={{ zIndex: 4 - k, translate: `0 ${k % 2 ? 0.5 : 0}rem` }} />
                      ))}
                    </span>
                  ) : (
                    <span className="absolute inset-0 grid place-items-center text-muted-foreground"><ListOrdered className="size-7" /></span>
                  )}
                </a>
                {handle(row, i, 'absolute top-2 end-2 size-10 rounded-full bg-background/75 backdrop-blur')}
                <span className="tnum absolute top-2 start-2 grid h-7 min-w-7 place-items-center rounded-full bg-background/75 px-2 text-xs font-semibold backdrop-blur" title={pt('Position on the Lists page')}>{i + 1}</span>
                <div className="flex flex-1 flex-col gap-3 p-4">
                  <div className="min-w-0">
                    <span className="flex items-center gap-2"><a href={adm(`/lists/${row.id}`)} className="block truncate font-semibold text-foreground no-underline hover:underline">{row.title}</a>{badges(row)}</span>
                    {row.intro && <p className="mt-1 line-clamp-2 text-[0.8125rem] text-muted-foreground">{row.intro}</p>}
                    <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      {stats(row)}
                      <span>{row.updated}</span>
                    </p>
                  </div>
                  <div className="mt-auto flex items-center gap-2 border-t pt-3">
                    <label className="flex min-h-10 flex-1 cursor-pointer items-center gap-2.5 text-sm">
                      <Switch checked={row.published} onCheckedChange={(v) => void publish(row, v)} aria-label={pt('{title}: published', { title: row.title })} />
                      <span className={row.published ? 'font-medium text-read' : 'text-muted-foreground'}>{row.published ? pt('Published') : pt('Draft')}</span>
                    </label>
                    {menu(row)}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <AlertDialog open={deleting !== null} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{pt('Delete this list?')}</AlertDialogTitle>
            <AlertDialogDescription>{pt('“{title}” moves to the trash with its comments and disappears from the site. You can restore it within 30 days; the entries in it are not deleted.', { title: deleting?.title ?? '' })}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{pt('Cancel')}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => deleting && void remove(deleting)}>{pt('Move to the trash')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
