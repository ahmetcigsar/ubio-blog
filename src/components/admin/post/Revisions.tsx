import { panelTag, pt } from '@/lib/pt';
import { Rich } from '@/components/admin/Rich';
import { useEffect, useMemo, useState } from 'react';
import { Loader2, RotateCcw } from 'lucide-react';
import { Button } from '@/components/admin/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/admin/ui/dialog';
import { Segmented } from '@/components/admin/ui/segmented';
import { cn } from '@/lib/utils';
import { diffLines, foldSame } from './diff';
import type { Locale } from './Settings';

interface Item { id: number; locale: Locale; title: string; words: number; published: boolean; createdAt: string }
export interface RevisionMeta { excerpt?: string | null; tags?: string[]; series?: string | null; seoTitle?: string | null; seoDescription?: string | null; focusKeyword?: string | null; summary?: string | null }
export interface FullRevision { id: number; locale: Locale; title: string; body: string; meta: RevisionMeta | null; published: boolean; createdAt: string }
/** Düzenleyicideki o anki metin (karşılaştırma için). */
export interface Current { title: string; body: string; excerpt: string; tags: string; series: string; seoTitle: string; seoDescription: string; focusKeyword: string }

const when = (iso: string) => new Intl.DateTimeFormat(panelTag(), { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
const metaLabels = (): [keyof RevisionMeta & keyof Current, string][] => [
  ['excerpt', pt('Excerpt')], ['tags', pt('Tags')], ['series', pt('Series')], ['seoTitle', pt('Search title')], ['seoDescription', pt('Search description')], ['focusKeyword', pt('Focus keyword')],
];
const metaText = (m: RevisionMeta, k: keyof RevisionMeta) => (k === 'tags' ? (m.tags ?? []).join(', ') : ((m[k] as string | null | undefined) ?? ''));

/** Sürüm geçmişi: her yayımlamada ve düzenleme sırasında belirli aralıklarla saklanan eski metinler. Seçilen sürüm
 *  şimdiki metinle karşılaştırılır (WordPress'in sürüm karşılaştırması gibi). Geri yükleme düzenleyiciye koyar. */
export function Revisions({ postId, open, onOpenChange, onRestore, current, page = false }: {
  /** Sayfanın sürümleri (`postId` sayfanın kimliğidir); verilmezse yazının. */
  page?: boolean;
  postId: number;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onRestore: (l: Locale, r: FullRevision) => void;
  current: Record<Locale, Current>;
}) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [selected, setSelected] = useState<FullRevision | null>(null);
  const [view, setView] = useState<'diff' | 'text'>('diff');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setItems(null);
    setSelected(null);
    setError('');
    fetch(page ? `/api/admin/page?id=${postId}` : `/api/admin/revision?yazi=${postId}`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((j: { items: Item[] }) => setItems(j.items))
      .catch(() => setError(pt('The versions could not be loaded.')));
  }, [open, postId, page]);

  const pick = async (id: number) => {
    setLoading(true);
    try {
      const r = await fetch(page ? `/api/admin/page?revision=${id}` : `/api/admin/revision?id=${id}`);
      if (!r.ok) throw new Error();
      setSelected((await r.json()) as FullRevision);
    } catch {
      setError(pt('The version could not be opened.'));
    } finally {
      setLoading(false);
    }
  };

  const now = selected ? current[selected.locale] : undefined;
  const lines = useMemo(() => (selected && now ? foldSame(diffLines(`# ${selected.title}\n\n${selected.body}`, `# ${now.title}\n\n${now.body}`)) : []), [selected, now]);
  const added = lines.filter((l) => l.kind === 'add').length;
  const removed = lines.filter((l) => l.kind === 'del').length;
  const metaDiff = selected?.meta && now
    ? metaLabels().map(([k, label]) => ({ label, was: metaText(selected.meta!, k), is: k === 'tags' ? now.tags.split(',').map((x) => x.trim()).filter(Boolean).join(', ') : (now[k] ?? '') })).filter((x) => x.was !== x.is)
    : [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>{pt('Version history')}</DialogTitle>
          <DialogDescription>{pt('Earlier texts kept when you publish and edit; the selected version is compared with the current text. The last 30 versions are kept for each language.')}</DialogDescription>
        </DialogHeader>
        {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
        {!items && !error && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />{pt('Uploading…')}</p>}
        {items && items.length === 0 && <p className="text-sm text-muted-foreground">{pt('No versions kept yet. The first one is created when you change the text and save.')}</p>}
        {items && items.length > 0 && (
          <div className="grid gap-4 sm:grid-cols-[15rem_minmax(0,1fr)]">
            <ul className="grid max-h-[60dvh] content-start gap-1 overflow-y-auto pe-1">
              {items.map((it) => (
                <li key={it.id}>
                  <button
                    type="button"
                    onClick={() => pick(it.id)}
                    aria-current={selected?.id === it.id}
                    className={cn('grid w-full gap-0.5 rounded-lg px-3 py-2 text-start text-sm hover:bg-accent', selected?.id === it.id && 'bg-accent')}
                  >
                    <span className="flex items-center justify-between gap-2 font-medium">
                      <span className="tnum">{when(it.createdAt)}</span>
                      <span className="rounded-sm border px-1.5 text-2xs text-muted-foreground uppercase">{it.locale}</span>
                    </span>
                    <span className="truncate text-xs text-muted-foreground">{pt('{title} · {words} {words|word|words}', { title: it.title, words: it.words })}</span>
                    {it.published && <span className="text-2xs font-medium text-success">{pt('Published version')}</span>}
                  </button>
                </li>
              ))}
            </ul>
            <div className="grid min-h-48 min-w-0 content-start gap-3">
              {loading && <div className="grid gap-3" role="status"><span className="sr-only">{pt('Opening…')}</span>{['w-1/2', 'w-full', 'w-11/12', 'w-4/5', 'w-full', 'w-2/3'].map((w, i) => <span key={i} className={cn('iskelet h-4', w)} />)}</div>}
              {!loading && !selected && <p className="text-sm text-muted-foreground">{pt('Choose a version on the left to see it.')}</p>}
              {!loading && selected && (
                <>
                  <div className="flex flex-wrap items-center gap-3">
                    <Segmented label={pt('View')} value={view} onChange={setView} options={[{ value: 'diff', label: pt('Differences') }, { value: 'text', label: pt('Text') }]} />
                    {view === 'diff' && now && (
                      <span className="tnum text-xs text-muted-foreground">
                        <Rich text={pt('From this version to now: <0>+{added}</0> / <1>−{removed}</1> lines', { added, removed })} tags={[<span className="text-success" />, <span className="text-destructive" />]} />
                      </span>
                    )}
                    <Button size="sm" className="ms-auto" onClick={() => onRestore(selected.locale, selected)}><RotateCcw />{pt('Load this version into the editor')}</Button>
                  </div>
                  {view === 'text' || !now ? (
                    <>
                      <h3 className="text-base font-semibold">{selected.title}</h3>
                      <pre className="max-h-[48dvh] overflow-y-auto rounded-lg border bg-muted/50 p-3 font-sans text-sm leading-relaxed whitespace-pre-wrap">{selected.body}</pre>
                    </>
                  ) : added + removed === 0 && !metaDiff.length ? (
                    <p className="rounded-lg border bg-muted/50 p-3 text-sm text-muted-foreground">{pt('This version is the same as the current text.')}</p>
                  ) : (
                    <div className="max-h-[48dvh] overflow-y-auto rounded-lg border font-mono text-ui leading-relaxed" aria-label={pt('Differences')}>
                      {lines.map((l, i) =>
                        l.kind === 'fold' ? (
                          <div key={i} className="border-y bg-muted/50 px-3 py-0.5 text-xs text-muted-foreground">{pt('… {count} unchanged {count|line|lines}', { count: l.count })}</div>
                        ) : (
                          <div
                            key={i}
                            className={cn('px-3 whitespace-pre-wrap break-words', l.kind === 'add' && 'bg-success/10', l.kind === 'del' && 'bg-destructive/10')}
                          >
                            <span className="me-2 inline-block w-3 text-muted-foreground select-none" aria-hidden="true">{l.kind === 'add' ? '+' : l.kind === 'del' ? '−' : ' '}</span>
                            <span className="sr-only">{l.kind === 'add' ? pt('added: ') : l.kind === 'del' ? pt('removed: ') : ''}</span>
                            {l.parts
                              ? l.parts.map((p, k) => (
                                  <span key={k} className={cn(p.changed && (l.kind === 'add' ? 'rounded-sm bg-success/20' : 'rounded-sm bg-destructive/20 line-through'))}>{p.text}</span>
                                ))
                              : l.text || ' '}
                          </div>
                        ),
                      )}
                    </div>
                  )}
                  {view === 'diff' && metaDiff.length > 0 && (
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
        )}
      </DialogContent>
    </Dialog>
  );
}
