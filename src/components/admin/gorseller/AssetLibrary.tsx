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
  { value: 'content', label: 'Yazı ve sayfa' },
  { value: 'covers', label: 'Kayıt kapakları' },
  { value: 'unused', label: 'Kullanılmayan' },
  { value: 'noalt', label: 'Alt metin yok' },
  { value: 'all', label: 'Tümü' },
];
const EMPTY: Record<Filter, string> = {
  content: 'Yazılara ve sayfalara yüklenmiş görsel yok.',
  covers: 'Kayıt kapağı yok.',
  unused: 'Kullanılmayan görsel yok.',
  noalt: 'Yazı ve sayfa görsellerinin hepsinde alt metin var.',
  all: 'Henüz görsel yüklenmemiş.',
};
const when = (iso: string) => new Intl.DateTimeFormat('tr-TR', { dateStyle: 'long', timeStyle: 'short', timeZone: timeZone() }).format(new Date(iso));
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
      const page = await api<Page>(`/api/yonetim/gorseller?f=${f}&q=${encodeURIComponent(q.trim())}&offset=${offset}`, {}, 'Görseller yüklenemedi.');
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
    if (filter === 'content') url.searchParams.delete('f');
    else url.searchParams.set('f', filter);
    if (query.trim()) url.searchParams.set('ara', query.trim());
    else url.searchParams.delete('ara');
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
    if (!images.length) return void toast.error('Görsel dosyası seçin.');
    setUploading({ done: 0, total: images.length });
    const added: Asset[] = [];
    let failed = 0;
    for (const file of images) {
      try {
        const { id } = await uploadImage(file, '');
        added.push(await api<Asset>(`/api/yonetim/gorseller?id=${id}`));
      } catch (e) {
        failed++;
        toast.error(`${file.name}: ${(e as Error).message || 'yüklenemedi'}`);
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
    toast.success(`${added.length} görsel yüklendi${failed ? `, ${failed} yüklenemedi` : ''}. Alt metinlerini eklemeyi unutmayın.`);
    if (added.length === 1) setOpen(added[0]!);
  };

  const remove = async (ids: string[] | 'orphans') => {
    setDeleting(true);
    try {
      if (ids === 'orphans') {
        const res = await api<{ deleted: number; orphans: number }>('/api/yonetim/gorseller', { method: 'DELETE', json: { orphans: true } }, 'Görseller silinemedi.');
        setOrphans(res.orphans);
        if (res.deleted) toast.success(`${res.deleted} görsel kalıcı olarak silindi`);
        stopSelecting();
        setOpen(null);
        await load(filter, query, 0);
        return;
      }
      const res = await api<{ deleted: string[]; blocked: string[]; orphans: number }>('/api/yonetim/gorseller', { method: 'DELETE', json: { ids } }, 'Görsel silinemedi.');
      const gone = new Set(res.deleted);
      setOrphans(res.orphans);
      setItems((prev) => prev.filter((i) => !gone.has(i.id)));
      setTotal((t) => t - gone.size);
      if (gone.size) toast.success(`${gone.size} görsel kalıcı olarak silindi`);
      if (res.blocked.length) toast.error(`${res.blocked.length} görsel kullanıldığı için silinmedi.`);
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
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Alt metinde ara" aria-label="Alt metinde ara" className={cn(control, 'w-full pl-9')} />
        </label>
        <Segmented value={filter} options={FILTERS} onChange={(v) => (stopSelecting(), setFilter(v))} label="Görseller" />
        <button type="button" onClick={() => (selecting ? stopSelecting() : setSelecting(true))} aria-pressed={selecting} className={cn(control, 'flex items-center gap-1.5', selecting && 'border-primary text-primary')}>
          <CheckSquare className="size-4" />
          <span className="hidden sm:inline">{selecting ? 'Seçimi bitir' : 'Seç'}</span>
        </button>
        <Button onClick={() => fileRef.current?.click()} disabled={Boolean(uploading)}>
          {uploading ? <Loader2 className="animate-spin" /> : <Upload />}
          {uploading ? `Yükleniyor ${uploading.done}/${uploading.total}` : 'Yükle'}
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
            <b className="tnum font-medium">{orphans.toLocaleString('tr')}</b> görsel bir günden uzun süredir hiçbir yazıda, kayıtta ya da sayfada kullanılmıyor ve depolamada yer kaplıyor.
          </p>
          <Button variant="destructive" size="sm" disabled={deleting} onClick={() => setConfirmDelete('orphans')}>
            <Trash2 />
            Hepsini sil
          </Button>
        </div>
      )}

      <p className="tnum mb-3 flex items-center gap-2 text-[0.8125rem] text-muted-foreground" aria-live="polite">
        {total.toLocaleString('tr')} görsel
        {loading && <Loader2 className="size-3.5 animate-spin" />}
      </p>

      {items.length === 0 ? (
        <div className="grid place-items-center rounded-2xl border border-dashed px-6 py-16 text-center">
          <ImageOff className="size-6 text-muted-foreground" />
          <p className="mt-3 font-medium">{query.trim() ? 'Bu aramaya uyan görsel yok.' : EMPTY[filter]}</p>
          {!query.trim() && filter !== 'covers' && <p className="mt-1 text-sm text-muted-foreground">Görselleri buraya sürükleyin ya da Yükle düğmesini kullanın.</p>}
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
                  aria-label={a.alt || 'Alt metni olmayan görsel'}
                  className={cn('group relative block aspect-square w-full overflow-hidden rounded-xl border bg-muted shadow-tile outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40', on && 'ring-2 ring-primary ring-offset-2 ring-offset-background')}
                >
                  <img src={a.thumb} alt="" loading="lazy" decoding="async" className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" />
                  {selecting && (
                    <span className={cn('absolute top-2 left-2 grid size-6 place-items-center rounded-md border-2 border-white/90 text-white shadow', on ? 'bg-primary' : 'bg-black/40')} aria-hidden="true">
                      {on && <Check className="size-4" />}
                    </span>
                  )}
                  <span className="absolute inset-x-2 bottom-2 flex flex-wrap gap-1">
                    {!a.uses.length && <span className="rounded-full bg-black/65 px-2 py-0.5 text-[0.7rem] font-medium text-white backdrop-blur-sm">Kullanılmıyor</span>}
                    {!a.alt && !a.cover && <span className="rounded-full bg-black/65 px-2 py-0.5 text-[0.7rem] font-medium text-white backdrop-blur-sm">Alt metin yok</span>}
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
            {loading && <Loader2 className="size-4 animate-spin" />}Daha fazla göster <span className="tnum text-muted-foreground">({total - items.length})</span>
          </button>
        </div>
      )}

      {selecting && (
        <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-20 mt-6 flex flex-wrap items-center gap-2 rounded-xl border bg-background/95 p-2.5 shadow-lg backdrop-blur-md lg:bottom-3" role="region" aria-label="Toplu işlem">
          <span className="tnum px-1.5 text-sm font-medium">{selected.size} seçili</span>
          <Button variant="ghost" size="sm" onClick={() => setSelected(new Set(items.map((i) => i.id)))}>Görünenlerin tümü ({items.length})</Button>
          {selected.size > 0 && <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>Temizle</Button>}
          <span className="ml-auto flex items-center gap-2">
            {selected.size > selectedUnused.length && <span className="hidden text-xs text-muted-foreground sm:inline">{selected.size - selectedUnused.length} görsel kullanıldığı için silinmez</span>}
            <Button variant="outline" size="sm" className="text-destructive hover:bg-destructive/10 hover:text-destructive" disabled={!selectedUnused.length || deleting} onClick={() => setConfirmDelete(selectedUnused)}>
              <Trash2 />Sil{selectedUnused.length ? ` (${selectedUnused.length})` : ''}
            </Button>
            <Button variant="ghost" size="icon-sm" onClick={stopSelecting} aria-label="Seçimi bitir"><X /></Button>
          </span>
        </div>
      )}

      {dragging && (
        <div className="pointer-events-none fixed inset-0 z-50 grid place-items-center bg-background/80 backdrop-blur-sm">
          <div className="grid place-items-center gap-2 rounded-2xl border-2 border-dashed border-primary px-12 py-10 text-center">
            <Upload className="size-6 text-primary" />
            <p className="font-medium">Yüklemek için bırakın</p>
          </div>
        </div>
      )}

      <AssetDialog asset={open} ai={ai} advance={advancing && items.length > 1} onClose={() => setOpen(null)} onUpdated={updated} onDelete={(a) => setConfirmDelete([a.id])} />

      <AlertDialog open={Boolean(confirmDelete)} onOpenChange={(o) => !o && !deleting && setConfirmDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirmDelete === 'orphans' ? `Kullanılmayan ${orphans.toLocaleString('tr')} görsel silinsin mi?` : confirmDelete && confirmDelete.length > 1 ? `${confirmDelete.length} görsel silinsin mi?` : 'Görsel silinsin mi?'}</AlertDialogTitle>
            <AlertDialogDescription>
              {confirmDelete === 'orphans'
                ? 'Görseller ve bütün boyutları depolamadan kalıcı olarak silinir. Bu işlem geri alınamaz. Son bir gün içinde yüklenenler korunur.'
                : 'Görsel ve bütün boyutları depolamadan kalıcı olarak silinir. Bu işlem geri alınamaz. Bir yerde kullanılan görseller silinmez.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Vazgeç</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={deleting} onClick={(e) => { e.preventDefault(); if (confirmDelete) void remove(confirmDelete); }}>
              {deleting && <Loader2 className="animate-spin" />}Kalıcı olarak sil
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
    if (!file.type.startsWith('image/')) return void toast.error('Görsel dosyası seçin.');
    setPending({ file, url: URL.createObjectURL(file) });
  };
  /** Dosyayı değiştirir: kimlik aynı kalır, kullanıldığı her yerde yenisi görünür. */
  const replace = async () => {
    if (!pending) return;
    setReplacing(true);
    try {
      const body = new FormData();
      body.append('file', pending.file);
      const res = await api<{ asset: Asset; keptOld: boolean }>(`/api/yonetim/gorseller?id=${asset.id}`, { method: 'POST', body }, 'Görsel değiştirilemedi.');
      setPending(null);
      onUpdated(res.asset);
      toast.success('Görsel değiştirildi', {
        description: [res.asset.alt && !res.asset.cover ? 'Alt metni yeni görsele göre gözden geçirin.' : '', res.keptOld ? 'Gönderilmiş bir bültende geçtiği için eski dosya saklandı.' : '']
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
      const { alt: text } = await aiRequest<{ alt: string }>({ action: 'alt-image', image: id, locale: 'tr', context: asset.uses[0]?.label ?? '' });
      if (suggestFor.current !== id) return;
      if (text) {
        setAlt(text);
        setNote('Öneri: okuyup gerekirse düzeltin, sonra kaydedin.');
        altRef.current?.focus();
      } else setNote('Görsel süs olarak değerlendirildi; alt metni boş bırakabilirsiniz.');
    } catch (err) {
      if (suggestFor.current === id) setNote((err as Error).message || 'Öneri alınamadı.');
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
      const res = await api<{ alt: string }>(`/api/yonetim/gorseller?id=${asset.id}`, { method: 'PATCH', json: { alt } }, 'Alt metin kaydedilemedi.');
      onUpdated({ ...asset, alt: res.alt });
      toast.success('Alt metin kaydedildi');
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  };
  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${what} kopyalandı`);
    } catch {
      toast.error('Kopyalanamadı.');
    }
  };
  const absolute = (u: string) => new URL(u, location.origin).href;

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Görsel ayrıntıları</DialogTitle>
          <DialogDescription>{when(asset.createdAt)} yüklendi{asset.width && asset.height ? ` · ${asset.width} × ${asset.height} piksel` : ''}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-5 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
          <a href={asset.original} target="_blank" rel="noreferrer" className="block self-start overflow-hidden rounded-lg border bg-muted" title="Özgün dosyayı yeni sekmede aç">
            <img src={asset.preview} alt={asset.alt} className="max-h-[60dvh] w-full object-contain" />
          </a>
          <div className="grid content-start gap-5">
            <form onSubmit={save} className="grid gap-1.5">
              <label htmlFor="gorsel-alt" className="text-[0.8125rem] font-medium text-muted-foreground">Alt metin</label>
              <input ref={altRef} id="gorsel-alt" value={alt} onChange={(e) => setAlt(e.target.value)} maxLength={200} placeholder="Görseli bir cümleyle anlatın" className={cn(control, 'w-full')} />
              <div className="flex flex-wrap gap-2">
                <Button type="submit" variant="outline" size="sm" disabled={!dirty || saving}>{saving && <Loader2 className="animate-spin" />}{advance && alt.trim() ? 'Kaydet ve sonraki' : 'Kaydet'}</Button>
                {ai && !asset.cover && (
                  <Button type="button" variant="ghost" size="sm" onClick={suggest} disabled={suggesting || saving} title="Görsele bakıp alt metin öner (yapay zekâ)">
                    {suggesting ? <Loader2 className="animate-spin" /> : <WandSparkles />}Öner
                  </Button>
                )}
              </div>
              {note && <span className="text-xs text-foreground" role="status">{note}</span>}
              <span className="text-xs text-muted-foreground">
                {asset.cover
                  ? 'Bu bir kayıt kapağı: sitede alt metni kaydın adıdır, buradaki metin kullanılmaz.'
                  : 'Kapakta, paylaşım görselinde ve profilde bu metin kullanılır. Yazı metninde görselin kendi alt metni boşsa bu metin gösterilir; yazıda yazılmış bir alt metin varsa o kalır.'}
              </span>
            </form>

            <div className="grid gap-1.5">
              <span className="text-[0.8125rem] font-medium text-muted-foreground">Adres</span>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => copy(absolute(asset.url), 'Adres')}><Copy />Adresi kopyala</Button>
                <Button type="button" variant="outline" size="sm" onClick={() => copy(`![${asset.alt.replace(/[[\]]/g, '')}](${absolute(asset.url)})`, 'Markdown')}><Copy />Markdown</Button>
                <Button asChild variant="ghost" size="sm"><a href={asset.original} target="_blank" rel="noreferrer"><ExternalLink />Özgün dosya</a></Button>
              </div>
            </div>

            <div className="grid gap-1.5">
              <span className="text-[0.8125rem] font-medium text-muted-foreground">Kullanıldığı yerler</span>
              {asset.uses.length ? (
                <ul className="grid gap-1 text-sm">
                  {asset.uses.map((u) => (
                    <li key={`${u.label}-${u.href ?? ''}`} className="truncate">
                      {u.href ? <a href={u.href} className="underline-offset-4 hover:underline">{u.label}</a> : u.label}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">Hiçbir yerde kullanılmıyor.</p>
              )}
            </div>

            {pending ? (
              <div className="grid gap-3 rounded-lg border bg-muted/40 p-3" role="region" aria-label="Görseli değiştir">
                <div className="flex items-center gap-2">
                  <img src={asset.thumb} alt="" className="size-16 shrink-0 rounded-md border object-cover" />
                  <ArrowRight className="size-4 shrink-0 text-muted-foreground" />
                  <img src={pending.url} alt="" className="size-16 shrink-0 rounded-md border object-cover" />
                  <span className="min-w-0 truncate text-xs text-muted-foreground">{pending.file.name}</span>
                </div>
                <p className="text-xs text-muted-foreground">
                  {asset.uses.length ? `Kullanıldığı ${asset.uses.length} yerin hepsinde yeni görsel görünür.` : 'Görsel henüz bir yerde kullanılmıyor.'} Eski dosya silinir.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" size="sm" onClick={replace} disabled={replacing}>{replacing && <Loader2 className="animate-spin" />}{replacing ? 'Değiştiriliyor…' : 'Değiştir'}</Button>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setPending(null)} disabled={replacing}>Vazgeç</Button>
                </div>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center gap-2 border-t pt-4">
              <Button type="button" variant="outline" size="sm" onClick={() => replaceRef.current?.click()} disabled={replacing}><RefreshCw />Görseli değiştir</Button>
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
                <p className="flex basis-full gap-2 text-xs text-muted-foreground"><AlertTriangle className="size-4 shrink-0" />Kullanılan görsel silinemez. Önce yukarıdaki yerlerden çıkarın ya da görseli değiştirin.</p>
              ) : (
                <Button type="button" variant="outline" size="sm" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => onDelete(asset)}><Trash2 />Kalıcı olarak sil</Button>
              )}
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
