import { defaultLocale } from '@/lib/locale';
import { adm } from '@/lib/admin-path';
import { pt } from '@/lib/pt';
import { api } from '@/components/admin/api';
import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, ArrowRight, Camera, ChevronDown, ChevronLeft, ChevronRight, Copy, Crop as CropIcon, Crosshair, ExternalLink, FilePlus2, FileText, History, Loader2, MoreHorizontal, Music, RefreshCw, Trash2, Undo2, WandSparkles, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/admin/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/admin/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/admin/ui/dropdown-menu';
import { LocaleTabs, type AdminLanguage } from '@/components/admin/LocaleTabs';
import { aiRequest } from '@/components/admin/post/ai';
import { arrowKey, cn } from '@/lib/utils';
import type { Edit } from './CropEditor';
import { EditorDialog } from './EditorDialog';
import { clock, control, heading, pixels, size, Thumb, when } from './shared';
import { assetMarkdown, IMAGE_ACCEPT, isPicture, MEDIA_ACCEPT, type Asset } from './types';
import { fileBody, videoFields, videoFrame } from './upload';

const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT|VIDEO|AUDIO)$/.test(t.tagName));
const danger = 'text-destructive hover:bg-destructive/10 hover:text-destructive';
type Info = Record<'name' | 'caption' | 'credit' | 'creditUrl' | 'license', string>;
const infoOf = (a: Asset): Info => ({ name: a.name ?? '', caption: a.caption, credit: a.credit, creditUrl: a.creditUrl, license: a.license });

interface Props {
  asset: Asset;
  languages: AdminLanguage[];
  ai: boolean;
  /** Kaydedince sıradaki görsele geçilir. */
  advance: boolean;
  /** Kütüphanede kullanılan etiketler (öneri). */
  knownTags: string[];
  onClose: () => void;
  /** `saved`: alt metin kaydedildi (eksikleri kapatırken sıradakine geçilir). */
  onUpdated: (a: Asset, saved?: boolean) => void;
  /** Yeni bir görsel oluştu (kopya olarak kaydedildi). */
  onCreated: (a: Asset) => void;
  /** Benzer görsellerden biri açılır. */
  onOpen: (id: string) => void;
  /** `detach`: görsel kullanıldığı yerlerden çıkarılıp silinir. */
  onDelete: (a: Asset, detach: boolean) => void;
  /** Yazı seçme penceresini açar. */
  onAddToPost: (a: Asset) => void;
  /** Önceki (-1) ya da sonraki (1) görsel; yoksa düğme gösterilmez. */
  onStep?: (dir: -1 | 1) => boolean;
}

/** Ayrıntılar geniş ekranda ızgaranın yanında durur (`docked`), dar ekranda pencerede açılır. */
export function AssetDetails({ docked, ...props }: Omit<Props, 'asset'> & { asset: Asset | null; docked: boolean }) {
  const { asset } = props;
  if (!asset) return null;
  const body = <Details key={asset.id} {...props} asset={asset} docked={docked} />;
  if (docked) {
    return (
      <aside aria-label={isPicture(asset) ? pt('Image details') : pt('File details')} className="sticky top-18 max-h-[calc(100dvh-5.5rem)] self-start overflow-y-auto overscroll-contain rounded-2xl border bg-card p-4 shadow-tile">
        {body}
      </aside>
    );
  }
  return (
    <Dialog open onOpenChange={(o) => !o && props.onClose()}>
      <DialogContent showCloseButton={false} className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl">
        <DialogTitle className="sr-only">{isPicture(asset) ? pt('Image details') : pt('File details')}</DialogTitle>
        <DialogDescription className="sr-only">{asset.name ?? asset.alt}</DialogDescription>
        {body}
      </DialogContent>
    </Dialog>
  );
}

/** Önizleme, alt metin (dil başına), etiketler, kullanıldığı yerler, ad ve kaynak, benzerler, önceki sürümler. */
function Details({ asset, docked, languages, ai, advance, knownTags, onClose, onUpdated, onCreated, onOpen, onDelete, onAddToPost, onStep }: Props & { docked: boolean }) {
  const base = defaultLocale();
  const [lang, setLang] = useState(base);
  const saved = lang === base ? asset.alt : (asset.alts[lang] ?? '');
  const [alt, setAlt] = useState(saved);
  const [saving, setSaving] = useState(false);
  const [suggesting, setSuggesting] = useState<'one' | 'all' | null>(null);
  const [note, setNote] = useState('');
  const [tag, setTag] = useState('');
  const [info, setInfo] = useState(() => infoOf(asset));
  const [mode, setMode] = useState<'view' | 'crop' | 'focus'>('view');
  const [busy, setBusy] = useState(false);
  const altRef = useRef<HTMLTextAreaElement>(null);
  const replaceRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  // Başka görsele geçilince bileşen yeniden kurulur; yarım kalan isteğin yanıtı eskisine yazılmaz.
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => void (alive.current = false);
  }, []);
  // Değiştirmek için seçilen dosya: önce yeni görsel eskisinin yanında gösterilir, onaylanınca yüklenir.
  const [pending, setPending] = useState<{ file: File; url: string } | null>(null);
  const [replacing, setReplacing] = useState(false);
  useEffect(() => {
    setAlt(saved);
    setNote('');
  }, [saved, lang]);
  const savedInfo = infoOf(asset);
  const infoKey = JSON.stringify(savedInfo);
  useEffect(() => setInfo(JSON.parse(infoKey) as Info), [infoKey]);
  useEffect(() => () => void (pending && URL.revokeObjectURL(pending.url)), [pending]);
  // Ok tuşları önceki ve sonraki görsele geçer (yazı alanında ve kırparken değil); Esc yandaki ayrıntıyı kapatır.
  useEffect(() => {
    if (mode !== 'view') return;
    const onKey = (e: KeyboardEvent) => {
      if (typing(e.target) || e.metaKey || e.ctrlKey || e.altKey || document.querySelector('[role="menu"],[role="alertdialog"]') || (docked && document.querySelector('[role="dialog"]'))) return;
      if (docked && e.key === 'Escape') return onClose();
      const key = arrowKey(e.key);
      if (key !== 'ArrowLeft' && key !== 'ArrowRight') return;
      if (onStep?.(key === 'ArrowLeft' ? -1 : 1)) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onStep, onClose, mode, docked]);

  const picture = isPicture(asset);
  type Reply = { asset: Asset; keptOld?: boolean; copied?: boolean };
  const patch = (json: Record<string, unknown>, fallback: string) => api<Reply>(`/api/admin/images?id=${asset.id}`, { method: 'PATCH', json }, fallback);

  /** Küçük değişiklikler: sunucudan dönen görsel ızgaraya ve ayrıntıya yazılır. */
  const change = async (json: Record<string, unknown>, done?: string) => {
    setBusy(true);
    try {
      const res = await patch(json, pt('The image could not be saved.'));
      onUpdated(res.asset);
      if (done) toast.success(done);
      return true;
    } catch (err) {
      toast.error((err as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const revert = (v: number) => change({ revert: v }, pt('The earlier version is back'));
  /** Dosya değiştikten sonra: bildirimdeki "Geri al" önceki sürüme döner. */
  const changedFile = (res: Reply, title: string, description = '') => {
    onUpdated(res.asset);
    const last = res.asset.versions[0];
    toast.success(title, {
      description: [description, res.keptOld ? pt('The old file was kept because it appears in a newsletter that was sent.') : ''].filter(Boolean).join(' ') || undefined,
      action: last ? { label: pt('Undo'), onClick: () => void revert(last.v) } : undefined,
      duration: last ? 10_000 : undefined,
    });
  };

  /** Dosyayı değiştirir: kimlik aynı kalır, kullanıldığı her yerde yenisi görünür. */
  const replace = async () => {
    if (!pending) return;
    setReplacing(true);
    try {
      const res = await api<Reply>(`/api/admin/images?id=${asset.id}`, { method: 'POST', body: await fileBody(pending.file) }, pt('The image could not be replaced.'));
      setPending(null);
      changedFile(res, pt('Image replaced'), res.asset.alt ? pt('Review the alt text for the new image.') : '');
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setReplacing(false);
    }
  };
  const edit = async (what: Edit, copy: boolean) => {
    setBusy(true);
    try {
      const res = await patch({ edit: what, copy }, pt('The image could not be saved.'));
      setMode('view');
      if (copy) {
        toast.success(pt('Saved as a new image'));
        onCreated(res.asset);
      } else changedFile(res, pt('Image saved'));
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  /** Videonun o an görünen karesi kapak olur. */
  const takeFrame = async () => {
    const video = videoRef.current;
    if (!video) return;
    setBusy(true);
    try {
      const body = new FormData();
      // Başka sunucudaki (S3) video tuvale çizilemez: tarayıcı kareyi vermez.
      const meta = await videoFrame(video).catch(() => null);
      if (!meta?.poster) throw new Error(pt('This frame could not be read. Play the video for a moment and try again.'));
      videoFields(body, meta);
      const res = await api<Reply>(`/api/admin/images?id=${asset.id}&poster=1`, { method: 'POST', body }, pt('The image could not be saved.'));
      onUpdated(res.asset);
      toast.success(pt('The cover of the video changed'));
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  /** Yapay zekâ görsele (ve kullanıldığı yere) bakıp bir cümle önerir; kaydetmeden önce okunup düzeltilir. */
  const suggest = async () => {
    setSuggesting('one');
    setNote('');
    try {
      const { alt: text } = await aiRequest<{ alt: string }>({ action: 'alt-image', image: asset.id, locale: lang, context: asset.uses[0]?.label ?? '' });
      if (!alive.current) return;
      if (text) {
        setAlt(text);
        setNote(pt('Suggestion: read it, correct it if needed, then save.'));
        altRef.current?.focus();
      } else setNote(pt('The image was judged decorative; you can leave the alt text empty.'));
    } catch (err) {
      setNote((err as Error).message || pt('No suggestion could be fetched.'));
    } finally {
      setSuggesting(null);
    }
  };
  /** Alt metni boş dillerin hepsini tek istekte doldurur. */
  const emptyLangs = languages.map((l) => l.code).filter((code) => !(code === base ? asset.alt : asset.alts[code])?.trim());
  const suggestAll = async () => {
    setSuggesting('all');
    setNote('');
    try {
      const { alts } = await aiRequest<{ alts: Record<string, string> }>({ action: 'describe-image', image: asset.id, locales: emptyLangs, context: asset.uses[0]?.label ?? '' });
      const res = await patch({ alts }, pt('The alt text could not be saved.'));
      if (!alive.current) return;
      onUpdated(res.asset);
      setNote(pt('Written in the empty languages. Read them and correct where needed.'));
    } catch (err) {
      setNote((err as Error).message || pt('No suggestion could be fetched.'));
    } finally {
      setSuggesting(null);
    }
  };

  const dirty = alt.trim() !== saved;
  const save = async () => {
    if (!dirty) return;
    setSaving(true);
    try {
      const res = await patch({ alt, ...(lang === base ? {} : { locale: lang }) }, pt('The alt text could not be saved.'));
      toast.success(pt('Alt text saved'));
      onUpdated(res.asset, lang === base);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  };
  const addTag = (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    const t = tag.trim();
    if (!t) return;
    setTag('');
    void change({ tags: [...asset.tags, t] });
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
  const facts = [pixels(asset), asset.duration ? clock(asset.duration) : '', asset.bytes ? size(asset.bytes) : ''].filter(Boolean).join(' · ');
  const filledInfo = Boolean(asset.caption || asset.credit || asset.license);

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <header className="flex items-start gap-1">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-semibold" title={asset.name ?? undefined}>{asset.name || asset.alt || pt('Untitled')}</h2>
          <p className="tnum text-xs text-muted-foreground">{facts}</p>
          <p className="text-xs text-muted-foreground">{when(asset.createdAt)}</p>
        </div>
        {onStep && (
          <>
            <Button type="button" variant="ghost" size="icon-sm" onClick={() => onStep(-1)} aria-label={pt('Previous image')} title={pt('Previous image')}><ChevronLeft className="rtl:rotate-180" /></Button>
            <Button type="button" variant="ghost" size="icon-sm" onClick={() => onStep(1)} aria-label={pt('Next image')} title={pt('Next image')}><ChevronRight className="rtl:rotate-180" /></Button>
          </>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild><Button type="button" variant="ghost" size="icon-sm" aria-label={pt('More')}><MoreHorizontal /></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60">
            <DropdownMenuItem onSelect={() => void copy(absolute(asset.url), pt('Address'))}><Copy />{pt('Copy address')}</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void copy(assetMarkdown(asset, absolute(asset.url)), 'Markdown')}><Copy />{pt('Copy as Markdown')}</DropdownMenuItem>
            <DropdownMenuItem asChild><a href={asset.original} target="_blank" rel="noreferrer"><ExternalLink />{pt('Original file')}</a></DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => replaceRef.current?.click()}><RefreshCw />{picture ? pt('Replace image') : pt('Replace file')}</DropdownMenuItem>
            {asset.kind === 'image' && <DropdownMenuItem disabled={busy} onSelect={() => void change({ regenerate: true }, pt('Sizes regenerated'))}><RefreshCw />{pt('Regenerate sizes')}</DropdownMenuItem>}
            {!fixed.length && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onSelect={() => onDelete(asset, asset.uses.length > 0)}><Trash2 />{asset.uses.length ? pt('Remove everywhere and delete') : pt('Delete')}</DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
        <Button type="button" variant="ghost" size="icon-sm" onClick={onClose} aria-label={pt('Close')} title={pt('Close')}><X /></Button>
      </header>

      <div className="grid gap-2">
        {asset.kind === 'video' ? (
          <video ref={videoRef} key={asset.original} src={asset.original} poster={asset.preview || undefined} controls playsInline preload="metadata" className="max-h-[50dvh] w-full rounded-lg border bg-black" />
        ) : asset.kind === 'audio' ? (
          <div className="grid place-items-center gap-4 rounded-lg border bg-muted px-4 py-8"><Music className="size-8 text-muted-foreground" /><audio src={asset.original} controls preload="none" className="w-full" /></div>
        ) : asset.kind === 'pdf' ? (
          <a href={asset.original} target="_blank" rel="noreferrer" className="grid place-items-center gap-3 rounded-lg border bg-muted px-4 py-10 text-center text-sm break-all hover:bg-accent"><FileText className="size-8 text-muted-foreground" />{asset.name ?? 'PDF'}</a>
        ) : (
          <a href={asset.original} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-lg border bg-muted" title={pt('Open the original file in a new tab')}>
            <img src={asset.preview} alt={asset.alt} className={cn('w-full object-contain', docked ? 'max-h-[38dvh]' : 'max-h-[45dvh]')} />
          </a>
        )}
        <div className="flex flex-wrap gap-2">
          {asset.editable && <Button type="button" variant="outline" size="sm" onClick={() => setMode('crop')}><CropIcon />{pt('Crop and rotate')}</Button>}
          {asset.kind === 'image' && <Button type="button" variant="outline" size="sm" onClick={() => setMode('focus')}><Crosshair />{asset.focus ? pt('Focus point: set') : pt('Focus point')}</Button>}
          {asset.kind === 'video' && <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void takeFrame()} title={pt('The frame the video is paused on becomes its cover')}>{busy ? <Loader2 className="animate-spin" /> : <Camera />}{pt('Use this frame as the cover')}</Button>}
        </div>
        <input
          ref={replaceRef}
          type="file"
          accept={asset.kind === 'image' ? IMAGE_ACCEPT : MEDIA_ACCEPT}
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) setPending({ file, url: URL.createObjectURL(file) });
            e.target.value = '';
          }}
        />
        {pending && (
          <div className="grid gap-3 rounded-lg border bg-muted/40 p-3" role="region" aria-label={pt('Replace image')}>
            <div className="flex items-center gap-2">
              {picture && <><Thumb asset={asset} className="size-16 shrink-0 rounded-md border" /><ArrowRight className="size-4 shrink-0 text-muted-foreground rtl:rotate-180" /><img src={pending.url} alt="" className="size-16 shrink-0 rounded-md border object-cover" /></>}
              <span className="min-w-0 truncate text-xs text-muted-foreground">{pending.file.name}</span>
            </div>
            <p className="text-xs text-muted-foreground">
              {asset.uses.length ? pt('The new image appears in all {uses} places where this one is used.', { uses: asset.uses.length }) : pt('The image is not used anywhere yet.')} {pt('The earlier version is kept for 45 days.')}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" onClick={() => void replace()} disabled={replacing}>{replacing && <Loader2 className="animate-spin" />}{replacing ? pt('Replacing…') : pt('Replace')}</Button>
              <Button type="button" variant="ghost" size="sm" onClick={() => setPending(null)} disabled={replacing}>{pt('Cancel')}</Button>
            </div>
          </div>
        )}
      </div>

      <form onSubmit={(e) => (e.preventDefault(), void save())} className="grid gap-1.5">
        <label htmlFor="gorsel-alt" className={heading}>{picture ? pt('Alt text') : pt('Description')}</label>
        <LocaleTabs languages={languages} value={lang} onChange={setLang} filled={(code) => Boolean(code === base ? asset.alt : asset.alts[code])} />
        <textarea
          ref={altRef}
          id="gorsel-alt"
          rows={2}
          value={alt}
          lang={lang}
          onChange={(e) => setAlt(e.target.value.replace(/\n/g, ' '))}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
            e.preventDefault();
            void save();
          }}
          maxLength={200}
          placeholder={picture ? pt('Describe the image in one sentence') : pt('What is in this file?')}
          className={cn(control, 'h-auto w-full resize-none py-2 leading-snug')}
        />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant={dirty ? 'default' : 'outline'} size="sm" disabled={!dirty || saving}>{saving && <Loader2 className="animate-spin" />}{advance && lang === base && alt.trim() ? pt('Save and next') : pt('Save')}</Button>
          {ai && asset.kind === 'image' && (
            <Button type="button" variant="ghost" size="sm" onClick={() => void suggest()} disabled={Boolean(suggesting) || saving} title={pt('Look at the image and suggest alt text (AI)')}>
              {suggesting === 'one' ? <Loader2 className="animate-spin" /> : <WandSparkles />}{pt('Suggest')}
            </Button>
          )}
          {ai && asset.kind === 'image' && languages.length > 1 && emptyLangs.length > 1 && !dirty && (
            <Button type="button" variant="ghost" size="sm" onClick={() => void suggestAll()} disabled={Boolean(suggesting) || saving}>
              {suggesting === 'all' ? <Loader2 className="animate-spin" /> : <WandSparkles />}{pt('Fill {n} empty languages', { n: emptyLangs.length })}
            </Button>
          )}
        </div>
        {note && <span className="text-xs text-foreground" role="status">{note}</span>}
        <span className="text-xs text-muted-foreground">
          {!picture
            ? pt('Read to screen-reader users and used as the link text of a PDF.')
            : lang !== base
              ? pt('Used on pages in this language. When it is empty, the alt text of the default language is used.')
              : pt('Used for covers, share cards and the profile picture. In a post body it is shown when the image has no alt text of its own; alt text written in the post stays.')}
        </span>
      </form>

      <section className="grid gap-1.5">
        <h3 className={heading}>{pt('Where it is used')}</h3>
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
        {fixed.length > 0 && <p className="flex gap-2 text-xs text-muted-foreground"><AlertTriangle className="size-4 shrink-0" />{pt('This image cannot be deleted while it is used in: {places}. Change it there first, or replace the file.', { places: fixed.map((u) => u.label).join(', ') })}</p>}
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" size="sm"><a href={adm(`/posts/new?image=${asset.id}&as=${picture ? 'cover' : 'body'}`)}><FilePlus2 />{pt('Start a post')}</a></Button>
          <Button type="button" variant="outline" size="sm" onClick={() => onAddToPost(asset)}><FileText />{pt('Add to a post…')}</Button>
        </div>
      </section>

      <section className="grid gap-1.5">
        <h3 className={heading}>{pt('Tags')}</h3>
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
      </section>

      <Fold title={pt('Name, caption and source')} summary={[asset.caption, asset.credit, asset.license].filter(Boolean).join(' · ')} open={filledInfo && !docked}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void change({ info }, pt('Saved.'));
          }}
          className="grid gap-3"
        >
          <Field label={pt('File name')} value={info.name} max={120} onChange={(name) => setInfo({ ...info, name })} />
          {asset.kind !== 'pdf' && <Field label={pt('Caption')} value={info.caption} max={200} onChange={(caption) => setInfo({ ...info, caption })} hint={pt('Written under the image when you add it to a post from the library. Texts you have already written do not change.')} />}
          <Field label={pt('Photographer or source')} value={info.credit} max={120} onChange={(credit) => setInfo({ ...info, credit })} />
          <Field label={pt('Address of the source')} value={info.creditUrl} max={500} type="url" onChange={(creditUrl) => setInfo({ ...info, creditUrl })} />
          <Field label={pt('Licence')} value={info.license} max={120} placeholder="CC BY 4.0" onChange={(license) => setInfo({ ...info, license })} hint={pt('A note for you: it is not shown on the site.')} />
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" size="sm" variant="outline" disabled={busy || JSON.stringify(info) === infoKey}>{busy && <Loader2 className="animate-spin" />}{pt('Save')}</Button>
            {asset.creditUrl && <Button asChild variant="ghost" size="sm"><a href={asset.creditUrl} target="_blank" rel="noreferrer noopener"><ExternalLink />{pt('Open the source')}</a></Button>}
          </div>
        </form>
      </Fold>

      {asset.alike.length > 0 && (
        <section className="grid gap-1.5">
          <h3 className={heading}>{pt('The same or similar')}</h3>
          <ul className="grid grid-cols-4 gap-2">
            {asset.alike.map((o) => (
              <li key={o.id}>
                <button type="button" onClick={() => onOpen(o.id)} title={[o.name, pixels(o), o.bytes ? size(o.bytes) : ''].filter(Boolean).join(' · ')} aria-label={o.name ?? pt('Similar image')} className="grid w-full gap-1 rounded-md text-start text-[0.7rem] text-muted-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40">
                  <Thumb asset={{ kind: asset.kind, thumb: o.thumb }} className="aspect-square w-full rounded-md border" />
                  <span className="tnum truncate">{o.same ? pt('Same file') : pixels(o)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {asset.versions.length > 0 && (
        <Fold title={pt('Earlier versions ({n})', { n: asset.versions.length })} icon={<History className="size-4" />}>
          <ul className="grid gap-2">
            {asset.versions.map((v) => (
              <li key={v.v} className="flex items-center gap-3">
                <span className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-md border bg-muted text-muted-foreground">
                  {picture || asset.kind === 'video' ? <img src={`/api/admin/images?id=${asset.id}&version=${v.v}`} alt="" loading="lazy" className="size-full object-cover" /> : <FileText className="size-5" />}
                </span>
                <span className="tnum min-w-0 flex-1 text-xs text-muted-foreground"><span className="block truncate text-foreground">{when(v.at, true)}</span>{[pixels(v), v.bytes ? size(v.bytes) : ''].filter(Boolean).join(' · ')}</span>
                <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void revert(v.v)}><Undo2 />{pt('Restore')}</Button>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-muted-foreground">{pt('Each version is kept for 45 days after it was replaced.')}</p>
        </Fold>
      )}

      {mode !== 'view' && (
        <EditorDialog asset={asset} mode={mode} busy={busy} onEdit={(what, asCopy) => void edit(what, asCopy)} onFocus={(focus) => void change({ focus })} onClose={() => setMode('view')} />
      )}
    </div>
  );
}

/** Açılıp kapanan bölüm; kapalıyken içindekinin özeti görünür. */
function Fold({ title, summary, icon, open = false, children }: { title: string; summary?: string; icon?: React.ReactNode; open?: boolean; children: React.ReactNode }) {
  return (
    <details className="group/fold border-t pt-3" open={open}>
      <summary className="flex cursor-pointer list-none items-center gap-2 text-[0.8125rem] font-medium text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
        {icon}
        <span className="min-w-0 flex-1">{title}{summary && <span className="block truncate font-normal text-foreground group-open/fold:hidden">{summary}</span>}</span>
        <ChevronDown className="size-4 shrink-0 transition-transform group-open/fold:rotate-180" />
      </summary>
      <div className="pt-3">{children}</div>
    </details>
  );
}

function Field({ label, value, onChange, max, hint, type = 'text', placeholder }: { label: string; value: string; onChange: (v: string) => void; max: number; hint?: string; type?: string; placeholder?: string }) {
  return (
    <label className="grid gap-1">
      <span className="text-xs text-muted-foreground">{label}</span>
      <input type={type} value={value} onChange={(e) => onChange(e.target.value)} maxLength={max} placeholder={type === 'url' ? 'https://' : placeholder} dir={type === 'url' ? 'ltr' : undefined} className={cn(control, 'w-full')} />
      {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
    </label>
  );
}
