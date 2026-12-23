// Panelde indirme yöneticisi: yükleme alanı ve kuyruğu, dosya listesi (durum, 30 günlük sayaç, bağlantı kopyalama, sıralama,
// toplu işlem), koleksiyonlar ve çöp kutusu. Dosya ve koleksiyon pencereleri kendi dosyalarındadır.
import { panelTag, pt } from '@/lib/pt';
import { api } from '@/components/admin/api';
import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { toast } from 'sonner';
import {
  CalendarClock, Download, ExternalLink, FolderInput, FolderOpen, GripVertical, Info, KeyRound, MoreHorizontal, Pencil, Plus, RotateCcw, SquareCheck, Trash2, TriangleAlert, Upload, X,
} from 'lucide-react';
import type { Visibility } from '@/lib/downloads';
import type { AdminLanguage } from '@/components/admin/LocaleTabs';
import { HANDLE_CLASS, useDragSort } from '@/components/admin/useDragSort';
import { BulkAction, BulkBar } from '@/components/admin/BulkBar';
import { EmptyState, FilterField, filterSelect, FilterTabs, ListBar } from '@/components/admin/ListBar';
import { SwipeRow } from '@/components/admin/SwipeRow';
import { PageActions } from '@/components/admin/PageActions';
import { Button } from '@/components/admin/ui/button';
import { Segmented } from '@/components/admin/ui/segmented';
import { Progress } from '@/components/admin/ui/progress';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/admin/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/admin/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { Ask, CopyButton, Ext, Field, Spark, StatusBadge, VIS, VIS_KEYS, dayTime, field, fromInput, hint, label, size, visOptions, type Call, type CollectionView, type DownloadState, type DownloadView, type Question } from './shared';
import { CollectionDialog } from './CollectionDialog';
import { FileDialog, type Section } from './FileDialog';
import { useUploads } from './useUploads';

type Tab = 'files' | 'collections' | 'trash';
type Sort = 'own' | 'name' | 'date' | 'size' | 'downloads';
/** Diskte bundan az yer kalınca not uyarı rengini alır. */
const LOW_DISK = 2 * 1024 ** 3;

const usesOf = (rows: { usage: DownloadView['usage'] }[]) => {
  const seen = new Map(rows.flatMap((r) => r.usage).map((u) => [`${u.label}|${u.href ?? ''}`, u]));
  return [...seen.values()];
};

/** Toplu bitiş tarihi penceresi. */
function ExpiryDialog({ count, onSave, onClose }: { count: number; onSave: (iso: string) => void; onClose: () => void }) {
  const [value, setValue] = useState('');
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{pt('Set an end date')}</DialogTitle>
          <DialogDescription>{pt('{n} {n|file|files}. After this moment they cannot be downloaded.', { n: count })}</DialogDescription>
        </DialogHeader>
        <Field title={pt('Available until')}><input className={field} type="datetime-local" value={value} onChange={(e) => setValue(e.target.value)} /></Field>
        <DialogFooter className="sm:justify-between">
          <Button type="button" variant="ghost" onClick={() => onSave('')}>{pt('Remove the end date')}</Button>
          <Button type="button" disabled={!value} onClick={() => onSave(fromInput(value))}>{pt('Save')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function DownloadManager({ initial, languages, base, origin, listing, listingHref, cloudflare, view = 'files', open = null, attention = false, startUpload = false }: {
  initial: DownloadState; languages: AdminLanguage[];
  /** İndirilenlerin sitedeki adresi: /downloads · /indirilenler */ base: string; origin: string;
  /** İndirilenler sayfası yayında mı; değilse ayarına giden bağlantı gösterilir. */ listing: boolean; listingHref: string;
  /** Site Cloudflare'de mi çalışıyor: dosya sınırı oradan gelir. */ cloudflare: boolean;
  /** Açılıştaki sekme (?view=collections). */ view?: Tab;
  /** Açılışta penceresi açılan dosya (?file=12&section=stats). */ open?: { id: number; section: Section } | null;
  /** Yalnızca yakında kapanacak dosyalar (?filter=attention). */ attention?: boolean;
  /** "Yeni" kutusundan gelindi (?upload=1): dosya seçme düğmesi odağı alır. */ startUpload?: boolean;
}) {
  const [state, setState] = useState(initial);
  const [tab, setTabState] = useState<Tab>(view);
  // Sekme adrese yansır: yenileyince aynı sekme açılır.
  const setTab = (next: Tab) => {
    setTabState(next);
    const url = new URL(location.href);
    if (next !== 'files') url.searchParams.set('view', next);
    else url.searchParams.delete('view');
    history.replaceState(history.state, '', url);
  };
  const [filter, setFilter] = useState<Visibility | 'all' | 'attention'>(attention ? 'attention' : 'all');
  const [sort, setSort] = useState<Sort>('own');
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [editing, setEditing] = useState<{ id: number; key: number; section?: Section } | null>(open ? { ...open, key: 0 } : null);
  const [collection, setCollection] = useState<number | 'new' | null>(null);
  const [ask, setAsk] = useState<Question | null>(null);
  const [expiry, setExpiry] = useState(false);
  const [target, setTarget] = useState<{ visibility: Visibility; collection: string }>({ visibility: 'closed', collection: '' });
  const [over, setOver] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const chooser = useRef<HTMLButtonElement>(null);

  // Adresteki tek seferlik istekler yenileyince yinelenmesin.
  useEffect(() => {
    const url = new URL(location.href);
    for (const k of ['file', 'section', 'upload', 'filter']) url.searchParams.delete(k);
    history.replaceState(history.state, '', url);
    if (startUpload) {
      chooser.current?.scrollIntoView({ block: 'center' });
      chooser.current?.focus();
    }
  }, []);

  const urlOf = (key: string) => `${origin}${base}/${encodeURIComponent(key)}`;
  const addressOf = (r: { visibility: Visibility; slug: string; token: string }) => urlOf(r.visibility === 'unlisted' ? r.token : r.slug);

  const call: Call = async (action, payload = {}, done) => {
    try {
      const next = await api<DownloadState & Record<string, unknown>>('/api/admin/download', { method: 'POST', json: { action, ...payload } });
      setState(next);
      if (done) toast.success(done);
      return next;
    } catch (e) {
      toast.error((e as Error).message);
      return null;
    }
  };

  const uploads = useUploads({
    limit: state.limit, setState,
    // Tek dosya yüklendiyse penceresi açılır: adı ve erişimi orada düzenlenir.
    onDone: (ids) => {
      if (ids.length === 1) setEditing((now) => now ?? { id: ids[0]!, key: Date.now() });
      else toast.success(pt('{n} {n|file|files} uploaded', { n: ids.length }));
    },
  });
  const upload = (files: File[]) => uploads.add(files, { visibility: target.visibility, ...(target.collection ? { collection: target.collection } : {}) });
  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    const files = [...e.dataTransfer.files];
    if (files.length) upload(files);
  };

  const rows = useMemo(() => {
    const needle = q.trim().toLocaleLowerCase();
    const list = state.downloads.filter((r) => (filter === 'all' || (filter === 'attention' ? r.warning !== null : r.visibility === filter)) && (!needle || `${r.title} ${r.versions.map((v) => v.fileName).join(' ')}`.toLocaleLowerCase().includes(needle)));
    const by: Record<Sort, ((a: DownloadView, b: DownloadView) => number) | null> = {
      own: null,
      name: (a, b) => a.title.localeCompare(b.title, panelTag(), { numeric: true }),
      date: (a, b) => b.createdAt.localeCompare(a.createdAt),
      size: (a, b) => (b.current?.size ?? 0) - (a.current?.size ?? 0),
      downloads: (a, b) => b.downloadCount - a.downloadCount,
    };
    return by[sort] ? list.sort(by[sort]) : list;
  }, [state.downloads, filter, q, sort]);
  const attentionCount = state.downloads.filter((r) => r.warning).length;
  // Sürükleyerek sıralama yalnızca bütün liste kendi sırasıyla görünürken anlamlıdır.
  const sortable = sort === 'own' && filter === 'all' && !q.trim() && rows.length > 1;
  const fileSort = useDragSort<DownloadView>(rows, (r) => r.id, (fn) => setState((s) => ({ ...s, downloads: fn(s.downloads) })), (ids) => void call('order', { ids }));
  const collectionSort = useDragSort<CollectionView>(state.collections, (c) => c.id, (fn) => setState((s) => ({ ...s, collections: fn(s.collections) })), (ids) => void call('collection-order', { ids }));
  const total30 = state.downloads.reduce((a, r) => a + r.last30, 0);
  const chosen = rows.filter((r) => selected.has(r.id)).map((r) => r.id);
  const editingRow = editing ? state.downloads.find((r) => r.id === editing.id) : undefined;
  const collectionRow = typeof collection === 'number' ? state.collections.find((c) => c.id === collection) ?? null : null;
  const pick = (id: number) => setSelected((s) => {
    const next = new Set(s);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });
  const bulk = async (visibility: Visibility, sure = false) => {
    const uses = visibility === 'closed' && !sure ? usesOf(state.downloads.filter((r) => chosen.includes(r.id) && r.visibility !== 'closed')) : [];
    if (uses.length) {
      return setAsk({ title: pt('Close {n} {n|file|files}?', { n: chosen.length }), text: pt('Nobody can download a closed file. Links in these places stop working until you open it again.'), action: pt('Close ##verb-download'), uses, run: () => void bulk(visibility, true) });
    }
    const res = await call('visibility', { ids: chosen, visibility });
    if (!res) return;
    const skipped = Number(res.skipped) || 0;
    if (skipped) toast.warning(pt('Files without a password were left unchanged: {n}.', { n: skipped }));
    else toast.success(pt('Access changed'));
    setSelected(new Set());
  };
  const collect = async (collectionId: number | null) => {
    if (await call('collect', { ids: chosen, collectionId }, collectionId ? pt('Added to the collection') : pt('Taken out of the collection'))) setSelected(new Set());
  };
  const endAt = async (expiresAt: string) => {
    if (await call('expiry', { ids: chosen, expiresAt }, expiresAt ? pt('End date set') : pt('End date removed'))) setSelected(new Set());
    setExpiry(false);
  };
  const trash = (ids: number[]) => setAsk({
    title: pt('Move {n} {n|file|files} to the trash?', { n: ids.length }), text: pt('Shared links stop working at once. You can restore a file from the trash for 30 days, with its address and counts.'), action: pt('Move to trash'),
    uses: usesOf(state.downloads.filter((r) => ids.includes(r.id))),
    run: async () => {
      if (!(await call('trash', { ids }))) return;
      setSelected(new Set());
      setEditing(null);
      toast.success(pt('{n} {n|file|files} moved to the trash', { n: ids.length }), { action: { label: pt('Undo'), onClick: () => void call('restore', { ids }, pt('Restored')) } });
    },
  });
  const purge = (ids: number[]) => setAsk({
    title: pt('Delete {n} {n|file|files}?', { n: ids.length }), text: pt('The files, all their versions and download counts are deleted for good. Links that were shared stop working.'), action: pt('Delete for good'),
    run: () => void call('purge', { ids }, pt('{n} {n|file|files} deleted', { n: ids.length })),
  });
  const lowDisk = Boolean(state.disk && state.disk.free < LOW_DISK);

  const stats = [
    { n: new Intl.NumberFormat(panelTag()).format(state.downloads.length), text: pt('{n|file|files}', { n: state.downloads.length }), tone: 'var(--write)' },
    { n: new Intl.NumberFormat(panelTag()).format(total30), text: pt('{n|download|downloads} in 30 days', { n: total30 }), tone: 'var(--signal)' },
    { n: size(state.storage), text: pt('storage used'), tone: 'var(--listen)' },
  ];

  const sortChoice = (
    <select className={filterSelect} value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label={pt('Sort by')}>
      <option value="own">{pt('Your own order')}</option>
      <option value="name">{pt('Name')}</option>
      <option value="date">{pt('Newest first')}</option>
      <option value="size">{pt('Largest first')}</option>
      <option value="downloads">{pt('Most downloaded')}</option>
    </select>
  );

  return (
    <div className="grid gap-5 pb-20">
      {/* Yükleme başlıktaki düğmeden her sekmede yapılabilir; geniş ekranda dosyalar kutuya da bırakılabilir. */}
      <PageActions><Button onClick={() => picker.current?.click()}><Upload />{pt('Upload')}</Button></PageActions>
      {/* Telefonda dosya listesi yukarıda başlar: yükleme kutusu ve sınır notu sona iner (disk doluysa not yerinde kalır). */}
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        {stats.map((s) => (
          <div key={s.text} className="rounded-2xl border bg-card px-3 py-2 shadow-tile sm:p-4" style={{ background: `linear-gradient(135deg, color-mix(in srgb, ${s.tone} 13%, var(--card)), var(--card) 70%)` }}>
            <span className="tnum block text-xl font-bold tracking-tight sm:text-3xl">{s.n}</span>
            <span className="block truncate text-xs text-muted-foreground sm:text-sm" title={s.text}>{s.text}</span>
          </div>
        ))}
      </div>

      <p className={cn('flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-sm', cloudflare || lowDisk ? 'ton-caution kutu-ton' : 'bg-card text-muted-foreground', !lowDisk && 'max-sm:order-last')} role="note">
        {cloudflare || lowDisk ? <TriangleAlert className="mt-0.5 size-4 shrink-0 text-caution" /> : <Info className="mt-0.5 size-4 shrink-0" />}
        <span>
          {cloudflare
            ? pt('This site runs on Cloudflare, which accepts at most {limit} in one upload. A larger file cannot be uploaded here.', { limit: size(state.limit) })
            : state.disk
              ? pt('One file can be up to {limit}. The server’s disk has {free} free of {total}.', { limit: size(state.limit), free: size(state.disk.free), total: size(state.disk.total) })
              : pt('This site runs on its own server: one file can be up to {limit}. Make sure the disk has room for what you upload.', { limit: size(state.limit) })}
        </span>
      </p>

      <div
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={drop}
        className={cn('grid place-items-center gap-2 rounded-2xl border-2 border-dashed px-4 py-5 text-center transition-colors sm:px-6 sm:py-8', !uploads.list.length && 'max-sm:order-last', over ? 'border-ring bg-accent' : 'border-border')}
      >
        <Upload className="size-6 text-muted-foreground max-sm:hidden" />
        <p className="font-medium max-sm:hidden">{pt('Drop files here to upload')}</p>
        <div className="flex flex-wrap items-end justify-center gap-3 text-start">
          <label className="grid gap-1">
            <span className={label}>{pt('Who can download')}</span>
            {/* Şifreli erişim burada yok: her dosyanın şifresi kendi penceresinde verilir. */}
            <select className={cn(field, 'w-44')} value={target.visibility} onChange={(e) => setTarget({ ...target, visibility: e.target.value as Visibility })}>
              {VIS_KEYS.filter((v) => v !== 'password').map((v) => <option key={v} value={v}>{VIS[v].label()}</option>)}
            </select>
          </label>
          {state.collections.length > 0 && (
            <label className="grid gap-1">
              <span className={label}>{pt('Collection')}</span>
              <select className={cn(field, 'w-44')} value={target.collection} onChange={(e) => setTarget({ ...target, collection: e.target.value })}>
                <option value="">{pt('None ##collection')}</option>
                {state.collections.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
              </select>
            </label>
          )}
        </div>
        <p className={hint}>{VIS[target.visibility].hint()}</p>
        <input ref={picker} type="file" multiple hidden onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ''; if (files.length) upload(files); }} />
        <Button ref={chooser} type="button" size="sm" className="mt-1" onClick={() => picker.current?.click()}><Plus />{pt('Choose files')}</Button>
        {uploads.list.length > 0 && (
          <ul className="mt-2 grid w-full max-w-md gap-2 text-start" aria-label={pt('Uploads')}>
            {uploads.list.map((u) => (
              <li key={u.key} className="grid gap-1">
                <span className="flex items-center gap-2 text-xs">
                  <span className="min-w-0 flex-1 truncate">{u.file.name}</span>
                  <span className={cn('tnum shrink-0', u.status === 'failed' ? 'text-destructive' : 'text-muted-foreground')}>{u.status === 'failed' ? pt('Not uploaded') : u.status === 'waiting' ? pt('Waiting') : `${u.progress}%`}</span>
                  {u.status === 'failed' && !uploads.tooLarge(u) && <Button type="button" variant="ghost" size="icon" className="size-9 sm:size-7" onClick={() => uploads.retry(u.key)} aria-label={pt('Try “{name}” again', { name: u.file.name })} title={pt('Try again')}><RotateCcw /></Button>}
                  <Button type="button" variant="ghost" size="icon" className="size-9 sm:size-7" onClick={() => uploads.remove(u.key)} aria-label={u.status === 'failed' ? pt('Remove “{name}” from the list', { name: u.file.name }) : pt('Cancel the upload of “{name}”', { name: u.file.name })} title={u.status === 'failed' ? pt('Remove') : pt('Cancel')}><X /></Button>
                </span>
                {u.status === 'failed' ? <span className="text-xs text-destructive" role="alert">{u.error}</span> : <Progress value={u.progress} />}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Segmented label={pt('View')} value={tab} onChange={setTab} options={[{ value: 'files', label: pt('Files') }, { value: 'collections', label: <>{pt('Collections')}{state.collections.length > 0 && <span className="tnum text-muted-foreground">{state.collections.length}</span>}</> }, ...(state.trash.length || tab === 'trash' ? [{ value: 'trash' as const, label: <>{pt('Trash')}<span className="tnum text-muted-foreground">{state.trash.length}</span></> }] : [])]} />
        <span className="me-auto" />
        {!listing && <a className="dokun text-xs text-muted-foreground underline underline-offset-2" href={listingHref}>{pt('The Downloads page is not published')}</a>}
        {listing && <a className="dokun inline-flex items-center gap-1 text-xs text-muted-foreground underline underline-offset-2" href={base} target="_blank" rel="noopener"><ExternalLink className="size-3.5" />{pt('Downloads page')}</a>}
      </div>

      {tab === 'files' && (
        <div className="grid gap-3">
          {state.downloads.length > 0 && (
            <ListBar
              className="mb-0 sm:mb-0"
              search={{ value: q, onChange: setQ, label: pt('Search files') }}
              active={sort === 'own' ? 0 : 1}
              onClear={() => setSort('own')}
              inline={sortChoice}
              sheet={<FilterField label={pt('Sort by')}>{sortChoice}</FilterField>}
              tabs={<FilterTabs label={pt('Filter by access')} value={filter} onChange={setFilter} tabs={[{ key: 'all', label: pt('All') }, ...visOptions().map((o) => ({ key: o.value, label: o.label })), ...(attentionCount || filter === 'attention' ? [{ key: 'attention' as const, label: pt('Closing soon'), count: attentionCount, alert: true }] : [])]} />}
            />
          )}
          {chosen.length > 0 && (
            <BulkBar count={chosen.length} onClear={() => setSelected(new Set())}>
              <DropdownMenu>
                <DropdownMenuTrigger asChild><BulkAction main icon={<KeyRound />} label={pt('Change access')} /></DropdownMenuTrigger>
                <DropdownMenuContent side="top" sideOffset={10} collisionPadding={12}>{VIS_KEYS.map((v) => <DropdownMenuItem key={v} onSelect={() => void bulk(v)}>{VIS[v].label()}</DropdownMenuItem>)}</DropdownMenuContent>
              </DropdownMenu>
              {state.collections.length > 0 && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild><BulkAction icon={<FolderInput />} label={pt('Collection')} /></DropdownMenuTrigger>
                  <DropdownMenuContent side="top" sideOffset={10} collisionPadding={12} className="max-h-72 overflow-y-auto">
                    {state.collections.map((c) => <DropdownMenuItem key={c.id} onSelect={() => void collect(c.id)}>{c.title}</DropdownMenuItem>)}
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onSelect={() => void collect(null)}>{pt('Take out of the collection')}</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
              <BulkAction icon={<CalendarClock />} label={pt('End date')} onClick={() => setExpiry(true)} />
              <BulkAction danger icon={<Trash2 />} label={pt('Move to trash')} onClick={() => trash(chosen)} />
            </BulkBar>
          )}
          {state.downloads.length === 0 ? null : rows.length === 0 ? (
            <EmptyState title={pt('No files match.')}><Button variant="outline" onClick={() => (setFilter('all'), setQ(''))}>{pt('Clear filter')}</Button></EmptyState>
          ) : (
            <ul className="overflow-hidden rounded-2xl border bg-card shadow-tile" aria-label={pt('Files')}>
              {rows.map((r, i) => (
                <li key={r.id} ref={fileSort.rowRef(r.id)} className={cn('border-b bg-card last:border-b-0', fileSort.dragId === r.id && 'relative z-10 shadow-lg')}>
                  {/* Telefonda sola kaydırma çöpe taşır (geri alınabilir), basılı tutmak seçimi başlatır. */}
                  <SwipeRow left={{ label: pt('Move to trash'), tone: 'var(--destructive)', run: () => trash([r.id]) }} onHold={() => pick(r.id)} onTap={chosen.length ? () => pick(r.id) : undefined}>
                  <div className={cn('flex items-center gap-2 py-2 pe-2 sm:gap-3 sm:pe-3', sortable ? 'ps-1' : 'ps-3', selected.has(r.id) && 'bg-accent/50')}>
                  {sortable && <button type="button" data-kendi className={cn(HANDLE_CLASS, '-me-1 sm:-me-2')} aria-label={pt('Move “{title}”', { title: r.title })} {...fileSort.handle(r.id, i)}><GripVertical className="size-4" /></button>}
                  <label className={cn('-m-2 grid shrink-0 place-items-center p-2', !chosen.length && 'pointer-coarse:hidden')}><input type="checkbox" className="size-4 pointer-coarse:size-5" checked={selected.has(r.id)} onChange={() => pick(r.id)} aria-label={pt('Select “{title}”', { title: r.title })} /></label>
                  <Ext name={r.current?.fileName ?? ''} />
                  <button type="button" className="min-w-0 flex-1 text-start pointer-coarse:py-0.5" onClick={() => setEditing({ id: r.id, key: Date.now() })}>
                    <span className="block truncate text-sm font-medium">{r.title}</span>
                    <span className="tnum block truncate text-xs text-muted-foreground">
                      {r.current ? `${r.current.fileName} · ${size(r.current.size)}` : pt('No file uploaded')}
                      {r.versions.length > 1 && ` · ${pt('{n} versions', { n: r.versions.length })}`}
                      {r.collectionId !== null && ` · ${state.collections.find((c) => c.id === r.collectionId)?.title ?? ''}`}
                    </span>
                    {r.warning && (
                      <span className="mt-0.5 flex items-center gap-1 text-xs font-medium text-caution">
                        <TriangleAlert className="size-3 shrink-0" />
                        <span className="truncate">{r.warning === 'expiring' ? pt('Available until {date}', { date: dayTime(r.expiresAt!) }) : pt('{n} of {max} downloads used', { n: r.downloadCount, max: r.maxDownloads! })}</span>
                      </span>
                    )}
                  </button>
                  <StatusBadge visibility={r.visibility} state={r.state} />
                  <span className="hidden items-center gap-3 md:flex" title={pt('{n} {n|download|downloads} in total', { n: r.downloadCount })}>
                    <Spark series={r.series} />
                    <span className="w-14 text-end">
                      <span className="tnum block text-sm font-medium">{r.last30 || '—'}</span>
                      <span className="block text-2xs text-muted-foreground">{pt('30 days')}</span>
                    </span>
                  </span>
                  <div className="flex shrink-0 items-center">
                    {r.visibility !== 'closed' && <span className="hidden sm:block"><CopyButton url={addressOf(r)} small /></span>}
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild><Button data-kendi variant="ghost" size="icon" className="size-10 sm:size-8" aria-label={pt('{title}: options', { title: r.title })}><MoreHorizontal /></Button></DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="min-w-44">
                        <DropdownMenuItem onSelect={() => pick(r.id)}><SquareCheck />{selected.has(r.id) ? pt('Clear selection') : pt('Select')}</DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => setEditing({ id: r.id, key: Date.now() })}><Pencil />{pt('Edit')}</DropdownMenuItem>
                        <DropdownMenuItem asChild><a href={`${base}/${encodeURIComponent(r.slug)}`} target="_blank" rel="noopener"><ExternalLink />{r.visibility === 'closed' ? pt('Preview ##verb') : pt('View on the site')}</a></DropdownMenuItem>
                        {r.current && <DropdownMenuItem asChild><a href={`/api/admin/download-file?version=${r.current.id}`}><Download />{pt('Download')}</a></DropdownMenuItem>}
                        <DropdownMenuSeparator />
                        <DropdownMenuItem variant="destructive" onSelect={() => trash([r.id])}><Trash2 />{pt('Move to trash')}</DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                  </div>
                  </SwipeRow>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {tab === 'collections' && (
        <div className="grid gap-3">
          <div><Button size="sm" onClick={() => setCollection('new')}><Plus />{pt('New collection')}</Button></div>
          {state.collections.length === 0 ? (
            <EmptyState icon={<FolderOpen />} title={pt('No collections yet')} text={pt('Put several files behind one link, such as a press kit or the files of a talk.')} />
          ) : (
            <ul className="overflow-hidden rounded-2xl border bg-card shadow-tile" aria-label={pt('Collections')}>
              {state.collections.map((c, i) => (
                <li key={c.id} ref={collectionSort.rowRef(c.id)} className={cn('flex items-center gap-3 border-b bg-card py-2 pe-2 last:border-b-0', state.collections.length > 1 ? 'ps-1' : 'ps-3', collectionSort.dragId === c.id && 'relative z-10 shadow-lg')}>
                  {state.collections.length > 1 && <button type="button" className={cn(HANDLE_CLASS, '-me-2')} aria-label={pt('Move “{title}”', { title: c.title })} {...collectionSort.handle(c.id, i)}><GripVertical className="size-4" /></button>}
                  <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-muted"><FolderOpen className="size-4" /></span>
                  <button type="button" className="min-w-0 flex-1 text-start" onClick={() => setCollection(c.id)}>
                    <span className="block truncate text-sm font-medium">{c.title}</span>
                    <span className="tnum block text-xs text-muted-foreground">{pt('{n} {n|file|files}', { n: c.files.length })}</span>
                  </button>
                  <StatusBadge visibility={c.visibility} />
                  {c.visibility !== 'closed' && <CopyButton url={addressOf(c)} small />}
                  <Button variant="ghost" size="icon" className="size-10 sm:size-8" onClick={() => setCollection(c.id)} aria-label={pt('Edit')}><Pencil /></Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {tab === 'trash' && (
        <div className="grid gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <p className="me-auto text-sm text-muted-foreground">{pt('Files in the trash cannot be opened from any link. They are deleted for good after 30 days.')}</p>
            {state.trash.length > 0 && <Button size="sm" variant="ghost" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => purge(state.trash.map((t) => t.id))}><Trash2 />{pt('Empty the trash')}</Button>}
          </div>
          {state.trash.length === 0 ? <EmptyState icon={<Trash2 />} title={pt('The trash is empty.')} /> : (
            <ul className="overflow-hidden rounded-2xl border bg-card shadow-tile" aria-label={pt('Trash')}>
              {state.trash.map((f) => (
                <li key={f.id} className="flex items-center gap-3 border-b py-2 pe-2 ps-3 last:border-b-0">
                  <Ext name={f.fileName} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{f.title}</span>
                    <span className="tnum block truncate text-xs text-muted-foreground">{size(f.size)} · {pt('{n} {n|day|days} left', { n: f.daysLeft })}</span>
                  </span>
                  <Button size="sm" variant="outline" onClick={() => void call('restore', { ids: [f.id] }, pt('Restored'))}><RotateCcw />{pt('Restore')}</Button>
                  <Button variant="ghost" size="icon" className="size-10 text-destructive hover:bg-destructive/10 hover:text-destructive sm:size-8" onClick={() => purge([f.id])} aria-label={pt('Delete “{title}” for good', { title: f.title })} title={pt('Delete for good')}><Trash2 /></Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {editingRow && <FileDialog key={editing!.key} row={editingRow} state={state} languages={languages} start={editing!.section} urlOf={urlOf} call={call} setState={setState} onClose={() => setEditing(null)} onDelete={() => trash([editingRow.id])} />}
      {collection !== null && (collection === 'new' || collectionRow) && (
        <CollectionDialog key={String(collection)} row={collectionRow} state={state} languages={languages} urlOf={urlOf} call={call} onClose={(id) => setCollection(id ?? null)} />
      )}
      {expiry && <ExpiryDialog count={chosen.length} onSave={(iso) => void endAt(iso)} onClose={() => setExpiry(false)} />}
      <Ask question={ask} onClose={() => setAsk(null)} />
    </div>
  );
}
