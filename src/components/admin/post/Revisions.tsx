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

const when = (iso: string) => new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
const META_LABEL: [keyof RevisionMeta & keyof Current, string][] = [
  ['excerpt', 'Özet'], ['tags', 'Etiketler'], ['series', 'Seri'], ['seoTitle', 'Arama başlığı'], ['seoDescription', 'Arama açıklaması'], ['focusKeyword', 'Odak kelime'],
];
const metaText = (m: RevisionMeta, k: keyof RevisionMeta) => (k === 'tags' ? (m.tags ?? []).join(', ') : ((m[k] as string | null | undefined) ?? ''));

/** Sürüm geçmişi: her yayımlamada ve düzenleme sırasında belirli aralıklarla saklanan eski metinler. Seçilen sürüm
 *  şimdiki metinle karşılaştırılır (WordPress'in sürüm karşılaştırması gibi). Geri yükleme düzenleyiciye koyar. */
export function Revisions({ postId, open, onOpenChange, onRestore, current }: {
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
    fetch(`/api/admin/revision?yazi=${postId}`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((j: { items: Item[] }) => setItems(j.items))
      .catch(() => setError('Sürümler yüklenemedi.'));
  }, [open, postId]);

  const pick = async (id: number) => {
    setLoading(true);
    try {
      const r = await fetch(`/api/admin/revision?id=${id}`);
      if (!r.ok) throw new Error();
      setSelected((await r.json()) as FullRevision);
    } catch {
      setError('Sürüm açılamadı.');
    } finally {
      setLoading(false);
    }
  };

  const now = selected ? current[selected.locale] : undefined;
  const lines = useMemo(() => (selected && now ? foldSame(diffLines(`# ${selected.title}\n\n${selected.body}`, `# ${now.title}\n\n${now.body}`)) : []), [selected, now]);
  const added = lines.filter((l) => l.kind === 'add').length;
  const removed = lines.filter((l) => l.kind === 'del').length;
  const metaDiff = selected?.meta && now
    ? META_LABEL.map(([k, label]) => ({ label, was: metaText(selected.meta!, k), is: k === 'tags' ? now.tags.split(',').map((x) => x.trim()).filter(Boolean).join(', ') : (now[k] ?? '') })).filter((x) => x.was !== x.is)
    : [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>Sürüm geçmişi</DialogTitle>
          <DialogDescription>Yayımlarken ve düzenlerken saklanan eski metinler; seçilen sürüm şimdiki metinle karşılaştırılır. Dil başına son 30 sürüm tutulur.</DialogDescription>
        </DialogHeader>
        {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
        {!items && !error && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />Yükleniyor…</p>}
        {items && items.length === 0 && <p className="text-sm text-muted-foreground">Henüz saklanmış bir sürüm yok. İlk sürüm, metni değiştirip kaydettiğinizde oluşur.</p>}
        {items && items.length > 0 && (
          <div className="grid gap-4 sm:grid-cols-[15rem_minmax(0,1fr)]">
            <ul className="grid max-h-[60dvh] content-start gap-1 overflow-y-auto pr-1">
              {items.map((it) => (
                <li key={it.id}>
                  <button
                    type="button"
                    onClick={() => pick(it.id)}
                    aria-current={selected?.id === it.id}
                    className={cn('grid w-full gap-0.5 rounded-lg px-3 py-2 text-left text-sm hover:bg-accent', selected?.id === it.id && 'bg-accent')}
                  >
                    <span className="flex items-center justify-between gap-2 font-medium">
                      <span className="tnum">{when(it.createdAt)}</span>
                      <span className="rounded border px-1.5 text-[0.7rem] text-muted-foreground uppercase">{it.locale}</span>
                    </span>
                    <span className="truncate text-xs text-muted-foreground">{it.title} · {it.words} kelime</span>
                    {it.published && <span className="text-[0.7rem] font-medium text-[color:var(--read)]">Yayımlanan hâli</span>}
                  </button>
                </li>
              ))}
            </ul>
            <div className="grid min-h-48 min-w-0 content-start gap-3">
              {loading && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />Açılıyor…</p>}
              {!loading && !selected && <p className="text-sm text-muted-foreground">Görmek için soldan bir sürüm seçin.</p>}
              {!loading && selected && (
                <>
                  <div className="flex flex-wrap items-center gap-3">
                    <Segmented label="Görünüm" value={view} onChange={setView} options={[{ value: 'diff', label: 'Farklar' }, { value: 'text', label: 'Metin' }]} />
                    {view === 'diff' && now && (
                      <span className="tnum text-xs text-muted-foreground">
                        Bu sürümden şimdiye: <span className="text-[color:var(--read)]">+{added}</span> / <span className="text-destructive">−{removed}</span> satır
                      </span>
                    )}
                    <Button size="sm" className="ml-auto" onClick={() => onRestore(selected.locale, selected)}><RotateCcw />Bu sürümü düzenleyiciye yükle</Button>
                  </div>
                  {view === 'text' || !now ? (
                    <>
                      <h3 className="text-base font-semibold">{selected.title}</h3>
                      <pre className="max-h-[48dvh] overflow-y-auto rounded-lg border bg-muted/50 p-3 font-sans text-sm leading-relaxed whitespace-pre-wrap">{selected.body}</pre>
                    </>
                  ) : added + removed === 0 && !metaDiff.length ? (
                    <p className="rounded-lg border bg-muted/40 p-3 text-sm text-muted-foreground">Bu sürüm şimdiki metinle aynı.</p>
                  ) : (
                    <div className="max-h-[48dvh] overflow-y-auto rounded-lg border font-mono text-[0.8125rem] leading-relaxed" aria-label="Farklar">
                      {lines.map((l, i) =>
                        l.kind === 'fold' ? (
                          <div key={i} className="border-y bg-muted/40 px-3 py-0.5 text-xs text-muted-foreground">… {l.count} satır aynı</div>
                        ) : (
                          <div
                            key={i}
                            className={cn('px-3 whitespace-pre-wrap break-words', l.kind === 'add' && 'bg-[color:var(--read)]/12', l.kind === 'del' && 'bg-destructive/10')}
                          >
                            <span className="mr-2 inline-block w-3 text-muted-foreground select-none" aria-hidden="true">{l.kind === 'add' ? '+' : l.kind === 'del' ? '−' : ' '}</span>
                            <span className="sr-only">{l.kind === 'add' ? 'eklendi: ' : l.kind === 'del' ? 'silindi: ' : ''}</span>
                            {l.parts
                              ? l.parts.map((p, k) => (
                                  <span key={k} className={cn(p.changed && (l.kind === 'add' ? 'rounded-sm bg-[color:var(--read)]/30' : 'rounded-sm bg-destructive/25 line-through'))}>{p.text}</span>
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
                            <span className="block truncate text-destructive line-through">{m.was || '(boş)'}</span>
                            <span className="block truncate text-[color:var(--read)]">{m.is || '(boş)'}</span>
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
