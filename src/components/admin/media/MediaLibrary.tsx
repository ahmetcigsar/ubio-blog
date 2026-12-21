import { panelTag, pt } from '@/lib/pt';
import { Rich } from '@/components/admin/Rich';
import { adm } from '../../../lib/admin-path';
import { timeZone, zoned } from '../../../lib/time';
import { api } from '@/components/admin/api';
import { useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { ArrowDown, ArrowUp, Check, CheckSquare, Download, Heart, Keyboard, LayoutGrid, List, ListMinus, ListPlus, Loader2, MessageSquareText, MoreHorizontal, Pencil, Plus, Search, SlidersHorizontal, Trash2, X } from 'lucide-react';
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
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/admin/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/admin/ui/dropdown-menu';
import { Segmented } from '@/components/admin/ui/segmented';
import { cn } from '@/lib/utils';
import { useListKeys } from '@/components/admin/useListKeys';
import { FLASH_KEY, type Cat, type Kind } from './kinds';
import { Rating } from './Rating';
import { statusMovesDate } from '@/lib/modules';
import { toInputDate } from '@/lib/format';

export interface LibraryItem {
  id: number;
  categoryId: number;
  kind: Kind;
  title: string;
  creator: string | null;
  year: number | null;
  rating: number | null;
  favorite: boolean;
  status: Status;
  times: number;
  consumedAt: string;
  createdAt: string;
  updatedAt: string;
  image: string | null;
  /** Notun başı (arama ve satır görünümü için). */
  note: string;
  /** Kaynaktan gelen türler (varsayılan dilde). */
  genres: string[];
  /** Bulunduğu liste sayısı. */
  lists: number;
  /** Notu var ama diğer dillerden birinde yok. */
  untranslated: boolean;
}
type Status = 'done' | 'current' | 'planned';
const STATUS_LABEL: Record<Status, string> = { get done() { return pt('Done'); }, get current() { return pt('In progress'); }, get planned() { return pt('On my list'); } };
type Sort = 'date' | 'rating' | 'title' | 'added' | 'edited' | 'year';
type View = 'grid' | 'list';
/** "İlgi isteyenler" süzgeci. */
type Need = 'cover' | 'note' | 'rating' | 'lists' | 'translation';
const PAGE = 60;
/** Son açılan liste adresi (süzgeçleriyle) ve kaydırma konumu: kayıttan dönünce aynı yere gelinir. */
export const LIST_URL_KEY = 'yonetim-kayit-liste';
/** Ekrandaki sıra: kayıt düzenleyicisindeki "önceki / sonraki kayıt" bununla gezinir. */
export const ORDER_KEY = 'yonetim-kayit-sira';
const SCROLL_KEY = 'yonetim-kayit-kaydirma';
const SORTS: Sort[] = ['date', 'rating', 'title', 'added', 'edited', 'year'];
const STATUSES: (Status | 'all')[] = ['all', 'done', 'current', 'planned'];
const NEEDS: Need[] = ['cover', 'note', 'rating', 'lists', 'translation'];
const NEED_LABEL: Record<Need, string> = {
  get cover() { return pt('No cover'); },
  get note() { return pt('No note'); },
  get rating() { return pt('No rating'); },
  get lists() { return pt('In no list'); },
  get translation() { return pt('Note not translated'); },
};

const norm = (s: string) => s.toLocaleLowerCase('tr').replace(/ı/g, 'i').normalize('NFD').replace(/[̀-ͯ]/g, '');
const yearOf = (iso: string) => Number(new Intl.DateTimeFormat('en', { year: 'numeric', timeZone: timeZone() }).format(new Date(iso)));
const day = (iso: string) => new Intl.DateTimeFormat(panelTag(), { day: 'numeric', month: 'short', timeZone: timeZone() }).format(new Date(iso));

/** Çoklu seçimde kayıt eklenebilecek liste. */
export interface ListChoice { id: number; title: string; count: number; published: boolean }
/** Adres satırındaki süzgeçler (bkz. entries/index.astro). */
export type LibraryFilters = Partial<Record<'q' | 'sort' | 'favorites' | 'status' | 'need' | 'year' | 'min' | 'genre', string | null>>;

/**
 * Kayıtların kapaklı ızgarası ya da satır listesi: arama (başlık, kişi, yıl, not, tür), sıralama, durum sekmeleri,
 * favori ve "ilgi isteyenler" süzgeçleri. Puan, favori ve "Bitti" yerinde değişir; satırdan hızlı düzenleme açılır.
 * `category` boşsa bütün bölümlerin kayıtları birlikte gösterilir.
 */
export default function MediaLibrary({ category, categories, items: initial, lists: initialLists = [], filters = {}, view: initialView = 'grid' }: { category: Cat | null; categories: Cat[]; items: LibraryItem[]; lists?: ListChoice[]; filters?: LibraryFilters; view?: View }) {
  const all = category === null;
  const catOf = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  // "Tümü"nde kartlar kendi bölümlerinin rengini ve biçimini alır.
  const g: Cat = category ?? { id: 0, title: pt('All sections'), tone: 'signal', square: false, review: categories.some((c) => c.review), creator: null, source: null, path: '', count: initial.length };
  const reviewOf = (it: LibraryItem) => catOf.get(it.categoryId)?.review ?? false;
  const squareOf = (it: LibraryItem) => catOf.get(it.categoryId)?.square ?? g.square;
  // Review modülü kapalı kategoride puan, favori ve durum yoktur.
  const review = g.review;
  const others = categories.filter((c) => c.id !== g.id);
  const [items, setItems] = useState(initial);
  const [lists, setLists] = useState(initialLists);
  // Süzgeçler adres satırında durur: yenileyince ya da kayıttan dönünce korunur. Sunucu da aynı değerlerle çizer.
  const [query, setQuery] = useState(() => filters.q ?? '');
  const [sort, setSort] = useState<Sort>(() => (SORTS.includes(filters.sort as Sort) ? (filters.sort as Sort) : 'date'));
  const [favOnly, setFavOnly] = useState(() => filters.favorites === '1');
  const [need, setNeed] = useState<Need | ''>(() => (NEEDS.includes(filters.need as Need) ? (filters.need as Need) : ''));
  const [yearOnly, setYearOnly] = useState(() => filters.year ?? '');
  const [minRating, setMinRating] = useState(() => Number(filters.min) || 0);
  const [genre, setGenre] = useState(() => filters.genre ?? '');
  const [moreOpen, setMoreOpen] = useState(false);
  const [view, setView] = useState<View>(initialView);
  const [limit, setLimit] = useState(PAGE);
  const [statusOnly, setStatusOnly] = useState<Status | 'all'>(() => (STATUSES.includes(filters.status as Status) ? (filters.status as Status) : 'all'));
  // Toplu işlem: "Seç" açıkken karta tıklamak kaydı açmak yerine seçer; Shift ile aralık seçilir.
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(() => new Set());
  const anchor = useRef<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [dateOpen, setDateOpen] = useState(false);
  const [bulkDate, setBulkDate] = useState('');
  const [editing, setEditing] = useState<LibraryItem | null>(null);
  const [keysOpen, setKeysOpen] = useState(false);

  useEffect(() => {
    // Eski sürümün yerel tercihi çereze taşınır (sunucu ilk çizimde kullanır).
    const old = localStorage.getItem('yonetim-kayit-gorunum');
    if (old === 'list' || old === 'grid') {
      localStorage.removeItem('yonetim-kayit-gorunum');
      if (old !== initialView) changeView(old);
    }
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => setLimit(PAGE), [query, sort, favOnly, statusOnly, need, yearOnly, minRating, genre]);
  useEffect(() => {
    const url = new URL(location.href);
    const set = (k: string, v: string | null) => (v ? url.searchParams.set(k, v) : url.searchParams.delete(k));
    // Bölüm her zaman adreste: kayıttan dönerken hangi bölümün listesi olduğu buradan anlaşılır.
    set('category', all ? 'all' : String(g.id));
    set('q', query.trim() || null);
    set('sort', sort === 'date' ? null : sort);
    set('favorites', favOnly ? '1' : null);
    set('status', statusOnly === 'all' ? null : statusOnly);
    set('need', need || null);
    set('year', yearOnly || null);
    set('min', minRating ? String(minRating) : null);
    set('genre', genre || null);
    history.replaceState(null, '', url);
    sessionStorage.setItem(LIST_URL_KEY, url.pathname + url.search);
  }, [query, sort, favOnly, statusOnly, need, yearOnly, minRating, genre, g.id, all]);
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

  // Durum sekmelerinin sayıları: diğer süzgeçlerden bağımsız, bölümdeki bütün kayıtlar.
  const statusCounts = useMemo(() => {
    const m: Record<Status | 'all', number> = { all: items.length, done: 0, current: 0, planned: 0 };
    for (const i of items) m[i.status]++;
    return m;
  }, [items]);
  const years = useMemo(() => [...new Set(items.map((i) => String(yearOf(i.consumedAt))))].sort().reverse(), [items]);
  const genres = useMemo(() => {
    const m = new Map<string, number>();
    for (const i of items) for (const x of i.genres) m.set(x, (m.get(x) ?? 0) + 1);
    return [...m].sort((a, b) => b[1] - a[1]).map(([x]) => x);
  }, [items]);
  const needs = (i: LibraryItem): Record<Need, boolean> => ({
    cover: !i.image,
    note: !i.note.trim(),
    rating: reviewOf(i) && i.status === 'done' && !i.rating,
    lists: i.lists === 0,
    translation: i.untranslated,
  });

  const filtered = useMemo(() => {
    const q = norm(query.trim());
    const list = items.filter(
      (i) =>
        (!favOnly || i.favorite) &&
        (statusOnly === 'all' || i.status === statusOnly) &&
        (!need || needs(i)[need]) &&
        (!yearOnly || String(yearOf(i.consumedAt)) === yearOnly) &&
        (!minRating || (i.rating ?? 0) >= minRating) &&
        (!genre || i.genres.includes(genre)) &&
        (!q || norm(`${i.title} ${i.creator ?? ''} ${i.year ?? ''} ${i.note} ${i.genres.join(' ')}`).includes(q)),
    );
    if (sort === 'rating') list.sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || b.consumedAt.localeCompare(a.consumedAt));
    else if (sort === 'title') list.sort((a, b) => a.title.localeCompare(b.title, panelTag()));
    else if (sort === 'added') list.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id);
    else if (sort === 'edited') list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || b.id - a.id);
    else if (sort === 'year') list.sort((a, b) => (b.year ?? 0) - (a.year ?? 0) || a.title.localeCompare(b.title, panelTag()));
    else list.sort((a, b) => b.consumedAt.localeCompare(a.consumedAt) || b.id - a.id);
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, query, sort, favOnly, statusOnly, need, yearOnly, minRating, genre]);
  // Düzenleyicideki önceki / sonraki kayıt için ekrandaki sıra.
  useEffect(() => sessionStorage.setItem(ORDER_KEY, JSON.stringify(filtered.slice(0, 2000).map((i) => i.id))), [filtered]);
  const filtersOn = favOnly || statusOnly !== 'all' || Boolean(need) || Boolean(yearOnly) || minRating > 0 || Boolean(genre);
  const clearFilters = () => {
    setQuery('');
    setFavOnly(false);
    setStatusOnly('all');
    setNeed('');
    setYearOnly('');
    setMinRating(0);
    setGenre('');
  };

  /** Seçer ya da seçimi kaldırır; Shift basılıysa son tıklanandan buna kadar olan hepsi aynı duruma geçer. */
  const toggle = (id: number, range = false) =>
    setSelected((prev) => {
      const next = new Set(prev);
      const on = !next.has(id);
      const ids = shown.map((i) => i.id);
      const [a, b] = [ids.indexOf(anchor.current ?? -1), ids.indexOf(id)];
      if (range && a >= 0 && b >= 0) for (const x of ids.slice(Math.min(a, b), Math.max(a, b) + 1)) on ? next.add(x) : next.delete(x);
      else on ? next.add(id) : next.delete(id);
      anchor.current = id;
      return next;
    });
  const pickWithMouse = (e: ReactMouseEvent, id: number) => {
    e.preventDefault();
    toggle(id, e.shiftKey);
  };
  // Klavye: j/k kayıtta gezinir, ↵ ya da o açar, x seçer (Shift ile aralık), e hızlı düzenler, / aramaya gider, Esc seçimi bitirir.
  const shown = filtered.slice(0, limit);
  const searchRef = useRef<HTMLInputElement>(null);
  const cursorRef = useRef(-1);
  const { cursor } = useListKeys({
    items: shown,
    enabled: !confirmDelete && !editing && !dateOpen && !keysOpen,
    rowSelector: (it) => `[data-kayit="${it.id}"]`,
    onOpen: (it) => (location.href = adm(`/entries/${it.id}`)),
    onToggle: (it, range) => (setSelecting(true), toggle(it.id, range)),
    onClear: () => stopSelecting(),
    onSearch: () => searchRef.current?.focus(),
    extra: (key): boolean => {
      const at = cursorRef.current;
      if (key === 'e' && at >= 0 && shown[at]) return setEditing(shown[at]!), true;
      if (key === '?') return setKeysOpen(true), true;
      return false;
    },
  });
  cursorRef.current = cursor;
  const activeId = cursor >= 0 ? shown[cursor]?.id : undefined;

  const stopSelecting = () => {
    setSelecting(false);
    setSelected(new Set());
    setBulkDate('');
    anchor.current = null;
  };
  /** Seçili kayıtlara aynı değişikliği uygular; sunucu onaylayınca liste yerinde güncellenir. */
  const bulk = async (change: { favorite?: boolean; status?: Status; consumedAt?: string; categoryId?: number; rating?: number | null }, done: string) => {
    const ids = [...selected];
    if (!ids.length || busy) return;
    setBusy(true);
    try {
      const json = await api('/api/admin/entry', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids, ...change }) });
      const { consumedAt, categoryId, ...rest } = change;
      // Başka kategoriye taşınan kayıtlar bu listeden çıkar ("Tümü"nde yerinde kalır, bölümü değişir).
      if (categoryId && !all) setItems((list) => list.filter((i) => !selected.has(i.id)));
      else if (categoryId) setItems((list) => list.map((i) => (selected.has(i.id) ? { ...i, categoryId } : i)));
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
  /** Seçilenler, ekrandaki sırayla (görünmeyen seçililer sonda). */
  const selectedInOrder = () => {
    const ids = filtered.filter((i) => selected.has(i.id)).map((i) => i.id);
    for (const id of selected) if (!ids.includes(id)) ids.push(id);
    return ids;
  };
  /** Seçilenleri var olan bir listenin sonuna ekler (ekrandaki sırayla); zaten listede olanlar yerinde kalır. */
  const addToList = async (list: ListChoice) => {
    const ids = selectedInOrder();
    if (!ids.length || busy) return;
    setBusy(true);
    try {
      const json = await api<{ added: number; already: number }>('/api/admin/list', { method: 'PATCH', json: { action: 'add', id: list.id, ids } });
      setLists((all) => all.map((l) => (l.id === list.id ? { ...l, count: l.count + json.added } : l)));
      setItems((all) => all.map((i) => (selected.has(i.id) ? { ...i, lists: i.lists + (json.added ? 1 : 0) } : i)));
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
  /** Seçilenleri bir listeden çıkarır (listede olmayanlar yok sayılır). */
  const removeFromList = async (list: ListChoice) => {
    const ids = selectedInOrder();
    if (!ids.length || busy) return;
    setBusy(true);
    try {
      const json = await api<{ count: number }>('/api/admin/list', { method: 'PATCH', json: { action: 'remove', id: list.id, ids } });
      setLists((all) => all.map((l) => (l.id === list.id ? { ...l, count: Math.max(0, l.count - json.count) } : l)));
      toast.success(pt('{n} {n|entry|entries} removed from “{title}”', { n: json.count, title: list.title }));
      stopSelecting();
    } catch (e) {
      toast.error((e as Error).message || pt('The change could not be saved.'));
    } finally {
      setBusy(false);
    }
  };
  const exportCsv = () => {
    const a = document.createElement('a');
    a.href = `/api/admin/entry?export=csv&ids=${selectedInOrder().join(',')}`;
    a.download = '';
    a.click();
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
    if (sort !== 'date') return [{ key: 'all', label: null as string | null, items: shown }];
    const out: { key: string; label: string | null; items: LibraryItem[] }[] = [];
    for (const it of shown) {
      const y = String(yearOf(it.consumedAt));
      const last = out.at(-1);
      if (last?.key === y) last.items.push(it);
      else out.push({ key: y, label: y, items: [it] });
    }
    return out;
  }, [shown, sort]);
  const yearCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const it of filtered) m.set(String(yearOf(it.consumedAt)), (m.get(String(yearOf(it.consumedAt))) ?? 0) + 1);
    return m;
  }, [filtered]);
  /** Yıl gezgini: o yıla kadar olan kayıtlar yüklenir, sonra başlığına kaydırılır. */
  const jumpTo = (y: string) => {
    const at = filtered.findIndex((i) => String(yearOf(i.consumedAt)) === y);
    if (at < 0) return;
    if (at >= limit) setLimit(Math.ceil((at + 1) / PAGE) * PAGE);
    requestAnimationFrame(() => requestAnimationFrame(() => document.getElementById(`yil-${y}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })));
  };

  const patch = async (id: number, change: Partial<Pick<LibraryItem, 'rating' | 'favorite' | 'note' | 'status'>> & { consumedAt?: string }, quiet = false) => {
    const before = items.find((i) => i.id === id);
    if (!before) return false;
    // Tarih verilmeden durum değişirse sunucu tarihi bugüne çeker (bkz. statusMovesDate); liste de aynısını gösterir.
    const moved = change.status && !change.consumedAt && statusMovesDate(before.status, change.status);
    const local = { ...change, ...(change.consumedAt ? { consumedAt: zoned(`${change.consumedAt}T12:00:00`).toISOString() } : moved ? { consumedAt: new Date().toISOString() } : {}) };
    setItems((list) => list.map((i) => (i.id === id ? { ...i, ...local } : i)));
    try {
      const res = await fetch(`/api/admin/entry?id=${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(change) });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error);
      if (!quiet && 'favorite' in change) toast(change.favorite ? pt('{title} added to favourites', { title: before.title }) : pt('{title} removed from favourites', { title: before.title }));
      return true;
    } catch (e) {
      setItems((list) => list.map((i) => (i.id === id ? before : i)));
      toast.error((e as Error).message || pt('The change could not be saved.'));
      return false;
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
  function changeView(v: View) {
    setView(v);
    document.cookie = `kayit-gorunum=${v}; path=/; max-age=31536000; samesite=lax`;
  }
  /** Satır görünümünde sütun başlığına tıklamak o sütuna göre sıralar. */
  const SortHead = ({ by, children, className }: { by: Sort; children: React.ReactNode; className?: string }) => (
    <button type="button" onClick={() => setSort(by === sort && by !== 'date' ? 'date' : by)} aria-pressed={sort === by} className={cn('inline-flex items-center gap-1 hover:text-foreground', sort === by && 'text-foreground', className)}>
      {children}{sort === by && (by === 'title' ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />)}
    </button>
  );

  const control = 'h-10 sm:h-9 rounded-md border border-input bg-card px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25';
  const tone = (it: LibraryItem) => (all ? { ['--c' as string]: `var(--${catOf.get(it.categoryId)?.tone ?? 'signal'})` } : undefined);
  const metaOf = (it: LibraryItem) => [all ? catOf.get(it.categoryId)?.title : null, it.kind === 'series' ? pt('Series ##tv') : null, it.creator, it.year].filter(Boolean).join(' · ');

  return (
    <div style={{ ['--c' as string]: `var(--${g.tone})` }}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <label className="relative min-w-0 flex-1 sm:min-w-48">
          <Search className="pointer-events-none absolute top-1/2 start-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <input ref={searchRef} type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={pt('Search in {title}', { title: g.title })} aria-label={pt('Search ##verb')} className={cn(control, 'w-full ps-9')} />
        </label>
        {/* Telefonda sıralama ve süzgeçler "Süzgeç" düğmesinin arkasında; geniş ekranda yan yana. */}
        <button type="button" onClick={() => setMoreOpen((v) => !v)} aria-expanded={moreOpen} aria-label={pt('Filter and sort')}
          className={cn(control, 'relative grid w-10 place-items-center px-0 sm:hidden', moreOpen && 'border-[color:var(--c)] text-[color:var(--c)]')}>
          <SlidersHorizontal className="size-4" />
          {(filtersOn || sort !== 'date') && <span className="absolute -top-1 -end-1 size-2.5 rounded-full border-2 border-background" style={{ background: 'var(--c)' }} />}
        </button>
        <div className={cn('order-last w-full flex-wrap items-center gap-2 sm:order-none sm:contents', moreOpen ? 'flex' : 'hidden')}>
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label={pt('Sort')} className={cn(control, 'flex-1 pe-8 sm:flex-none')}>
            <option value="date">{pt('Newest')}</option>
            {review && <option value="rating">{pt('Highest rated')}</option>}
            <option value="title">{pt('By name')}</option>
            {review && <option value="year">{pt('Release year')}</option>}
            <option value="added">{pt('Recently added')}</option>
            <option value="edited">{pt('Recently edited')}</option>
          </select>
          {review && (
            <button type="button" onClick={() => setFavOnly((v) => !v)} aria-pressed={favOnly} aria-label={pt('Favourites only')}
              className={cn(control, 'flex items-center gap-1.5', favOnly && 'border-[color:var(--c)] text-[color:var(--c)]')}>
              <Heart className="size-4" style={favOnly ? { fill: 'currentColor' } : undefined} /><span className="hidden sm:inline">{pt('Favourites')}</span>
            </button>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" className={cn(control, 'flex items-center gap-1.5', (need || yearOnly || minRating || genre) && 'border-[color:var(--c)] text-[color:var(--c)]')}>
                <SlidersHorizontal className="size-4" /><span>{pt('Filter')}</span>
                {(need || yearOnly || minRating || genre) && <span className="tnum text-xs">{[need, yearOnly, minRating, genre].filter(Boolean).length}</span>}
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="max-h-[70dvh] w-60 overflow-y-auto">
              <DropdownMenuLabel>{pt('Needs attention')}</DropdownMenuLabel>
              {NEEDS.filter((n) => n !== 'rating' || review).map((n) => (
                <DropdownMenuItem key={n} onSelect={() => setNeed(need === n ? '' : n)}>
                  <span className="flex-1">{NEED_LABEL[n]}</span>
                  <span className="tnum text-xs text-muted-foreground">{items.filter((i) => needs(i)[n]).length}</span>
                  {need === n && <Check />}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>{yearOnly ? pt('Year: {year}', { year: yearOnly }) : pt('Year')}</DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="max-h-72 overflow-y-auto">
                  <DropdownMenuItem onSelect={() => setYearOnly('')}>{pt('Every year')}{!yearOnly && <Check className="ms-auto" />}</DropdownMenuItem>
                  {years.map((y) => <DropdownMenuItem key={y} onSelect={() => setYearOnly(y)}><span className="tnum flex-1">{y}</span>{yearOnly === y && <Check />}</DropdownMenuItem>)}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
              {review && (
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>{minRating ? pt('Rating: {stars} and above', { stars: (minRating / 2).toLocaleString(panelTag()) }) : pt('Rating')}</DropdownMenuSubTrigger>
                  <DropdownMenuSubContent>
                    <DropdownMenuItem onSelect={() => setMinRating(0)}>{pt('Any rating')}{!minRating && <Check className="ms-auto" />}</DropdownMenuItem>
                    {[10, 9, 8, 7, 6].map((r) => <DropdownMenuItem key={r} onSelect={() => setMinRating(r)}><span className="tnum flex-1">{pt('{stars} and above', { stars: (r / 2).toLocaleString(panelTag()) })}</span>{minRating === r && <Check />}</DropdownMenuItem>)}
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
              )}
              {genres.length > 0 && (
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>{genre ? pt('Genre: {genre}', { genre }) : pt('Genre')}</DropdownMenuSubTrigger>
                  <DropdownMenuSubContent className="max-h-72 overflow-y-auto">
                    <DropdownMenuItem onSelect={() => setGenre('')}>{pt('Every genre')}{!genre && <Check className="ms-auto" />}</DropdownMenuItem>
                    {genres.map((x) => <DropdownMenuItem key={x} onSelect={() => setGenre(x)}><span className="flex-1">{x}</span>{genre === x && <Check />}</DropdownMenuItem>)}
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
              )}
              {filtersOn && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={clearFilters}><X />{pt('Clear filter')}</DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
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

      {review && items.length > 0 && (
        <div className="-mx-1 mb-5 overflow-x-auto px-1 [scrollbar-width:none]">
          <Segmented label={pt('Status')} value={statusOnly} onChange={setStatusOnly}
            options={STATUSES.map((s) => ({ value: s, label: <>{s === 'all' ? pt('All') : STATUS_LABEL[s]}<span className="tnum text-xs text-muted-foreground">{statusCounts[s]}</span></> }))} />
        </div>
      )}
      {(need || yearOnly || minRating > 0 || genre) && (
        <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
          {[
            need && { key: 'need', label: NEED_LABEL[need], clear: () => setNeed('') },
            yearOnly && { key: 'year', label: yearOnly, clear: () => setYearOnly('') },
            minRating > 0 && { key: 'min', label: pt('{stars} and above', { stars: (minRating / 2).toLocaleString(panelTag()) }), clear: () => setMinRating(0) },
            genre && { key: 'genre', label: genre, clear: () => setGenre('') },
          ].filter((x): x is { key: string; label: string; clear: () => void } => Boolean(x)).map((f) => (
            <button key={f.key} type="button" onClick={f.clear} className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[color:var(--c)]/50 bg-[color:var(--c)]/8 px-3 text-[0.8125rem]" aria-label={pt('Remove filter: {label}', { label: f.label })}>
              {f.label}<X className="size-3.5" />
            </button>
          ))}
          <span className="tnum text-xs text-muted-foreground">{pt('{n} {n|entry|entries}', { n: filtered.length })}</span>
        </div>
      )}

      {items.length === 0 ? (
        <div className="grid place-items-center rounded-2xl border border-dashed px-6 py-16 text-center">
          <p className="font-medium">{pt('No entries in this section yet.')}</p>
          <p className="mt-1 text-sm text-muted-foreground">{g.source ? pt('Just search and select: the cover and details are filled in for you.') : pt('Create the first entry with a title, cover and note.')}</p>
          {!all && <a className="btn mt-5" href={adm(`/entries/new?category=${g.id}`)}>{pt('Add entry')}</a>}
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
          {pt('No entries match this search.')}
          <span className="ms-auto flex flex-wrap items-center gap-3">
            {!all && query.trim() && categories.length > 1 && <a href={adm(`/entries?category=all&q=${encodeURIComponent(query.trim())}`)} className="inline-flex items-center gap-1 hover:text-foreground"><Search className="size-3.5" />{pt('Search all sections')}</a>}
            <button type="button" className="inline-flex items-center gap-1 hover:text-foreground" onClick={clearFilters}><X className="size-3.5" />{pt('Clear filter')}</button>
          </span>
        </div>
      ) : (
        <div className="grid gap-8">
          {sort === 'date' && yearCounts.size > 2 && (
            <nav className="-mx-1 -mb-4 flex gap-1 overflow-x-auto px-1 pb-1 [scrollbar-width:none]" aria-label={pt('Jump to a year')}>
              {[...yearCounts].map(([y, n]) => (
                <button key={y} type="button" onClick={() => jumpTo(y)} className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-medium text-muted-foreground hover:text-foreground">
                  <span className="tnum">{y}</span><span className="tnum font-normal opacity-70">{n}</span>
                </button>
              ))}
            </nav>
          )}
          {sections.map((s) => (
            <section key={s.key} aria-label={s.label ?? undefined} id={s.label ? `yil-${s.key}` : undefined} className="scroll-mt-20">
              {s.label && (
                <h2 className="mb-3 flex items-baseline gap-2 text-sm font-semibold">
                  {s.label}<span className="tnum text-xs font-normal text-muted-foreground">{yearCounts.get(s.key)}</span>
                </h2>
              )}
              {view === 'grid' ? (
                <ul className={cn('grid gap-x-4 gap-y-6', 'grid-cols-2', g.square ? 'sm:grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))]' : 'sm:grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))]')}>
                  {s.items.map((it) => {
                    const r = reviewOf(it);
                    return (
                      <li key={it.id} data-kayit={it.id} style={tone(it)} className={cn('group relative min-w-0 rounded-xl [content-visibility:auto] [contain-intrinsic-size:auto_18rem]', activeId === it.id && 'ring-2 ring-ring/60 ring-offset-4 ring-offset-background')}>
                        <a
                          href={adm(`/entries/${it.id}`)}
                          className="block no-underline"
                          role={selecting ? 'checkbox' : undefined}
                          aria-checked={selecting ? selected.has(it.id) : undefined}
                          onClick={selecting ? (e) => pickWithMouse(e, it.id) : undefined}
                        >
                          <span className={cn('relative block overflow-hidden rounded-xl border bg-muted shadow-tile transition-transform duration-300 group-hover:-translate-y-0.5', squareOf(it) ? 'aspect-square' : 'aspect-[2/3]', selecting && selected.has(it.id) && 'ring-2 ring-[color:var(--c)] ring-offset-2 ring-offset-background')}>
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
                          <span className="block truncate text-xs text-muted-foreground">{metaOf(it) || '—'}</span>
                        </a>
                        {r && <div className={cn('mt-1.5', selecting && 'pointer-events-none opacity-50')}><Rating value={it.rating} onChange={(v) => patch(it.id, { rating: v })} /></div>}
                        {r && !selecting && it.status !== 'done' && (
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
                        <span className={cn('absolute top-2 end-2 flex flex-col gap-1.5', selecting && 'hidden')}>
                          {r && (
                            <button
                              type="button"
                              onClick={() => patch(it.id, { favorite: !it.favorite })}
                              aria-pressed={it.favorite}
                              aria-label={it.favorite ? pt('Remove from favourites') : pt('Add to favourites')}
                              className={cn(
                                'grid size-8 place-items-center rounded-full bg-black/45 text-white backdrop-blur-sm transition-opacity',
                                // Yalnızca farede üzerine gelince görünür; dokunmatik ekranda (tablet dahil) hep görünür.
                                it.favorite ? 'opacity-100' : 'opacity-100 pointer-fine:sm:opacity-0 pointer-fine:sm:group-hover:opacity-100 pointer-fine:sm:focus-visible:opacity-100',
                              )}
                            >
                              <Heart className="size-4" style={it.favorite ? { fill: 'var(--c)', color: 'var(--c)' } : undefined} />
                            </button>
                          )}
                          <button type="button" onClick={() => setEditing(it)} aria-label={pt('Quick edit: {title}', { title: it.title })} title={pt('Quick edit')}
                            className="grid size-8 place-items-center rounded-full bg-black/45 text-white opacity-0 backdrop-blur-sm transition-opacity pointer-coarse:hidden group-hover:opacity-100 focus-visible:opacity-100">
                            <Pencil className="size-3.5" />
                          </button>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <div className="overflow-hidden rounded-2xl border bg-card shadow-tile">
                  <div className="hidden items-center gap-3.5 border-b bg-muted/40 px-4 py-2 text-xs font-medium text-muted-foreground sm:flex" aria-hidden={false}>
                    {selecting && <span className="w-4" />}
                    <span className="w-10" />
                    <SortHead by="title" className="flex-1">{pt('Title')}</SortHead>
                    <span className="w-20 text-center">{pt('Lists')}</span>
                    <SortHead by="date" className="w-16 justify-end">{pt('Date')}</SortHead>
                    {review && <SortHead by="rating" className="w-[6.5rem] justify-end">{pt('Rating')}</SortHead>}
                    <span className="w-[4.5rem]" />
                  </div>
                  <ul>
                    {s.items.map((it) => {
                      const r = reviewOf(it);
                      return (
                        <li key={it.id} data-kayit={it.id} style={tone(it)} className={cn('flex items-center gap-3.5 border-b px-4 py-2.5 last:border-b-0', selecting && selected.has(it.id) && 'bg-accent', activeId === it.id && 'ring-2 ring-ring/50 ring-inset')}>
                          {selecting && <input type="checkbox" checked={selected.has(it.id)} onChange={() => undefined} onClick={(e) => { e.preventDefault(); toggle(it.id, e.shiftKey); }} aria-label={pt('Select {title}', { title: it.title })} className="size-4 shrink-0 accent-[color:var(--c)]" />}
                          <a href={adm(`/entries/${it.id}`)} className={cn('w-10 shrink-0 overflow-hidden rounded-md bg-muted', squareOf(it) ? 'aspect-square' : 'aspect-[2/3]')} tabIndex={-1} aria-hidden="true">
                            {it.image && <img src={it.image} alt="" loading="lazy" className="size-full object-cover" />}
                          </a>
                          <a href={adm(`/entries/${it.id}`)} className="min-w-0 flex-1 no-underline">
                            <span className="flex items-center gap-1.5">
                              <span className="truncate font-medium hover:underline hover:underline-offset-4">{it.title}</span>
                              {it.note.trim() && <MessageSquareText className="size-3.5 shrink-0 text-muted-foreground" aria-label={pt('Has a note')} />}
                              {it.times > 1 && <span className="tnum shrink-0 text-xs text-muted-foreground" title={pt('Times completed')}>×{it.times}</span>}
                            </span>
                            <span className="block truncate text-[0.8125rem] text-muted-foreground">{[it.status !== 'done' ? STATUS_LABEL[it.status] : null, metaOf(it)].filter(Boolean).join(' · ')}</span>
                          </a>
                          <span className="tnum hidden w-20 shrink-0 text-center text-xs text-muted-foreground sm:block" title={pt('Lists')}>{it.lists || '—'}</span>
                          <span className="tnum hidden w-16 shrink-0 text-end text-xs text-muted-foreground sm:block">{day(it.consumedAt)}</span>
                          {r && it.status !== 'done' && !selecting && (
                            <button type="button" onClick={() => finish(it.id)} aria-label={pt('{title}: mark as finished', { title: it.title })} className="flex h-8 shrink-0 items-center gap-1 rounded-md border px-2 text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground">
                              <Check className="size-3.5" />
                              <span className="hidden sm:inline">{pt('Done')}</span>
                            </button>
                          )}
                          {r ? <Rating value={it.rating} onChange={(v) => patch(it.id, { rating: v })} /> : review && <span className="hidden w-[6.5rem] sm:block" />}
                          {r && (
                            <button type="button" onClick={() => patch(it.id, { favorite: !it.favorite })} aria-pressed={it.favorite} aria-label={it.favorite ? pt('Remove from favourites') : pt('Add to favourites')} className="grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-accent">
                              <Heart className="size-4" style={it.favorite ? { fill: 'var(--c)', color: 'var(--c)' } : undefined} />
                            </button>
                          )}
                          {!selecting && (
                            <button type="button" onClick={() => setEditing(it)} aria-label={pt('Quick edit: {title}', { title: it.title })} title={pt('Quick edit')} className="grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground">
                              <Pencil className="size-3.5" />
                            </button>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </section>
          ))}
          {filtered.length > limit && (
            <button type="button" onClick={() => setLimit((l) => l + PAGE)} className="btn ghost justify-self-center">
              <Rich text={pt('Show more <0>({v1})</0>', { v1: filtered.length - limit })} tags={[<span className="tnum text-muted-foreground" />]} />
            </button>
          )}
          <button type="button" onClick={() => setKeysOpen(true)} className="hidden items-center gap-1.5 justify-self-center text-xs text-muted-foreground hover:text-foreground pointer-fine:inline-flex">
            <Keyboard className="size-3.5" />{pt('Keyboard shortcuts')} <kbd className="rounded border px-1 font-sans">?</kbd>
          </button>
        </div>
      )}
      {/* Toplu işlem çubuğu: sık kullanılanlar açıkta, gerisi "Diğer" menüsünde. */}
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
            {review && <Button variant="outline" size="sm" disabled={!selected.size || busy} onClick={() => bulk({ favorite: true }, pt('added to favourites'))}><Heart /><span className="hidden sm:inline">{pt('Favourite')}</span></Button>}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" disabled={!selected.size || busy}><MoreHorizontal />{pt('More')}</Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                {review && <DropdownMenuItem onSelect={() => bulk({ favorite: false }, pt('removed from favourites'))}><Heart />{pt('Remove from favourites')}</DropdownMenuItem>}
                {review && (
                  <DropdownMenuSub>
                    <DropdownMenuSubTrigger>{pt('Change status')}</DropdownMenuSubTrigger>
                    <DropdownMenuSubContent>
                      {(['done', 'current', 'planned'] as Status[]).map((s) => <DropdownMenuItem key={s} onSelect={() => bulk({ status: s }, pt('status set to “{v1}”', { v1: STATUS_LABEL[s] }))}>{STATUS_LABEL[s]}</DropdownMenuItem>)}
                    </DropdownMenuSubContent>
                  </DropdownMenuSub>
                )}
                {review && (
                  <DropdownMenuSub>
                    <DropdownMenuSubTrigger>{pt('Rate')}</DropdownMenuSubTrigger>
                    <DropdownMenuSubContent>
                      {[10, 9, 8, 7, 6, 5, 4, 3, 2].map((r) => <DropdownMenuItem key={r} onSelect={() => bulk({ rating: r }, pt('rated {stars}', { stars: (r / 2).toLocaleString(panelTag()) }))}><span className="tnum">{(r / 2).toLocaleString(panelTag())}</span> / 5</DropdownMenuItem>)}
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onSelect={() => bulk({ rating: null }, pt('rating removed'))}>{pt('Remove the rating')}</DropdownMenuItem>
                    </DropdownMenuSubContent>
                  </DropdownMenuSub>
                )}
                {others.length > 0 && (
                  <DropdownMenuSub>
                    <DropdownMenuSubTrigger>{pt('Move to section')}</DropdownMenuSubTrigger>
                    <DropdownMenuSubContent>
                      {others.map((c) => <DropdownMenuItem key={c.id} onSelect={() => bulk({ categoryId: c.id }, pt('moved to “{title}”', { title: c.title }))}><span className="size-1.5 rounded-full" style={{ background: `var(--${c.tone})` }} />{c.title}</DropdownMenuItem>)}
                    </DropdownMenuSubContent>
                  </DropdownMenuSub>
                )}
                <DropdownMenuItem onSelect={() => setDateOpen(true)}>{pt('Change date…')}</DropdownMenuItem>
                {lists.length > 0 && (
                  <DropdownMenuSub>
                    <DropdownMenuSubTrigger><ListMinus />{pt('Remove from a list')}</DropdownMenuSubTrigger>
                    <DropdownMenuSubContent className="max-h-72 w-60 overflow-y-auto">
                      {lists.map((l) => <DropdownMenuItem key={l.id} onSelect={() => void removeFromList(l)}><span className="min-w-0 flex-1 truncate">{l.title}</span><span className="tnum text-xs text-muted-foreground">{l.count}</span></DropdownMenuItem>)}
                    </DropdownMenuSubContent>
                  </DropdownMenuSub>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={exportCsv}><Download />{pt('Download as CSV')}</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button variant="outline" size="sm" className="text-destructive hover:bg-destructive/10 hover:text-destructive" disabled={!selected.size || busy} onClick={() => setConfirmDelete(true)} aria-label={pt('Delete')}><Trash2 /><span className="hidden sm:inline">{pt('Delete')}</span></Button>
            <Button variant="ghost" size="icon-sm" onClick={stopSelecting} aria-label={pt('Finish selecting')}><X /></Button>
          </span>
        </div>
      )}

      <Dialog open={dateOpen} onOpenChange={setDateOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogTitle>{pt('Change date')}</DialogTitle>
          <DialogDescription>{pt('The date of the {n} selected {n|entry|entries} changes to this day.', { n: selected.size })}</DialogDescription>
          <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); if (bulkDate) { setDateOpen(false); void bulk({ consumedAt: bulkDate }, pt('date changed')); } }}>
            <input type="date" value={bulkDate} onChange={(e) => setBulkDate(e.target.value)} aria-label={pt('New date')} autoFocus className={cn(control, 'w-full')} />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setDateOpen(false)}>{pt('Cancel')}</Button>
              <Button type="submit" disabled={!bulkDate}>{pt('Apply date')}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {editing && <QuickEdit key={editing.id} item={editing} review={reviewOf(editing)} onClose={() => setEditing(null)} onSave={async (change) => (await patch(editing.id, change, true)) && (toast.success(`${pt('Saved')}: ${editing.title}`), setEditing(null))} />}

      <Dialog open={keysOpen} onOpenChange={setKeysOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogTitle>{pt('Keyboard shortcuts')}</DialogTitle>
          <DialogDescription className="sr-only">{pt('Keyboard shortcuts')}</DialogDescription>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
            {([
              ['j / k', pt('Next / previous entry')],
              ['↵ / o', pt('Open the entry')],
              ['e', pt('Quick edit')],
              ['x', pt('Select (Shift: a range)')],
              ['/', pt('Search ##verb')],
              ['Esc', pt('Finish selecting')],
            ] as const).map(([k, v]) => (
              <div key={k} className="contents"><dt><kbd className="rounded border bg-muted px-1.5 py-0.5 font-sans text-xs">{k}</kbd></dt><dd className="text-muted-foreground">{v}</dd></div>
            ))}
          </dl>
        </DialogContent>
      </Dialog>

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

/** Satırdan hızlı düzenleme: durum, puan, tarih ve not; kayda girmeden. */
function QuickEdit({ item, review, onClose, onSave }: { item: LibraryItem; review: boolean; onClose: () => void; onSave: (change: { status?: Status; rating?: number | null; consumedAt?: string; note?: string }) => Promise<unknown> }) {
  const [status, setStatus] = useState<Status>(item.status);
  const [rating, setRating] = useState<number | null>(item.rating);
  const [date, setDate] = useState(toInputDate(new Date(item.consumedAt)));
  const [note, setNote] = useState(item.note);
  const [saving, setSaving] = useState(false);
  // Not 300 karakterden uzunsa listede yalnızca başı vardır: tam not düzenleyicide değişir.
  const longNote = item.note.length >= 300;
  const save = async () => {
    const change: { status?: Status; rating?: number | null; consumedAt?: string; note?: string } = {};
    if (review && status !== item.status) change.status = status;
    if (review && rating !== item.rating) change.rating = rating;
    if (date !== toInputDate(new Date(item.consumedAt))) change.consumedAt = date;
    if (!longNote && note !== item.note) change.note = note;
    if (!Object.keys(change).length) return onClose();
    setSaving(true);
    await onSave(change);
    setSaving(false);
  };
  const label = 'text-[0.8125rem] font-medium text-muted-foreground';
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogTitle className="pe-6">{pt('Quick edit: {title}', { title: item.title })}</DialogTitle>
        <DialogDescription className="sr-only">{pt('Status, rating, date and note')}</DialogDescription>
        <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); void save(); }} onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void save(); } }}>
          {review && (
            <div className="grid gap-1.5">
              <span className={label}>{pt('Status')}</span>
              <Segmented label={pt('Status')} value={status} onChange={setStatus} options={(['done', 'current', 'planned'] as Status[]).map((s) => ({ value: s, label: STATUS_LABEL[s] }))} />
            </div>
          )}
          <div className="flex flex-wrap gap-x-8 gap-y-4">
            {review && status !== 'planned' && <div className="grid gap-1.5"><span className={label}>{pt('Rating')}</span><Rating value={rating} onChange={setRating} size="lg" /></div>}
            <label className="grid gap-1.5"><span className={label}>{status === 'current' ? pt('Date started') : status === 'planned' ? pt('Date added') : pt('Date finished')}</span><input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="input h-9" /></label>
          </div>
          <label className="grid gap-1.5">
            <span className={label}>{pt('Short note')}</span>
            {longNote ? (
              <p className="text-sm text-muted-foreground">{pt('This note is long; edit it in the entry.')} <a href={adm(`/entries/${item.id}`)}>{pt('Open the entry')}</a></p>
            ) : (
              <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} rows={3} autoFocus className="input h-auto min-h-20 py-2 [field-sizing:content]" placeholder={pt('A sentence that stayed with you…')} />
            )}
          </label>
          <div className="flex items-center gap-2">
            <Button variant="ghost" asChild><a href={adm(`/entries/${item.id}`)}>{pt('All details')}</a></Button>
            <Button type="button" variant="ghost" className="ms-auto" onClick={onClose}>{pt('Cancel')}</Button>
            <Button type="submit" disabled={saving}>{saving && <Loader2 className="animate-spin" />}{pt('Save')}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
