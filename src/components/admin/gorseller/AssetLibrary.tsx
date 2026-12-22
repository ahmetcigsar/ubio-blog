import { adm } from '@/lib/admin-path';
import { panelTag, pt } from '@/lib/pt';
import { Rich } from '@/components/admin/Rich';
import { api } from '@/components/admin/api';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CheckSquare, ChevronDown, Download, FilePlus2, FileText, HardDrive, ImageOff, Link2, Loader2, Search, SquareX, Tag, Trash2, Undo2, Upload, WandSparkles, X } from 'lucide-react';
import { toast } from 'sonner';
import { BulkAction, BulkBar, BulkExtra } from '@/components/admin/BulkBar';
import { Button } from '@/components/admin/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/admin/ui/popover';
import { Segmented } from '@/components/admin/ui/segmented';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/admin/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/admin/ui/dropdown-menu';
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
import type { AdminLanguage } from '@/components/admin/LocaleTabs';
import { useListKeys } from '@/components/admin/useListKeys';
import { aiRequest } from '@/components/admin/post/ai';
import { defaultLocale } from '@/lib/locale';
import { cn } from '@/lib/utils';
import { AssetDetails } from './AssetDetails';
import { AssetGrid } from './AssetGrid';
import { FilterChips, FilterMenu, ViewMenu } from './FilterMenu';
import { PostPicker } from './PostPicker';
import { StorageDialog } from './StorageDialog';
import { TagsDialog } from './TagsDialog';
import { control, count, size, Thumb } from './shared';
import { isPicture, MEDIA_ACCEPT, type Asset, type Filter, type Filters, type Page, type Sort, type Trashed } from './types';
import { UploadTray, useUploads, type Job } from './uploads';
import { uploadFromUrl } from './upload';
import { saveLook, type Look } from './view';

/** Çöp kutusu da görünümlerin yanındadır; listesi ayrı gelir. */
type View = Filter | 'trash';
const LABELS: Record<View, string> = {
  get all() { return pt('All'); },
  get used() { return pt('In use'); },
  get unused() { return pt('Unused'); },
  get noalt() { return pt('No alt text'); },
  get dupes() { return pt('Copies'); },
  get trash() { return pt('Trash'); },
};
const EMPTY: Record<View, string> = {
  get all() { return pt('The library is empty.'); },
  get used() { return pt('No file is used on the site yet.'); },
  get unused() { return pt('No unused images.'); },
  get noalt() { return pt('Every image has alt text.'); },
  get dupes() { return pt('No file is in the library twice.'); },
  get trash() { return pt('The trash is empty.'); },
};
/** Ayrıntıların ızgaranın yanında duracağı en dar pencere. */
const DOCK = '(min-width: 1180px)';
type Removal = { ids: string[]; detach?: boolean } | { orphans: true } | { purge: string[] | 'all' };

/** Medya kütüphanesi: bütün görseller ve dosyalar, nerede kullanıldıkları, alt metinleri ve etiketleri; yükleme,
 *  düzenleme, yazıya ekleme, silme (çöp kutusu) ve depolama. */
export default function AssetLibrary({ initial, view: initialView, query: initialQuery, sort: initialSort, filters: initialFilters, look: initialLook, open: initialOpen = null, ai = false, orphans: initialOrphans = 0, languages = [], backup = null }: {
  initial: Page;
  view: View;
  query: string;
  sort: Sort;
  filters: Filters;
  look: Look;
  /** Ayrıntısı açık gelecek görsel (?open=). */
  open?: Asset | null;
  /** Yapay zekâ modülü açıksa alt metin ve etiket önerilir. */
  ai?: boolean;
  /** Bir günden eski ve hiçbir yerde kullanılmayan görsel sayısı: toplu temizlik için. */
  orphans?: number;
  languages?: AdminLanguage[];
  /** Görsel yedeğinin durumu; yedek deposu S3 değilse null. */
  backup?: { done: number; total: number } | null;
}) {
  const [page, setPage] = useState(initial);
  const [items, setItems] = useState(initial.items);
  const [view, setView] = useState<View>(initialView);
  const [sort, setSort] = useState<Sort>(initialSort);
  const [filters, setFilters] = useState(initialFilters);
  const [look, setLook] = useState(initialLook);
  const [query, setQuery] = useState(initialQuery);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState<Asset | null>(initialOpen);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [confirm, setConfirm] = useState<Removal | null>(null);
  const [orphans, setOrphans] = useState(initialOrphans);
  const [deleting, setDeleting] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [trash, setTrash] = useState<Trashed[] | null>(null);
  const [fromUrl, setFromUrl] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [dialog, setDialog] = useState<'storage' | 'tags' | null>(null);
  const [toPost, setToPost] = useState<Asset[] | null>(null);
  const [restoring, setRestoring] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  // Eski bir isteğin yanıtı yenisinin üzerine yazmasın.
  const turn = useRef(0);
  const first = useRef(true);
  // Shift ile aralık seçimi: son seçilen görsel.
  const anchor = useRef<string | null>(null);

  // Yükle düğmesi sayfa başlığının yanında durur (bkz. media.astro); ayrıntılar geniş ekranda ızgaranın yanındadır.
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [docked, setDocked] = useState<boolean | null>(null);
  useEffect(() => {
    setSlot(document.getElementById('medya-islemler'));
    const wide = window.matchMedia(DOCK);
    const update = () => setDocked(wide.matches);
    update();
    wide.addEventListener('change', update);
    return () => wide.removeEventListener('change', update);
  }, []);

  const load = useCallback(async (f: View, q: string, s: Sort, by: Filters, offset: number, limit = 48) => {
    const mine = ++turn.current;
    setLoading(true);
    try {
      if (f === 'trash') {
        const res = await api<{ items: Trashed[] }>('/api/admin/images?f=trash', {}, pt('The images could not be loaded.'));
        if (mine === turn.current) setTrash(res.items);
        return;
      }
      const p = new URLSearchParams({ f, sort: s, offset: String(offset), limit: String(limit) });
      if (q.trim()) p.set('q', q.trim());
      for (const [k, v] of Object.entries(by)) if (v) p.set(k, v);
      const next = await api<Page>(`/api/admin/images?${p}`, {}, pt('The images could not be loaded.'));
      if (mine !== turn.current) return;
      // Liste bu arada kaydıysa aynı görsel iki kez eklenmesin.
      setItems((prev) => (offset ? [...prev, ...next.items.filter((n) => !prev.some((o) => o.id === n.id))] : next.items));
      setPage(next);
    } catch (e) {
      if (mine === turn.current) toast.error((e as Error).message);
    } finally {
      if (mine === turn.current) setLoading(false);
    }
  }, []);
  /** Listeyi yerinde tazeler: kaydırılmış sayfada görünen görseller kaybolmasın diye o kadar satır istenir. */
  const reload = () => load(view, query, sort, filters, 0, Math.min(96, Math.max(48, items.length)));
  const reloadRef = useRef(reload);
  reloadRef.current = reload;
  // Sayfa çöp kutusu görünümüyle açıldıysa listesi ayrıca istenir.
  useEffect(() => {
    if (initialView === 'trash') void load('trash', '', sort, filters, 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /** Görünüm sayıları ve etiketler; küçük değişikliklerden sonra listeye dokunmadan tazelenir. */
  const recount = async () => {
    const next = await api<Page>('/api/admin/images?limit=1').catch(() => null);
    if (next) setPage((p) => ({ ...p, counts: next.counts, tags: next.tags, bytes: next.bytes, trash: next.trash }));
  };

  const stopSelecting = () => {
    setSelecting(false);
    setSelected(new Set());
    anchor.current = null;
  };

  // Görünüm, sıra, süzgeçler ve arama adres satırında durur; sunucu ilk sayfayı aynı değerlerle çizer.
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const url = new URL(location.href);
    const set = (key: string, value: string, standard = '') => (value && value !== standard ? url.searchParams.set(key, value) : url.searchParams.delete(key));
    set('filter', view, 'all');
    set('sort', sort, 'new');
    set('q', query.trim());
    for (const [k, v] of Object.entries(filters)) set(k, v);
    history.replaceState(null, '', url);
    stopSelecting();
    const t = setTimeout(() => void load(view, query, sort, filters, 0), query ? 250 : 0);
    return () => clearTimeout(t);
  }, [view, query, sort, filters, load]);
  // Açık ayrıntı da adreste durur: sayfa yenilenince ya da paylaşılınca aynı görsel açılır.
  useEffect(() => {
    const url = new URL(location.href);
    if (open) url.searchParams.set('open', open.id);
    else url.searchParams.delete('open');
    if (url.href !== location.href) history.replaceState(null, '', url);
  }, [open?.id]);

  // Listenin sonuna yaklaşınca sıradaki sayfa kendiliğinden gelir; düğme gözlemci çalışmazsa diye durur.
  const more = useRef<HTMLDivElement>(null);
  const next = () => load(view, query, sort, filters, items.length);
  const nextRef = useRef(next);
  nextRef.current = next;
  useEffect(() => {
    const el = more.current;
    if (!el || loading) return;
    const io = new IntersectionObserver((seen) => seen.some((s) => s.isIntersecting) && void nextRef.current(), { rootMargin: '600px' });
    io.observe(el);
    return () => io.disconnect();
  }, [page.more, loading, items.length, view]);

  /** Görseli seçer ya da bırakır; `range` ile son seçilenden buna kadar olanların hepsi seçilir. */
  const toggle = (a: Asset, range = false) => {
    setSelecting(true);
    const at = items.findIndex((i) => i.id === a.id);
    // Güncelleme işlevi sonradan çalışır: aralığın başı şimdi okunur. Seçim yokken Shift açık görselden başlar.
    const from = items.findIndex((i) => i.id === (anchor.current ?? open?.id));
    setSelected((prev) => {
      const list = new Set(prev);
      if (range && from >= 0 && at >= 0) for (const i of items.slice(Math.min(from, at), Math.max(from, at) + 1)) list.add(i.id);
      else if (list.has(a.id)) list.delete(a.id);
      else list.add(a.id);
      return list;
    });
    anchor.current = a.id;
  };

  // --- Yükleme ---
  const settled = (jobs: Job[]) => {
    const done = jobs.filter((j) => j.state === 'done');
    const same = jobs.filter((j) => j.state === 'same');
    if (done.length) toast.success(pt('{added} {added|file|files} uploaded. Don’t forget to add alt text.', { added: done.length }));
    if (same.length) toast.info(pt('{same} {same|file was|files were} already in the library and {same|was|were} not stored again.', { same: same.length }));
    // Tek dosya yüklendiyse ayrıntısı açılır (alt metni hemen yazılsın); çok dosyada tepsi açık kalır.
    if (jobs.length === 1 && jobs[0]!.asset) {
      setOpen(jobs[0]!.asset);
      uploads.clear();
    }
    void reloadRef.current();
  };
  const uploads = useUploads(settled);
  const enqueueRef = useRef(uploads.add);
  enqueueRef.current = uploads.add;
  // Panodan yapıştırma: ekran görüntüsü ya da kopyalanan dosya doğrudan yüklenir (yazı alanında ve pencere açıkken değil).
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const t = e.target as HTMLElement | null;
      if ((t && /^(INPUT|TEXTAREA)$/.test(t.tagName)) || document.querySelector('[role="dialog"],[role="alertdialog"]')) return;
      const files = [...(e.clipboardData?.files ?? [])];
      if (!files.length) return;
      e.preventDefault();
      enqueueRef.current(files);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, []);
  const importUrl = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!fromUrl?.trim()) return;
    setImporting(true);
    try {
      const res = await uploadFromUrl(fromUrl.trim());
      setFromUrl(null);
      if (res.duplicate) toast.info(pt('This image was already in the library.'));
      await reload();
      setOpen(res.asset);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setImporting(false);
    }
  };

  // --- Silme ve geri alma ---
  const undoDelete = async (ids: string[]) => {
    try {
      const res = await api<{ restored: string[] }>('/api/admin/images', { method: 'PATCH', json: { restore: ids } }, pt('The image could not be restored.'));
      toast.success(pt('{n} {n|image|images} restored', { n: res.restored.length }));
    } catch (e) {
      toast.error((e as Error).message);
    }
    await reloadRef.current();
  };
  const movedToTrash = (ids: string[], undo = true) =>
    ids.length && toast.success(pt('{n} {n|image|images} moved to the trash', { n: ids.length }), { action: undo ? { label: pt('Undo'), onClick: () => void undoDelete(ids) } : undefined, duration: undo ? 10_000 : undefined });
  const remove = async (what: Removal) => {
    setDeleting(true);
    try {
      if ('purge' in what) {
        const res = await api<{ purged: number; items: Trashed[] }>('/api/admin/images', { method: 'DELETE', json: what }, pt('The images could not be deleted.'));
        setTrash(res.items);
        setPage((p) => ({ ...p, trash: res.items.length }));
        if (res.purged) toast.success(pt('{deleted} {deleted|image|images} permanently deleted', { deleted: res.purged }));
        return;
      }
      if ('orphans' in what) {
        const res = await api<{ ids: string[]; orphans: number }>('/api/admin/images', { method: 'DELETE', json: what }, pt('The images could not be deleted.'));
        setOrphans(res.orphans);
        movedToTrash(res.ids);
        stopSelecting();
        setOpen(null);
        await reload();
        return;
      }
      const res = await api<{ deleted: string[]; blocked: string[]; orphans: number }>('/api/admin/images', { method: 'DELETE', json: what }, pt('The image could not be deleted.'));
      setOrphans(res.orphans);
      // Yazılardan da çıkarılan görsel geri gelse bile metinlere kendiliğinden dönmez: "Geri al" yanıltmasın.
      movedToTrash(res.deleted, !what.detach);
      if (res.blocked.length) toast.error(pt('{blocked} {blocked|image was|images were} kept because {blocked|it is|they are} in use.', { blocked: res.blocked.length }));
      if (open && res.deleted.includes(open.id)) setOpen(null);
      stopSelecting();
      await reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setDeleting(false);
      setConfirm(null);
    }
  };
  const restore = async (ids: string[]) => {
    setRestoring(true);
    try {
      const res = await api<{ restored: string[]; gone: string[] }>('/api/admin/images', { method: 'PATCH', json: { restore: ids } }, pt('The image could not be restored.'));
      if (res.restored.length) toast.success(pt('{n} {n|image|images} restored', { n: res.restored.length }));
      if (res.gone.length) toast.error(pt('{n} {n|image|images} could not be restored: the files are no longer in storage.', { n: res.gone.length }));
      await load('trash', '', sort, filters, 0);
      void recount();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setRestoring(false);
    }
  };

  // "Alt metin yok" görünümünde alt metni kaydedilen görsel listeden çıkar ve ayrıntı sıradakine geçer:
  // eksikler art arda kapatılır.
  const advancing = view === 'noalt';
  const updated = (a: Asset, saved = false) => {
    uploads.patchAsset(a);
    void recount();
    if (advancing && saved && a.alt) {
      const at = items.findIndex((i) => i.id === a.id);
      const rest = items.filter((i) => i.id !== a.id);
      setItems(rest);
      setPage((p) => ({ ...p, total: Math.max(0, p.total - 1) }));
      setOpen(rest[at] ?? rest[at - 1] ?? null);
      return;
    }
    setItems((prev) => prev.map((i) => (i.id === a.id ? a : i)));
    setOpen((o) => (o?.id === a.id ? a : o));
  };
  /** Listede olmayan (henüz yüklenmemiş ya da süzülmüş) görsel sunucudan istenir. */
  const openById = async (id: string) => {
    const here = items.find((i) => i.id === id);
    if (here) return setOpen(here);
    try {
      setOpen(await api<Asset>(`/api/admin/images?id=${id}`, {}, pt('The images could not be loaded.')));
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  /** Ayrıntıda önceki ya da sonraki görsel; uçtaysa false. */
  const step = (dir: -1 | 1) => {
    const at = open ? items.findIndex((i) => i.id === open.id) : -1;
    const to = at < 0 ? undefined : items[at + dir];
    if (!to) return false;
    setOpen(to);
    return true;
  };

  const { cursor, setCursor } = useListKeys<Asset>({
    items,
    enabled: view !== 'trash',
    rowSelector: (a) => `[data-asset="${a.id}"]`,
    onOpen: setOpen,
    onToggle: toggle,
    onClear: stopSelecting,
    onSearch: () => searchRef.current?.focus(),
  });
  // Ayrıntı yanda açıkken klavye imleci ile açık görsel birlikte gezer.
  useEffect(() => {
    if (docked && open) setCursor(items.findIndex((i) => i.id === open.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open?.id, items, docked]);
  useEffect(() => {
    if (docked && open && items[cursor]) setOpen(items[cursor]!);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cursor]);

  const views = (['all', 'used', 'unused', 'noalt', 'dupes', 'trash'] as View[]).filter((v) => v !== 'dupes' || page.counts.dupes > 0 || view === 'dupes');
  const countOf = (v: View) => (v === 'trash' ? page.trash : page.counts[v]);
  const narrowed = Boolean(query.trim() || Object.values(filters).some(Boolean));
  const side = Boolean(docked && open && view !== 'trash');

  return (
    <div
      className="relative"
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        uploads.add([...e.dataTransfer.files]);
      }}
    >
      {slot && createPortal(
        <div className="flex">
          <Button className="rounded-e-none" onClick={() => fileRef.current?.click()}>
            {uploads.left ? <Loader2 className="animate-spin" /> : <Upload />}
            {uploads.left ? pt('Uploading {done}/{total}', { done: uploads.jobs.length - uploads.left, total: uploads.jobs.length }) : pt('Upload')}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button className="rounded-s-none border-s border-white/25 px-2 has-[>svg]:px-2" aria-label={pt('Other ways to upload')}><ChevronDown /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => fileRef.current?.click()}><Upload />{pt('From this device')}</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setFromUrl('')}><Link2 />{pt('From an address')}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>,
        slot,
      )}
      <input
        ref={fileRef}
        type="file"
        accept={MEDIA_ACCEPT}
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = '';
          uploads.add(files);
        }}
      />

      <div className="mb-3 flex items-center gap-2">
        <label className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute top-1/2 start-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <input ref={searchRef} type="search" value={query} onChange={(e) => setQuery(e.target.value)} disabled={view === 'trash'} placeholder={pt('Search images')} aria-label={pt('Search images')} className={cn(control, 'w-full ps-9 pointer-coarse:h-10')} />
        </label>
        <FilterMenu value={filters} page={page} disabled={view === 'trash'} onChange={setFilters} onTags={() => setDialog('tags')} />
        <ViewMenu look={look} sort={sort} disabled={view === 'trash'} onLook={(l) => (saveLook(l), setLook(l))} onSort={setSort} />
        <Button variant="outline" disabled={view === 'trash'} aria-pressed={selecting} aria-label={selecting ? pt('Finish selecting') : pt('Select')} onClick={() => (selecting ? stopSelecting() : setSelecting(true))} className={cn('font-normal', selecting && 'border-primary text-primary')}><CheckSquare /><span className="hidden sm:inline">{selecting ? pt('Finish selecting') : pt('Select')}</span></Button>
      </div>
      <div className="mb-4">
        <Segmented
          value={view}
          options={views.map((v) => ({ value: v, label: <>{LABELS[v]}<span className="tnum text-muted-foreground">{count(countOf(v))}</span></> }))}
          onChange={setView}
          label={pt('Images')}
        />
      </div>

      {view !== 'trash' && <FilterChips value={filters} onChange={setFilters} />}
      {uploads.jobs.length > 0 && <UploadTray jobs={uploads.jobs} left={uploads.left} knownTags={page.tags.map((t) => t.tag)} onRetry={uploads.retry} onClose={uploads.clear} onUpdated={updated} onOpen={setOpen} />}

      {view === 'unused' && orphans > 0 && !narrowed && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border bg-card px-4 py-3 text-sm shadow-tile">
          <ImageOff className="size-4 shrink-0 text-muted-foreground" />
          <p className="min-w-0 flex-1">
            <Rich text={pt('<0>{v1}</0> {v1|image has|images have} not been used in any post or page for more than a day and {v1|takes|take} up storage.', { v1: orphans.toLocaleString(panelTag()) })} tags={[<b className="tnum font-medium" />]} />
          </p>
          <Button variant="destructive" size="sm" disabled={deleting} onClick={() => setConfirm({ orphans: true })}>
            <Trash2 />
            {pt('Delete all')}
          </Button>
        </div>
      )}

      {view === 'trash' ? (
        <TrashList items={trash} loading={loading} working={restoring || deleting} onRestore={(ids) => void restore(ids)} onPurge={(purge) => setConfirm({ purge })} />
      ) : (
        <div className={cn(side && 'grid grid-cols-[minmax(0,1fr)_22rem] gap-6')}>
          <div className="min-w-0">
            <p className="tnum mb-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.8125rem] text-muted-foreground" aria-live="polite">
              <span>{pt('{v1} {v1|file|files}', { v1: count(page.total) })}</span>
              {page.bytes > 0 && <span>· {pt('{size} in storage', { size: size(page.bytes) })}{page.pending > 0 && ` ${pt('({n} still being measured)', { n: page.pending })}`}</span>}
              {loading && <Loader2 className="size-3.5 animate-spin" />}
              <button type="button" onClick={() => setDialog('storage')} className="ms-auto flex items-center gap-1 underline-offset-4 hover:text-foreground hover:underline"><HardDrive className="size-3.5" />{pt('Storage')}</button>
            </p>
            {items.length === 0 ? (
              <div className="grid place-items-center rounded-2xl border border-dashed px-6 py-16 text-center">
                <ImageOff className="size-6 text-muted-foreground" />
                <p className="mt-3 font-medium">{narrowed ? pt('No images match this search.') : EMPTY[view]}</p>
                {!narrowed && view === 'all' && <p className="mt-1 text-sm text-muted-foreground">{pt('Drag files here, paste from the clipboard or use the Upload button.')}</p>}
              </div>
            ) : (
              <AssetGrid
                items={items}
                look={look}
                by={view === 'dupes' ? 'alike' : look.months && (sort === 'new' || sort === 'old') ? 'month' : null}
                selecting={selecting}
                selected={selected}
                openId={open?.id ?? null}
                cursorId={items[cursor]?.id ?? null}
                onOpen={setOpen}
                onToggle={toggle}
              />
            )}
            {page.more && (
              <div ref={more} className="mt-6 grid">
                <button type="button" onClick={() => void next()} disabled={loading} className="btn ghost justify-self-center">
                  {loading && <Loader2 className="size-4 animate-spin" />}<Rich text={pt('Show more <0>({v1})</0>', { v1: Math.max(0, page.total - items.length) })} tags={[<span className="tnum text-muted-foreground" />]} />
                </button>
              </div>
            )}
          </div>
          {docked !== null && (
            <AssetDetails
              asset={open}
              docked={docked}
              languages={languages}
              ai={ai}
              advance={advancing && items.length > 1}
              knownTags={page.tags.map((t) => t.tag)}
              onClose={() => setOpen(null)}
              onUpdated={updated}
              onCreated={(a) => (setOpen(a), void reload())}
              onOpen={(id) => void openById(id)}
              onDelete={(a, detach) => setConfirm({ ids: [a.id], detach })}
              onAddToPost={(a) => setToPost([a])}
              onStep={items.length > 1 ? step : undefined}
            />
          )}
        </div>
      )}

      {selecting && view !== 'trash' && (
        <MediaBulk
          side={side}
          items={items}
          selected={selected}
          ai={ai}
          languages={languages}
          knownTags={page.tags.map((t) => t.tag)}
          deleting={deleting}
          onSelect={setSelected}
          onDelete={(ids) => setConfirm({ ids })}
          onToPost={setToPost}
          onChanged={() => void reload()}
          onClose={stopSelecting}
        />
      )}

      {dragging && (
        <div className="pointer-events-none fixed inset-0 z-50 grid place-items-center bg-background/80 backdrop-blur-sm">
          <div className="grid place-items-center gap-2 rounded-2xl border-2 border-dashed border-primary px-12 py-10 text-center">
            <Upload className="size-6 text-primary" />
            <p className="font-medium">{pt('Drop to upload')}</p>
          </div>
        </div>
      )}

      <StorageDialog
        open={dialog === 'storage'}
        backup={backup}
        onClose={() => setDialog(null)}
        onRepaired={() => void reload()}
        onView={(v) => (setDialog(null), setView(v))}
        onOpen={(id) => (setDialog(null), void openById(id))}
      />
      <TagsDialog
        open={dialog === 'tags'}
        tags={page.tags}
        onClose={() => setDialog(null)}
        onChanged={(tags, from, to) => {
          setPage((p) => ({ ...p, tags }));
          // Süzgeçteki etiket yeni adını izler; değişince liste kendiliğinden tazelenir.
          if (filters.tag === from) setFilters({ ...filters, tag: to?.trim() ?? '' });
          else void reload();
          if (open) void openFresh(open.id, setOpen);
        }}
      />
      <PostPicker assets={toPost} onClose={() => setToPost(null)} />

      <Dialog open={fromUrl !== null} onOpenChange={(o) => !o && !importing && setFromUrl(null)}>
        <DialogContent className="sm:max-w-md">
          <form onSubmit={importUrl} className="grid gap-4">
            <DialogHeader>
              <DialogTitle>{pt('Add an image from an address')}</DialogTitle>
              <DialogDescription>{pt('The image is downloaded once and kept in your library; the other site is not contacted again.')}</DialogDescription>
            </DialogHeader>
            <input autoFocus type="url" required value={fromUrl ?? ''} onChange={(e) => setFromUrl(e.target.value)} placeholder="https://" aria-label={pt('Address')} className={cn(control, 'adres w-full')} />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setFromUrl(null)} disabled={importing}>{pt('Cancel')}</Button>
              <Button type="submit" disabled={importing || !fromUrl?.trim()}>{importing && <Loader2 className="animate-spin" />}{pt('Add')}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={Boolean(confirm)} onOpenChange={(o) => !o && !deleting && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {!confirm
                ? ''
                : 'purge' in confirm
                  ? confirm.purge === 'all' ? pt('Empty the trash?') : pt('Delete permanently?')
                  : 'orphans' in confirm
                    ? pt('Delete {v1} unused {v1|image|images}?', { v1: orphans.toLocaleString(panelTag()) })
                    : confirm.detach
                      ? pt('Remove this image everywhere and delete it?')
                      : confirm.ids.length > 1 ? pt('Delete {confirmDelete} {confirmDelete|image|images}?', { confirmDelete: confirm.ids.length }) : pt('Delete this image?')}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {!confirm
                ? ''
                : 'purge' in confirm
                  ? pt('The files are permanently removed from storage. This cannot be undone.')
                  : 'orphans' in confirm
                    ? pt('The images go to the trash and can be restored for 45 days. Anything uploaded in the last day is kept.')
                    : confirm.detach
                      ? pt('It is taken out of the posts and pages listed under “Where it is used”, then moved to the trash. Old versions of posts keep pointing to it; restoring it from the trash within 45 days brings it back there, but not into the current texts.')
                      : pt('It goes to the trash and can be restored for 45 days. Images in use are not deleted.')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>{pt('Cancel')}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={deleting} onClick={(e) => { e.preventDefault(); if (confirm) void remove(confirm); }}>
              {deleting && <Loader2 className="animate-spin" />}{confirm && 'purge' in confirm ? pt('Delete permanently') : pt('Delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

const openFresh = async (id: string, done: (a: Asset) => void) => {
  const a = await api<Asset>(`/api/admin/images?id=${id}`).catch(() => null);
  if (a) done(a);
};

/** Seçili dosyalara toplu işlemler: etiket ekleme ve çıkarma, yazıya ekleme, indirme, yapay zekâ ve silme. */
function MediaBulk({ items, selected, ai, languages, knownTags, deleting, side, onSelect, onDelete, onToPost, onChanged, onClose }: {
  items: Asset[];
  selected: Set<string>;
  ai: boolean;
  languages: AdminLanguage[];
  knownTags: string[];
  deleting: boolean;
  /** Ayrıntı paneli yanda açık: çubuk onun üstüne binmez. */
  side: boolean;
  onSelect: (ids: Set<string>) => void;
  onDelete: (ids: string[]) => void;
  onToPost: (assets: Asset[]) => void;
  onChanged: () => void;
  onClose: () => void;
}) {
  const [tag, setTag] = useState('');
  const [tagging, setTagging] = useState(false);
  const [tagsOpen, setTagsOpen] = useState(false);
  const [run, setRun] = useState<{ done: number; total: number } | null>(null);
  const stop = useRef<AbortController | null>(null);
  useEffect(() => () => stop.current?.abort(), []);
  const chosen = items.filter((i) => selected.has(i.id));
  const unused = chosen.filter((i) => !i.uses.length).map((i) => i.id);
  const images = chosen.filter((i) => i.kind === 'image');
  const codes = languages.map((l) => l.code);
  const missing = (a: Asset) => codes.filter((c) => !(c === defaultLocale() ? a.alt : a.alts[c])?.trim());
  const needAlt = images.filter((a) => missing(a).length);
  const tags = [...new Set(chosen.flatMap((a) => a.tags))].sort((a, b) => a.localeCompare(b));

  const changeTag = async (what: { addTag: string } | { removeTag: string }) => {
    setTagging(true);
    try {
      await api('/api/admin/images', { method: 'PATCH', json: { ids: chosen.map((a) => a.id), ...what } }, pt('The image could not be saved.'));
      if ('addTag' in what) {
        toast.success(pt('Tag added to {n} {n|image|images}', { n: chosen.length }));
        setTag('');
      } else toast.success(pt('Tag removed from {n} {n|file|files}', { n: chosen.filter((a) => a.tags.includes(what.removeTag)).length }));
      // Bildirim açık pencereyi örterdi; seçim durur.
      setTagsOpen(false);
      onChanged();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setTagging(false);
    }
  };
  /** Seçili görsellere yapay zekâ ile bakar: boş alt metinler bütün dillerde yazılır ve/veya etiket eklenir. Yazılmış
   *  alt metne dokunulmaz. */
  const describe = async (what: { alt: boolean; tags: boolean }) => {
    const list = what.tags ? images : needAlt;
    const control = new AbortController();
    stop.current = control;
    let written = 0;
    for (const [i, a] of list.entries()) {
      if (control.signal.aborted) break;
      setRun({ done: i, total: list.length });
      try {
        const locales = what.alt ? missing(a) : [];
        if (!locales.length && !what.tags) continue;
        const res = await aiRequest<{ alts: Record<string, string>; tags: string[] }>({ action: 'describe-image', image: a.id, locales, tags: what.tags, context: a.uses[0]?.label ?? '' }, control.signal);
        await api(`/api/admin/images?id=${a.id}`, { method: 'PATCH', json: { alts: res.alts, addTags: res.tags } }, pt('The image could not be saved.'));
        written++;
      } catch (err) {
        if ((err as Error).name !== 'AbortError') toast.error((err as Error).message);
        break;
      }
    }
    stop.current = null;
    setRun(null);
    if (written) toast.success(pt('{n} {n|image|images} described. Read the texts and correct where needed.', { n: written }));
    onChanged();
  };

  const none = chosen.length === 0;
  const all = chosen.length === items.length;
  return (
    <>
      {/* Çubuk listenin sonunu örtmesin. */}
      <div className="h-20" aria-hidden="true" />
      <BulkBar
        count={chosen.length}
        onClear={onClose}
        clearLabel={pt('Finish selecting')}
        className={cn(side && 'lg:end-[25.5rem] lg:pe-0')}
        extra={items.length > 0 && (all
          ? <BulkExtra icon={<SquareX />} label={pt('Clear')} onClick={() => onSelect(new Set())} />
          : <BulkExtra icon={<CheckSquare />} label={pt('All visible ({items})', { items: items.length })} onClick={() => onSelect(new Set(items.map((i) => i.id)))} />)}
        note={chosen.length > unused.length && pt('{v1} {v1|image is|images are} in use and will not be deleted', { v1: chosen.length - unused.length })}
      >
        {none ? null : [
          <Popover key="tags" open={tagsOpen} onOpenChange={setTagsOpen}>
            <PopoverTrigger asChild><BulkAction main icon={<Tag />} label={pt('Tags')} /></PopoverTrigger>
            <PopoverContent side="top" sideOffset={10} className="grid gap-3" aria-label={pt('Tags')}>
              <form onSubmit={(e) => (e.preventDefault(), tag.trim() && void changeTag({ addTag: tag.trim() }))} className="flex gap-2">
                {/* Dokunmatik ekranda klavye kendiliğinden açılıp pencereyi örtmesin. */}
                <input autoFocus={matchMedia('(pointer: fine)').matches} value={tag} onChange={(e) => setTag(e.target.value)} maxLength={40} list="toplu-etiketler" placeholder={pt('Add a tag')} aria-label={pt('Add a tag')} className={cn(control, 'h-8 min-w-0 flex-1 pointer-coarse:h-11 pointer-coarse:text-base')} />
                <datalist id="toplu-etiketler">{knownTags.map((t) => <option key={t} value={t} />)}</datalist>
                <Button type="submit" size="sm" className="pointer-coarse:h-11" disabled={!tag.trim() || tagging}>{tagging && <Loader2 className="animate-spin" />}{pt('Add')}</Button>
              </form>
              {tags.length > 0 && (
                <div className="grid gap-1.5">
                  <span className="text-xs text-muted-foreground">{pt('Remove from the selected files')}</span>
                  <ul className="flex flex-wrap gap-1.5">
                    {tags.map((t) => (
                      <li key={t}><button type="button" disabled={tagging} onClick={() => void changeTag({ removeTag: t })} aria-label={pt('Remove the tag {tag}', { tag: t })} className="flex items-center gap-1 rounded-full border bg-muted px-2.5 py-1 text-xs outline-none hover:border-destructive hover:text-destructive focus-visible:ring-[3px] focus-visible:ring-ring/40 pointer-coarse:min-h-11 pointer-coarse:px-3.5 pointer-coarse:text-sm">{t}<X className="size-3" /></button></li>
                    ))}
                  </ul>
                </div>
              )}
            </PopoverContent>
          </Popover>,
          <DropdownMenu key="post">
            <DropdownMenuTrigger asChild><BulkAction main icon={<FileText />} label={pt('Post')} /></DropdownMenuTrigger>
            <DropdownMenuContent side="top" sideOffset={10} collisionPadding={12}>
              <DropdownMenuItem asChild><a href={adm(`/posts/new?image=${chosen.slice(0, 30).map((a) => a.id).join(',')}&as=body`)}><FilePlus2 />{pt('Start a post')}</a></DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onToPost(chosen.slice(0, 30))}><FileText />{pt('Add to a post…')}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>,
          <BulkAction key="download" icon={<Download />} label={pt('Download')} title={pt('The original files in one ZIP')} href={`/api/admin/media-zip?ids=${chosen.map((a) => a.id).join(',')}`} />,
          ai && images.length > 0 && (run ? (
            <BulkAction key="stop" main icon={<Loader2 className="animate-spin" />} label={`${pt('Stop')} ${run.done}/${run.total}`} onClick={() => stop.current?.abort()} />
          ) : (
            <DropdownMenu key="ai">
              <DropdownMenuTrigger asChild><BulkAction icon={<WandSparkles />} label={pt('AI')} /></DropdownMenuTrigger>
              <DropdownMenuContent side="top" sideOffset={10} collisionPadding={12} className="max-w-80">
                <DropdownMenuItem disabled={!needAlt.length} onSelect={() => void describe({ alt: true, tags: false })}>{codes.length > 1 ? pt('Write missing alt text in every language ({n})', { n: needAlt.length }) : pt('Write missing alt text ({n})', { n: needAlt.length })}</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => void describe({ alt: false, tags: true })}>{pt('Add tags ({n})', { n: images.length })}</DropdownMenuItem>
                {needAlt.length > 0 && <DropdownMenuItem onSelect={() => void describe({ alt: true, tags: true })}>{pt('Both')}</DropdownMenuItem>}
              </DropdownMenuContent>
            </DropdownMenu>
          )),
          <BulkAction key="delete" danger icon={<Trash2 />} label={pt('Delete{v1}', { v1: unused.length ? ` (${unused.length})` : '' })} disabled={!unused.length || deleting} onClick={() => onDelete(unused)} />,
        ]}
      </BulkBar>
    </>
  );
}

/** Çöp kutusu: silinen görseller 45 gün burada bekler; geri alınır ya da kalıcı silinir. */
function TrashList({ items, loading, working, onRestore, onPurge }: { items: Trashed[] | null; loading: boolean; working: boolean; onRestore: (ids: string[]) => void; onPurge: (ids: string[] | 'all') => void }) {
  if (!items) return <p className="flex items-center gap-2 py-10 text-sm text-muted-foreground">{loading && <Loader2 className="size-4 animate-spin" />}</p>;
  if (!items.length) {
    return (
      <div className="grid place-items-center rounded-2xl border border-dashed px-6 py-16 text-center">
        <Trash2 className="size-6 text-muted-foreground" />
        <p className="mt-3 font-medium">{EMPTY.trash}</p>
        <p className="mt-1 text-sm text-muted-foreground">{pt('Deleted images wait here for 45 days before they are removed for good.')}</p>
      </div>
    );
  }
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-3 text-[0.8125rem] text-muted-foreground">
        <p className="min-w-0 flex-1">{pt('Deleted images wait here for 45 days before they are removed for good.')}</p>
        <Button variant="outline" size="sm" disabled={working} onClick={() => onRestore(items.map((i) => i.id))}><Undo2 />{pt('Restore all')}</Button>
        <Button variant="outline" size="sm" className="text-destructive hover:bg-destructive/10 hover:text-destructive" disabled={working} onClick={() => onPurge('all')}><Trash2 />{pt('Empty the trash')}</Button>
      </div>
      <ul className="grid gap-2">
        {items.map((t) => {
                  return (
            <li key={t.id} className="flex items-center gap-3 rounded-xl border bg-card p-2 shadow-tile">
              <span className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-lg bg-muted text-muted-foreground">
                <Thumb asset={{ kind: t.kind, thumb: isPicture(t) ? `/api/admin/images?trashed=${t.id}` : '' }} className="size-full" />
              </span>
              <span className="min-w-0 flex-1 text-sm">
                <span className="block truncate font-medium">{t.name || t.alt || pt('Image without alt text')}</span>
                <span className="tnum block text-xs text-muted-foreground">{[t.bytes ? size(t.bytes) : '', pt('{n} {n|day|days} left', { n: t.daysLeft })].filter(Boolean).join(' · ')}</span>
              </span>
              <Button variant="outline" size="sm" disabled={working} onClick={() => onRestore([t.id])}><Undo2 /><span className="hidden sm:inline">{pt('Restore')}</span></Button>
              <Button variant="ghost" size="icon-sm" className="text-destructive hover:bg-destructive/10 hover:text-destructive" disabled={working} onClick={() => onPurge([t.id])} aria-label={pt('Delete permanently')} title={pt('Delete permanently')}><Trash2 /></Button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
