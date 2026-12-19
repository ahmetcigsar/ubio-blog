import { defaultLocale } from '@/lib/locale';
import { formatBytes } from '@/lib/downloads';
import { panelTag, pt } from '@/lib/pt';
import { timeZone } from '../../../lib/time';
import { api } from '@/components/admin/api';
import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, ArrowRight, ChevronLeft, ChevronRight, Copy, Crop as CropIcon, Crosshair, ExternalLink, FileText, Loader2, Music, RefreshCw, Trash2, WandSparkles, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/admin/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/admin/ui/dialog';
import { LocaleTabs, type AdminLanguage } from '@/components/admin/LocaleTabs';
import { aiRequest } from '@/components/admin/post/ai';
import { arrowKey, cn } from '@/lib/utils';
import { CropEditor, type Crop } from './CropEditor';
import { IMAGE_ACCEPT, MEDIA_ACCEPT, isPicture, type Asset } from './types';

const when = (iso: string) => new Intl.DateTimeFormat(panelTag(), { dateStyle: 'long', timeStyle: 'short', timeZone: timeZone() }).format(new Date(iso));
const control = 'h-9 rounded-md border border-input bg-card px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25';
const heading = 'text-[0.8125rem] font-medium text-muted-foreground';
const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

/** Görselin Markdown'ı: video ve ses de aynı yazımla eklenir (oynatıcıya çevrilir), PDF bağlantı olur. */
export const assetMarkdown = (a: Pick<Asset, 'kind' | 'alt' | 'name'>, url: string) => (a.kind === 'pdf' ? `[${(a.alt || a.name || 'PDF').replace(/[[\]]/g, '')}](${url})` : `![${a.alt.replace(/[[\]]/g, '')}](${url})`);

/** Ayrıntı penceresi: büyük önizleme, alt metin (dil başına), etiketler, odak noktası, kırpma, adres ve kullanıldığı yerler. */
export function AssetDialog({ asset, languages, ai, advance, knownTags, onClose, onUpdated, onDelete, onStep }: {
  asset: Asset | null;
  languages: AdminLanguage[];
  ai: boolean;
  /** Kaydedince sıradaki görsele geçilir. */
  advance: boolean;
  /** Kütüphanede kullanılan etiketler (öneri). */
  knownTags: string[];
  onClose: () => void;
  /** `saved`: alt metin kaydedildi (eksikleri kapatırken sıradakine geçilir). */
  onUpdated: (a: Asset, saved?: boolean) => void;
  /** `detach`: görsel kullanıldığı yerlerden çıkarılıp silinir. */
  onDelete: (a: Asset, detach: boolean) => void;
  /** Önceki (-1) ya da sonraki (1) görsel; yoksa düğme gösterilmez. */
  onStep?: (dir: -1 | 1) => boolean;
}) {
  const base = defaultLocale();
  const [lang, setLang] = useState(base);
  const [alt, setAlt] = useState('');
  const [saving, setSaving] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const [note, setNote] = useState('');
  const [tag, setTag] = useState('');
  const [mode, setMode] = useState<'view' | 'crop' | 'focus'>('view');
  const [busy, setBusy] = useState(false);
  const altRef = useRef<HTMLInputElement>(null);
  const replaceRef = useRef<HTMLInputElement>(null);
  // Değiştirmek için seçilen dosya: önce yeni görsel eskisinin yanında gösterilir, onaylanınca yüklenir.
  const [pending, setPending] = useState<{ file: File; url: string } | null>(null);
  const [replacing, setReplacing] = useState(false);
  // Başka görsele geçilince yarım kalan öneri yeni görselin alanına yazılmasın.
  const suggestFor = useRef<string | null>(null);
  const saved = asset ? (lang === base ? asset.alt : (asset.alts[lang] ?? '')) : '';
  useEffect(() => {
    setAlt(saved);
    setNote('');
    setSuggesting(false);
    suggestFor.current = null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asset?.id, saved, lang]);
  useEffect(() => {
    setPending(null);
    setMode('view');
    setTag('');
  }, [asset?.id]);
  useEffect(() => () => void (pending && URL.revokeObjectURL(pending.url)), [pending]);
  // Ok tuşları önceki ve sonraki görsele geçer (yazı alanında ve kırparken değil).
  useEffect(() => {
    if (!asset || !onStep) return;
    const onKey = (e: KeyboardEvent) => {
      if (typing(e.target) || e.metaKey || e.ctrlKey || e.altKey || mode !== 'view') return;
      const key = arrowKey(e.key);
      if (key !== 'ArrowLeft' && key !== 'ArrowRight') return;
      if (onStep(key === 'ArrowLeft' ? -1 : 1)) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [asset, onStep, mode]);
  if (!asset) return <Dialog open={false} />;

  const picture = isPicture(asset);
  const patch = async (json: Record<string, unknown>, fallback: string) => (await api<{ asset: Asset; keptOld?: boolean }>(`/api/admin/images?id=${asset.id}`, { method: 'PATCH', json }, fallback)).asset;

  const pick = (file: File | undefined) => {
    if (!file) return;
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
      const { alt: text } = await aiRequest<{ alt: string }>({ action: 'alt-image', image: id, locale: lang, context: asset.uses[0]?.label ?? '' });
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

  const dirty = alt.trim() !== saved;
  const save = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!dirty) return;
    setSaving(true);
    try {
      const next = await patch({ alt, ...(lang === base ? {} : { locale: lang }) }, pt('The alt text could not be saved.'));
      toast.success(pt('Alt text saved'));
      onUpdated(next, lang === base);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  };
  /** Küçük değişiklikler (etiket, odak, kırpma): sunucudan dönen görsel ızgaraya ve pencereye yazılır. */
  const change = async (json: Record<string, unknown>, done?: string) => {
    setBusy(true);
    try {
      onUpdated(await patch(json, pt('The image could not be saved.')));
      if (done) toast.success(done);
      return true;
    } catch (err) {
      toast.error((err as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const addTag = (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    const t = tag.trim();
    if (!t) return;
    setTag('');
    void change({ tags: [...asset.tags, t] });
  };
  const setFocus = (e: React.MouseEvent<HTMLImageElement>) => {
    const b = e.currentTarget.getBoundingClientRect();
    void change({ focus: [Math.round(((e.clientX - b.left) / b.width) * 100), Math.round(((e.clientY - b.top) / b.height) * 100)] });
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
  const fixed = asset.uses.filter((u) => u.fixed);
  const details = [asset.name, asset.width && asset.height ? pt('{width} × {height} pixels', { width: asset.width, height: asset.height }) : '', asset.bytes ? formatBytes(asset.bytes, panelTag()) : ''].filter(Boolean).join(' · ');

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {picture ? pt('Image details') : pt('File details')}
            {onStep && (
              <span className="ms-auto me-8 flex gap-1">
                <Button type="button" variant="ghost" size="icon-sm" onClick={() => onStep(-1)} aria-label={pt('Previous image')} title={pt('Previous image')}><ChevronLeft className="rtl:rotate-180" /></Button>
                <Button type="button" variant="ghost" size="icon-sm" onClick={() => onStep(1)} aria-label={pt('Next image')} title={pt('Next image')}><ChevronRight className="rtl:rotate-180" /></Button>
              </span>
            )}
          </DialogTitle>
          <DialogDescription>{pt('Uploaded {createdAt}{v2}', { createdAt: when(asset.createdAt), v2: details ? ` · ${details}` : '' })}</DialogDescription>
        </DialogHeader>

        {mode === 'crop' ? (
          <CropEditor
            asset={asset}
            busy={busy}
            onCancel={() => setMode('view')}
            onRotate={(angle) => void change({ edit: { rotate: angle } }, pt('Image rotated'))}
            onApply={async (crop: Crop) => {
              if (await change({ edit: { crop } }, pt('Image cropped'))) setMode('view');
            }}
          />
        ) : (
          <div className="grid gap-5 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
            <div className="grid content-start gap-2 self-start">
              {asset.kind === 'video' ? (
                <video src={asset.original} controls playsInline preload="metadata" className="max-h-[60dvh] w-full rounded-lg border bg-black" />
              ) : asset.kind === 'audio' ? (
                <div className="grid place-items-center gap-4 rounded-lg border bg-muted px-4 py-10"><Music className="size-8 text-muted-foreground" /><audio src={asset.original} controls preload="none" className="w-full" /></div>
              ) : asset.kind === 'pdf' ? (
                <a href={asset.original} target="_blank" rel="noreferrer" className="grid place-items-center gap-3 rounded-lg border bg-muted px-4 py-14 text-sm hover:bg-accent"><FileText className="size-8 text-muted-foreground" />{asset.name ?? 'PDF'}</a>
              ) : mode === 'focus' ? (
                <div className="grid place-items-center overflow-hidden rounded-lg border bg-muted">
                  {/* Kutu görselin kendisi kadardır: tıklanan yerin yüzdesi görselin yüzdesidir. */}
                  <div className="relative w-fit">
                    <img src={asset.preview} alt="" onClick={setFocus} className="block max-h-[60dvh] max-w-full cursor-crosshair" />
                    {asset.focus && (
                      <span className="pointer-events-none absolute size-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-primary/70 shadow" style={{ left: `${asset.focus[0]}%`, top: `${asset.focus[1]}%` }} aria-hidden="true" />
                    )}
                  </div>
                </div>
              ) : (
                <a href={asset.original} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-lg border bg-muted" title={pt('Open the original file in a new tab')}>
                  <img src={asset.preview} alt={asset.alt} className="max-h-[60dvh] w-full object-contain" />
                </a>
              )}
              {mode === 'focus' && (
                <div className="grid gap-2 rounded-lg border bg-muted/40 p-3 text-xs text-muted-foreground">
                  <p>{pt('Click the part of the image that must stay visible. Covers and share cards are cropped around this point.')}</p>
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" size="sm" onClick={() => setMode('view')}>{pt('Done')}</Button>
                    {asset.focus && <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => void change({ focus: null })}>{pt('Back to the centre')}</Button>}
                  </div>
                </div>
              )}
              {picture && mode === 'view' && (
                <div className="flex flex-wrap gap-2">
                  {asset.editable && <Button type="button" variant="outline" size="sm" onClick={() => setMode('crop')}><CropIcon />{pt('Crop and rotate')}</Button>}
                  {asset.kind === 'image' && <Button type="button" variant="outline" size="sm" onClick={() => setMode('focus')}><Crosshair />{asset.focus ? pt('Focus point: set') : pt('Focus point')}</Button>}
                </div>
              )}
            </div>

            <div className="grid content-start gap-5">
              <form onSubmit={save} className="grid gap-1.5">
                <label htmlFor="gorsel-alt" className={heading}>{picture ? pt('Alt text') : pt('Description')}</label>
                <LocaleTabs languages={languages} value={lang} onChange={setLang} filled={(code) => Boolean(code === base ? asset.alt : asset.alts[code])} />
                <input ref={altRef} id="gorsel-alt" value={alt} onChange={(e) => setAlt(e.target.value)} maxLength={200} placeholder={picture ? pt('Describe the image in one sentence') : pt('What is in this file?')} className={cn(control, 'w-full')} />
                <div className="flex flex-wrap gap-2">
                  <Button type="submit" variant="outline" size="sm" disabled={!dirty || saving}>{saving && <Loader2 className="animate-spin" />}{advance && lang === base && alt.trim() ? pt('Save and next') : pt('Save')}</Button>
                  {ai && asset.kind === 'image' && !asset.cover && (
                    <Button type="button" variant="ghost" size="sm" onClick={suggest} disabled={suggesting || saving} title={pt('Look at the image and suggest alt text (AI)')}>
                      {suggesting ? <Loader2 className="animate-spin" /> : <WandSparkles />}{pt('Suggest')}
                    </Button>
                  )}
                </div>
                {note && <span className="text-xs text-foreground" role="status">{note}</span>}
                <span className="text-xs text-muted-foreground">
                  {!picture
                    ? pt('Read to screen-reader users and used as the link text of a PDF.')
                    : asset.cover
                      ? pt('This is an entry cover: on the site its alt text is the entry’s name, so the text here is not used.')
                      : lang !== base
                        ? pt('Used on pages in this language. When it is empty, the alt text of the default language is used.')
                        : pt('Used for covers, share cards and the profile picture. In a post body it is shown when the image has no alt text of its own; alt text written in the post stays.')}
                </span>
              </form>

              <div className="grid gap-1.5">
                <span className={heading}>{pt('Tags')}</span>
                {asset.tags.length > 0 && (
                  <ul className="flex flex-wrap gap-1.5">
                    {asset.tags.map((t) => (
                      <li key={t} className="flex items-center gap-1 rounded-full border bg-muted ps-2.5 pe-1 text-xs">
                        {t}
                        <button type="button" disabled={busy} onClick={() => void change({ tags: asset.tags.filter((x) => x !== t) })} aria-label={pt('Remove the tag {tag}', { tag: t })} className="grid size-5 place-items-center rounded-full text-muted-foreground hover:bg-background hover:text-foreground"><X className="size-3" /></button>
                      </li>
                    ))}
                  </ul>
                )}
                <form onSubmit={addTag} className="flex gap-2">
                  <input value={tag} onChange={(e) => setTag(e.target.value)} maxLength={40} list="gorsel-etiketleri" placeholder={pt('Add a tag')} aria-label={pt('Add a tag')} className={cn(control, 'h-8 min-w-0 flex-1')} />
                  <datalist id="gorsel-etiketleri">{knownTags.filter((t) => !asset.tags.includes(t)).map((t) => <option key={t} value={t} />)}</datalist>
                  <Button type="submit" variant="outline" size="sm" disabled={!tag.trim() || busy}>{pt('Add')}</Button>
                </form>
              </div>

              <div className="grid gap-1.5">
                <span className={heading}>{pt('Address')}</span>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={() => copy(absolute(asset.url), pt('Address'))}><Copy />{pt('Copy address')}</Button>
                  <Button type="button" variant="outline" size="sm" onClick={() => copy(assetMarkdown(asset, absolute(asset.url)), 'Markdown')}><Copy />Markdown</Button>
                  <Button asChild variant="ghost" size="sm"><a href={asset.original} target="_blank" rel="noreferrer"><ExternalLink />{pt('Original file')}</a></Button>
                </div>
              </div>

              <div className="grid gap-1.5">
                <span className={heading}>{pt('Where it is used')}</span>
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
                {asset.twins > 0 && <p className="text-xs text-muted-foreground">{pt('The same file is in the library {twins} more {twins|time|times}: see the “Copies” view.', { twins: asset.twins })}</p>}
              </div>

              {pending ? (
                <div className="grid gap-3 rounded-lg border bg-muted/40 p-3" role="region" aria-label={pt('Replace image')}>
                  <div className="flex items-center gap-2">
                    {picture && <><img src={asset.thumb} alt="" className="size-16 shrink-0 rounded-md border object-cover" /><ArrowRight className="size-4 shrink-0 text-muted-foreground rtl:rotate-180" /><img src={pending.url} alt="" className="size-16 shrink-0 rounded-md border object-cover" /></>}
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
                <Button type="button" variant="outline" size="sm" onClick={() => replaceRef.current?.click()} disabled={replacing}><RefreshCw />{picture ? pt('Replace image') : pt('Replace file')}</Button>
                <input
                  ref={replaceRef}
                  type="file"
                  accept={asset.kind === 'image' ? IMAGE_ACCEPT : MEDIA_ACCEPT}
                  hidden
                  onChange={(e) => {
                    pick(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
                {asset.kind === 'image' && <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => void change({ regenerate: true }, pt('Sizes regenerated'))} title={pt('Produce the AVIF and WebP sizes again from the original file')}>{busy ? <Loader2 className="animate-spin" /> : <RefreshCw />}{pt('Regenerate sizes')}</Button>}
                {!asset.uses.length ? (
                  <Button type="button" variant="outline" size="sm" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => onDelete(asset, false)}><Trash2 />{pt('Delete')}</Button>
                ) : fixed.length ? (
                  <p className="flex basis-full gap-2 text-xs text-muted-foreground"><AlertTriangle className="size-4 shrink-0" />{pt('This image cannot be deleted while it is used in: {places}. Change it there first, or replace the file.', { places: fixed.map((u) => u.label).join(', ') })}</p>
                ) : (
                  <Button type="button" variant="outline" size="sm" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => onDelete(asset, true)}><Trash2 />{pt('Remove everywhere and delete')}</Button>
                )}
              </div>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
