import { panelPercent, pt } from '@/lib/pt';
import { api } from '@/components/admin/api';
import { useEffect, useRef, useState } from 'react';
import { Check, FileText, Film, Loader2, Music, Search, Upload } from 'lucide-react';
import { GridSkeleton } from '@/components/admin/ListBar';
import { Button } from '@/components/admin/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/admin/ui/dialog';
import { assetMarkdown, captionOf, IMAGE_ACCEPT, MEDIA_ACCEPT, type Asset, type Page } from '@/components/admin/gorseller/types';
import { uploadFile } from '@/components/admin/gorseller/upload';
import { cn } from '@/lib/utils';
import type { Uploaded } from './ImageDialog';

const KIND_ICON = { video: Film, audio: Music, pdf: FileText } as const;
const picked = (it: Asset): Uploaded => ({ id: it.id, url: it.url, preview: it.preview, alt: it.alt, kind: it.kind, name: it.name, caption: captionOf(it) || undefined });
const control = 'h-9 rounded-md border border-field bg-card px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/60';

/** Kütüphaneden seçilenlerin metne yazılacak Markdown'ı. Art arda (aynı paragrafta) duran görseller sitede galeri
 *  olur; video ve ses oynatıcıya, PDF bağlantıya çevrilir. */
export const libraryMarkdown = (imgs: Uploaded[]) => imgs.map((i) => assetMarkdown({ kind: i.kind ?? 'image', alt: i.alt, name: i.name ?? null, caption: i.caption }, i.url)).join('\n');

/** Görselin nerede kullanılacağı: pencerenin başlığı ve seçilebilecek türler buna göre değişir. */
export type LibraryPurpose = 'body' | 'cover' | 'social' | 'avatar' | 'portrait' | 'link' | 'background';
const TITLE: Record<LibraryPurpose, string> = {
  get body() { return pt('Add an image from the library'); },
  get cover() { return pt('Choose a cover image'); },
  get social() { return pt('Choose an image for the share card'); },
  get avatar() { return pt('Choose a profile picture'); },
  get portrait() { return pt('Choose a portrait'); },
  get link() { return pt('Choose an image for the link'); },
  get background() { return pt('Choose a background picture'); },
};

/** Panelin her yerinde aynı görsel seçici: daha önce yüklenmiş görsellerden seçilir ya da burada yenisi yüklenir.
 *  Medya kütüphanesiyle aynı listeyi kullanır (arama, etiket). Yazı gövdesine birden çok görsel birlikte eklenebilir
 *  (`onPickMany`). */
export function LibraryDialog({ open, purpose, onPick, onPickMany, onCancel }: { open: boolean; purpose: LibraryPurpose; onPick: (img: Uploaded) => void; onPickMany?: (imgs: Uploaded[]) => void; onCancel: () => void }) {
  const [items, setItems] = useState<Asset[]>([]);
  const [more, setMore] = useState(false);
  const [tags, setTags] = useState<Page['tags']>([]);
  const [tag, setTag] = useState('');
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [several, setSeveral] = useState<Asset[] | null>(null);
  const [uploading, setUploading] = useState<number | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  // Eski bir isteğin yanıtı yenisinin üzerine yazmasın.
  const turn = useRef(0);
  // Kapak, paylaşım görseli, profil ve bağlantı yalnızca görsel olabilir; gövdeye video, ses ve PDF de eklenir.
  const pictures = purpose !== 'body';

  const load = async (query: string, t: string, offset: number) => {
    const mine = ++turn.current;
    setBusy(true);
    setError('');
    try {
      const json = await api<Page>(`/api/admin/images?limit=24&q=${encodeURIComponent(query)}&tag=${encodeURIComponent(t)}&offset=${offset}${pictures ? '&pictures=1' : ''}`, {}, pt('The images could not be loaded.'));
      if (mine !== turn.current) return;
      setItems((prev) => (offset ? [...prev, ...json.items] : json.items));
      setMore(Boolean(json.more));
      setTags(json.tags);
    } catch (e) {
      if (mine === turn.current) setError((e as Error).message);
    } finally {
      if (mine === turn.current) setBusy(false);
    }
  };

  useEffect(() => {
    if (!open) {
      // Kapanınca arama ve seçim sıfırlanır: bir sonraki açılış bütün görsellerle başlasın.
      setQ('');
      setTag('');
      setSeveral(null);
      return;
    }
    const t = setTimeout(() => load(q, tag, 0), q ? 250 : 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, q, tag]);

  /** Yüklenen dosya hemen seçilir; metne eklenecek dosyalar işaretlenmiş olarak listeye girer. */
  const upload = async (files: File[]) => {
    if (!files.length) return;
    setError('');
    const added: Asset[] = [];
    try {
      for (const [i, file] of files.entries()) {
        setUploading(i / files.length);
        added.push((await uploadFile(file, '', (part) => setUploading((i + part) / files.length))).asset);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setUploading(null);
    }
    if (!added.length) return;
    if (!onPickMany || purpose !== 'body') return onPick(picked(added[0]!));
    setItems((prev) => [...added, ...prev.filter((p) => !added.some((a) => a.id === p.id))]);
    setSeveral((prev) => [...(prev ?? []), ...added.filter((a) => !prev?.some((p) => p.id === a.id))]);
  };

  const choose = (it: Asset) => {
    if (!several) return onPick(picked(it));
    setSeveral(several.some((s) => s.id === it.id) ? several.filter((s) => s.id !== it.id) : [...several, it]);
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onCancel()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{TITLE[purpose]}</DialogTitle>
          <DialogDescription>{pt('Choose one you uploaded before, or upload a new one.')}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap gap-2">
          <label className="relative block min-w-40 flex-1">
            <Search className="pointer-events-none absolute top-1/2 start-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={pt('Search images')} aria-label={pt('Search images')} className={cn(control, 'w-full ps-9')} />
          </label>
          {tags.length > 0 && (
            <select value={tag} onChange={(e) => setTag(e.target.value)} aria-label={pt('Tag')} className={cn(control, 'max-w-40')}>
              <option value="">{pt('All tags')}</option>
              {tags.map((t) => <option key={t.tag} value={t.tag}>{t.tag}</option>)}
            </select>
          )}
          {onPickMany && purpose === 'body' && (
            <Button type="button" variant={several ? 'default' : 'outline'} onClick={() => setSeveral(several ? null : [])} aria-pressed={Boolean(several)} title={pt('Images added together appear as a gallery in the post')}>{pt('Select several')}</Button>
          )}
          <Button type="button" variant="outline" disabled={uploading !== null} onClick={() => fileRef.current?.click()}>{uploading !== null ? <Loader2 className="animate-spin" /> : <Upload />}{uploading !== null ? panelPercent(Math.round(uploading * 100)) : pt('Upload')}</Button>
          <input
            ref={fileRef}
            type="file"
            hidden
            multiple={Boolean(onPickMany) && purpose === 'body'}
            accept={pictures ? `${IMAGE_ACCEPT},image/svg+xml` : MEDIA_ACCEPT}
            onChange={(e) => {
              const files = [...(e.target.files ?? [])];
              e.target.value = '';
              void upload(files);
            }}
          />
        </div>
        {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
        <div className="max-h-[55dvh] overflow-y-auto overscroll-contain">
          {items.length === 0 && busy ? <GridSkeleton n={6} /> : items.length === 0 && !error ? (
            <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">{q || tag ? pt('No images match the search.') : pt('No images uploaded yet.')}</p>
          ) : (
            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {items.map((it) => {
                const at = several ? several.findIndex((s) => s.id === it.id) : -1;
                const Icon = it.kind in KIND_ICON ? KIND_ICON[it.kind as keyof typeof KIND_ICON] : null;
                return (
                  <li key={it.id}>
                    <button
                      type="button"
                      onClick={() => choose(it)}
                      aria-pressed={several ? at >= 0 : undefined}
                      className={cn('group relative block w-full overflow-hidden rounded-lg border bg-muted text-start hover:border-ring focus-visible:border-ring focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/60', at >= 0 && 'border-primary ring-2 ring-primary')}
                    >
                      {Icon && !it.thumb ? <span className="grid aspect-[3/2] w-full place-items-center text-muted-foreground"><Icon className="size-7" /></span> : <img src={it.thumb} alt={it.alt} loading="lazy" className="aspect-[3/2] w-full object-cover" style={{ backgroundColor: it.color ?? undefined }} />}
                      {at >= 0 && <span className="tnum absolute top-1.5 start-1.5 grid size-6 place-items-center rounded-full bg-primary text-xs font-medium text-primary-foreground" aria-hidden="true">{at + 1}</span>}
                      <span className="block truncate bg-card px-2 py-1.5 text-xs text-muted-foreground group-hover:text-foreground">{it.alt || it.name || pt('No alt text')}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {busy && <p className="flex items-center justify-center gap-2 py-4 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /></p>}
          {more && !busy && <div className="grid place-items-center py-3"><Button variant="outline" size="sm" onClick={() => load(q, tag, items.length)}>{pt('More')}</Button></div>}
        </div>
        {several && (
          <div className="flex items-center gap-2 border-t pt-3">
            <span className="tnum flex-1 text-sm text-muted-foreground">{pt('{size} selected', { size: several.length })}</span>
            <Button type="button" disabled={!several.length} onClick={() => onPickMany?.(several.map(picked))}><Check />{pt('Add')}</Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
