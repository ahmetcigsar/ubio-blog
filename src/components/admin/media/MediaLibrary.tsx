import { panelTag, pt } from '@/lib/pt';
import { Rich } from '@/components/admin/Rich';
import { adm } from '../../../lib/admin-path';
import { timeZone, zoned } from '../../../lib/time';
import { api } from '@/components/admin/api';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, CheckSquare, Heart, LayoutGrid, List, ListPlus, Loader2, Plus, Search, SlidersHorizontal, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/admin/ui/button';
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
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/admin/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { useListKeys } from '@/components/admin/useListKeys';
import { FLASH_KEY, type Cat, type Kind } from './kinds';
import { Rating } from './Rating';
import { statusMovesDate } from '@/lib/modules';
import { toInputDate } from '@/lib/format';

export interface LibraryItem {
  id: number;
  kind: Kind;
  title: string;
  creator: string | null;
  year: number | null;
  rating: number | null;
  favorite: boolean;
  status: Status;
  consumedAt: string;
  image: string | null;
}
type Status = 'done' | 'current' | 'planned';
const STATUS_LABEL: Record<Status, string> = { get done() { return pt('Done'); }, get current() { return pt('In progress'); }, get planned() { return pt('On my list'); } };
type Sort = 'date' | 'rating' | 'title';
type View = 'grid' | 'list';
const PAGE = 60;
/** Son açılan liste adresi (süzgeçleriyle) ve kaydırma konumu: kayıttan dönünce aynı yere gelinir. */
export const LIST_URL_KEY = 'yonetim-kayit-liste';
const SCROLL_KEY = 'yonetim-kayit-kaydirma';
const SORTS: Sort[] = ['date', 'rating', 'title'];
const STATUSES: (Status | 'all')[] = ['all', 'done', 'current', 'planned'];

const norm = (s: string) => s.toLocaleLowerCase('tr').replace(/ı/g, 'i').normalize('NFD').replace(/[̀-ͯ]/g, '');
const yearOf = (iso: string) => Number(new Intl.DateTimeFormat('en', { year: 'numeric', timeZone: timeZone() }).format(new Date(iso)));
const day = (iso: string) => new Intl.DateTimeFormat(panelTag(), { day: 'numeric', month: 'short', timeZone: timeZone() }).format(new Date(iso));

/** Kayıtların kapaklı ızgarası: arama, sıralama, favori süzgeci; puan ve favori yerinde değişir. */
/** Çoklu seçimde kayıt eklenebilecek liste. */
export interface ListChoice { id: number; title: string; count: number; published: boolean }
export interface LibraryFilters { ara?: string | null; sira?: string | null; fav?: string | null; durum?: string | null }
export default function MediaLibrary({ category: g, categories, items: initial, lists: initialLists = [], filters = {} }: { category: Cat; categories: Cat[]; items: LibraryItem[]; lists?: ListChoice[]; filters?: LibraryFilters }) {
  // Review modülü kapalı kategoride puan, favori ve durum yoktur.
  const review = g.review;
  const others = categories.filter((c) => c.id !== g.id);
  const [items, setItems] = useState(initial);
  const [lists, setLists] = useState(initialLists);
  // Süzgeçler adres satırında durur: yenileyince ya da kayıttan dönünce korunur.
  // Sunucu da aynı değerlerle çizer (bkz. medya/index.astro), böylece ilk boyamayla eşleşir.
  const [query, setQuery] = useState(() => filters.ara ?? '');
  const [sort, setSort] = useState<Sort>(() => (SORTS.includes(filters.sira as Sort) ? (filters.sira as Sort) : 'date'));
  const [favOnly, setFavOnly] = useState(() => filters.fav === '1');
  const [moreOpen, setMoreOpen] = useState(false);
  const [view, setView] = useState<View>('grid');
  const [limit, setLimit] = useState(PAGE);
  const [statusOnly, setStatusOnly] = useState<Status | 'all'>(() => (STATUSES.includes(filters.durum as Status) ? (filters.durum as Status) : 'all'));
  // Toplu işlem: "Seç" açıkken karta tıklamak kaydı açmak yerine seçer.
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(() => new Set());
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [bulkDate, setBulkDate] = useState('');

  useEffect(() => {
    const v = localStorage.getItem('yonetim-kayit-gorunum');
    if (v === 'list' || v === 'grid') setView(v);
    const flash = sessionStorage.getItem(FLASH_KEY);
    if (flash) {
      sessionStorage.removeItem(FLASH_KEY);
      // Silme bildirimi geri alınabilir: { text, restore: [kimlikler] }
      let note: { text: string; restore?: number[] } = { text: flash };
      try {
        if (flash.startsWith('{')) note = JSON.parse(flash);
      } catch {
        /* düz metin */
      }
      toast.success(note.text, note.restore?.length ? { action: { label: pt('Undo'), onClick: () => void undoDelete(note.restore!) }, duration: 10_000 } : undefined);
    }
  }, []);
  useEffect(() => setLimit(PAGE), [query, sort, favOnly, statusOnly]);
  useEffect(() => {
    const url = new URL(location.href);
    const set = (k: string, v: string | null) => (v ? url.searchParams.set(k, v) : url.searchParams.delete(k));
    // Bölüm her zaman adreste: kayıttan dönerken hangi bölümün listesi olduğu buradan anlaşılır.
    set('category', String(g.id));
    set('q', query.trim() || null);
    set('sort', sort === 'date' ? null : sort);
    set('favorites', favOnly ? '1' : null);
    set('status', statusOnly === 'all' ? null : statusOnly);
    history.replaceState(null, '', url);
    sessionStorage.setItem(LIST_URL_KEY, url.pathname + url.search);
  }, [query, sort, favOnly, statusOnly, g.id]);
  // Kayda girerken kaydırma konumu saklanır; aynı listeye dönünce geri yüklenir.
  useEffect(() => {
    const saved = sessionStorage.getItem(SCROLL_KEY);
    if (!saved) return;
    sessionStorage.removeItem(SCROLL_KEY);
    const { url, y, shown } = JSON.parse(saved) as { url: string; y: number; shown: number };
    if (url !== location.pathname + location.search) return;
    setLimit(Math.max(PAGE, shown));
    requestAnimationFrame(() => requestAnimationFrame(() => scrollTo({ top: y })));
  }, []);
  useEffect(() => {
    const remember = (e: MouseEvent) => {
      if ((e.target as HTMLElement).closest(`a[href^="${adm('/entries/')}"]`)) {
        sessionStorage.setItem(SCROLL_KEY, JSON.stringify({ url: location.pathname + location.search, y: scrollY, shown: limit }));
      }
    };
    document.addEventListener('click', remember);
    return () => document.removeEventListener('click', remember);
  }, [limit]);

  const filtered = useMemo(() => {
    const q = norm(query.trim());
    const list = items.filter((i) => (!favOnly || i.favorite) && (statusOnly === 'all' || i.status === statusOnly) && (!q || norm(`${i.title} ${i.creator ?? ''} ${i.year ?? ''}`).includes(q)));
    if (sort === 'rating') list.sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || b.consumedAt.localeCompare(a.consumedAt));
    else if (sort === 'title') list.sort((a, b) => a.title.localeCompare(b.title, panelTag()));
    else list.sort((a, b) => b.consumedAt.localeCompare(a.consumedAt) || b.id - a.id);
    return list;
  }, [items, query, sort, favOnly, statusOnly]);

  const toggle = (id: number) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  // Klavye: j/k kayıtta gezinir, ↵ ya da o açar, x seçer (seçim kipini açar), / aramaya gider, Esc seçimi bitirir.
  const shown = filtered.slice(0, limit);
  const searchRef = useRef<HTMLInputElement>(null);
  const { cursor } = useListKeys({
    items: shown,
    enabled: !confirmDelete,
    rowSelector: (it) => `[data-kayit="${it.id}"]`,
    onOpen: (it) => (location.href = adm(`/entries/${it.id}`)),
    onToggle: (it) => (setSelecting(true), toggle(it.id)),
    onClear: () => stopSelecting(),
    onSearch: () => searchRef.current?.focus(),
  });
  const activeId = cursor >= 0 ? shown[cursor]?.id : undefined;

  const stopSelecting = () => {
    setSelecting(false);
    setSelected(new Set());
    setBulkDate('');
  };
  /** Seçili kayıtlara aynı değişikliği uygular; sunucu onaylayınca liste yerinde güncellenir. */
  const bulk = async (change: { favorite?: boolean; status?: Status; consumedAt?: string; categoryId?: number }, done: string) => {
    const ids = [...selected];
    if (!ids.length || busy) return;
    setBusy(true);
    try {
      const json = await api('/api/admin/entry', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids, ...change }) });
      const { consumedAt, categoryId, ...rest } = change;
      // Başka kategoriye taşınan kayıtlar bu listeden çıkar.
      if (categoryId) setItems((list) => list.filter((i) => !selected.has(i.id)));
      else {
        // Durumu değişen kayıtların tarihi sunucuda bugüne çekildi (bkz. statusMovesDate); liste de aynısını gösterir.
        const date = (i: LibraryItem) =>
          consumedAt ? zoned(`${consumedAt}T12:00:00`).toISOString() : rest.status && statusMovesDate(i.status, rest.status) ? new Date().toISOString() : i.consumedAt;
        setItems((list) => list.map((i) => (selected.has(i.id) ? { ...i, ...rest, consumedAt: date(i) } : i)));
      }
      toast.success(pt('{v1} {v1|entry|entries}: {done}', { v1: json.changed ?? ids.length, done }));
      stopSelecting();
    } catch (e) {
      toast.error((e as Error).message || pt('The change could not be saved.'));
    } finally {
      setBusy(false);
    }
  };
  /** Seçilenlerden yeni liste: en yüksek puanlı önce (eşitse favori, sonra yeni olan). Liste düzenleyicide kaydedilince oluşur. */
  const makeList = () => {
    const picked = items.filter((i) => selected.has(i.id));
    if (review) picked.sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || Number(b.favorite) - Number(a.favorite) || b.consumedAt.localeCompare(a.consumedAt));
    location.href = adm(`/lists/new?items=${picked.slice(0, 200).map((i) => i.id).join(',')}`);
  };
  /** Seçilenleri var olan bir listenin sonuna ekler (ekrandaki sırayla); zaten listede olanlar yerinde kalır. */
  const addToList = async (list: ListChoice) => {
    const ids = filtered.filter((i) => selected.has(i.id)).map((i) => i.id);
    for (const id of selected) if (!ids.includes(id)) ids.push(id);
    if (!ids.length || busy) return;
    setBusy(true);
    try {
      const json = await api<{ added: number; already: number }>('/api/admin/list', { method: 'PATCH', json: { action: 'add', id: list.id, ids } });
      setLists((all) => all.map((l) => (l.id === list.id ? { ...l, count: l.count + json.added } : l)));
      const open = { action: { label: pt('Open the list'), onClick: () => void (location.href = adm(`/lists/${list.id}`)) }, duration: 8000 };
      if (!json.added) toast.info(pt('Already in “{title}”', { title: list.title }), open);
      else toast.success(pt('{added} {added|entry|entries} added to “{title}”', { added: json.added, title: list.title }), { ...open, description: json.already ? pt('Already in the list: {already}', { already: json.already }) : undefined });
      stopSelecting();
    } catch (e) {
      toast.error((e as Error).message || pt('The change could not be saved.'));
    } finally {
      setBusy(false);
    }
  };
  /** Çöp kutusuna taşınan kayıtları geri alır; liste sunucudan yeniden yüklenir. */
  const undoDelete = async (ids: number[]) => {
    const res = await fetch('/api/admin/entry', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ restore: ids }) });
    if (!res.ok) return void toast.error(pt('Could not be undone. Try Entries → Deleted.'));
    sessionStorage.setItem(FLASH_KEY, pt('Undone'));
    location.reload();
  };
  const bulkDelete = async () => {
    const ids = [...selected];
    setBusy(true);
    try {
      const json = await api('/api/admin/entry', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids }) });
      setItems((list) => list.filter((i) => !selected.has(i.id)));
      const gone = (json.ids as number[] | undefined) ?? ids;
      toast.success(pt('{gone} {gone|entry|entries} moved to the trash', { gone: gone.length }), { action: { label: pt('Undo'), onClick: () => void undoDelete(gone) }, duration: 10_000 });
      stopSelecting();
    } catch (e) {
      toast.error((e as Error).message || pt('The entries could not be deleted.'));
    } finally {
      setBusy(false);
      setConfirmDelete(false);
    }
  };

  // Tarihe göre sıralıyken yıllara bölünür.
  const sections = useMemo(() => {
    const shown = filtered.slice(0, limit);
    if (sort !== 'date') return [{ key: 'all', label: null as string | null, items: shown }];
    const out: { key: string; label: string | null; items: LibraryItem[] }[] = [];
    for (const it of shown) {
      const y = String(yearOf(it.consumedAt));
      const last = out.at(-1);
      if (last?.key === y) last.items.push(it);
      else out.push({ key: y, label: y, items: [it] });
    }
    return out;
  }, [filtered, limit, sort]);
  const yearCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const it of filtered) m.set(String(yearOf(it.consumedAt)), (m.get(String(yearOf(it.consumedAt))) ?? 0) + 1);
    return m;
  }, [filtered]);

  const patch = async (id: number, change: Partial<Pick<LibraryItem, 'rating' | 'favorite'>>) => {
    const before = items.find((i) => i.id === id);
    if (!before) return;
    setItems((list) => list.map((i) => (i.id === id ? { ...i, ...change } : i)));
    try {
      const res = await fetch(`/api/admin/entry?id=${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(change) });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error);
      if ('favorite' in change) toast(change.favorite ? pt('{title} added to favourites', { title: before.title }) : pt('{title} removed from favourites', { title: before.title }));
    } catch (e) {
      setItems((list) => list.map((i) => (i.id === id ? before : i)));
      toast.error((e as Error).message || pt('The change could not be saved.'));
    }
  };
  /** Hızlı "Bitti": süren ya da listedeki kaydı bitirir; tarih bugüne çekilir (bkz. statusMovesDate). Geri alınabilir. */
  const finish = async (id: number) => {
    const before = items.find((i) => i.id === id);
    if (!before || before.status === 'done') return;
    setItems((list) => list.map((i) => (i.id === id ? { ...i, status: 'done', consumedAt: new Date().toISOString() } : i)));
    try {
      const res = await fetch(`/api/admin/entry?id=${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'done' }) });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error);
      toast.success(pt('{title}: finished', { title: before.title }), { duration: 8000, action: { label: pt('Undo'), onClick: () => void undoFinish(before) } });
    } catch (e) {
      setItems((list) => list.map((i) => (i.id === id ? before : i)));
      toast.error((e as Error).message || pt('The change could not be saved.'));
    }
  };
  /** Bitirmeyi geri alır: önceki durum ve tarih birlikte geri yazılır. */
  const undoFinish = async (before: LibraryItem) => {
    try {
      const res = await fetch('/api/admin/entry', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: [before.id], status: before.status, consumedAt: toInputDate(new Date(before.consumedAt)) }) });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error);
      setItems((list) => list.map((i) => (i.id === before.id ? { ...i, status: before.status, consumedAt: before.consumedAt } : i)));
    } catch (e) {
      toast.error((e as Error).message || pt('Could not be undone.'));
    }
  };
  const changeView = (v: View) => {
    setView(v);
    localStorage.setItem('yonetim-kayit-gorunum', v);
  };

  const control = 'h-10 sm:h-9 rounded-md border border-input bg-card px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25';

  return (
    <div style={{ ['--c' as string]: `var(--${g.tone})` }}>
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <label className="relative min-w-0 flex-1 sm:min-w-48">
          <Search className="pointer-events-none absolute top-1/2 start-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <input ref={searchRef} type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={pt('Search in {title}', { title: g.title })} aria-label={pt('Search ##verb')} className={cn(control, 'w-full ps-9')} />
        </label>
        {/* Telefonda sıralama, favori ve durum "Süzgeç" düğmesinin arkasında; geniş ekranda yan yana. */}
        <button type="button" onClick={() => setMoreOpen((v) => !v)} aria-expanded={moreOpen} aria-label={pt('Filter and sort')}
          className={cn(control, 'relative grid w-10 place-items-center px-0 sm:hidden', moreOpen && 'border-[color:var(--c)] text-[color:var(--c)]')}>
          <SlidersHorizontal className="size-4" />
          {(favOnly || statusOnly !== 'all' || sort !== 'date') && <span className="absolute -top-1 -end-1 size-2.5 rounded-full border-2 border-background" style={{ background: 'var(--c)' }} />}
        </button>
        <div className={cn('order-last w-full flex-wrap items-center gap-2 sm:order-none sm:contents', moreOpen ? 'flex' : 'hidden')}>
        <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label={pt('Sort')} className={cn(control, 'flex-1 pe-8 sm:flex-none')}>
          <option value="date">{pt('Newest')}</option>
          {review && <option value="rating">{pt('Highest rated')}</option>}
          <option value="title">{pt('By name')}</option>
        </select>
        {review && (
          <button
            type="button"
            onClick={() => setFavOnly((v) => !v)}
            aria-pressed={favOnly}
            aria-label={pt('Favourites only')}
            className={cn(control, 'flex items-center gap-1.5', favOnly && 'border-[color:var(--c)] text-[color:var(--c)]')}
          >
            <Heart className="size-4" style={favOnly ? { fill: 'currentColor' } : undefined} /><span className="hidden sm:inline">{pt('Favourites')}</span>
          </button>
        )}
        {review && (
          <select value={statusOnly} onChange={(e) => setStatusOnly(e.target.value as Status | 'all')} aria-label={pt('Status')} className={cn(control, 'flex-1 pe-8 sm:flex-none')}>
            <option value="all">{pt('All statuses')}</option>
            <option value="done">{pt('Done')}</option>
            <option value="current">{pt('In progress')}</option>
            <option value="planned">{pt('On my list')}</option>
          </select>
        )}
        </div>
        <button type="button" onClick={() => (selecting ? stopSelecting() : setSelecting(true))} aria-pressed={selecting} className={cn(control, 'flex items-center gap-1.5', selecting && 'border-[color:var(--c)] text-[color:var(--c)]')}>
          <CheckSquare className="size-4" /><span className="hidden sm:inline">{selecting ? pt('Finish selecting') : pt('Select')}</span>
        </button>
        <div className="inline-flex rounded-lg bg-muted p-0.5" role="radiogroup" aria-label={pt('View')}>
          {([['grid', LayoutGrid, pt('Grid')], ['list', List, pt('List')]] as const).map(([v, Icon, label]) => (
            <button key={v} type="button" role="radio" aria-checked={view === v} aria-label={label} title={label} onClick={() => changeView(v)}
              className={cn('grid h-8 w-9 place-items-center rounded-md pointer-coarse:h-9', view === v ? 'bg-card text-foreground shadow-sm dark:bg-white/12' : 'text-muted-foreground hover:text-foreground')}>
              <Icon className="size-4" />
            </button>
          ))}
        </div>
      </div>

      {items.length === 0 ? (
        <div className="grid place-items-center rounded-2xl border border-dashed px-6 py-16 text-center">
          <p className="font-medium">{pt('No entries in this section yet.')}</p>
          <p className="mt-1 text-sm text-muted-foreground">{g.source ? pt('Just search and select: the cover and details are filled in for you.') : pt('Create the first entry with a title, cover and note.')}</p>
          <a className="btn mt-5" href={adm(`/entries/new?category=${g.id}`)}>{pt('Add entry')}</a>
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex items-center gap-3 rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
          {pt('No entries match this search.')}
          <button type="button" className="ms-auto inline-flex items-center gap-1 hover:text-foreground" onClick={() => { setQuery(''); setFavOnly(false); setStatusOnly('all'); }}><X className="size-3.5" />{pt('Clear filter')}</button>
        </div>
      ) : (
        <div className="grid gap-8">
          {sections.map((s) => (
            <section key={s.key} aria-label={s.label ?? undefined}>
              {s.label && (
                <h2 className="mb-3 flex items-baseline gap-2 text-sm font-semibold">
                  {s.label}<span className="tnum text-xs font-normal text-muted-foreground">{yearCounts.get(s.key)}</span>
                </h2>
              )}
              {view === 'grid' ? (
                <ul className={cn('grid gap-x-4 gap-y-6', 'grid-cols-2', g.square ? 'sm:grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))]' : 'sm:grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))]')}>
                  {s.items.map((it) => (
                    <li key={it.id} data-kayit={it.id} className={cn('group relative min-w-0 rounded-xl [content-visibility:auto] [contain-intrinsic-size:auto_18rem]', activeId === it.id && 'ring-2 ring-ring/60 ring-offset-4 ring-offset-background')}>
                      <a
                        href={adm(`/entries/${it.id}`)}
                        className="block no-underline"
                        role={selecting ? 'checkbox' : undefined}
                        aria-checked={selecting ? selected.has(it.id) : undefined}
                        onClick={selecting ? (e) => { e.preventDefault(); toggle(it.id); } : undefined}
                      >
                        <span className={cn('relative block overflow-hidden rounded-xl border bg-muted shadow-tile transition-transform duration-300 group-hover:-translate-y-0.5', g.square ? 'aspect-square' : 'aspect-[2/3]', selecting && selected.has(it.id) && 'ring-2 ring-[color:var(--c)] ring-offset-2 ring-offset-background')}>
                          {selecting && (
                            <span className={cn('absolute top-2 start-2 z-10 grid size-6 place-items-center rounded-md border-2 border-white/90 text-white shadow', selected.has(it.id) ? 'bg-[color:var(--c)]' : 'bg-black/40')} aria-hidden="true">
                              {selected.has(it.id) && <Check className="size-4" />}
                            </span>
                          )}
                          {it.status !== 'done' && <span className="absolute bottom-2 start-2 z-10 rounded-full bg-black/65 px-2 py-0.5 text-[0.7rem] font-medium text-white backdrop-blur-sm">{STATUS_LABEL[it.status]}</span>}
                          {it.image ? (
                            <img src={it.image} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
                          ) : (
                            <span className="grid size-full place-items-center p-3 text-center text-sm font-semibold text-muted-foreground" style={{ background: 'radial-gradient(120% 90% at 0% 0%, color-mix(in srgb, var(--c) 22%, transparent), transparent 70%)' }}>{it.title}</span>
                          )}
                        </span>
                        <span className="mt-2 block truncate text-sm font-medium">{it.title}</span>
                        <span className="block truncate text-xs text-muted-foreground">{[it.kind === 'series' ? pt('Series ##tv') : null, it.creator, it.year].filter(Boolean).join(' · ') || '—'}</span>
                      </a>
                      {review && <div className={cn('mt-1.5', selecting && 'pointer-events-none opacity-50')}><Rating value={it.rating} onChange={(v) => patch(it.id, { rating: v })} /></div>}
                      {review && !selecting && it.status !== 'done' && (
                        <button
                          type="button"
                          onClick={() => finish(it.id)}
                          aria-label={pt('{title}: mark as finished', { title: it.title })}
                          className="absolute top-2 start-2 flex h-8 items-center gap-1 rounded-full bg-black/45 pe-2.5 ps-2 text-xs font-medium text-white backdrop-blur-sm transition-opacity hover:bg-black/65 pointer-fine:sm:opacity-0 pointer-fine:sm:group-hover:opacity-100 pointer-fine:sm:focus-visible:opacity-100"
                        >
                          <Check className="size-3.5" />
                          {pt('Done')}
                        </button>
                      )}
                      <button
                        type="button"
                        hidden={selecting || !review}
                        onClick={() => patch(it.id, { favorite: !it.favorite })}
                        aria-pressed={it.favorite}
                        aria-label={it.favorite ? pt('Remove from favourites') : pt('Add to favourites')}
                        className={cn(
                          'absolute top-2 end-2 grid size-8 place-items-center rounded-full bg-black/45 text-white backdrop-blur-sm transition-opacity',
                          // Yalnızca farede üzerine gelince görünür; dokunmatik ekranda (tablet dahil) hep görünür.
                          it.favorite ? 'opacity-100' : 'opacity-100 pointer-fine:sm:opacity-0 pointer-fine:sm:group-hover:opacity-100 pointer-fine:sm:focus-visible:opacity-100',
                        )}
                      >
                        <Heart className="size-4" style={it.favorite ? { fill: 'var(--c)', color: 'var(--c)' } : undefined} />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <ul className="overflow-hidden rounded-2xl border bg-card shadow-tile">
                  {s.items.map((it) => (
                    <li key={it.id} data-kayit={it.id} className={cn('flex items-center gap-3.5 border-b px-4 py-2.5 last:border-b-0', selecting && selected.has(it.id) && 'bg-accent', activeId === it.id && 'ring-2 ring-ring/50 ring-inset')}>
                      {selecting && <input type="checkbox" checked={selected.has(it.id)} onChange={() => toggle(it.id)} aria-label={pt('Select {title}', { title: it.title })} className="size-4 shrink-0 accent-[color:var(--c)]" />}
                      <a href={adm(`/entries/${it.id}`)} className={cn('w-10 shrink-0 overflow-hidden rounded-md bg-muted', g.square ? 'aspect-square' : 'aspect-[2/3]')} tabIndex={-1} aria-hidden="true">
                        {it.image && <img src={it.image} alt="" loading="lazy" className="size-full object-cover" />}
                      </a>
                      <a href={adm(`/entries/${it.id}`)} className="min-w-0 flex-1 no-underline">
                        <span className="block truncate font-medium hover:underline hover:underline-offset-4">{it.title}</span>
                        <span className="block truncate text-[0.8125rem] text-muted-foreground">{[it.status !== 'done' ? STATUS_LABEL[it.status] : null, it.kind === 'series' ? pt('Series ##tv') : null, it.creator, it.year].filter(Boolean).join(' · ')}</span>
                      </a>
                      <span className="tnum hidden w-16 shrink-0 text-end text-xs text-muted-foreground sm:block">{day(it.consumedAt)}</span>
                      {review && it.status !== 'done' && !selecting && (
                        <button type="button" onClick={() => finish(it.id)} aria-label={pt('{title}: mark as finished', { title: it.title })} className="flex h-8 shrink-0 items-center gap-1 rounded-md border px-2 text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground">
                          <Check className="size-3.5" />
                          <span className="hidden sm:inline">{pt('Done')}</span>
                        </button>
                      )}
                      {review && <Rating value={it.rating} onChange={(v) => patch(it.id, { rating: v })} />}
                      {review && (
                        <button type="button" onClick={() => patch(it.id, { favorite: !it.favorite })} aria-pressed={it.favorite} aria-label={it.favorite ? pt('Remove from favourites') : pt('Add to favourites')} className="grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-accent">
                          <Heart className="size-4" style={it.favorite ? { fill: 'var(--c)', color: 'var(--c)' } : undefined} />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
          {filtered.length > limit && (
            <button type="button" onClick={() => setLimit((l) => l + PAGE)} className="btn ghost justify-self-center">
              <Rich text={pt('Show more <0>({v1})</0>', { v1: filtered.length - limit })} tags={[<span className="tnum text-muted-foreground" />]} />
            </button>
          )}
        </div>
      )}
      {/* Toplu işlem çubuğu */}
      {selecting && (
        <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-20 mt-6 flex flex-wrap items-center gap-2 rounded-xl border bg-background/95 p-2.5 shadow-lg backdrop-blur-md lg:bottom-3" role="region" aria-label={pt('Bulk actions')}>
          <span className="tnum px-1.5 text-sm font-medium">{pt('{size} selected', { size: selected.size })}</span>
          <Button variant="ghost" size="sm" onClick={() => setSelected(new Set(filtered.map((i) => i.id)))}>{pt('All visible ({filtered})', { filtered: filtered.length })}</Button>
          {selected.size > 0 && <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>{pt('Clear')}</Button>}
          <span className="ms-auto flex flex-wrap items-center gap-2">
            {busy && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
            {/* Var olan bir listeye ekler ya da seçilenlerden yeni liste açar. */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm" disabled={!selected.size || busy}><ListPlus />{pt('Add to a list')}</Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="max-h-72 w-64 overflow-y-auto">
                {lists.map((l) => (
                  <DropdownMenuItem key={l.id} onSelect={() => void addToList(l)}>
                    <span className="min-w-0 flex-1 truncate">{l.title}</span>
                    {!l.published && <span className="shrink-0 text-xs text-muted-foreground">{pt('Draft')}</span>}
                    <span className="tnum shrink-0 text-xs text-muted-foreground">{l.count}</span>
                  </DropdownMenuItem>
                ))}
                {lists.length > 0 && <DropdownMenuSeparator />}
                <DropdownMenuItem onSelect={makeList}><Plus />{pt('New list')}</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            {review && <Button variant="outline" size="sm" disabled={!selected.size || busy} onClick={() => bulk({ favorite: true }, pt('added to favourites'))}><Heart />{pt('Favourite')}</Button>}
            {review && <Button variant="outline" size="sm" disabled={!selected.size || busy} onClick={() => bulk({ favorite: false }, pt('removed from favourites'))}>{pt('Remove from favourites')}</Button>}
            {review && (
              <select
                value=""
                disabled={!selected.size || busy}
                onChange={(e) => e.target.value && bulk({ status: e.target.value as Status }, pt('status set to “{v1}”', { v1: STATUS_LABEL[e.target.value as Status] }))}
                aria-label={pt('Change status')}
                className={cn(control, 'h-8 pe-8 text-[0.8125rem]')}
              >
                <option value="">{pt('Change status…')}</option>
                <option value="done">{pt('Done')}</option>
                <option value="current">{pt('In progress')}</option>
                <option value="planned">{pt('On my list')}</option>
              </select>
            )}
            {others.length > 0 && (
              <select
                value=""
                disabled={!selected.size || busy}
                onChange={(e) => {
                  const target = others.find((c) => c.id === Number(e.target.value));
                  if (target) bulk({ categoryId: target.id }, pt('moved to “{title}”', { title: target.title }));
                }}
                aria-label={pt('Move to section')}
                className={cn(control, 'h-8 pe-8 text-[0.8125rem]')}
              >
                <option value="">{pt('Move to section…')}</option>
                {others.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
              </select>
            )}
            <span className="flex items-center gap-1">
              <input type="date" value={bulkDate} onChange={(e) => setBulkDate(e.target.value)} aria-label={pt('New date')} disabled={!selected.size || busy} className={cn(control, 'h-8 text-[0.8125rem]')} />
              <Button variant="outline" size="sm" disabled={!selected.size || !bulkDate || busy} onClick={() => bulk({ consumedAt: bulkDate }, pt('date changed'))}>{pt('Apply date')}</Button>
            </span>
            <Button variant="outline" size="sm" className="text-destructive hover:bg-destructive/10 hover:text-destructive" disabled={!selected.size || busy} onClick={() => setConfirmDelete(true)}><Trash2 />{pt('Delete')}</Button>
            <Button variant="ghost" size="icon-sm" onClick={stopSelecting} aria-label={pt('Finish selecting')}><X /></Button>
          </span>
        </div>
      )}

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{pt('Delete {size} {size|entry|entries}?', { size: selected.size })}</AlertDialogTitle>
            <AlertDialogDescription>{pt('The selected entries move to the trash and disappear from the site. You can restore them within 30 days under Entries → Deleted; after that they are permanently deleted with their notes and covers.')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>{pt('Cancel')}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={busy} onClick={(e) => { e.preventDefault(); bulkDelete(); }}>{pt('Move to the trash')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
