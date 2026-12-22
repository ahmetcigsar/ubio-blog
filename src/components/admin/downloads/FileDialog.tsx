// Dosya penceresi: bilgiler, erişim, sürümler ve istatistik.
import { pt } from '@/lib/pt';
import { useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { Copy, Download, EyeOff, History, ImagePlus, Images, Loader2, MoreHorizontal, Trash2, Upload, X } from 'lucide-react';
import type { AdminLanguage } from '@/components/admin/LocaleTabs';
import { ImageDialog } from '@/components/admin/post/ImageDialog';
import { LibraryDialog } from '@/components/admin/post/LibraryDialog';
import { Button } from '@/components/admin/ui/button';
import { Switch } from '@/components/admin/ui/switch';
import { Segmented } from '@/components/admin/ui/segmented';
import { Progress } from '@/components/admin/ui/progress';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/admin/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/admin/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { Access, Ask, Field, UseList, area, closeGuard, dayTime, field, fromInput, hint, label, sendFile, size, toInput, type Call, type DownloadState, type DownloadView, type Question } from './shared';
import { StatsPanel } from './StatsPanel';
import { Translations, type I18n } from './Translations';

export type Section = 'details' | 'access' | 'versions' | 'stats';

export function FileDialog({ row, state, languages, start = 'details', urlOf, call, setState, onClose, onDelete }: {
  row: DownloadView; state: DownloadState; languages: AdminLanguage[]; start?: Section; urlOf: (key: string) => string; call: Call;
  setState: (s: DownloadState) => void; onClose: () => void; onDelete: () => void;
}) {
  const [section, setSection] = useState<Section>(start);
  const [draft, setDraft] = useState(() => ({
    title: row.title, description: row.description, license: row.license, requirements: row.requirements, coverImageId: row.coverImageId ?? '', i18n: structuredClone(row.i18n) as I18n, slug: row.slug,
    visibility: row.visibility, password: '', expiresAt: toInput(row.expiresAt), maxDownloads: row.maxDownloads ? String(row.maxDownloads) : '',
    collectionId: row.collectionId ? String(row.collectionId) : '',
  }));
  const [base, setBase] = useState(draft);
  const [cover, setCover] = useState(row.cover);
  const [saving, setSaving] = useState(false);
  const [ask, setAsk] = useState<Question | null>(null);
  const [library, setLibrary] = useState(false);
  const [picture, setPicture] = useState<File | null>(null);
  const pictureInput = useRef<HTMLInputElement>(null);
  const address = urlOf(draft.visibility === 'unlisted' ? row.token : row.slug);

  const save = async () => {
    setSaving(true);
    const sent = draft;
    const ok = await call('save', { id: row.id, ...sent, expiresAt: fromInput(sent.expiresAt) }, pt('Saved'));
    setSaving(false);
    if (!ok) return;
    const slug = ok.downloads.find((x) => x.id === row.id)?.slug ?? sent.slug;
    setBase({ ...sent, password: '', slug });
    // Kayıt sürerken yazılanlar korunur; yalnızca sunucunun düzelttiği alanlar yenilenir.
    setDraft((d) => ({ ...d, password: d.password === sent.password ? '' : d.password, slug: d.slug === sent.slug ? slug : d.slug }));
  };

  // Yeni sürüm
  const fileInput = useRef<HTMLInputElement>(null);
  const [next, setNext] = useState({ label: '', note: '', keep: true });
  const [progress, setProgress] = useState<number | null>(null);
  const cancel = useRef<(() => void) | null>(null);
  const uploadVersion = async (file: File) => {
    if (file.size > state.limit) return void toast.error(pt('“{name}” is larger than the upload limit ({limit}).', { name: file.name, limit: size(state.limit) }));
    setProgress(0);
    const sending = sendFile(file, { id: String(row.id), label: next.label, note: next.note, keep: next.keep ? '1' : '0' }, setProgress);
    cancel.current = sending.cancel;
    try {
      const saved = await sending.done;
      if (saved) {
        setState(saved);
        setNext({ label: '', note: '', keep: true });
        toast.success(pt('New version uploaded'));
      }
    } catch (e) {
      toast.error((e as Error).message);
    }
    cancel.current = null;
    setProgress(null);
  };

  const dirty = JSON.stringify(draft) !== JSON.stringify(base) || (progress === null && Boolean(next.label || next.note));
  const close = closeGuard(dirty, onClose, setAsk);

  const sections: { value: Section; label: ReactNode }[] = [
    { value: 'details', label: pt('Details') },
    { value: 'access', label: pt('Access') },
    { value: 'versions', label: <>{pt('Versions')}<span className="tnum text-muted-foreground">{row.versions.length}</span></> },
    { value: 'stats', label: pt('Statistics') },
  ];

  return (
    <Dialog open onOpenChange={(o) => !o && close()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] grid-rows-[auto_auto_minmax(0,1fr)_auto] overflow-hidden sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="truncate pe-6">{row.title}</DialogTitle>
          <DialogDescription className="truncate">{row.current ? `${row.current.fileName} · ${size(row.current.size)}` : pt('No file uploaded')}</DialogDescription>
        </DialogHeader>
        <Segmented label={pt('Section')} value={section} onChange={setSection} options={sections} />
        <div className="-mx-6 overflow-y-auto px-6 pb-1">
          {section === 'details' && (
            <div className="grid gap-4">
              <Field title={pt('Name')}><input className={field} value={draft.title} maxLength={160} onChange={(e) => setDraft({ ...draft, title: e.target.value })} /></Field>
              <Field title={pt('Description (optional)')} note={pt('Markdown works here: **bold**, lists, [links](https://example.com).')}><textarea className={area} value={draft.description} maxLength={2000} onChange={(e) => setDraft({ ...draft, description: e.target.value })} /></Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field title={pt('Licence (optional)')}><input className={field} value={draft.license} maxLength={200} placeholder="CC BY 4.0" onChange={(e) => setDraft({ ...draft, license: e.target.value })} /></Field>
                <Field title={pt('Requirements (optional)')}><input className={field} value={draft.requirements} maxLength={300} placeholder={pt('macOS 14 or later')} onChange={(e) => setDraft({ ...draft, requirements: e.target.value })} /></Field>
              </div>
              <Translations languages={languages} value={draft.i18n} onChange={(i18n) => setDraft((d) => ({ ...d, i18n }))} fields={[
                { key: 'title', max: 160, source: draft.title, name: (name) => pt('Name ({name})', { name }) },
                { key: 'description', max: 2000, long: true, source: draft.description, name: (name) => pt('Description ({name})', { name }) },
                ...(draft.license ? [{ key: 'license', max: 200, source: draft.license, name: (name: string) => pt('Licence ({name})', { name }) }] : []),
                ...(draft.requirements ? [{ key: 'requirements', max: 300, source: draft.requirements, name: (name: string) => pt('Requirements ({name})', { name }) }] : []),
              ]} />
              <div className="grid gap-1.5">
                <span className={label}>{pt('Cover image (optional)')}</span>
                <div className="flex flex-wrap items-center gap-2">
                  {cover && <img src={cover} alt="" className="h-16 w-24 rounded-lg border object-cover" />}
                  <Button type="button" size="sm" variant="outline" onClick={() => setLibrary(true)}><Images />{pt('Choose from the library')}</Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => pictureInput.current?.click()}><ImagePlus />{pt('Upload an image')}</Button>
                  {draft.coverImageId && <Button type="button" size="sm" variant="ghost" onClick={() => { setDraft({ ...draft, coverImageId: '' }); setCover(null); }}><X />{pt('Remove')}</Button>}
                  <input ref={pictureInput} type="file" accept="image/*" hidden onChange={(e) => { setPicture(e.target.files?.[0] ?? null); e.target.value = ''; }} />
                </div>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field title={pt('Address word')} note={pt('The last part of the file’s address. If you change it, the old address leads to the new one.')}><input className={field} value={draft.slug} maxLength={90} onChange={(e) => setDraft({ ...draft, slug: e.target.value })} /></Field>
                <Field title={pt('Collection')} note={pt('Files in a collection can be shared with one link.')}>
                  <select className={field} value={draft.collectionId} onChange={(e) => setDraft({ ...draft, collectionId: e.target.value })}>
                    <option value="">{pt('None ##collection')}</option>
                    {state.collections.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
                  </select>
                </Field>
              </div>
              <div className="grid gap-1.5">
                <span className={label}>{pt('Linked from')}</span>
                {row.usage.length ? <UseList uses={row.usage} /> : <span className={hint}>{pt('No post or page links to this file.')}</span>}
              </div>
            </div>
          )}

          {section === 'access' && (
            <div className="grid gap-5">
              <Access visibility={draft.visibility} saved={row.visibility} hasPassword={row.hasPassword} password={draft.password} url={address} uses={row.usage}
                onChange={(patch) => setDraft({ ...draft, ...patch })} onRenew={() => void call('renew-token', { id: row.id }, pt('The link was replaced'))} />
              <div className="grid gap-4 sm:grid-cols-2">
                <Field title={pt('Available until (optional)')} note={pt('After this moment the file cannot be downloaded.')}><input className={field} type="datetime-local" value={draft.expiresAt} onChange={(e) => setDraft({ ...draft, expiresAt: e.target.value })} /></Field>
                <Field title={pt('Download limit (optional)')} note={pt('Downloads so far: {n}.', { n: row.downloadCount })}>
                  <input className={cn(field, 'tnum')} inputMode="numeric" value={draft.maxDownloads} onChange={(e) => setDraft({ ...draft, maxDownloads: e.target.value.replace(/\D/g, '') })} />
                </Field>
              </div>
              {row.downloadCount > 0 && (
                <p className={hint}>
                  {pt('To let a file that reached its limit be downloaded again, raise the limit or start the count over.')}{' '}
                  <button type="button" className="font-medium text-foreground underline underline-offset-2" onClick={() => void call('reset-count', { id: row.id }, pt('The count starts from zero'))}>{pt('Reset the count')}</button>
                </p>
              )}
            </div>
          )}

          {section === 'versions' && (
            <div className="grid gap-4">
              <ul className="overflow-hidden rounded-xl border">
                {row.versions.map((v) => {
                  const isCurrent = v.id === row.current?.id;
                  return (
                    <li key={v.id} className={cn('grid gap-2 border-b px-3 py-2.5 last:border-b-0', v.hidden && !isCurrent && 'opacity-60')}>
                      <div className="flex items-center gap-2">
                        <div className="min-w-0 flex-1">
                          <span className="flex items-center gap-2 text-sm font-medium">
                            <span className="truncate">{v.label ? `${v.label} · ${v.fileName}` : v.fileName}</span>
                            {isCurrent && <span className="shrink-0 rounded-full bg-read/15 px-1.5 text-[0.6875rem] font-semibold">{pt('Current ##version')}</span>}
                            {v.hidden && !isCurrent && <span className="shrink-0 rounded-full border border-dashed px-1.5 text-[0.6875rem] text-muted-foreground">{pt('Hidden')}</span>}
                          </span>
                          <span className="tnum block text-xs text-muted-foreground">{size(v.size)} · {dayTime(v.createdAt)}</span>
                        </div>
                        <Button variant="ghost" size="icon" className="size-10 sm:size-8" asChild><a href={`/api/admin/download-file?version=${v.id}`} aria-label={pt('Download')} title={pt('Download')}><Download /></a></Button>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="size-10 sm:size-8" aria-label={pt('Version options')}><MoreHorizontal /></Button></DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="min-w-48">
                            {!isCurrent && <DropdownMenuItem onSelect={() => void call('version-current', { id: v.id }, pt('This version is now the current one'))}><History />{pt('Make current')}</DropdownMenuItem>}
                            {!isCurrent && <DropdownMenuItem onSelect={() => void call('version-save', { id: v.id, label: v.label, note: v.note, hidden: !v.hidden })}><EyeOff />{v.hidden ? pt('Show to visitors') : pt('Hide from visitors')}</DropdownMenuItem>}
                            <DropdownMenuItem onSelect={() => { void navigator.clipboard.writeText(v.sha256); toast.success(pt('SHA-256 copied')); }}><Copy />{pt('Copy SHA-256')}</DropdownMenuItem>
                            {row.versions.length > 1 && <><DropdownMenuSeparator /><DropdownMenuItem variant="destructive" onSelect={() => setAsk({ title: pt('Delete this version?'), text: pt('“{name}” is deleted for good; it does not go to the trash.', { name: v.label || v.fileName }), action: pt('Delete version'), run: () => void call('version-delete', { id: v.id }, pt('Version deleted')) })}><Trash2 />{pt('Delete version')}</DropdownMenuItem></>}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                      <div className="grid gap-2 sm:grid-cols-[8rem_minmax(0,1fr)]">
                        <input className={field} defaultValue={v.label} maxLength={40} placeholder={pt('Version name')} aria-label={pt('Version name')}
                          onBlur={(e) => e.target.value !== v.label && void call('version-save', { id: v.id, label: e.target.value, note: v.note })} />
                        <input className={field} defaultValue={v.note} maxLength={2000} placeholder={pt('What changed (optional)')} aria-label={pt('Version note')}
                          onBlur={(e) => e.target.value !== v.note && void call('version-save', { id: v.id, label: v.label, note: e.target.value })} />
                      </div>
                    </li>
                  );
                })}
              </ul>
              <div className="grid gap-3 rounded-xl border border-dashed p-3">
                <span className="text-sm font-medium">{pt('Upload a new version')}</span>
                <span className={hint}>{pt('Every link keeps working and delivers the new file from then on.')}</span>
                <div className="grid gap-2 sm:grid-cols-[8rem_minmax(0,1fr)]">
                  <input className={field} value={next.label} maxLength={40} placeholder={pt('Version name')} aria-label={pt('Version name')} onChange={(e) => setNext({ ...next, label: e.target.value })} />
                  <input className={field} value={next.note} maxLength={2000} placeholder={pt('What changed (optional)')} aria-label={pt('Version note')} onChange={(e) => setNext({ ...next, note: e.target.value })} />
                </div>
                <label className="flex cursor-pointer items-center gap-2.5 text-sm"><Switch checked={next.keep} onCheckedChange={(keep) => setNext({ ...next, keep })} />{pt('Keep the previous version downloadable under “Earlier versions”')}</label>
                <input ref={fileInput} type="file" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void uploadVersion(f); }} />
                {progress === null
                  ? <div><Button type="button" size="sm" variant="outline" onClick={() => fileInput.current?.click()}><Upload />{pt('Choose file')}</Button></div>
                  : <div className="flex items-center gap-3"><Progress value={progress} className="flex-1" /><span className="tnum text-xs text-muted-foreground">{progress}%</span><Button type="button" size="sm" variant="ghost" onClick={() => cancel.current?.()}><X />{pt('Cancel')}</Button></div>}
              </div>
            </div>
          )}

          {section === 'stats' && <StatsPanel id={row.id} />}
        </div>
        <DialogFooter className="items-center sm:justify-between">
          <Button type="button" variant="ghost" size="sm" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={onDelete}><Trash2 />{pt('Move to trash')}</Button>
          {(section === 'details' || section === 'access') && <Button type="button" onClick={save} disabled={saving}>{saving && <Loader2 className="animate-spin" />}{pt('Save')}</Button>}
        </DialogFooter>
        <Ask question={ask} onClose={() => setAsk(null)} />
        <LibraryDialog open={library} purpose="cover" onCancel={() => setLibrary(false)} onPick={(img) => { setLibrary(false); setDraft((d) => ({ ...d, coverImageId: img.id })); setCover(img.preview); }} />
        <ImageDialog file={picture} purpose="cover" onCancel={() => setPicture(null)} onDone={(img) => { setPicture(null); setDraft((d) => ({ ...d, coverImageId: img.id })); setCover(img.preview); }} />
      </DialogContent>
    </Dialog>
  );
}
