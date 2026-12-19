import { defaultLocale } from '@/lib/locale';
import { formatBytes } from '@/lib/downloads';
import { panelTag, pt } from '@/lib/pt';
import { Rich } from '@/components/admin/Rich';
import { api } from '@/components/admin/api';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, CheckSquare, FileText, Film, ImageOff, Link2, Loader2, Music, RefreshCw, Search, Stethoscope, Tag, Trash2, Undo2, Upload, WandSparkles, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/admin/ui/button';
import { Segmented } from '@/components/admin/ui/segmented';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/admin/ui/dialog';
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
import { cn } from '@/lib/utils';
import { AssetDialog } from './AssetDialog';
import { HealthDialog } from './HealthDialog';
import { MEDIA_ACCEPT, isPicture, type Asset, type Filter, type Page, type Sort, type Trashed } from './types';
import { uploadFile, uploadFromUrl } from './upload';

export type { Asset, Filter, Page, Sort } from './types';

/** Çöp kutusu da süzgeçlerin yanında bir görünümdür; listesi ayrı gelir. */
type View = Filter | 'trash';
const LABELS: Record<View, string> = {
  get content() { return pt('Posts and pages'); },
  get covers() { return pt('Entry covers'); },
  get files() { return pt('Files'); },
  get unused() { return pt('Unused'); },
  get noalt() { return pt('No alt text'); },
  get dupes() { return pt('Copies'); },
  get all() { return pt('All'); },
  get trash() { return pt('Trash'); },
};
const EMPTY: Record<View, string> = {
  get content() { return pt('No images have been uploaded to posts or pages.'); },
  get covers() { return pt('No entry covers.'); },
  get files() { return pt('No videos, audio files or PDFs.'); },
  get unused() { return pt('No unused images.'); },
  get noalt() { return pt('Every image in posts and pages has alt text.'); },
  get dupes() { return pt('No file is in the library twice.'); },
  get all() { return pt('No images uploaded yet.'); },
  get trash() { return pt('The trash is empty.'); },
};
const SORTS: { value: Sort; label: string }[] = [
  { value: 'new', get label() { return pt('Newest first'); } },
  { value: 'old', get label() { return pt('Oldest first'); } },
  { value: 'large', get label() { return pt('Largest first'); } },
  { value: 'name', get label() { return pt('By name'); } },
];
const control = 'h-9 rounded-md border border-input bg-card px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25';
const badge = 'rounded-full bg-black/65 px-2 py-0.5 text-[0.7rem] font-medium text-white backdrop-blur-sm';
const size = (n: number) => formatBytes(n, panelTag());
const KIND_ICON = { video: Film, audio: Music, pdf: FileText } as const;

interface Job { key: number; file: File; state: 'wait' | 'run' | 'done' | 'same' | 'fail'; error?: string }
/** Aynı anda yüklenen dosya sayısı. */
const PARALLEL = 3;
type Removal = { ids: string[]; detach?: boolean } | { orphans: true } | { purge: string[] | 'all' };

/** Medya kütüphanesi: bütün görseller ve dosyalar, nerede kullanıldıkları, alt metinleri ve etiketleri; yükleme,
 *  düzenleme, silme (çöp kutusu) ve dosya denetimi. */
export default function AssetLibrary({ initial, filter: initialFilter, query: initialQuery, sort: initialSort = 'new', tag: initialTag = '', ai = false, orphans: initialOrphans = 0, languages = [], backup = null }: {
  initial: Page;
  filter: Filter | 'trash';
  query: string;
  sort?: Sort;
  tag?: string;
  /** Yapay zekâ modülü açıksa alt metin önerilir. */
  ai?: boolean;
  /** Bir günden eski ve hiçbir yerde kullanılmayan görsel sayısı: toplu temizlik için. */
  orphans?: number;
  languages?: AdminLanguage[];
  /** Görsel yedeğinin durumu; yedek deposu S3 değilse null. */
  backup?: { done: number; total: number } | null;
}) {
  const [page, setPage] = useState(initial);
  const [items, setItems] = useState(initial.items);
  const [view, setView] = useState<View>(initialFilter);
  const [sort, setSort] = useState<Sort>(initialSort);
  const [tag, setTag] = useState(initialTag);
  const [query, setQuery] = useState(initialQuery);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState<Asset | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [confirm, setConfirm] = useState<Removal | null>(null);
  const [orphans, setOrphans] = useState(initialOrphans);
  const [deleting, setDeleting] = useState(false);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [dragging, setDragging] = useState(false);
  const [trash, setTrash] = useState<Trashed[] | null>(null);
  const [fromUrl, setFromUrl] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [health, setHealth] = useState(false);
  const [bulkTag, setBulkTag] = useState('');
  const [working, setWorking] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  // Eski bir isteğin yanıtı yenisinin üzerine yazmasın.
  const turn = useRef(0);
  const first = useRef(true);
  // Shift ile aralık seçimi: son seçilen görselin sırası.
  const anchor = useRef(-1);

  const load = useCallback(async (f: View, q: string, s: Sort, t: string, offset: number) => {
    const mine = ++turn.current;
    setLoading(true);
    try {
      if (f === 'trash') {
        const res = await api<{ items: Trashed[] }>('/api/admin/images?f=trash', {}, pt('The images could not be loaded.'));
        if (mine === turn.current) setTrash(res.items);
        return;
      }
      const next = await api<Page>(`/api/admin/images?f=${f}&q=${encodeURIComponent(q.trim())}&sort=${s}&tag=${encodeURIComponent(t)}&offset=${offset}`, {}, pt('The images could not be loaded.'));
      if (mine !== turn.current) return;
      setItems((prev) => (offset ? [...prev, ...next.items] : next.items));
      setPage(next);
    } catch (e) {
      if (mine === turn.current) toast.error((e as Error).message);
    } finally {
      if (mine === turn.current) setLoading(false);
    }
  }, []);
  const reload = () => load(view, query, sort, tag, 0);
  // Sayfa çöp kutusu görünümüyle açıldıysa listesi ayrıca istenir.
  useEffect(() => {
    if (initialFilter === 'trash') void load('trash', '', sort, '', 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Süzgeç, sıra, etiket ve arama adres satırında durur; sunucu ilk sayfayı aynı değerlerle çizer (bkz. media.astro).
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const url = new URL(location.href);
    const set = (key: string, value: string, standard: string) => (value && value !== standard ? url.searchParams.set(key, value) : url.searchParams.delete(key));
    set('filter', view, 'content');
    set('sort', sort, 'new');
    set('tag', tag, '');
    set('q', query.trim(), '');
    history.replaceState(null, '', url);
    const t = setTimeout(() => void load(view, query, sort, tag, 0), query ? 250 : 0);
    return () => clearTimeout(t);
  }, [view, query, sort, tag, load]);

  const stopSelecting = () => {
    setSelecting(false);
    setSelected(new Set());
    anchor.current = -1;
  };
  /** Görseli seçer ya da bırakır; `range` ile son seçilenden buna kadar olanların hepsi seçilir. */
  const toggle = (id: string, range = false) => {
    const at = items.findIndex((i) => i.id === id);
    // Güncelleme işlevi sonradan çalışır: aralığın başı şimdi okunur.
    const from = anchor.current;
    setSelected((prev) => {
      const next = new Set(prev);
      if (range && from >= 0 && at >= 0) for (const i of items.slice(Math.min(from, at), Math.max(from, at) + 1)) next.add(i.id);
      else if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    anchor.current = at;
  };

  // --- Yükleme kuyruğu: dosyalar üçer üçer gider; her birinin durumu görünür, başarısız olan yeniden denenir. ---
  const queue = useRef<Job[]>([]);
  const active = useRef(0);
  const nextKey = useRef(1);
  const lastUploaded = useRef<Asset | null>(null);
  const reloadRef = useRef(reload);
  reloadRef.current = reload;
  const patchJob = (key: number, change: Partial<Job>) => setJobs((list) => list.map((j) => (j.key === key ? { ...j, ...change } : j)));
  const pump = () => {
    while (active.current < PARALLEL && queue.current.length) {
      const job = queue.current.shift()!;
      active.current++;
      patchJob(job.key, { state: 'run', error: undefined });
      uploadFile(job.file, '')
        .then((res) => {
          lastUploaded.current = res.asset;
          patchJob(job.key, { state: res.duplicate ? 'same' : 'done' });
        })
        .catch((e: Error) => patchJob(job.key, { state: 'fail', error: e.message || pt('could not be uploaded') }))
        .finally(() => {
          active.current--;
          if (queue.current.length) pump();
          else if (!active.current) void reloadRef.current();
        });
    }
  };
  const enqueue = (files: File[]) => {
    if (!files.length) return;
    const added = files.map((file): Job => ({ key: nextKey.current++, file, state: 'wait' }));
    // Bitmiş tur listeden düşer; başarısız olanlar yeniden denemek için kalır.
    setJobs((list) => [...list.filter((j) => j.state === 'fail' || j.state === 'wait' || j.state === 'run'), ...added]);
    queue.current.push(...added);
    pump();
  };
  const enqueueRef = useRef(enqueue);
  enqueueRef.current = enqueue;
  const retry = (job: Job) => {
    patchJob(job.key, { state: 'wait', error: undefined });
    queue.current.push(job);
    pump();
  };
  const busyJobs = jobs.filter((j) => j.state === 'wait' || j.state === 'run').length;
  const failedJobs = jobs.filter((j) => j.state === 'fail').length;
  // Tur bitince özet; tek dosya yüklendiyse ayrıntısı açılır (alt metni hemen yazılsın).
  const wasBusy = useRef(false);
  useEffect(() => {
    if (busyJobs) {
      wasBusy.current = true;
      return;
    }
    if (!wasBusy.current) return;
    wasBusy.current = false;
    const done = jobs.filter((j) => j.state === 'done').length;
    const same = jobs.filter((j) => j.state === 'same').length;
    if (done) toast.success(pt('{added} {added|file|files} uploaded. Don’t forget to add alt text.', { added: done }));
    if (same) toast.info(pt('{same} {same|file was|files were} already in the library and {same|was|were} not stored again.', { same }));
    if (done + same === 1 && !failedJobs && lastUploaded.current) setOpen(lastUploaded.current);
    if (!failedJobs) setJobs([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busyJobs]);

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
        const res = await api<{ deleted: number; orphans: number }>('/api/admin/images', { method: 'DELETE', json: what }, pt('The images could not be deleted.'));
        setOrphans(res.orphans);
        if (res.deleted) toast.success(pt('{n} {n|image|images} moved to the trash', { n: res.deleted }));
        stopSelecting();
        setOpen(null);
        await reload();
        return;
      }
      const res = await api<{ deleted: string[]; blocked: string[]; orphans: number }>('/api/admin/images', { method: 'DELETE', json: what }, pt('The image could not be deleted.'));
      const gone = new Set(res.deleted);
      setOrphans(res.orphans);
      if (gone.size) toast.success(pt('{n} {n|image|images} moved to the trash', { n: gone.size }));
      if (res.blocked.length) toast.error(pt('{blocked} {blocked|image was|images were} kept because {blocked|it is|they are} in use.', { blocked: res.blocked.length }));
      if (open && gone.has(open.id)) setOpen(null);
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
    setWorking('restore');
    try {
      const res = await api<{ restored: string[]; gone: string[] }>('/api/admin/images', { method: 'PATCH', json: { restore: ids } }, pt('The image could not be restored.'));
      if (res.restored.length) toast.success(pt('{n} {n|image|images} restored', { n: res.restored.length }));
      if (res.gone.length) toast.error(pt('{n} {n|image|images} could not be restored: the files are no longer in storage.', { n: res.gone.length }));
      await load('trash', '', sort, '', 0);
      setPage((p) => ({ ...p, trash: Math.max(0, p.trash - res.restored.length) }));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setWorking(null);
    }
  };

  // "Alt metin yok" görünümünde alt metni kaydedilen görsel listeden çıkar ve pencere sıradakine geçer:
  // eksikler art arda kapatılır.
  const advancing = view === 'noalt';
  const updated = (a: Asset, saved = false) => {
    if (advancing && saved && a.alt) {
      const at = items.findIndex((i) => i.id === a.id);
      const rest = items.filter((i) => i.id !== a.id);
      setItems(rest);
      setPage((p) => ({ ...p, total: p.total - 1, counts: { ...p.counts, noalt: Math.max(0, p.counts.noalt - 1) } }));
      setOpen(rest[at] ?? rest[at - 1] ?? null);
      return;
    }
    setItems((prev) => prev.map((i) => (i.id === a.id ? a : i)));
    setOpen(a);
  };
  /** Ayrıntı penceresinde önceki ya da sonraki görsel; uçtaysa false. */
  const step = (dir: -1 | 1) => {
    const at = open ? items.findIndex((i) => i.id === open.id) : -1;
    const next = at < 0 ? undefined : items[at + dir];
    if (!next) return false;
    setOpen(next);
    return true;
  };

  // --- Seçili görsellere toplu işlemler ---
  const chosen = items.filter((i) => selected.has(i.id));
  const selectedUnused = chosen.filter((i) => !i.uses.length).map((i) => i.id);
  const needAlt = chosen.filter((i) => i.kind === 'image' && !i.cover && !i.alt);
  const tagSelected = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    const t = bulkTag.trim();
    if (!t || !selected.size) return;
    setWorking('tag');
    try {
      await api('/api/admin/images', { method: 'PATCH', json: { ids: [...selected], addTag: t } }, pt('The image could not be saved.'));
      toast.success(pt('Tag added to {n} {n|image|images}', { n: selected.size }));
      setBulkTag('');
      await reload();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setWorking(null);
    }
  };
  /** Seçili görsellerden alt metni olmayanlara yapay zekâ ile alt metin yazar ve kaydeder (sonra gözden geçirilir). */
  const suggestSelected = async () => {
    setWorking('alt');
    let written = 0;
    for (const a of needAlt) {
      try {
        const { alt } = await aiRequest<{ alt: string }>({ action: 'alt-image', image: a.id, locale: defaultLocale(), context: a.uses[0]?.label ?? '' });
        if (!alt) continue;
        await api(`/api/admin/images?id=${a.id}`, { method: 'PATCH', json: { alt } }, pt('The alt text could not be saved.'));
        written++;
        setItems((prev) => prev.map((i) => (i.id === a.id ? { ...i, alt } : i)));
      } catch (err) {
        toast.error((err as Error).message);
        break;
      }
    }
    setWorking(null);
    if (written) toast.success(pt('Alt text written for {n} {n|image|images}. Read them and correct where needed.', { n: written }));
    stopSelecting();
    await reload();
  };

  const { cursor } = useListKeys<Asset>({
    items,
    enabled: view !== 'trash',
    rowSelector: (a) => `[data-asset="${a.id}"]`,
    onOpen: setOpen,
    onToggle: (a, range) => {
      setSelecting(true);
      toggle(a.id, range);
    },
    onClear: stopSelecting,
    onSearch: () => searchRef.current?.focus(),
  });

  const views = (['content', 'covers', 'files', 'unused', 'noalt', 'dupes', 'all', 'trash'] as View[]).filter((v) => (v === 'dupes' ? page.counts.dupes > 0 || view === 'dupes' : v === 'files' ? page.counts.files > 0 || view === 'files' : true));
  const countOf = (v: View) => (v === 'trash' ? page.trash : page.counts[v]);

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
        if (e.dataTransfer.files.length) enqueue([...e.dataTransfer.files]);
      }}
    >
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <label className="relative min-w-48 flex-1 basis-full sm:basis-auto">
          <Search className="pointer-events-none absolute top-1/2 start-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <input ref={searchRef} type="search" value={query} onChange={(e) => setQuery(e.target.value)} disabled={view === 'trash'} placeholder={pt('Search images')} aria-label={pt('Search images')} className={cn(control, 'w-full ps-9')} />
        </label>
        <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} disabled={view === 'trash'} aria-label={pt('Sort')} className={control}>
          {SORTS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
        </select>
        {(page.tags.length > 0 || tag) && (
          <select value={tag} onChange={(e) => setTag(e.target.value)} disabled={view === 'trash'} aria-label={pt('Tag')} className={cn(control, 'max-w-44')}>
            <option value="">{pt('All tags')}</option>
            {page.tags.map((t) => <option key={t.tag} value={t.tag}>{t.tag} ({t.n})</option>)}
          </select>
        )}
        <button type="button" onClick={() => (selecting ? stopSelecting() : setSelecting(true))} disabled={view === 'trash'} aria-pressed={selecting} className={cn(control, 'flex items-center gap-1.5 disabled:opacity-50', selecting && 'border-primary text-primary')}>
          <CheckSquare className="size-4" />
          <span className="hidden sm:inline">{selecting ? pt('Finish selecting') : pt('Select')}</span>
        </button>
        <Button variant="outline" onClick={() => setFromUrl('')} title={pt('Copy an image from another address into the library')}><Link2 /><span className="hidden sm:inline">{pt('From an address')}</span></Button>
        <Button onClick={() => fileRef.current?.click()}>
          {busyJobs ? <Loader2 className="animate-spin" /> : <Upload />}
          {busyJobs ? pt('Uploading {done}/{total}', { done: jobs.length - busyJobs, total: jobs.length }) : pt('Upload')}
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept={MEDIA_ACCEPT}
          multiple
          hidden
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            e.target.value = '';
            enqueue(files);
          }}
        />
      </div>
      <div className="mb-5">
        <Segmented
          value={view}
          options={views.map((v) => ({ value: v, label: <>{LABELS[v]}<span className="tnum text-muted-foreground">{countOf(v).toLocaleString(panelTag())}</span></> }))}
          onChange={(v) => (stopSelecting(), setView(v))}
          label={pt('Images')}
        />
      </div>

      {jobs.length > 0 && (
        <div className="mb-4 rounded-xl border bg-card p-3 shadow-tile" role="region" aria-label={pt('Uploads')}>
          <div className="mb-2 flex items-center gap-2 text-sm font-medium">
            <span className="flex-1">{busyJobs ? pt('Uploading {done}/{total}', { done: jobs.length - busyJobs, total: jobs.length }) : pt('{failed} {failed|upload|uploads} failed', { failed: failedJobs })}</span>
            {!busyJobs && <Button variant="ghost" size="icon-sm" onClick={() => setJobs([])} aria-label={pt('Close')}><X /></Button>}
          </div>
          <ul className="grid max-h-48 gap-1 overflow-y-auto text-sm">
            {jobs.map((j) => (
              <li key={j.key} className="flex items-start gap-2">
                <span className="mt-0.5 grid size-4 shrink-0 place-items-center">
                  {j.state === 'run' ? <Loader2 className="size-4 animate-spin text-muted-foreground" /> : j.state === 'fail' ? <X className="size-4 text-destructive" /> : j.state === 'wait' ? null : <Check className="size-4 text-read" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{j.file.name}</span>
                  {j.state === 'fail' && <span className="block text-xs text-destructive">{j.error}</span>}
                </span>
                {j.state !== 'fail' && <span className="shrink-0 text-xs text-muted-foreground">{j.state === 'same' ? pt('Already in the library') : j.state === 'wait' ? pt('Waiting') : j.state === 'run' ? size(j.file.size) : ''}</span>}
                {j.state === 'fail' && <Button variant="ghost" size="xs" className="shrink-0" onClick={() => retry(j)}><RefreshCw />{pt('Try again')}</Button>}
              </li>
            ))}
          </ul>
        </div>
      )}

      {view === 'unused' && orphans > 0 && !query.trim() && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border bg-card px-4 py-3 text-sm shadow-tile">
          <ImageOff className="size-4 shrink-0 text-muted-foreground" />
          <p className="min-w-0 flex-1">
            <Rich text={pt('<0>{v1}</0> {v1|image has|images have} not been used in any post, entry or page for more than a day and {v1|takes|take} up storage.', { v1: orphans.toLocaleString(panelTag()) })} tags={[<b className="tnum font-medium" />]} />
          </p>
          <Button variant="destructive" size="sm" disabled={deleting} onClick={() => setConfirm({ orphans: true })}>
            <Trash2 />
            {pt('Delete all')}
          </Button>
        </div>
      )}

      {view === 'trash' ? (
        <TrashList items={trash} loading={loading} working={Boolean(working) || deleting} onRestore={(ids) => void restore(ids)} onPurge={(purge) => setConfirm({ purge })} />
      ) : (
        <>
          <p className="tnum mb-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.8125rem] text-muted-foreground" aria-live="polite">
            <span>{pt('{v1} {v1|file|files}', { v1: page.total.toLocaleString(panelTag()) })}</span>
            {page.bytes > 0 && <span>· {pt('{size} in storage', { size: size(page.bytes) })}{page.pending > 0 && ` ${pt('({n} still being measured)', { n: page.pending })}`}</span>}
            {loading && <Loader2 className="size-3.5 animate-spin" />}
            <button type="button" onClick={() => setHealth(true)} className="ms-auto flex items-center gap-1 underline-offset-4 hover:text-foreground hover:underline"><Stethoscope className="size-3.5" />{pt('File check')}</button>
          </p>

          {items.length === 0 ? (
            <div className="grid place-items-center rounded-2xl border border-dashed px-6 py-16 text-center">
              <ImageOff className="size-6 text-muted-foreground" />
              <p className="mt-3 font-medium">{query.trim() || tag ? pt('No images match this search.') : EMPTY[view]}</p>
              {!query.trim() && !tag && view !== 'covers' && <p className="mt-1 text-sm text-muted-foreground">{pt('Drag files here, paste from the clipboard or use the Upload button.')}</p>}
            </div>
          ) : (
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(10rem,1fr))]">
              {items.map((a, i) => {
                const on = selected.has(a.id);
                const Icon = a.kind in KIND_ICON ? KIND_ICON[a.kind as keyof typeof KIND_ICON] : null;
                return (
                  <li key={a.id} className="min-w-0 [content-visibility:auto] [contain-intrinsic-size:auto_12rem]">
                    <button
                      type="button"
                      data-asset={a.id}
                      onClick={(e) => (selecting ? toggle(a.id, e.shiftKey) : setOpen(a))}
                      role={selecting ? 'checkbox' : undefined}
                      aria-checked={selecting ? on : undefined}
                      aria-label={a.alt || a.name || pt('Image without alt text')}
                      title={a.name ?? undefined}
                      style={{ backgroundColor: a.color ?? undefined }}
                      className={cn('group relative block aspect-square w-full overflow-hidden rounded-xl border bg-muted shadow-tile outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40', on && 'ring-2 ring-primary ring-offset-2 ring-offset-background', cursor === i && !on && 'ring-2 ring-ring/60')}
                    >
                      {Icon ? (
                        <span className="grid size-full place-items-center content-center gap-2 px-3 text-center text-xs text-muted-foreground"><Icon className="size-7" /><span className="line-clamp-2 break-all">{a.name ?? a.alt}</span></span>
                      ) : (
                        <img src={a.thumb} alt="" loading="lazy" decoding="async" className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" style={{ objectPosition: a.focus ? `${a.focus[0]}% ${a.focus[1]}%` : undefined }} />
                      )}
                      {selecting && (
                        <span className={cn('absolute top-2 start-2 grid size-6 place-items-center rounded-md border-2 border-white/90 text-white shadow', on ? 'bg-primary' : 'bg-black/40')} aria-hidden="true">
                          {on && <Check className="size-4" />}
                        </span>
                      )}
                      <span className="absolute inset-x-2 bottom-2 flex flex-wrap gap-1">
                        {!a.uses.length && <span className={badge}>{pt('Not in use')}</span>}
                        {!a.alt && !a.cover && isPicture(a) && <span className={badge}>{pt('No alt text')}</span>}
                        {a.twins > 0 && <span className={badge}>{pt('Copy ##duplicate')}</span>}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {page.more && (
            <div className="mt-6 grid">
              <button type="button" onClick={() => void load(view, query, sort, tag, items.length)} disabled={loading} className="btn ghost justify-self-center">
                {loading && <Loader2 className="size-4 animate-spin" />}<Rich text={pt('Show more <0>({v1})</0>', { v1: page.total - items.length })} tags={[<span className="tnum text-muted-foreground" />]} />
              </button>
            </div>
          )}
        </>
      )}

      {selecting && (
        <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-20 mt-6 flex flex-wrap items-center gap-2 rounded-xl border bg-background/95 p-2.5 shadow-lg backdrop-blur-md lg:bottom-3" role="region" aria-label={pt('Bulk actions')}>
          <span className="tnum px-1.5 text-sm font-medium">{pt('{size} selected', { size: selected.size })}</span>
          <Button variant="ghost" size="sm" onClick={() => setSelected(new Set(items.map((i) => i.id)))}>{pt('All visible ({items})', { items: items.length })}</Button>
          {selected.size > 0 && <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>{pt('Clear')}</Button>}
          {selected.size > 0 && (
            <form onSubmit={tagSelected} className="flex items-center gap-1">
              <input value={bulkTag} onChange={(e) => setBulkTag(e.target.value)} maxLength={40} list="toplu-etiketler" placeholder={pt('Add a tag')} aria-label={pt('Add a tag')} className={cn(control, 'h-8 w-32')} />
              <datalist id="toplu-etiketler">{page.tags.map((t) => <option key={t.tag} value={t.tag} />)}</datalist>
              <Button type="submit" variant="outline" size="icon-sm" disabled={!bulkTag.trim() || Boolean(working)} aria-label={pt('Add a tag')}>{working === 'tag' ? <Loader2 className="animate-spin" /> : <Tag />}</Button>
            </form>
          )}
          {ai && needAlt.length > 0 && (
            <Button variant="outline" size="sm" disabled={Boolean(working)} onClick={() => void suggestSelected()} title={pt('Write alt text with AI for the selected images that have none')}>
              {working === 'alt' ? <Loader2 className="animate-spin" /> : <WandSparkles />}{pt('Alt text ({n})', { n: needAlt.length })}
            </Button>
          )}
          <span className="ms-auto flex items-center gap-2">
            {selected.size > selectedUnused.length && <span className="hidden text-xs text-muted-foreground sm:inline">{pt('{v1} {v1|image is|images are} in use and will not be deleted', { v1: selected.size - selectedUnused.length })}</span>}
            <Button variant="outline" size="sm" className="text-destructive hover:bg-destructive/10 hover:text-destructive" disabled={!selectedUnused.length || deleting} onClick={() => setConfirm({ ids: selectedUnused })}>
              <Trash2 />{pt('Delete{v1}', { v1: selectedUnused.length ? ` (${selectedUnused.length})` : '' })}
            </Button>
            <Button variant="ghost" size="icon-sm" onClick={stopSelecting} aria-label={pt('Finish selecting')}><X /></Button>
          </span>
        </div>
      )}

      {dragging && (
        <div className="pointer-events-none fixed inset-0 z-50 grid place-items-center bg-background/80 backdrop-blur-sm">
          <div className="grid place-items-center gap-2 rounded-2xl border-2 border-dashed border-primary px-12 py-10 text-center">
            <Upload className="size-6 text-primary" />
            <p className="font-medium">{pt('Drop to upload')}</p>
          </div>
        </div>
      )}

      <AssetDialog
        asset={open}
        languages={languages}
        ai={ai}
        advance={advancing && items.length > 1}
        knownTags={page.tags.map((t) => t.tag)}
        onClose={() => setOpen(null)}
        onUpdated={updated}
        onDelete={(a, detach) => setConfirm({ ids: [a.id], detach })}
        onStep={items.length > 1 ? step : undefined}
      />
      <HealthDialog open={health} backup={backup} onClose={() => setHealth(false)} onRepaired={() => void reload()} />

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
                      ? pt('It is taken out of the posts, pages and entries listed under “Where it is used”, then moved to the trash. Old versions of posts keep pointing to it; restoring it from the trash within 45 days brings it back there, but not into the current texts.')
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
          const Icon = t.kind in KIND_ICON ? KIND_ICON[t.kind as keyof typeof KIND_ICON] : null;
          return (
            <li key={t.id} className="flex items-center gap-3 rounded-xl border bg-card p-2 shadow-tile">
              <span className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-lg bg-muted text-muted-foreground">
                {Icon ? <Icon className="size-5" /> : <img src={`/api/admin/images?trashed=${t.id}`} alt="" loading="lazy" className="size-full object-cover" />}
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
