import { panelLocale, panelTag, pt } from '@/lib/pt';
import { Rich } from '@/components/admin/Rich';
import { api } from '@/components/admin/api';
import { useMemo, useRef, useState } from 'react';
import { ChevronDown, CirclePlay, Eye, EyeOff, GripVertical, Heading2, Import, Link2, Loader2, Pencil, MoreHorizontal, Plus, RefreshCw, Star, Trash2, TriangleAlert } from 'lucide-react';
import { HANDLE_CLASS, useDragSort } from '@/components/admin/useDragSort';
import { toast } from 'sonner';
import type { LinkPageOptions, LinkRow } from '@/lib/server/links';
import { compact, isSocial } from '@/lib/social';
import { EmptyState } from '@/components/admin/ListBar';
import { Button } from '@/components/admin/ui/button';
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
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/admin/ui/dialog';
import { PageActions } from '@/components/admin/PageActions';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/admin/ui/dropdown-menu';
import { Switch } from '@/components/admin/ui/switch';
import { LocaleTabs, type AdminLanguage } from '@/components/admin/LocaleTabs';
import { cn } from '@/lib/utils';
import { LinkForm } from './LinkForm';
import { BrandIcon, describe, field, hint, isLink, onSite, QrButtons, QrImage, rowMeta, shortDay, Sparkline, toDraft, toPayload, type Draft, type DraftKind } from './shared';

interface Stats { views: number; clicks: number }
interface State { links: LinkRow[]; stats: Stats; options: LinkPageOptions }
interface ImportItem { label: string; url: string; known: boolean }
const BLOCKS = ['latest', 'contact', 'newsletter', 'rss'] as const;

/** Toplu ekleme: yapıştırılan liste ya da bir Linktree adresi. Önce ne ekleneceği gösterilir, seçilenler eklenir. */
function ImportDialog({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: (state: State & { added: number }) => void }) {
  const [text, setText] = useState('');
  const [items, setItems] = useState<ImportItem[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const post = (body: object) => api('/api/admin/link', { method: 'POST', json: body }, pt('Could not be saved.'));
  const preview = async () => {
    setBusy(true);
    try {
      const r = (await post({ action: 'import-preview', text })) as { items: ImportItem[] };
      setItems(r.items);
      setPicked(new Set(r.items.filter((x) => !x.known).map((x) => x.url)));
      if (!r.items.length) toast.error(pt('No link was found in the text.'));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const add = async () => {
    if (!items) return;
    setBusy(true);
    try {
      onDone((await post({ action: 'import', items: items.filter((x) => picked.has(x.url)) })) as State & { added: number });
      setText('');
      setItems(null);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) { onClose(); setItems(null); } }}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{pt('Import links')}</DialogTitle>
          <DialogDescription>{pt('Paste the address of a Linktree page, or a list with one link per line: a name and an address.')}</DialogDescription>
        </DialogHeader>
        {items?.length ? (
          <ul className="max-h-80 overflow-y-auto rounded-lg border">
            {items.map((x) => (
              <li key={x.url} className="border-b last:border-b-0">
                <label className={cn('flex items-center gap-3 px-3 py-2 text-sm', x.known && 'opacity-60')}>
                  <input type="checkbox" disabled={x.known} checked={picked.has(x.url)} onChange={(e) => { const next = new Set(picked); if (e.target.checked) next.add(x.url); else next.delete(x.url); setPicked(next); }} className="size-4" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{x.label}</span>
                    <span className="block truncate text-xs text-muted-foreground" dir="ltr">{x.url}</span>
                  </span>
                  {x.known && <span className="shrink-0 text-xs text-muted-foreground">{pt('already added')}</span>}
                </label>
              </li>
            ))}
          </ul>
        ) : (
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={8} placeholder={'https://linktr.ee/…\n\nPodcast | https://example.com/podcast\nhttps://github.com/…'} className={cn(field, 'h-auto py-2 font-mono text-xs')} dir="ltr" aria-label={pt('Links to import')} />
        )}
        <DialogFooter>
          {items?.length ? (
            <>
              <Button type="button" variant="ghost" onClick={() => setItems(null)}>{pt('Back')}</Button>
              <Button type="button" disabled={busy || picked.size === 0} onClick={add}>{busy && <Loader2 className="animate-spin" />}{pt('Add {n} {n|link|links}', { n: picked.size })}</Button>
            </>
          ) : (
            <Button type="button" disabled={busy || !text.trim()} onClick={preview}>{busy && <Loader2 className="animate-spin" />}{pt('Show what will be added')}</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Satır listesi: sürükleyerek (ya da oklarla) sıralanır, yerinde düzenlenir; sağda sayfanın kendisi telefon çerçevesinde. */
export default function LinksEditor({ links: initial, stats: initialStats, options: initialOptions, languages, pages, platforms, siteUrl, previewUrl }: {
  links: LinkRow[];
  stats: Stats;
  options: LinkPageOptions;
  languages: AdminLanguage[];
  /** Bağlantılar sayfasının açık dillerdeki tam adresi. */
  pages: { code: string; url: string }[];
  /** Simgesi elle seçilebilen platformlar. */
  platforms: { key: string; name: string }[];
  siteUrl: string;
  /** Önizleme sayfasının adresi (panel içinde, çerçevelenebilir). */
  previewUrl: string;
}) {
  const [links, setLinks] = useState(initial);
  const [stats, setStats] = useState(initialStats);
  const [options, setOptions] = useState(initialOptions);
  const [editing, setEditing] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<LinkRow | null>(null);
  // Önizleme çerçevesi her kayıttan sonra yeniden yüklenir.
  const [version, setVersion] = useState(0);
  const [pageLang, setPageLang] = useState(pages[0]?.code ?? '');
  const orderBefore = useRef<number[]>([]);
  // Onay penceresi kapanırken metin boşalmasın.
  const lastDelete = useRef<LinkRow | null>(null);
  if (confirmDelete) lastDelete.current = confirmDelete;

  const described = useMemo(() => links.map((l) => ({ row: l, s: isLink(l) ? describe(l) : null })), [links]);
  const page = pages.find((p) => p.code === pageLang) ?? pages[0];
  const rate = stats.views > 0 ? Math.min(100, Math.round((stats.clicks / stats.views) * 100)) : null;
  const titleOf = (l: LinkRow) => l.label || rowMeta(l.kind).name;

  const apply = (s: Partial<State>) => {
    if (s.links) setLinks(s.links);
    if (s.stats) setStats(s.stats);
    if (s.options) setOptions(s.options);
    setVersion((v) => v + 1);
  };
  const call = async (body: object) => {
    const json = await api('/api/admin/link', { method: 'POST', json: body }, pt('Could not be saved.'));
    apply(json as State);
    return json;
  };

  const save = async () => {
    if (!editing) return;
    setSaving(true);
    try {
      await call({ action: 'save', link: toPayload(editing) });
      toast.success(editing.id ? pt('Saved') : pt('Added'));
      setEditing(null);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const remove = async (l: LinkRow) => {
    setConfirmDelete(null);
    try {
      await call({ action: 'delete', id: l.id });
      if (editing?.id === l.id) setEditing(null);
      toast(pt('{name} deleted', { name: titleOf(l) }));
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const toggleHidden = async (l: LinkRow) => {
    try {
      await call({ action: 'hide', id: l.id, hidden: !l.hidden });
      toast(l.hidden ? pt('{label} is back on the site', { label: titleOf(l) }) : pt('{label} is hidden', { label: titleOf(l) }));
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const saveOrder = async (next: LinkRow[]) => {
    const ids = next.map((l) => l.id);
    if (ids.join() === orderBefore.current.join()) return;
    try {
      await call({ action: 'order', ids });
    } catch (e) {
      toast.error((e as Error).message);
      // Yalnızca sıra eski hâline döner; arada yapılan ekleme ve düzenlemeler korunur.
      const before = orderBefore.current;
      setLinks((cur) => [...cur].sort((a, b) => {
        const ia = before.indexOf(a.id);
        const ib = before.indexOf(b.id);
        return (ia < 0 ? Infinity : ia) - (ib < 0 ? Infinity : ib);
      }));
    }
  };

  // Sürükleyerek sıralama (dokunmatikte de); sıra değişince sunucuya kaydedilir, hata olursa eski sıraya döner.
  const sort = useDragSort(links, (l) => l.id, setLinks, (ids) => {
    void saveOrder(ids.map((id) => links.find((l) => l.id === id)!).filter(Boolean));
  });

  const refresh = async () => {
    setRefreshing(true);
    try {
      const r = (await call({ action: 'refresh' })) as { updated: number; errors?: string[] };
      if (r.errors?.length) toast.error(pt('Some accounts could not be fetched: {v1}', { v1: r.errors.join('; ') }));
      else toast.success(r.updated ? pt('Follower count updated for {updated} {updated|account|accounts}', { updated: r.updated }) : pt('No accounts update automatically'));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setRefreshing(false);
    }
  };

  const addBlock = async (kind: string) => {
    try {
      await call({ action: 'block', kind });
      toast.success(pt('{name} added to the end of the page', { name: rowMeta(kind).name }));
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  const setOption = async (patch: Partial<LinkPageOptions>) => {
    const next = { ...options, ...patch };
    setOptions(next);
    try {
      await call({ action: 'options', ...next });
    } catch (e) {
      setOptions(options);
      toast.error((e as Error).message);
    }
  };

  const startAdd = (kind: DraftKind) => setEditing(toDraft(undefined, kind));
  const missingBlocks = BLOCKS.filter((k) => !links.some((l) => l.kind === k));
  const form = (l?: LinkRow) => editing && (
    <LinkForm
      key={editing.id ?? `new-${editing.kind === 'heading' || editing.kind === 'embed' ? editing.kind : 'link'}`}
      draft={editing}
      setDraft={setEditing}
      row={l}
      languages={languages}
      platforms={platforms}
      siteUrl={siteUrl}
      pageViews={stats.views}
      saving={saving}
      onSave={save}
      onCancel={() => setEditing(null)}
      onDelete={l ? () => setConfirmDelete(l) : undefined}
    />
  );

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] xl:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="grid content-start gap-3">
        {stats.views > 0 && (
          <p className="text-xs text-muted-foreground">
            <Rich
                text={rate === null ? pt('Links page, 30 days: <0>{views}</0> views', { views: stats.views.toLocaleString(panelTag()) }) : pt('Links page, 30 days: <0>{views}</0> views, <0>{clicks}</0> clicks from it ({rate}%)', { views: stats.views.toLocaleString(panelTag()), clicks: stats.clicks.toLocaleString(panelTag()), rate })}
                tags={[<b className="tnum font-semibold text-foreground" />]}
            />
          </p>
        )}
        <PageActions>
          {links.some((l) => l.auto) && (
            <Button variant="outline" className="max-sm:hidden" onClick={refresh} disabled={refreshing}>
              <RefreshCw className={cn(refreshing && 'animate-spin')} />{pt('Update followers')}
            </Button>
          )}
          <Button variant="outline" className="max-sm:hidden" onClick={() => setImporting(true)}><Import />{pt('Import')}</Button>
          {/* Telefonda ikincil işlemler tek düğmede toplanır. */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="outline" size="icon" className="sm:hidden" aria-label={pt('More actions')}><MoreHorizontal /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60">
              {links.some((l) => l.auto) && <DropdownMenuItem onSelect={refresh} disabled={refreshing}><RefreshCw className="size-4" />{pt('Update followers')}</DropdownMenuItem>}
              <DropdownMenuItem onSelect={() => setImporting(true)}><Import className="size-4" />{pt('Import')}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button disabled={editing?.id === null}><Plus />{pt('Add')}<ChevronDown className="opacity-70" /></Button>
            </DropdownMenuTrigger>
            {/* Menü kapanınca odak düğmeye dönmez: yeni form açıldıysa onun ilk alanına geçer. */}
            <DropdownMenuContent
              align="end"
              className="w-64"
              onCloseAutoFocus={(e) => {
                const first = document.querySelector<HTMLInputElement>('[data-new-link] input');
                if (!first) return;
                e.preventDefault();
                first.focus();
              }}
            >
              <DropdownMenuItem onSelect={() => startAdd('auto')}><Link2 className="size-4" />{pt('Link or account')}</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => startAdd('heading')}><Heading2 className="size-4" />{rowMeta('heading').name}</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => startAdd('embed')}><CirclePlay className="size-4" />{rowMeta('embed').name}</DropdownMenuItem>
              {missingBlocks.length > 0 && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">{pt('Ready-made rows')}</DropdownMenuLabel>
                  {missingBlocks.map((k) => {
                    const m = rowMeta(k);
                    return <DropdownMenuItem key={k} onSelect={() => addBlock(k)}><m.icon className="size-4" />{m.name}</DropdownMenuItem>;
                  })}
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </PageActions>

        {editing?.id === null && <div data-new-link className="overflow-hidden rounded-2xl border bg-card shadow-tile">{form()}</div>}

        {links.length === 0 && editing?.id !== null ? (
          <EmptyState icon={<Link2 />} title={pt('No links yet')} text={pt('Add accounts such as Instagram, X or GitHub, or any address you like.')} />
        ) : (
          <ul className="@container overflow-hidden rounded-2xl border bg-card shadow-tile" aria-label={pt('Links')}>
            {described.map(({ row: l, s }, i) => {
              const meta = s ? null : rowMeta(l.kind);
              const editable = Boolean(s) || l.kind === 'heading' || l.kind === 'embed';
              const social = Boolean(s && isSocial(s));
              return (
                <li key={l.id} ref={sort.rowRef(l.id)} className={cn('border-b bg-card last:border-b-0', sort.dragId === l.id && 'relative z-10 shadow-lg ring-2 ring-ring/60')}>
                  <div className={cn('flex items-center gap-2 py-1.5 pe-2 ps-1 sm:gap-3 sm:pe-4', !onSite(l) && 'opacity-60')}>
                    <button
                      type="button"
                      {...sort.handle(l.id, i)}
                      className={cn(HANDLE_CLASS, sort.dragId === l.id ? 'cursor-grabbing' : 'cursor-grab')}
                      aria-label={pt('{label}: drag to move, or use the arrow keys', { label: titleOf(l) })}
                      title={pt('Drag to move')}
                    >
                      <GripVertical className="size-4" />
                    </button>
                    {s ? (l.image ? <img src={l.image} alt="" className="size-9 shrink-0 rounded-lg border object-cover" /> : <BrandIcon s={s} />) : <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground" aria-hidden="true">{meta && <meta.icon className="size-4" />}</span>}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className={cn('truncate text-sm font-medium', l.kind === 'heading' && 'uppercase tracking-wide')}>{titleOf(l)}</span>
                        {l.featured && <Star className="size-3.5 shrink-0 fill-current text-signal" aria-label={pt('Featured')} />}
                        {l.isNew && <span className="shrink-0 rounded-full bg-primary px-1.5 text-2xs font-medium text-primary-foreground">{pt('New ##badge')}</span>}
                        {l.hidden && <span className="shrink-0 rounded-full border border-dashed px-1.5 text-2xs text-muted-foreground">{pt('Hidden')}</span>}
                        {l.broken && <span className="flex shrink-0 items-center gap-1 rounded-full border ton-destructive kutu-ton px-1.5 text-2xs font-medium text-destructive" title={pt('The last site scan could not open this address.')}><TriangleAlert className="size-3" />{pt('Unreachable')}</span>}
                        {!l.hidden && l.window !== 'open' && <span className="shrink-0 rounded-full border border-dashed px-1.5 text-2xs text-muted-foreground">{l.window === 'soon' ? pt('From {day}', { day: shortDay(l.startsOn!) }) : pt('Ended {day}', { day: shortDay(l.endsOn!) })}</span>}
                      </div>
                      <span className="block truncate text-xs text-muted-foreground">
                        {s ? (social ? (s.handle ?? l.url) : (l.note || l.url)) : l.kind === 'embed' ? `${l.service ?? meta!.name} · ${l.url}` : l.kind === 'heading' ? meta!.name : meta!.hint}
                        {l.slug && <span dir="ltr"> · /{l.slug}</span>}
                      </span>
                    </div>
                    {(s || l.kind === 'embed') && (
                      <span className="hidden w-20 shrink-0 text-end @xl:block" title={pt('{clicks} {clicks|click|clicks} in total', { clicks: l.clicks })}>
                        {l.spark ? <Sparkline values={l.spark} className="h-4" /> : <span className="block h-4" />}
                        <span className="tnum block text-2xs text-muted-foreground"><b className="font-medium text-foreground">{l.clicks30 > 0 ? l.clicks30.toLocaleString(panelTag()) : '—'}</b> {pt('clicks · 30 days')}</span>
                      </span>
                    )}
                    {social && (
                      <span className="hidden w-20 shrink-0 text-end @lg:block" title={l.stale ? pt('Entered {n} days ago. Update the count so it stays true.', { n: l.stale }) : undefined}>
                        <span className="tnum block text-sm font-medium">{l.followers != null ? compact(l.followers, panelLocale()) : '—'}</span>
                        <span className={cn('block text-2xs text-muted-foreground', l.stale && 'text-caution')}>
                          {l.growth && l.growth.delta !== 0 ? pt('{delta} since {day}', { delta: `${l.growth.delta > 0 ? '+' : '−'}${compact(Math.abs(l.growth.delta), panelLocale())}`, day: shortDay(l.growth.since) }) : l.stale ? pt('{n} days old', { n: l.stale }) : l.auto ? pt('automatic') : l.followers != null ? pt('by hand') : pt('hidden')}
                        </span>
                      </span>
                    )}
                    <div className="flex shrink-0 items-center">
                      <Button variant="ghost" size="icon" className="size-10 sm:size-8" onClick={() => toggleHidden(l)} aria-pressed={l.hidden} aria-label={l.hidden ? pt('Show on the site') : pt('Hide from the site')} title={l.hidden ? pt('Show on the site') : pt('Hide from the site')}>{l.hidden ? <EyeOff /> : <Eye />}</Button>
                      {editable ? (
                        <Button variant="ghost" size="icon" className="size-10 sm:size-8" onClick={() => setEditing(editing?.id === l.id ? null : toDraft(l))} aria-label={pt('Edit')} aria-expanded={editing?.id === l.id}><Pencil /></Button>
                      ) : (
                        <Button variant="ghost" size="icon" className="size-10 sm:size-8" onClick={() => setConfirmDelete(l)} aria-label={pt('Remove')} title={pt('Remove')}><Trash2 /></Button>
                      )}
                    </div>
                  </div>
                  {editing?.id === l.id && form(l)}
                </li>
              );
            })}
          </ul>
        )}
        <p className={hint}>{pt('Drag the rows into the order of the Links page. Accounts are gathered as icons at the top, in their own order.')}</p>
      </div>

      <aside className="grid content-start gap-5 lg:sticky lg:top-[5rem] lg:self-start" aria-label={pt('Preview')}>
        {/* Telefon önizlemesi: sayfanın kendisi, 375 piksel genişlikte çizilip çerçeveye küçültülür. */}
        <div>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-medium text-muted-foreground">{pt('The Links page on a phone')}</p>
            {pages.length > 1 && <LocaleTabs languages={languages.filter((l) => pages.some((p) => p.code === l.code))} value={page?.code ?? ''} onChange={setPageLang} />}
          </div>
          <div className="mx-auto w-[calc(300px+0.75rem+12px)] max-w-full rounded-[2.25rem] border-[6px] border-foreground/10 bg-background p-1.5 shadow-xl">
            <div className="h-[540px] w-[300px] max-w-full overflow-hidden rounded-[1.75rem] border bg-background">
              <iframe key={`${page?.code}-${version}`} src={`${previewUrl}?lang=${encodeURIComponent(page?.code ?? '')}`} title={pt('Preview')} loading="lazy" className="h-[675px] w-[375px] origin-top-left scale-[0.8] border-0" />
            </div>
          </div>
          <p className="mt-2 text-center text-xs text-muted-foreground">{pt('What visitors see now. It reloads after every change.')}</p>
        </div>

        {page && (
          <section className="grid gap-3 rounded-2xl border bg-card p-4 shadow-tile" aria-label={pt('QR code')}>
            <div className="flex items-center gap-4">
              <QrImage url={page.url} />
              <div className="grid min-w-0 gap-1">
                <h2 className="text-sm font-semibold">{pt('QR code')}</h2>
                <p className="text-xs text-muted-foreground">{pt('Opens your Links page. Put it on a business card, a poster or a slide.')}</p>
                <p className="truncate text-xs text-muted-foreground" dir="ltr">{page.url.replace(/^https?:\/\//, '')}</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2"><QrButtons url={page.url} name="links-qr" /></div>
          </section>
        )}

        <section className="grid gap-3 rounded-2xl border bg-card p-4 shadow-tile" aria-labelledby="h-sayfa">
          <h2 id="h-sayfa" className="text-sm font-semibold">{pt('Under the rows')}</h2>
          <label className="flex items-start justify-between gap-3 text-sm">
            <span className="grid gap-0.5"><span className="font-medium">{pt('Share row')}</span><span className={hint}>{pt('Share and copy-link buttons for the page.')}</span></span>
            <Switch checked={options.share} onCheckedChange={(share) => setOption({ share })} />
          </label>
          <label className="flex items-start justify-between gap-3 text-sm">
            <span className="grid gap-0.5"><span className="font-medium">{pt('Contact card')}</span><span className={hint}>{pt('A “Save contact” button: a vCard file with your name, site and the accounts on this page.')}</span></span>
            <Switch checked={options.vcard} onCheckedChange={(vcard) => setOption({ vcard })} />
          </label>
        </section>
      </aside>

      <ImportDialog
        open={importing}
        onClose={() => setImporting(false)}
        onDone={(s) => {
          apply(s);
          setImporting(false);
          toast.success(s.added ? pt('{n} {n|link|links} added to the end of the page', { n: s.added }) : pt('Nothing new to add'));
        }}
      />

      <AlertDialog open={Boolean(confirmDelete)} onOpenChange={(o) => !o && setConfirmDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{lastDelete.current && isLink(lastDelete.current) ? pt('Delete this link?') : pt('Remove this row?')}</AlertDialogTitle>
            <AlertDialogDescription>
              {lastDelete.current && isLink(lastDelete.current)
                ? pt('“{label}” is removed from the site. This cannot be undone.', { label: lastDelete.current?.label })
                : pt('“{label}” is removed from the Links page. You can add it again from “Add”.', { label: lastDelete.current ? titleOf(lastDelete.current) : '' })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{pt('Cancel')}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => confirmDelete && remove(confirmDelete)}>{pt('Delete')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
