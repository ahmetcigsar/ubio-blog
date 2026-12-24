import { panelTag, pt } from '@/lib/pt';
import { Rich } from '@/components/admin/Rich';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Bookmark, Loader2, Pencil, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/components/admin/api';
import { Button } from '@/components/admin/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/admin/ui/dialog';
import { Segmented } from '@/components/admin/ui/segmented';
import { cn } from '@/lib/utils';
import { changedParts } from './blocks';
import { type DiffLine, diffLines, foldSame, sideBySide } from './diff';
import type { Locale } from './Settings';

interface Item { id: number; locale: Locale; title: string; words: number; published: boolean; label: string | null; createdAt: string }
export interface RevisionMeta { excerpt?: string | null; tags?: string[]; series?: string | null; seoTitle?: string | null; seoDescription?: string | null; focusKeyword?: string | null; summary?: string | null }
export interface FullRevision { id: number; locale: Locale; title: string; body: string; meta: RevisionMeta | null; published: boolean; label: string | null; createdAt: string }
/** Düzenleyicideki o anki metin (karşılaştırma için). */
export interface Current { title: string; body: string; excerpt: string; tags: string; series: string; seoTitle: string; seoDescription: string; focusKeyword: string }

const when = (iso: string) => new Intl.DateTimeFormat(panelTag(), { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
const metaLabels = (): [keyof RevisionMeta & keyof Current, string][] => [
  ['excerpt', pt('Excerpt')], ['tags', pt('Tags')], ['series', pt('Series')], ['seoTitle', pt('Search title')], ['seoDescription', pt('Search description')], ['focusKeyword', pt('Focus keyword')],
];
const metaText = (m: RevisionMeta, k: keyof RevisionMeta) => (k === 'tags' ? (m.tags ?? []).join(', ') : ((m[k] as string | null | undefined) ?? ''));

const field = 'h-9 min-w-0 rounded-md border border-field bg-control px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/60';
const box = 'max-h-[52dvh] overflow-y-auto rounded-lg border text-ui leading-relaxed';

/** Bir satırın içi: değişen kelimeler koyu zeminle; ekran okuyucuya satırın eklendiği ya da silindiği söylenir. */
function Line({ l, sign }: { l: DiffLine; sign?: boolean }) {
  return (
    <>
      {sign && <span className="me-2 inline-block w-3 text-muted-foreground select-none" aria-hidden="true">{l.kind === 'add' ? '+' : l.kind === 'del' ? '−' : ' '}</span>}
      <span className="sr-only">{l.kind === 'add' ? pt('added: ') : l.kind === 'del' ? pt('removed: ') : ''}</span>
      {l.parts
        ? l.parts.map((p, k) => <span key={k} className={cn(p.changed && (l.kind === 'add' ? 'rounded-sm bg-success/20' : 'rounded-sm bg-destructive/20 line-through'))}>{p.text}</span>)
        : l.text || ' '}
    </>
  );
}
const tone = (l?: DiffLine) => cn('px-3 break-words whitespace-pre-wrap', l?.kind === 'add' && 'bg-success/10', l?.kind === 'del' && 'bg-destructive/10');
const Fold = ({ count }: { count: number }) => <div className="border-y bg-muted/50 px-3 py-0.5 text-xs text-muted-foreground">{pt('… {count} unchanged {count|line|lines}', { count })}</div>;

function Inline({ lines }: { lines: ReturnType<typeof foldSame> }) {
  return <>{lines.map((l, i) => (l.kind === 'fold' ? <Fold key={i} count={l.count} /> : <div key={i} className={tone(l)}><Line l={l} sign /></div>))}</>;
}

type View = 'side' | 'diff' | 'parts' | 'text';

/** Sürüm geçmişi: her yayımlamada ve düzenleme sırasında belirli aralıklarla saklanan eski metinler ile adı verilenler.
 *  Seçilen sürüm şimdiki metinle ya da başka bir sürümle yan yana karşılaştırılır; tamamı ya da tek bölümü düzenleyiciye alınır. */
export function Revisions({ postId, open, onOpenChange, onRestore, onRestorePart, current, locale, page = false }: {
  /** Sayfanın sürümleri (`postId` sayfanın kimliğidir); verilmezse yazının. */
  page?: boolean;
  postId: number;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onRestore: (l: Locale, r: FullRevision) => void;
  /** Eski metnin `index` numaralı bölümünü bugünkü metne koyar (bkz. blocks → restorePart). */
  onRestorePart: (l: Locale, old: string, index: number) => void;
  current: Record<Locale, Current>;
  /** Düzenleyicide açık olan dil: yeni adlı sürüm bu dildeki metinden alınır. */
  locale: Locale;
}) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [selected, setSelected] = useState<FullRevision | null>(null);
  const [against, setAgainst] = useState<FullRevision | null>(null);
  const [view, setView] = useState<View>('side');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [name, setName] = useState('');
  const [renaming, setRenaming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setItems((await api<{ items: Item[] }>(page ? `/api/admin/page?id=${postId}` : `/api/admin/revision?yazi=${postId}`)).items);
    } catch {
      setError(pt('The versions could not be loaded.'));
    }
  }, [page, postId]);
  useEffect(() => {
    if (!open) return;
    setItems(null);
    setSelected(null);
    setAgainst(null);
    setRenaming(null);
    setError('');
    setView(matchMedia('(min-width: 64rem)').matches ? 'side' : 'diff');
    void load();
  }, [open, load]);

  const full = (id: number) => api<FullRevision>(page ? `/api/admin/page?revision=${id}` : `/api/admin/revision?id=${id}`);
  const patch = (json: object) => api(`/api/admin/${page ? 'page' : 'post'}?id=${postId}`, { method: 'PATCH', json });
  const pick = async (id: number) => {
    setLoading(true);
    setError('');
    setRenaming(null);
    try {
      const r = await full(id);
      setSelected(r);
      if (against && (against.locale !== r.locale || against.id === r.id)) setAgainst(null);
    } catch {
      setError(pt('The version could not be opened.'));
    } finally {
      setLoading(false);
    }
  };
  const compare = async (id: number) => {
    if (!id) return setAgainst(null);
    try {
      setAgainst(await full(id));
    } catch {
      setError(pt('The version could not be opened.'));
    }
  };
  const saveNamed = async () => {
    const text = current[locale];
    if (!name.trim() || !text) return;
    setBusy(true);
    try {
      await patch({ action: 'name-version', locale, name, text });
      setName('');
      toast.success(pt('Version saved. Named versions are never removed.'));
      await load();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const rename = async () => {
    if (!selected || renaming === null) return;
    try {
      await patch({ action: 'label-revision', revision: selected.id, name: renaming });
      const label = renaming.trim() || null;
      setSelected({ ...selected, label });
      setItems((all) => all?.map((x) => (x.id === selected.id ? { ...x, label } : x)) ?? null);
      setRenaming(null);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const now = selected ? (against ?? current[selected.locale]) : undefined;
  const lines = useMemo(() => (selected && now ? foldSame(diffLines(`# ${selected.title}\n\n${selected.body}`, `# ${now.title}\n\n${now.body}`)) : []), [selected, now]);
  const rows = useMemo(() => sideBySide(lines), [lines]);
  const pieces = useMemo(() => (selected && now ? changedParts(now.body, selected.body) : []), [selected, now]);
  const added = lines.filter((l) => l.kind === 'add').length;
  const removed = lines.filter((l) => l.kind === 'del').length;
  const isNow = (k: keyof RevisionMeta & keyof Current) => {
    if (against) return metaText(against.meta ?? {}, k);
    const c = selected ? current[selected.locale] : undefined;
    return k === 'tags' ? (c?.tags ?? '').split(',').map((x) => x.trim()).filter(Boolean).join(', ') : (c?.[k] ?? '');
  };
  const metaDiff = selected?.meta && now ? metaLabels().map(([k, label]) => ({ label, was: metaText(selected.meta!, k), is: isNow(k) })).filter((x) => x.was !== x.is) : [];
  const nameOf = (r: { label: string | null; createdAt: string }) => r.label ?? when(r.createdAt);
  const others = items?.filter((x) => selected && x.locale === selected.locale && x.id !== selected.id) ?? [];
  const equal = added + removed === 0 && !metaDiff.length;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[min(80rem,calc(100vw-3rem))]" onOpenAutoFocus={(e) => { e.preventDefault(); (e.currentTarget as HTMLElement).focus(); }}>
        <DialogHeader>
          <DialogTitle>{pt('Version history')}</DialogTitle>
          <DialogDescription>{pt('Earlier texts kept when you publish and edit. The last 30 versions are kept for each language; versions you name are kept for good.')}</DialogDescription>
        </DialogHeader>
        {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
        <div className="grid gap-4 md:grid-cols-[17rem_minmax(0,1fr)]">
          <div className={cn('grid content-start gap-3', selected && 'max-md:max-h-[30dvh] max-md:overflow-y-auto')}>
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void saveNamed(); }}>
              <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder={pt('Name the current text')} aria-label={pt('Name the current text')} className={cn(field, 'flex-1')} />
              <Button type="submit" variant="outline" size="sm" className="h-9" disabled={busy || !name.trim() || !current[locale]?.body.trim()} title={pt('Keep the text in the editor as a version')}>{busy ? <Loader2 className="animate-spin" /> : <Bookmark />}{pt('Keep')}</Button>
            </form>
            {!items && !error && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />{pt('Loading…')}</p>}
            {items && items.length === 0 && <p className="text-sm text-muted-foreground">{pt('No versions kept yet. The first one is created when you change the text and save.')}</p>}
            {items && items.length > 0 && (
              <ul className="grid max-h-[56dvh] content-start gap-1 overflow-y-auto pe-1">
                {items.map((it) => (
                  <li key={it.id}>
                    <button
                      type="button"
                      onClick={() => pick(it.id)}
                      aria-current={selected?.id === it.id}
                      className={cn('grid w-full gap-0.5 rounded-lg px-3 py-2 text-start text-sm hover:bg-accent', selected?.id === it.id && 'bg-primary/10 text-primary hover:bg-primary/10')}
                    >
                      <span className="flex items-center justify-between gap-2 font-medium">
                        <span className="tnum flex min-w-0 items-center gap-1.5">{it.label && <Bookmark className="size-3.5 shrink-0 fill-current" />}<span className="truncate">{nameOf(it)}</span></span>
                        <span className="rounded-sm border px-1.5 text-2xs text-muted-foreground uppercase">{it.locale}</span>
                      </span>
                      <span className="tnum truncate text-xs text-muted-foreground">{it.label ? `${when(it.createdAt)} · ` : ''}{pt('{title} · {words} {words|word|words}', { title: it.title, words: it.words })}</span>
                      {it.published && <span className="text-2xs font-medium text-success">{pt('Published version')}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="grid min-h-48 min-w-0 content-start gap-3">
            {loading && <div className="grid gap-3" role="status"><span className="sr-only">{pt('Opening…')}</span>{['w-1/2', 'w-full', 'w-11/12', 'w-4/5', 'w-full', 'w-2/3'].map((w, i) => <span key={i} className={cn('iskelet h-4', w)} />)}</div>}
            {!loading && !selected && Boolean(items?.length) && <p className="text-sm text-muted-foreground">{pt('Choose a version to see what changed.')}</p>}
            {!loading && selected && (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  {renaming === null ? (
                    <h3 className="flex min-w-0 items-center gap-1 text-base font-semibold">
                      <span className="truncate">{nameOf(selected)}</span>
                      <button type="button" onClick={() => setRenaming(selected.label ?? '')} title={pt('Name this version')} aria-label={pt('Name this version')} className="grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"><Pencil className="size-3.5" /></button>
                    </h3>
                  ) : (
                    <form className="flex min-w-0 flex-1 gap-2" onSubmit={(e) => { e.preventDefault(); void rename(); }}>
                      <input autoFocus value={renaming} onChange={(e) => setRenaming(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setRenaming(null); } }} maxLength={80} aria-label={pt('Name this version')} className={cn(field, 'w-full max-w-64')} />
                      <Button type="submit" variant="outline" size="sm" className="h-9">{pt('Save')}</Button>
                    </form>
                  )}
                  <Button size="sm" className="ms-auto" onClick={() => onRestore(selected.locale, selected)}><RotateCcw />{pt('Load this version into the editor')}</Button>
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                  <Segmented label={pt('View')} value={view} onChange={setView} options={[
                    { value: 'side', label: pt('Side by side') },
                    { value: 'diff', label: pt('Differences') },
                    ...(against ? [] : [{ value: 'parts' as const, label: pt('Sections') }]),
                    { value: 'text', label: pt('Text') },
                  ]} />
                  {view !== 'text' && (
                    <label className="flex min-w-0 items-center gap-2 text-ui text-muted-foreground">
                      {pt('Compare with')}
                      <select value={against?.id ?? 0} onChange={(e) => { if (view === 'parts') setView('diff'); void compare(Number(e.target.value)); }} className={cn(field, 'max-w-56 truncate pe-8 text-foreground')}>
                        <option value={0}>{pt('The current text')}</option>
                        {others.map((x) => <option key={x.id} value={x.id}>{nameOf(x)}</option>)}
                      </select>
                    </label>
                  )}
                  {(view === 'diff' || view === 'side') && <span className="tnum text-xs text-muted-foreground"><Rich text={pt('<0>+{added}</0> / <1>−{removed}</1> lines', { added, removed })} tags={[<span className="text-success" />, <span className="text-destructive" />]} /></span>}
                </div>
                {view === 'text' || !now ? (
                  <>
                    <h4 className="text-base font-semibold">{selected.title}</h4>
                    <pre className={cn(box, 'bg-muted/50 p-3 font-sans whitespace-pre-wrap')}>{selected.body}</pre>
                  </>
                ) : view === 'parts' && !against ? (
                  pieces.length === 0 ? <p className="rounded-lg border bg-muted/50 p-3 text-sm text-muted-foreground">{pt('Every section of this version is the same in the current text.')}</p> : (
                    <ul className="grid max-h-[52dvh] gap-3 overflow-y-auto">
                      {pieces.map((p) => (
                        <li key={p.index} className="grid gap-2 rounded-lg border p-3">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="grid min-w-0 flex-1"><span className="truncate text-sm font-medium">{p.old.level ? p.old.title : pt('Beginning of the text')}</span><span className="text-xs text-muted-foreground">{p.now ? pt('Changed since this version') : pt('Not in the current text')}</span></span>
                            <Button size="sm" variant="outline" onClick={() => onRestorePart(selected.locale, selected.body, p.index)}><RotateCcw />{pt('Restore this section')}</Button>
                          </div>
                          <div className="max-h-48 overflow-y-auto rounded-md border text-ui leading-relaxed"><Inline lines={foldSame(diffLines(p.old.text, p.now?.text ?? ''))} /></div>
                        </li>
                      ))}
                    </ul>
                  )
                ) : equal ? (
                  <p className="rounded-lg border bg-muted/50 p-3 text-sm text-muted-foreground">{against ? pt('These two versions are the same.') : pt('This version is the same as the current text.')}</p>
                ) : view === 'side' ? (
                  <div className={box} role="group" aria-label={pt('Side by side')} tabIndex={0}>
                    <div className="sticky top-0 z-10 grid grid-cols-2 border-b bg-card text-xs font-medium text-muted-foreground"><span className="truncate border-e px-3 py-1.5">{nameOf(selected)}</span><span className="truncate px-3 py-1.5">{against ? nameOf(against) : pt('The current text')}</span></div>
                    {rows.map((r, i) => 'kind' in r ? <Fold key={i} count={r.count} /> : (
                      <div key={i} className="grid grid-cols-2">
                        <div className={cn('border-e', tone(r.left), !r.left && 'bg-muted/50')}>{r.left && <Line l={r.left} />}</div>
                        <div className={cn(tone(r.right), !r.right && 'bg-muted/50')}>{r.right && <Line l={r.right} />}</div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className={cn(box, 'font-mono')} role="group" aria-label={pt('Differences')} tabIndex={0}><Inline lines={lines} /></div>
                )}
                {(view === 'diff' || view === 'side') && metaDiff.length > 0 && (
                  <dl className="grid gap-1.5 rounded-lg border p-3 text-sm">
                    {metaDiff.map((m) => (
                      <div key={m.label} className="grid gap-0.5 sm:grid-cols-[9rem_minmax(0,1fr)]">
                        <dt className="text-muted-foreground">{m.label}</dt>
                        <dd className="min-w-0">
                          <span className="block truncate text-destructive line-through">{m.was || pt('(empty)')}</span>
                          <span className="block truncate text-success">{m.is || pt('(empty)')}</span>
                        </dd>
                      </div>
                    ))}
                  </dl>
                )}
              </>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
