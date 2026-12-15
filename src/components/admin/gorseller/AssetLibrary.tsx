import { defaultLocale } from '@/lib/locale';
import { panelTag, pt } from '@/lib/pt';
import { Rich } from '@/components/admin/Rich';
import { timeZone } from '../../../lib/time';
import { api } from '@/components/admin/api';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, ArrowRight, Check, CheckSquare, Copy, ExternalLink, ImageOff, Loader2, RefreshCw, Search, Trash2, Upload, WandSparkles, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/admin/ui/button';
import { Segmented } from '@/components/admin/ui/segmented';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/admin/ui/dialog';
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
import { uploadImage } from '@/components/admin/post/ImageDialog';
import { aiRequest } from '@/components/admin/post/ai';
import { cn } from '@/lib/utils';

export interface Use { label: string; href?: string }
export interface Asset {
  id: string;
  url: string;
  thumb: string;
  preview: string;
  original: string;
  alt: string;
  width: number | null;
  height: number | null;
  createdAt: string;
  /** Kayıt kapağı: sitede alt metni kaydın adıdır, alt metin denetimine girmez. */
  cover: boolean;
  uses: Use[];
}
export type Filter = 'content' | 'covers' | 'unused' | 'noalt' | 'all';
interface Page { items: Asset[]; total: number; more: boolean }

const FILTERS: { value: Filter; label: string }[] = [
  { value: 'content', get label() { return pt('Posts and pages'); } },
  { value: 'covers', get label() { return pt('Entry covers'); } },
  { value: 'unused', get label() { return pt('Unused'); } },
  { value: 'noalt', get label() { return pt('No alt text'); } },
  { value: 'all', get label() { return pt('All'); } },
];
const EMPTY: Record<Filter, string> = {
  get content() { return pt('No images have been uploaded to posts or pages.'); },
  get covers() { return pt('No entry covers.'); },
  get unused() { return pt('No unused images.'); },
  get noalt() { return pt('Every image in posts and pages has alt text.'); },
  get all() { return pt('No images uploaded yet.'); },
};
const when = (iso: string) => new Intl.DateTimeFormat(panelTag(), { dateStyle: 'long', timeStyle: 'short', timeZone: timeZone() }).format(new Date(iso));
const control = 'h-9 rounded-md border border-input bg-card px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25';

/** Medya kütüphanesi: bütün görseller, nerede kullanıldıkları, alt metinleri; yükleme ve kullanılmayanları silme. */
export default function AssetLibrary({ initial, filter: initialFilter, query: initialQuery, ai = false, orphans: initialOrphans = 0 }: { initial: Page; filter: Filter; query: string; /** Yapay zekâ modülü açıksa alt metin önerilir. */ ai?: boolean; /** Bir günden eski ve hiçbir yerde kullanılmayan görsel sayısı: toplu temizlik için. */ orphans?: number }) {
  const [items, setItems] = useState(initial.items);
  const [total, setTotal] = useState(initial.total);
  const [more, setMore] = useState(initial.more);
  const [filter, setFilter] = useState<Filter>(initialFilter);
  const [query, setQuery] = useState(initialQuery);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState<Asset | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  // Seçili görseller ya da 'orphans': bir günden eski bütün kullanılmayanların toplu temizliği.
  const [confirmDelete, setConfirmDelete] = useState<string[] | 'orphans' | null>(null);
  const [orphans, setOrphans] = useState(initialOrphans);
  const [deleting, setDeleting] = useState(false);
  const [uploading, setUploading] = useState<{ done: number; total: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  // Eski bir isteğin yanıtı yenisinin üzerine yazmasın.
  const turn = useRef(0);
  const first = useRef(true);

  const load = useCallback(async (f: Filter, q: string, offset: number) => {
    const mine = ++turn.current;
    setLoading(true);
    try {
      const page = await api<Page>(`/api/admin/images?f=${f}&q=${encodeURIComponent(q.trim())}&offset=${offset}`, {}, pt('The images could not be loaded.'));
      if (mine !== turn.current) return;
      setItems((prev) => (offset ? [...prev, ...page.items] : page.items));
      setTotal(page.total);
      setMore(page.more);
    } catch (e) {
      if (mine === turn.current) toast.error((e as Error).message);
    } finally {
      if (mine === turn.current) setLoading(false);
    }
  }, []);

  // Süzgeç ve arama adres satırında durur; sunucu ilk sayfayı aynı değerlerle çizer (bkz. gorseller.astro).
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const url = new URL(location.href);
    if (filter === 'content') url.searchParams.delete('filter');
    else url.searchParams.set('filter', filter);
    if (query.trim()) url.searchParams.set('q', query.trim());
    else url.searchParams.delete('q');
    history.replaceState(null, '', url);
    const t = setTimeout(() => void load(filter, query, 0), query ? 250 : 0);
    return () => clearTimeout(t);
  }, [filter, query, load]);

  const stopSelecting = () => {
    setSelecting(false);
    setSelected(new Set());
  };
  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const upload = async (files: File[]) => {
    const images = files.filter((f) => f.type.startsWith('image/'));
    if (!images.length) return void toast.error(pt('Choose an image file.'));
    setUploading({ done: 0, total: images.length });
    const added: Asset[] = [];
    let failed = 0;
    for (const file of images) {
      try {
        const { id } = await uploadImage(file, '');
        added.push(await api<Asset>(`/api/admin/images?id=${id}`));
      } catch (e) {
        failed++;
        toast.error(`${file.name}: ${(e as Error).message || pt('could not be uploaded')}`);
      }
      setUploading((u) => u && { ...u, done: u.done + 1 });
    }
    setUploading(null);
    if (!added.length) return;
    // Yeni görsel henüz bir yerde kullanılmıyor: "Kayıt kapakları" dışındaki her görünümde başa eklenir.
    if (filter !== 'covers' && !query.trim()) {
      setItems((prev) => [...added.reverse(), ...prev]);
      setTotal((t) => t + added.length);
    }
    toast.success(pt('{added} {added|image|images} uploaded{v2}. Don’t forget to add alt text.', { added: added.length, v2: failed ? pt(', {failed} failed', { failed }) : '' }));
    if (added.length === 1) setOpen(added[0]!);
  };

  const remove = async (ids: string[] | 'orphans') => {
    setDeleting(true);
    try {
      if (ids === 'orphans') {
        const res = await api<{ deleted: number; orphans: number }>('/api/admin/images', { method: 'DELETE', json: { orphans: true } }, pt('The images could not be deleted.'));
        setOrphans(res.orphans);
        if (res.deleted) toast.success(pt('{deleted} {deleted|image|images} permanently deleted', { deleted: res.deleted }));
        stopSelecting();
        setOpen(null);
        await load(filter, query, 0);
        return;
      }
      const res = await api<{ deleted: string[]; blocked: string[]; orphans: number }>('/api/admin/images', { method: 'DELETE', json: { ids } }, pt('The image could not be deleted.'));
      const gone = new Set(res.deleted);
      setOrphans(res.orphans);
      setItems((prev) => prev.filter((i) => !gone.has(i.id)));
      setTotal((t) => t - gone.size);
      if (gone.size) toast.success(pt('{size} {size|image|images} permanently deleted', { size: gone.size }));
      if (res.blocked.length) toast.error(pt('{blocked} {blocked|image was|images were} kept because {blocked|it is|they are} in use.', { blocked: res.blocked.length }));
      if (open && gone.has(open.id)) setOpen(null);
      stopSelecting();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setDeleting(false);
      setConfirmDelete(null);
    }
  };

  // "Alt metin yok" görünümünde alt metni kaydedilen görsel listeden çıkar ve pencere sıradakine geçer:
  // eksikler art arda kapatılır.
  const advancing = filter === 'noalt';
  const updated = (a: Asset) => {
    if (advancing && a.alt) {
      const at = items.findIndex((i) => i.id === a.id);
      const rest = items.filter((i) => i.id !== a.id);
      setItems(rest);
      setTotal((t) => t - 1);
      setOpen(rest[at] ?? rest[at - 1] ?? null);
      return;
    }
    setItems((prev) => prev.map((i) => (i.id === a.id ? a : i)));
    setOpen(a);
  };

  const selectedUnused = items.filter((i) => selected.has(i.id) && !i.uses.length).map((i) => i.id);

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
        if (e.dataTransfer.files.length) void upload([...e.dataTransfer.files]);
      }}
    >
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <label className="relative min-w-48 flex-1 basis-full sm:basis-auto">
          <Search className="pointer-events-none absolute top-1/2 start-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={pt('Search alt text')} aria-label={pt('Search alt text')} className={cn(control, 'w-full ps-9')} />
        </label>
        <Segmented value={filter} options={FILTERS} onChange={(v) => (stopSelecting(), setFilter(v))} label={pt('Images')} />
        <button type="button" onClick={() => (selecting ? stopSelecting() : setSelecting(true))} aria-pressed={selecting} className={cn(control, 'flex items-center gap-1.5', selecting && 'border-primary text-primary')}>
          <CheckSquare className="size-4" />
          <span className="hidden sm:inline">{selecting ? pt('Finish selecting') : pt('Select')}</span>
        </button>
        <Button onClick={() => fileRef.current?.click()} disabled={Boolean(uploading)}>
          {uploading ? <Loader2 className="animate-spin" /> : <Upload />}
          {uploading ? pt('Uploading {done}/{total}', { done: uploading.done, total: uploading.total }) : pt('Upload')}
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/avif,image/gif"
          multiple
          hidden
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            e.target.value = '';
            if (files.length) void upload(files);
          }}
        />
      </div>

      {filter === 'unused' && orphans > 0 && !query.trim() && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border bg-card px-4 py-3 text-sm shadow-tile">
          <ImageOff className="size-4 shrink-0 text-muted-foreground" />
          <p className="min-w-0 flex-1">
            <Rich text={pt('<0>{v1}</0> {v1|image has|images have} not been used in any post, entry or page for more than a day and {v1|takes|take} up storage.', { v1: orphans.toLocaleString(panelTag()) })} tags={[<b className="tnum font-medium" />]} />
          </p>
          <Button variant="destructive" size="sm" disabled={deleting} onClick={() => setConfirmDelete('orphans')}>
            <Trash2 />
            {pt('Delete all')}
          </Button>
        </div>
      )}

      <p className="tnum mb-3 flex items-center gap-2 text-[0.8125rem] text-muted-foreground" aria-live="polite">
        {pt('{v1} {v1|image|images}', { v1: total.toLocaleString(panelTag()) })}
        {loading && <Loader2 className="size-3.5 animate-spin" />}
      </p>

      {items.length === 0 ? (
        <div className="grid place-items-center rounded-2xl border border-dashed px-6 py-16 text-center">
          <ImageOff className="size-6 text-muted-foreground" />
          <p className="mt-3 font-medium">{query.trim() ? pt('No images match this search.') : EMPTY[filter]}</p>
          {!query.trim() && filter !== 'covers' && <p className="mt-1 text-sm text-muted-foreground">{pt('Drag images here or use the Upload button.')}</p>}
        </div>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(10rem,1fr))]">
          {items.map((a) => {
            const on = selected.has(a.id);
            return (
              <li key={a.id} className="min-w-0 [content-visibility:auto] [contain-intrinsic-size:auto_12rem]">
                <button
                  type="button"
                  onClick={() => (selecting ? toggle(a.id) : setOpen(a))}
                  role={selecting ? 'checkbox' : undefined}
                  aria-checked={selecting ? on : undefined}
                  aria-label={a.alt || pt('Image without alt text')}
                  className={cn('group relative block aspect-square w-full overflow-hidden rounded-xl border bg-muted shadow-tile outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40', on && 'ring-2 ring-primary ring-offset-2 ring-offset-background')}
                >
                  <img src={a.thumb} alt="" loading="lazy" decoding="async" className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" />
                  {selecting && (
                    <span className={cn('absolute top-2 start-2 grid size-6 place-items-center rounded-md border-2 border-white/90 text-white shadow', on ? 'bg-primary' : 'bg-black/40')} aria-hidden="true">
                      {on && <Check className="size-4" />}
                    </span>
                  )}
                  <span className="absolute inset-x-2 bottom-2 flex flex-wrap gap-1">
                    {!a.uses.length && <span className="rounded-full bg-black/65 px-2 py-0.5 text-[0.7rem] font-medium text-white backdrop-blur-sm">{pt('Not in use')}</span>}
                    {!a.alt && !a.cover && <span className="rounded-full bg-black/65 px-2 py-0.5 text-[0.7rem] font-medium text-white backdrop-blur-sm">{pt('No alt text')}</span>}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {more && (
        <div className="mt-6 grid">
          <button type="button" onClick={() => void load(filter, query, items.length)} disabled={loading} className="btn ghost justify-self-center">
            {loading && <Loader2 className="size-4 animate-spin" />}<Rich text={pt('Show more <0>({v1})</0>', { v1: total - items.length })} tags={[<span className="tnum text-muted-foreground" />]} />
          </button>
        </div>
      )}

      {selecting && (
        <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-20 mt-6 flex flex-wrap items-center gap-2 rounded-xl border bg-background/95 p-2.5 shadow-lg backdrop-blur-md lg:bottom-3" role="region" aria-label={pt('Bulk actions')}>
          <span className="tnum px-1.5 text-sm font-medium">{pt('{size} selected', { size: selected.size })}</span>
          <Button variant="ghost" size="sm" onClick={() => setSelected(new Set(items.map((i) => i.id)))}>{pt('All visible ({items})', { items: items.length })}</Button>
          {selected.size > 0 && <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>{pt('Clear')}</Button>}
          <span className="ms-auto flex items-center gap-2">
            {selected.size > selectedUnused.length && <span className="hidden text-xs text-muted-foreground sm:inline">{pt('{v1} {v1|image is|images are} in use and will not be deleted', { v1: selected.size - selectedUnused.length })}</span>}
            <Button variant="outline" size="sm" className="text-destructive hover:bg-destructive/10 hover:text-destructive" disabled={!selectedUnused.length || deleting} onClick={() => setConfirmDelete(selectedUnused)}>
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

      <AssetDialog asset={open} ai={ai} advance={advancing && items.length > 1} onClose={() => setOpen(null)} onUpdated={updated} onDelete={(a) => setConfirmDelete([a.id])} />

      <AlertDialog open={Boolean(confirmDelete)} onOpenChange={(o) => !o && !deleting && setConfirmDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirmDelete === 'orphans' ? pt('Delete {v1} unused {v1|image|images}?', { v1: orphans.toLocaleString(panelTag()) }) : confirmDelete && confirmDelete.length > 1 ? pt('Delete {confirmDelete} {confirmDelete|image|images}?', { confirmDelete: confirmDelete.length }) : pt('Delete this image?')}</AlertDialogTitle>
            <AlertDialogDescription>
              {confirmDelete === 'orphans'
                ? pt('The images and all their sizes are permanently removed from storage. This cannot be undone. Anything uploaded in the last day is kept.')
                : pt('The image and all its sizes are permanently removed from storage. This cannot be undone. Images in use are not deleted.')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>{pt('Cancel')}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={deleting} onClick={(e) => { e.preventDefault(); if (confirmDelete) void remove(confirmDelete); }}>
              {deleting && <Loader2 className="animate-spin" />}{pt('Delete permanently')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** Ayrıntı penceresi: büyük önizleme, alt metin, bilgiler, adresi kopyalama ve kullanıldığı yerler. */
function AssetDialog({ asset, ai, advance, onClose, onUpdated, onDelete }: { asset: Asset | null; ai: boolean; /** Kaydedince sıradaki görsele geçilir. */ advance: boolean; onClose: () => void; onUpdated: (a: Asset) => void; onDelete: (a: Asset) => void }) {
  const [alt, setAlt] = useState('');
  const [saving, setSaving] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const [note, setNote] = useState('');
  const altRef = useRef<HTMLInputElement>(null);
  const replaceRef = useRef<HTMLInputElement>(null);
  // Değiştirmek için seçilen dosya: önce yeni görsel eskisinin yanında gösterilir, onaylanınca yüklenir.
  const [pending, setPending] = useState<{ file: File; url: string } | null>(null);
  const [replacing, setReplacing] = useState(false);
  // Başka görsele geçilince yarım kalan öneri yeni görselin alanına yazılmasın.
  const suggestFor = useRef<string | null>(null);
  useEffect(() => {
    setAlt(asset?.alt ?? '');
    setNote('');
    setSuggesting(false);
    suggestFor.current = null;
  }, [asset?.id, asset?.alt]);
  useEffect(() => setPending(null), [asset?.id]);
  useEffect(() => () => void (pending && URL.revokeObjectURL(pending.url)), [pending]);
  if (!asset) return <Dialog open={false} />;

  const pick = (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) return void toast.error(pt('Choose an image file.'));
    setPending({ file, url: URL.createObjectURL(file) });
  };
  /** Dosyayı değiştirir: kimlik aynı kalır, kullanıldığı her yerde yenisi görünür. */
  const replace = async () => {
    if (!pending) return;
    setReplacing(true);
    try {
      const body = new FormData();
      body.append('file', pending.file);
      const res = await api<{ asset: Asset; keptOld: boolean }>(`/api/admin/images?id=${asset.id}`, { method: 'POST', body }, pt('The image could not be replaced.'));
      setPending(null);
      onUpdated(res.asset);
      toast.success(pt('Image replaced'), {
        description: [res.asset.alt && !res.asset.cover ? pt('Review the alt text for the new image.') : '', res.keptOld ? pt('The old file was kept because it appears in a newsletter that was sent.') : '']
          .filter(Boolean)
          .join(' ') || undefined,
      });
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setReplacing(false);
    }
  };

  /** Yapay zekâ görsele (ve kullanıldığı yere) bakıp bir cümle önerir; kaydetmeden önce okunup düzeltilir. */
  const suggest = async () => {
    const id = asset.id;
    suggestFor.current = id;
    setSuggesting(true);
    setNote('');
    try {
      const { alt: text } = await aiRequest<{ alt: string }>({ action: 'alt-image', image: id, locale: defaultLocale(), context: asset.uses[0]?.label ?? '' });
      if (suggestFor.current !== id) return;
      if (text) {
        setAlt(text);
        setNote(pt('Suggestion: read it, correct it if needed, then save.'));
        altRef.current?.focus();
      } else setNote(pt('The image was judged decorative; you can leave the alt text empty.'));
    } catch (err) {
      if (suggestFor.current === id) setNote((err as Error).message || pt('No suggestion could be fetched.'));
    } finally {
      if (suggestFor.current === id) setSuggesting(false);
    }
  };

  const dirty = alt.trim() !== asset.alt;
  const save = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!dirty) return;
    setSaving(true);
    try {
      const res = await api<{ alt: string }>(`/api/admin/images?id=${asset.id}`, { method: 'PATCH', json: { alt } }, pt('The alt text could not be saved.'));
      onUpdated({ ...asset, alt: res.alt });
      toast.success(pt('Alt text saved'));
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  };
  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(pt('{what} copied', { what }));
    } catch {
      toast.error(pt('Could not copy.'));
    }
  };
  const absolute = (u: string) => new URL(u, location.origin).href;

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{pt('Image details')}</DialogTitle>
          <DialogDescription>{pt('Uploaded {createdAt}{v2}', { createdAt: when(asset.createdAt), v2: asset.width && asset.height ? pt(' · {width} × {height} pixels', { width: asset.width, height: asset.height }) : '' })}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-5 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
          <a href={asset.original} target="_blank" rel="noreferrer" className="block self-start overflow-hidden rounded-lg border bg-muted" title={pt('Open the original file in a new tab')}>
            <img src={asset.preview} alt={asset.alt} className="max-h-[60dvh] w-full object-contain" />
          </a>
          <div className="grid content-start gap-5">
            <form onSubmit={save} className="grid gap-1.5">
              <label htmlFor="gorsel-alt" className="text-[0.8125rem] font-medium text-muted-foreground">{pt('Alt text')}</label>
              <input ref={altRef} id="gorsel-alt" value={alt} onChange={(e) => setAlt(e.target.value)} maxLength={200} placeholder={pt('Describe the image in one sentence')} className={cn(control, 'w-full')} />
              <div className="flex flex-wrap gap-2">
                <Button type="submit" variant="outline" size="sm" disabled={!dirty || saving}>{saving && <Loader2 className="animate-spin" />}{advance && alt.trim() ? pt('Save and next') : pt('Save')}</Button>
                {ai && !asset.cover && (
                  <Button type="button" variant="ghost" size="sm" onClick={suggest} disabled={suggesting || saving} title={pt('Look at the image and suggest alt text (AI)')}>
                    {suggesting ? <Loader2 className="animate-spin" /> : <WandSparkles />}{pt('Suggest')}
                  </Button>
                )}
              </div>
              {note && <span className="text-xs text-foreground" role="status">{note}</span>}
              <span className="text-xs text-muted-foreground">
                {asset.cover
                  ? pt('This is an entry cover: on the site its alt text is the entry’s name, so the text here is not used.')
                  : pt('Used for covers, share cards and the profile picture. In a post body it is shown when the image has no alt text of its own; alt text written in the post stays.')}
              </span>
            </form>

            <div className="grid gap-1.5">
              <span className="text-[0.8125rem] font-medium text-muted-foreground">{pt('Address')}</span>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => copy(absolute(asset.url), pt('Address'))}><Copy />{pt('Copy address')}</Button>
                <Button type="button" variant="outline" size="sm" onClick={() => copy(`![${asset.alt.replace(/[[\]]/g, '')}](${absolute(asset.url)})`, 'Markdown')}><Copy />Markdown</Button>
                <Button asChild variant="ghost" size="sm"><a href={asset.original} target="_blank" rel="noreferrer"><ExternalLink />{pt('Original file')}</a></Button>
              </div>
            </div>

            <div className="grid gap-1.5">
              <span className="text-[0.8125rem] font-medium text-muted-foreground">{pt('Where it is used')}</span>
              {asset.uses.length ? (
                <ul className="grid gap-1 text-sm">
                  {asset.uses.map((u) => (
                    <li key={`${u.label}-${u.href ?? ''}`} className="truncate">
                      {u.href ? <a href={u.href} className="underline-offset-4 hover:underline">{u.label}</a> : u.label}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">{pt('Not used anywhere.')}</p>
              )}
            </div>

            {pending ? (
              <div className="grid gap-3 rounded-lg border bg-muted/40 p-3" role="region" aria-label={pt('Replace image')}>
                <div className="flex items-center gap-2">
                  <img src={asset.thumb} alt="" className="size-16 shrink-0 rounded-md border object-cover" />
                  <ArrowRight className="size-4 shrink-0 text-muted-foreground" />
                  <img src={pending.url} alt="" className="size-16 shrink-0 rounded-md border object-cover" />
                  <span className="min-w-0 truncate text-xs text-muted-foreground">{pending.file.name}</span>
                </div>
                <p className="text-xs text-muted-foreground">
                  {pt('{v1} The old file is deleted.', { v1: asset.uses.length ? pt('The new image appears in all {uses} places where this one is used.', { uses: asset.uses.length }) : pt('The image is not used anywhere yet.') })}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" size="sm" onClick={replace} disabled={replacing}>{replacing && <Loader2 className="animate-spin" />}{replacing ? pt('Replacing…') : pt('Replace')}</Button>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setPending(null)} disabled={replacing}>{pt('Cancel')}</Button>
                </div>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center gap-2 border-t pt-4">
              <Button type="button" variant="outline" size="sm" onClick={() => replaceRef.current?.click()} disabled={replacing}><RefreshCw />{pt('Replace image')}</Button>
              <input
                ref={replaceRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/avif,image/gif"
                hidden
                onChange={(e) => {
                  pick(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
              {asset.uses.length ? (
                <p className="flex basis-full gap-2 text-xs text-muted-foreground"><AlertTriangle className="size-4 shrink-0" />{pt('An image in use cannot be deleted. Remove it from the places above first, or replace it.')}</p>
              ) : (
                <Button type="button" variant="outline" size="sm" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => onDelete(asset)}><Trash2 />{pt('Delete permanently')}</Button>
              )}
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
