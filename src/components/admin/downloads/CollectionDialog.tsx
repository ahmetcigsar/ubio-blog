// Koleksiyon penceresi: ad, açıklama, çeviriler, adres, erişim ve dosyaların sırası.
import { pt } from '@/lib/pt';
import { useMemo, useState } from 'react';
import { GripVertical, Loader2, Plus, Trash2, X } from 'lucide-react';
import type { Visibility } from '@/lib/downloads';
import type { AdminLanguage } from '@/components/admin/LocaleTabs';
import { HANDLE_CLASS, useDragSort } from '@/components/admin/useDragSort';
import { Button } from '@/components/admin/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/admin/ui/dialog';
import { cn } from '@/lib/utils';
import { Access, Ask, Field, area, closeGuard, field, hint, label, size, type Call, type CollectionView, type DownloadState, type DownloadView, type Question } from './shared';
import { Translations, type I18n } from './Translations';

export function CollectionDialog({ row, state, languages, urlOf, call, onClose }: { row: CollectionView | null; state: DownloadState; languages: AdminLanguage[]; urlOf: (key: string) => string; call: Call; onClose: (id?: number) => void }) {
  const [draft, setDraft] = useState(() => ({
    title: row?.title ?? '', description: row?.description ?? '', i18n: structuredClone(row?.i18n ?? {}) as I18n, slug: row?.slug ?? '', visibility: (row?.visibility ?? 'unlisted') as Visibility, password: '', files: row?.files ?? [],
  }));
  const [base, setBase] = useState(draft);
  const [saving, setSaving] = useState(false);
  const [q, setQ] = useState('');
  const [ask, setAsk] = useState<Question | null>(null);
  const byId = useMemo(() => new Map(state.downloads.map((f) => [f.id, f])), [state.downloads]);
  const members = draft.files.flatMap((id) => byId.get(id) ?? []);
  const needle = q.trim().toLocaleLowerCase();
  const others = state.downloads.filter((f) => !draft.files.includes(f.id) && (!needle || `${f.title} ${f.current?.fileName ?? ''}`.toLocaleLowerCase().includes(needle)));

  const setFiles = (fn: (files: number[]) => number[]) => setDraft((d) => ({ ...d, files: fn(d.files) }));
  const { dragId, handle, rowRef } = useDragSort<DownloadView>(members, (f) => f.id, (fn) => setFiles((ids) => fn(ids.flatMap((id) => byId.get(id) ?? [])).map((f) => f.id)), () => {});

  const save = async () => {
    setSaving(true);
    const sent = draft;
    const ok = await call('collection-save', { id: row?.id, ...sent }, pt('Saved'));
    setSaving(false);
    if (!ok) return;
    if (!row) return onClose(Number(ok.collectionId));
    const slug = ok.collections.find((c) => c.id === row.id)?.slug ?? sent.slug;
    setBase({ ...sent, password: '', slug });
    setDraft((d) => ({ ...d, password: d.password === sent.password ? '' : d.password, slug: d.slug === sent.slug ? slug : d.slug }));
  };
  const close = closeGuard(JSON.stringify(draft) !== JSON.stringify(base), () => onClose(), setAsk);
  const remove = () => row && setAsk({
    title: pt('Delete the collection “{title}”?', { title: row.title }), text: pt('Its files are kept, but the collection’s own link stops working. This cannot be undone.'), action: pt('Delete collection'), uses: row.usage,
    run: () => void call('collection-delete', { id: row.id }, pt('Collection deleted; its files were kept')).then((ok) => ok && onClose()),
  });

  const fileInfo = (f: DownloadView) => (
    <>
      <span className="min-w-0 flex-1 truncate text-sm">{f.title}</span>
      {f.visibility === 'closed' && <span className="shrink-0 text-xs text-muted-foreground">{pt('closed, not included')}</span>}
      <span className="tnum shrink-0 text-xs text-muted-foreground">{f.current ? size(f.current.size) : ''}</span>
    </>
  );

  return (
    <Dialog open onOpenChange={(o) => !o && close()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="truncate pe-6">{row ? row.title : pt('New collection')}</DialogTitle>
          <DialogDescription>{pt('Several files behind one link; visitors can download them one by one, or the ones they pick together as a ZIP.')}</DialogDescription>
        </DialogHeader>
        <div className="-mx-6 grid gap-5 overflow-y-auto px-6 pb-1">
          <Field title={pt('Name')}><input className={field} value={draft.title} maxLength={160} onChange={(e) => setDraft({ ...draft, title: e.target.value })} /></Field>
          <Field title={pt('Description (optional)')} note={pt('Markdown works here: **bold**, lists, [links](https://example.com).')}><textarea className={area} value={draft.description} maxLength={2000} onChange={(e) => setDraft({ ...draft, description: e.target.value })} /></Field>
          <Translations languages={languages} value={draft.i18n} onChange={(i18n) => setDraft((d) => ({ ...d, i18n }))} fields={[
            { key: 'title', max: 160, source: draft.title, name: (name) => pt('Name ({name})', { name }) },
            { key: 'description', max: 2000, long: true, source: draft.description, name: (name) => pt('Description ({name})', { name }) },
          ]} />
          <Field title={pt('Address word')} note={row ? pt('The last part of the collection’s address. If you change it, the old address leads to the new one.') : pt('Leave empty to make it from the name.')}>
            <input className={field} value={draft.slug} maxLength={90} onChange={(e) => setDraft({ ...draft, slug: e.target.value })} />
          </Field>
          <Access visibility={draft.visibility} saved={row?.visibility ?? null} hasPassword={Boolean(row?.hasPassword)} password={draft.password} uses={row?.usage} url={row ? urlOf(draft.visibility === 'unlisted' ? row.token : row.slug) : pt('The address appears after saving.')}
            onChange={(patch) => setDraft({ ...draft, ...patch })} onRenew={row ? () => void call('renew-token', { id: row.id, kind: 'collection' }, pt('The link was replaced')) : undefined} />
          <div className="grid gap-1.5">
            <span className={label}>{pt('Files')}</span>
            {state.downloads.length === 0 ? <span className={hint}>{pt('Upload files first, then add them here.')}</span> : (
              <>
                {members.length > 0 && (
                  <ul className="overflow-hidden rounded-lg border" aria-label={pt('Files in the collection')}>
                    {members.map((f, i) => (
                      <li key={f.id} ref={rowRef(f.id)} className={cn('flex items-center gap-2 border-b bg-card pe-1.5 ps-1 last:border-b-0', dragId === f.id && 'relative z-10 shadow-lg')}>
                        <button type="button" className={HANDLE_CLASS} aria-label={pt('Move “{title}”', { title: f.title })} {...handle(f.id, i)}><GripVertical className="size-4" /></button>
                        {fileInfo(f)}
                        <Button type="button" variant="ghost" size="icon" className="size-10 sm:size-8" onClick={() => setFiles((ids) => ids.filter((x) => x !== f.id))} aria-label={pt('Take “{title}” out', { title: f.title })}><X /></Button>
                      </li>
                    ))}
                  </ul>
                )}
                {(others.length > 0 || needle) && (
                  <div className="mt-1 grid gap-2 rounded-lg border border-dashed p-2">
                    <span className="flex items-center gap-3 px-1">
                      <span className="me-auto text-sm font-medium">{pt('Add files')}</span>
                      {(needle || others.length > 6) && <input className={cn(field, 'max-w-48')} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={pt('Search files')} aria-label={pt('Search files')} />}
                    </span>
                    <ul className="max-h-56 overflow-y-auto">
                      {others.map((f) => (
                        <li key={f.id}>
                          <button type="button" className="flex w-full items-center gap-2 rounded-md px-1 py-2 text-start hover:bg-accent" onClick={() => setFiles((ids) => [...ids, f.id])} aria-label={pt('Add “{title}”', { title: f.title })}><Plus className="size-4 shrink-0 text-muted-foreground" />{fileInfo(f)}</button>
                        </li>
                      ))}
                      {others.length === 0 && <li className={cn(hint, 'px-1 py-2')}>{pt('No files match.')}</li>}
                    </ul>
                  </div>
                )}
              </>
            )}
            <span className={hint}>{pt('Access to the collection covers every file in it except closed ones, whatever their own setting.')}</span>
          </div>
        </div>
        <DialogFooter className="items-center sm:justify-between">
          {row ? <Button type="button" variant="ghost" size="sm" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={remove}><Trash2 />{pt('Delete collection')}</Button> : <span />}
          <Button type="button" onClick={save} disabled={saving}>{saving && <Loader2 className="animate-spin" />}{row ? pt('Save') : pt('Create collection')}</Button>
        </DialogFooter>
        <Ask question={ask} onClose={() => setAsk(null)} />
      </DialogContent>
    </Dialog>
  );
}
