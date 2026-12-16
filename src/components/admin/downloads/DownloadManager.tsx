// Panelde indirme yöneticisi: yükleme alanı, dosya listesi (durum, 30 günlük sayaç, bağlantı kopyalama, toplu işlem),
// dosya penceresi (bilgiler, erişim, sürümler, ek bağlantılar, e-postalar) ve koleksiyonlar.
import { panelTag, pt } from '@/lib/pt';
import { api } from '@/components/admin/api';
import { useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { toast } from 'sonner';
import {
  Check, Copy, Download, ExternalLink, EyeOff, FolderOpen, Globe, History, KeyRound, Link2, Loader2, Lock, Mail, MoreHorizontal, Pencil, Plus, RefreshCw, Trash2, Upload,
} from 'lucide-react';
import type { CollectionView, DownloadState, DownloadView, LinkView } from '@/lib/server/downloads';
import { extensionOf, formatBytes, type Visibility } from '@/lib/downloads';
import { defaultLocale } from '@/lib/locale';
import { LocaleTabs, type AdminLanguage } from '@/components/admin/LocaleTabs';
import { Button } from '@/components/admin/ui/button';
import { Switch } from '@/components/admin/ui/switch';
import { Segmented } from '@/components/admin/ui/segmented';
import { Progress } from '@/components/admin/ui/progress';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/admin/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/admin/ui/dropdown-menu';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/admin/ui/alert-dialog';
import { cn } from '@/lib/utils';

const field = 'h-9 w-full rounded-md border border-input bg-card px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25';
const area = cn(field, 'h-auto min-h-20 py-2 leading-relaxed');
const label = 'text-[0.8125rem] font-medium text-muted-foreground';
const hint = 'text-xs text-muted-foreground';

const VIS: Record<Visibility, { icon: typeof Globe; tone: string; label: () => string; hint: () => string }> = {
  public: { icon: Globe, tone: 'var(--read)', label: () => pt('Public ##download'), hint: () => pt('Anyone can download it; it is listed on the Downloads page when that page is published.') },
  unlisted: { icon: Link2, tone: 'var(--signal)', label: () => pt('Hidden link'), hint: () => pt('Not listed anywhere. Only people who have the link, which cannot be guessed, can download it.') },
  password: { icon: Lock, tone: 'var(--listen)', label: () => pt('Password ##download'), hint: () => pt('The link opens a page that asks for the password first.') },
  closed: { icon: EyeOff, tone: 'var(--muted-foreground)', label: () => pt('Closed ##download'), hint: () => pt('Nobody can download it; it stays in the panel. Extra links stop working too.') },
};
const VIS_KEYS = Object.keys(VIS) as Visibility[];
const visOptions = () => VIS_KEYS.map((v) => ({ value: v, label: VIS[v].label() }));

const size = (n: number) => formatBytes(n, panelTag());
const day = (iso: string) => new Intl.DateTimeFormat(panelTag(), { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(iso));
const dayTime = (iso: string) => new Intl.DateTimeFormat(panelTag(), { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
/** ISO → datetime-local alanının değeri (tarayıcının saat diliminde) ve tersi. */
const toInput = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};
const fromInput = (v: string) => (v ? new Date(v).toISOString() : '');

/** Dosyayı gövde olarak gönderir (form alanı değil): sunucu belleğe almadan depoya akıtır. İlerleme için XHR. */
function sendFile(file: File, params: Record<string, string>, onProgress: (percent: number) => void) {
  return new Promise<DownloadState & { id: number }>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', `/api/admin/download-file?${new URLSearchParams({ name: file.name, ...params })}`);
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onerror = () => reject(new Error(pt('The server could not be reached. Check your connection and try again.')));
    xhr.onload = () => {
      let data: { error?: string } = {};
      try {
        data = JSON.parse(xhr.responseText) as { error?: string };
      } catch {
        // HTML hata sayfası
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve(data as DownloadState & { id: number });
      else reject(new Error(data.error || (xhr.status === 413 ? pt('The file is larger than the upload limit.') : pt('The file could not be uploaded.'))));
    };
    xhr.send(file);
  });
}

function StatusBadge({ visibility, state }: { visibility: Visibility; state?: 'open' | 'expired' | 'limit' }) {
  const v = VIS[visibility];
  const Icon = v.icon;
  const over = visibility !== 'closed' && state && state !== 'open';
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium" style={{ background: `color-mix(in srgb, ${over ? 'var(--destructive)' : v.tone} 14%, transparent)`, color: over ? 'var(--destructive)' : 'var(--foreground)' }}>
      <Icon className="size-3" style={{ color: over ? undefined : v.tone }} />
      {over ? (state === 'expired' ? pt('Expired') : pt('Limit reached')) : v.label()}
    </span>
  );
}

function Ext({ name }: { name: string }) {
  return <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-muted text-[0.625rem] font-bold uppercase tracking-wide text-foreground" aria-hidden="true">{extensionOf(name) || '·'}</span>;
}

/** Son 30 günün indirmeleri: küçük çubuklar. */
function Spark({ series }: { series: number[] }) {
  const max = Math.max(1, ...series);
  return (
    <span className="flex h-7 w-24 items-end gap-px" aria-hidden="true">
      {series.map((n, i) => <span key={i} className="flex-1 rounded-sm" style={{ height: `${n ? Math.max(12, (n / max) * 100) : 6}%`, background: n ? 'var(--signal)' : 'var(--border)' }} />)}
    </span>
  );
}

function CopyButton({ url, small = false }: { url: string; small?: boolean }) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setDone(true);
      setTimeout(() => setDone(false), 1600);
    } catch {
      toast.error(pt('The link could not be copied.'));
    }
  };
  return (
    <Button type="button" variant={small ? 'ghost' : 'outline'} size={small ? 'icon' : 'sm'} className={small ? 'size-10 sm:size-8' : undefined} onClick={copy} aria-label={pt('Copy link')} title={pt('Copy link')}>
      {done ? <Check className="text-read" /> : <Copy />}{!small && (done ? pt('Copied') : pt('Copy link'))}
    </Button>
  );
}

function Field({ title, note, children, className }: { title: string; note?: string; children: ReactNode; className?: string }) {
  return (
    <label className={cn('grid gap-1.5', className)}>
      <span className={label}>{title}</span>
      {children}
      {note && <span className={hint}>{note}</span>}
    </label>
  );
}

type Call = (action: string, payload?: Record<string, unknown>, done?: string) => Promise<(DownloadState & Record<string, unknown>) | null>;

/** Ek paylaşım bağlantıları: her birinin kendi şifresi, süresi ve sayacı vardır. */
function Links({ links, target, urlOf, call }: { links: LinkView[]; target: { downloadId?: number; collectionId?: number }; urlOf: (key: string) => string; call: Call }) {
  const blank = { label: '', password: '', expiresAt: '', maxDownloads: '' };
  const [draft, setDraft] = useState(blank);
  const [busy, setBusy] = useState(false);
  const add = async () => {
    setBusy(true);
    const ok = await call('link-save', { ...target, label: draft.label, password: draft.password, expiresAt: fromInput(draft.expiresAt), maxDownloads: draft.maxDownloads }, pt('Link created'));
    setBusy(false);
    if (ok) setDraft(blank);
  };
  return (
    <div className="grid gap-4">
      <p className={hint}>{pt('Give each person or place its own link. A link has its own password, end date and download limit, and counts its own downloads; deleting it does not affect the others.')}</p>
      {links.length > 0 && (
        <ul className="overflow-hidden rounded-xl border">
          {links.map((l) => (
            <li key={l.id} className="flex items-center gap-2 border-b px-3 py-2 last:border-b-0">
              <div className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{l.label || pt('Untitled link')}</span>
                <span className="flex flex-wrap gap-x-2 text-xs text-muted-foreground">
                  <span className="tnum">{l.maxDownloads ? pt('{n} of {max} downloads', { n: l.downloadCount, max: l.maxDownloads }) : pt('{n} {n|download|downloads}', { n: l.downloadCount })}</span>
                  {l.hasPassword && <span>{pt('password')}</span>}
                  {l.expiresAt && <span>{l.state === 'expired' ? pt('ended {day}', { day: day(l.expiresAt) }) : pt('until {day}', { day: day(l.expiresAt) })}</span>}
                  {l.state === 'limit' && <span className="text-destructive">{pt('Limit reached')}</span>}
                </span>
              </div>
              <CopyButton url={urlOf(l.token)} small />
              <Button type="button" variant="ghost" size="icon" className="size-10 text-destructive hover:bg-destructive/10 hover:text-destructive sm:size-8" onClick={() => void call('link-delete', { id: l.id }, pt('Link deleted'))} aria-label={pt('Delete link')}><Trash2 /></Button>
            </li>
          ))}
        </ul>
      )}
      <div className="grid gap-3 rounded-xl border border-dashed p-3 sm:grid-cols-2">
        <Field title={pt('For whom (only you see this)')}><input className={field} value={draft.label} maxLength={80} onChange={(e) => setDraft({ ...draft, label: e.target.value })} placeholder={pt('E.g. Press kit for Deniz')} /></Field>
        <Field title={pt('Password (optional)')}><input className={field} type="text" autoComplete="off" value={draft.password} onChange={(e) => setDraft({ ...draft, password: e.target.value })} /></Field>
        <Field title={pt('Ends (optional)')}><input className={field} type="datetime-local" value={draft.expiresAt} onChange={(e) => setDraft({ ...draft, expiresAt: e.target.value })} /></Field>
        <Field title={pt('Download limit (optional)')}><input className={cn(field, 'tnum')} inputMode="numeric" value={draft.maxDownloads} onChange={(e) => setDraft({ ...draft, maxDownloads: e.target.value.replace(/\D/g, '') })} /></Field>
        <div className="sm:col-span-2"><Button type="button" size="sm" onClick={add} disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <Plus />}{pt('Create link')}</Button></div>
      </div>
    </div>
  );
}

/** Erişim alanları: durum, şifre ve adres. Dosyada ve koleksiyonda aynıdır. */
function Access({ visibility, hasPassword, password, url, onChange, onRenew }: {
  visibility: Visibility; hasPassword: boolean; password: string; url: string;
  onChange: (patch: { visibility?: Visibility; password?: string }) => void; onRenew?: () => void;
}) {
  return (
    <div className="grid gap-3">
      <div className="grid gap-1.5">
        <span className={label}>{pt('Who can download')}</span>
        <Segmented label={pt('Who can download')} value={visibility} onChange={(v) => onChange({ visibility: v })} options={visOptions()} />
        <span className={hint}>{VIS[visibility].hint()}</span>
      </div>
      {visibility === 'password' && (
        <Field title={hasPassword ? pt('New password') : pt('Password')} note={hasPassword ? pt('Leave empty to keep the current password.') : pt('At least 4 characters. It is stored hashed and cannot be shown again.')}>
          <input className={field} type="text" autoComplete="off" value={password} onChange={(e) => onChange({ password: e.target.value })} />
        </Field>
      )}
      {visibility !== 'closed' && (
        <div className="grid gap-1.5">
          <span className={label}>{pt('Address')}</span>
          <div className="flex items-center gap-2">
            <input className={cn(field, 'text-muted-foreground')} readOnly value={url} onFocus={(e) => e.target.select()} aria-label={pt('Address')} />
            <CopyButton url={url} />
          </div>
          {visibility === 'unlisted' && onRenew && (
            <span className={hint}>
              {pt('If the link reached the wrong people, replace it; the old one stops working.')}{' '}
              <button type="button" className="font-medium text-foreground underline underline-offset-2" onClick={onRenew}>{pt('Replace the link')}</button>
            </span>
          )}
        </div>
      )}
    </div>
  );
}

type Section = 'details' | 'access' | 'versions' | 'links' | 'emails';

function FileDialog({ row, state, languages, urlOf, call, setState, onClose, onDelete }: {
  row: DownloadView; state: DownloadState; languages: AdminLanguage[]; urlOf: (key: string) => string; call: Call;
  setState: (s: DownloadState) => void; onClose: () => void; onDelete: () => void;
}) {
  const [section, setSection] = useState<Section>('details');
  const [draft, setDraft] = useState(() => ({
    title: row.title, description: row.description, i18n: structuredClone(row.i18n) as Record<string, { title?: string; description?: string }>, slug: row.slug,
    visibility: row.visibility, password: '', requireEmail: row.requireEmail, expiresAt: toInput(row.expiresAt), maxDownloads: row.maxDownloads ? String(row.maxDownloads) : '',
    collectionId: row.collectionId ? String(row.collectionId) : '',
  }));
  const [saving, setSaving] = useState(false);
  const others = languages.filter((l) => l.code !== defaultLocale());
  const [lang, setLang] = useState(others[0]?.code ?? '');
  const current = others.find((l) => l.code === lang);
  const address = urlOf(draft.visibility === 'unlisted' ? row.token : row.slug);

  const save = async () => {
    setSaving(true);
    const ok = await call('save', { id: row.id, ...draft, expiresAt: fromInput(draft.expiresAt) }, pt('Saved'));
    setSaving(false);
    if (ok) setDraft((d) => ({ ...d, password: '', slug: ok.downloads.find((x) => x.id === row.id)?.slug ?? d.slug }));
  };

  // Yeni sürüm
  const fileInput = useRef<HTMLInputElement>(null);
  const [next, setNext] = useState({ label: '', note: '', keep: true });
  const [progress, setProgress] = useState<number | null>(null);
  const uploadVersion = async (file: File) => {
    if (file.size > state.limit) return void toast.error(pt('“{name}” is larger than the upload limit ({limit}).', { name: file.name, limit: size(state.limit) }));
    setProgress(0);
    try {
      setState(await sendFile(file, { id: String(row.id), label: next.label, note: next.note, keep: next.keep ? '1' : '0' }, setProgress));
      setNext({ label: '', note: '', keep: true });
      toast.success(pt('New version uploaded'));
    } catch (e) {
      toast.error((e as Error).message);
    }
    setProgress(null);
  };

  const sections: { value: Section; label: ReactNode }[] = [
    { value: 'details', label: pt('Details') },
    { value: 'access', label: pt('Access') },
    { value: 'versions', label: <>{pt('Versions')}<span className="tnum text-muted-foreground">{row.versions.length}</span></> },
    { value: 'links', label: <>{pt('Extra links')}{row.links.length > 0 && <span className="tnum text-muted-foreground">{row.links.length}</span>}</> },
    ...(row.requireEmail || row.leads > 0 ? [{ value: 'emails' as const, label: <>{pt('Emails')}<span className="tnum text-muted-foreground">{row.leads}</span></> }] : []),
  ];

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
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
              <Field title={pt('Description (optional)')}><textarea className={area} value={draft.description} maxLength={2000} onChange={(e) => setDraft({ ...draft, description: e.target.value })} /></Field>
              {current && (
                <div className="grid gap-2 rounded-xl border border-dashed p-3">
                  <span className="flex flex-wrap items-center justify-between gap-2">
                    <span className={label}>{others.length > 1 ? pt('In other languages (optional)') : pt('In {name} (optional)', { name: current.name })}</span>
                    <LocaleTabs languages={others} value={current.code} onChange={setLang} filled={(code) => Boolean(draft.i18n[code]?.title?.trim())} />
                  </span>
                  <input key={`t-${current.code}`} className={field} lang={current.code} dir={current.dir} placeholder={draft.title} aria-label={pt('Name ({name})', { name: current.name })} maxLength={160}
                    value={draft.i18n[current.code]?.title ?? ''} onChange={(e) => setDraft({ ...draft, i18n: { ...draft.i18n, [current.code]: { ...draft.i18n[current.code], title: e.target.value } } })} />
                  <textarea key={`d-${current.code}`} className={area} lang={current.code} dir={current.dir} placeholder={draft.description} aria-label={pt('Description ({name})', { name: current.name })} maxLength={2000}
                    value={draft.i18n[current.code]?.description ?? ''} onChange={(e) => setDraft({ ...draft, i18n: { ...draft.i18n, [current.code]: { ...draft.i18n[current.code], description: e.target.value } } })} />
                </div>
              )}
              <div className="grid gap-4 sm:grid-cols-2">
                <Field title={pt('Address word')} note={pt('The last part of the file’s address. Letters, digits and hyphens.')}><input className={field} value={draft.slug} maxLength={90} onChange={(e) => setDraft({ ...draft, slug: e.target.value })} /></Field>
                <Field title={pt('Collection')} note={pt('Files in a collection can be shared with one link.')}>
                  <select className={field} value={draft.collectionId} onChange={(e) => setDraft({ ...draft, collectionId: e.target.value })}>
                    <option value="">{pt('None ##collection')}</option>
                    {state.collections.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
                  </select>
                </Field>
              </div>
            </div>
          )}

          {section === 'access' && (
            <div className="grid gap-5">
              <Access visibility={draft.visibility} hasPassword={row.hasPassword} password={draft.password} url={address}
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
              <label className="flex cursor-pointer items-start gap-3">
                <Switch checked={draft.requireEmail} onCheckedChange={(v) => setDraft({ ...draft, requireEmail: v })} className="mt-0.5" />
                <span className="grid gap-0.5">
                  <span className="text-sm font-medium">{pt('Ask for an email address before the download')}</span>
                  <span className={hint}>{pt('The visitor enters an address once; it is saved with this file and listed under Emails. The address is not verified.')}</span>
                </span>
              </label>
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
                            {row.versions.length > 1 && <><DropdownMenuSeparator /><DropdownMenuItem variant="destructive" onSelect={() => void call('version-delete', { id: v.id }, pt('Version deleted'))}><Trash2 />{pt('Delete version')}</DropdownMenuItem></>}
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
                  : <div className="flex items-center gap-3"><Progress value={progress} className="flex-1" /><span className="tnum text-xs text-muted-foreground">{progress}%</span></div>}
              </div>
            </div>
          )}

          {section === 'links' && <Links links={row.links} target={{ downloadId: row.id }} urlOf={urlOf} call={call} />}

          {section === 'emails' && (
            <div className="grid gap-3">
              <p className="text-sm">{pt('{n} {n|address|addresses} collected with this file.', { n: row.leads })}</p>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" asChild><a href={`/api/admin/download-leads.csv?id=${row.id}`}><Download />{pt('Download CSV')}</a></Button>
                {row.leads > 0 && <Button variant="ghost" size="sm" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => void call('leads-clear', { id: row.id }, pt('Addresses deleted'))}><Trash2 />{pt('Delete the addresses')}</Button>}
              </div>
              <p className={hint}>{pt('Mention this in your privacy notice: the address is kept until you delete it here.')}</p>
            </div>
          )}
        </div>
        <DialogFooter className="items-center sm:justify-between">
          <Button type="button" variant="ghost" size="sm" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={onDelete}><Trash2 />{pt('Delete file')}</Button>
          {(section === 'details' || section === 'access') && <Button type="button" onClick={save} disabled={saving}>{saving && <Loader2 className="animate-spin" />}{pt('Save')}</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CollectionDialog({ row, state, urlOf, call, onClose }: { row: CollectionView | null; state: DownloadState; urlOf: (key: string) => string; call: Call; onClose: (id?: number) => void }) {
  const [draft, setDraft] = useState(() => ({
    title: row?.title ?? '', description: row?.description ?? '', slug: row?.slug ?? '', visibility: (row?.visibility ?? 'unlisted') as Visibility, password: '', files: new Set(row?.files ?? []),
  }));
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    const ok = await call('collection-save', { id: row?.id, ...draft, files: [...draft.files] }, pt('Saved'));
    setSaving(false);
    if (ok && !row) onClose(Number(ok.collectionId));
    else if (ok) setDraft((d) => ({ ...d, password: '' }));
  };
  const toggle = (id: number) => setDraft((d) => {
    const files = new Set(d.files);
    if (files.has(id)) files.delete(id);
    else files.add(id);
    return { ...d, files };
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="truncate pe-6">{row ? row.title : pt('New collection')}</DialogTitle>
          <DialogDescription>{pt('Several files behind one link; visitors can download them one by one or all together as a ZIP.')}</DialogDescription>
        </DialogHeader>
        <div className="-mx-6 grid gap-5 overflow-y-auto px-6 pb-1">
          <Field title={pt('Name')}><input className={field} value={draft.title} maxLength={160} onChange={(e) => setDraft({ ...draft, title: e.target.value })} /></Field>
          <Field title={pt('Description (optional)')}><textarea className={area} value={draft.description} maxLength={2000} onChange={(e) => setDraft({ ...draft, description: e.target.value })} /></Field>
          <Access visibility={draft.visibility} hasPassword={Boolean(row?.hasPassword)} password={draft.password} url={row ? urlOf(draft.visibility === 'unlisted' ? row.token : row.slug) : pt('The address appears after saving.')}
            onChange={(patch) => setDraft({ ...draft, ...patch })} onRenew={row ? () => void call('renew-token', { id: row.id, kind: 'collection' }, pt('The link was replaced')) : undefined} />
          <div className="grid gap-1.5">
            <span className={label}>{pt('Files')}</span>
            {state.downloads.length === 0 ? <span className={hint}>{pt('Upload files first, then add them here.')}</span> : (
              <ul className="max-h-64 overflow-y-auto rounded-xl border">
                {state.downloads.map((f) => (
                  <li key={f.id} className="border-b last:border-b-0">
                    <label className="flex cursor-pointer items-center gap-3 px-3 py-2">
                      <input type="checkbox" className="size-4 accent-[color:var(--foreground)]" checked={draft.files.has(f.id)} onChange={() => toggle(f.id)} />
                      <span className="min-w-0 flex-1 truncate text-sm">{f.title}</span>
                      {f.visibility === 'closed' && <span className="shrink-0 text-xs text-muted-foreground">{pt('closed, not included')}</span>}
                      <span className="tnum shrink-0 text-xs text-muted-foreground">{f.current ? size(f.current.size) : ''}</span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
            <span className={hint}>{pt('Access to the collection covers every file in it except closed ones, whatever their own setting.')}</span>
          </div>
          {row && <div className="grid gap-1.5"><span className={label}>{pt('Extra links')}</span><Links links={row.links} target={{ collectionId: row.id }} urlOf={urlOf} call={call} /></div>}
        </div>
        <DialogFooter className="items-center sm:justify-between">
          {row ? <Button type="button" variant="ghost" size="sm" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={async () => { if (await call('collection-delete', { id: row.id }, pt('Collection deleted; its files were kept'))) onClose(); }}><Trash2 />{pt('Delete collection')}</Button> : <span />}
          <Button type="button" onClick={save} disabled={saving}>{saving && <Loader2 className="animate-spin" />}{row ? pt('Save') : pt('Create collection')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function DownloadManager({ initial, languages, base, origin, listing, listingHref }: {
  initial: DownloadState; languages: AdminLanguage[];
  /** İndirilenlerin sitedeki adresi: /downloads · /indirilenler */ base: string; origin: string;
  /** İndirilenler sayfası yayında mı; değilse ayarına giden bağlantı gösterilir. */ listing: boolean; listingHref: string;
}) {
  const [state, setState] = useState(initial);
  const [tab, setTab] = useState<'files' | 'collections'>('files');
  const [filter, setFilter] = useState<Visibility | 'all'>('all');
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [editing, setEditing] = useState<{ id: number; key: number } | null>(null);
  const [collection, setCollection] = useState<number | 'new' | null>(null);
  const [confirm, setConfirm] = useState<number[] | null>(null);
  const [uploads, setUploads] = useState<{ key: string; name: string; progress: number }[]>([]);
  const [over, setOver] = useState(false);
  const picker = useRef<HTMLInputElement>(null);

  const urlOf = (key: string) => `${origin}${base}/${encodeURIComponent(key)}`;
  const addressOf = (r: { visibility: Visibility; slug: string; token: string }) => urlOf(r.visibility === 'unlisted' ? r.token : r.slug);

  const call: Call = async (action, payload = {}, done) => {
    try {
      const next = await api<DownloadState & Record<string, unknown>>('/api/admin/download', { method: 'POST', json: { action, ...payload } });
      setState(next);
      if (done) toast.success(done);
      return next;
    } catch (e) {
      toast.error((e as Error).message);
      return null;
    }
  };

  const upload = async (files: File[]) => {
    let last: number | null = null;
    for (const file of files) {
      if (file.size > state.limit) {
        toast.error(pt('“{name}” is larger than the upload limit ({limit}).', { name: file.name, limit: size(state.limit) }));
        continue;
      }
      const key = `${file.name}-${file.size}-${Math.random()}`;
      setUploads((u) => [...u, { key, name: file.name, progress: 0 }]);
      try {
        const next = await sendFile(file, {}, (progress) => setUploads((u) => u.map((x) => (x.key === key ? { ...x, progress } : x))));
        setState(next);
        last = next.id;
      } catch (e) {
        toast.error(`${file.name}: ${(e as Error).message}`);
      }
      setUploads((u) => u.filter((x) => x.key !== key));
    }
    // Tek dosya yüklendiyse penceresi açılır: yeni dosya kapalı başlar, erişimi orada seçilir.
    if (files.length === 1 && last) setEditing({ id: last, key: Date.now() });
    else if (last) toast.success(pt('Files uploaded. They start closed; choose who can download them.'));
  };
  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    const files = [...e.dataTransfer.files];
    if (files.length) void upload(files);
  };

  const rows = useMemo(() => {
    const needle = q.trim().toLocaleLowerCase();
    return state.downloads.filter((r) => (filter === 'all' || r.visibility === filter) && (!needle || `${r.title} ${r.current?.fileName ?? ''}`.toLocaleLowerCase().includes(needle)));
  }, [state.downloads, filter, q]);
  const total30 = state.downloads.reduce((a, r) => a + r.last30, 0);
  const chosen = rows.filter((r) => selected.has(r.id)).map((r) => r.id);
  const editingRow = editing ? state.downloads.find((r) => r.id === editing.id) : undefined;
  const collectionRow = typeof collection === 'number' ? state.collections.find((c) => c.id === collection) ?? null : null;
  const pick = (id: number) => setSelected((s) => {
    const next = new Set(s);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });
  const bulk = async (visibility: Visibility) => {
    const res = await call('visibility', { ids: chosen, visibility });
    if (!res) return;
    const skipped = Number(res.skipped) || 0;
    if (skipped) toast.warning(pt('Files without a password were left unchanged: {n}.', { n: skipped }));
    else toast.success(pt('Access changed'));
    setSelected(new Set());
  };
  const remove = async (ids: number[]) => {
    setConfirm(null);
    if (await call('delete', { ids }, pt('{n} {n|file|files} deleted', { n: ids.length }))) {
      setSelected(new Set());
      setEditing(null);
    }
  };

  const stats = [
    { n: new Intl.NumberFormat(panelTag()).format(state.downloads.length), text: pt('{n|file|files}', { n: state.downloads.length }), tone: 'var(--write)' },
    { n: new Intl.NumberFormat(panelTag()).format(total30), text: pt('{n|download|downloads} in 30 days', { n: total30 }), tone: 'var(--signal)' },
    { n: size(state.storage), text: pt('storage used'), tone: 'var(--listen)' },
  ];

  return (
    <div className="grid gap-5">
      <div className="grid grid-cols-3 gap-3">
        {stats.map((s) => (
          <div key={s.text} className="rounded-2xl border bg-card p-4 shadow-tile" style={{ background: `linear-gradient(135deg, color-mix(in srgb, ${s.tone} 13%, var(--card)), var(--card) 70%)` }}>
            <span className="tnum block text-2xl font-bold tracking-tight sm:text-3xl">{s.n}</span>
            <span className="block text-xs text-muted-foreground sm:text-sm">{s.text}</span>
          </div>
        ))}
      </div>

      <div
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={drop}
        className={cn('grid place-items-center gap-2 rounded-2xl border-2 border-dashed px-6 py-8 text-center transition-colors', over ? 'border-ring bg-accent' : 'border-border')}
      >
        <Upload className="size-6 text-muted-foreground" />
        <p className="font-medium">{pt('Drop files here to upload')}</p>
        <p className={hint}>{pt('Up to {limit} per file. New files start closed until you choose who can download them.', { limit: size(state.limit) })}</p>
        <input ref={picker} type="file" multiple hidden onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ''; if (files.length) void upload(files); }} />
        <Button type="button" size="sm" className="mt-1" onClick={() => picker.current?.click()}><Plus />{pt('Choose files')}</Button>
        {uploads.length > 0 && (
          <ul className="mt-2 grid w-full max-w-md gap-2 text-start">
            {uploads.map((u) => (
              <li key={u.key} className="grid gap-1">
                <span className="flex justify-between gap-3 text-xs"><span className="truncate">{u.name}</span><span className="tnum text-muted-foreground">{u.progress}%</span></span>
                <Progress value={u.progress} />
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Segmented label={pt('View')} value={tab} onChange={setTab} options={[{ value: 'files', label: pt('Files') }, { value: 'collections', label: <>{pt('Collections')}{state.collections.length > 0 && <span className="tnum text-muted-foreground">{state.collections.length}</span>}</> }]} />
        <span className="me-auto" />
        {!listing && <a className="text-xs text-muted-foreground underline underline-offset-2" href={listingHref}>{pt('The Downloads page is not published')}</a>}
        {listing && <a className="inline-flex items-center gap-1 text-xs text-muted-foreground underline underline-offset-2" href={base} target="_blank" rel="noopener"><ExternalLink className="size-3.5" />{pt('Downloads page')}</a>}
      </div>

      {tab === 'files' && (
        <div className="grid gap-3">
          {state.downloads.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <Segmented label={pt('Filter by access')} value={filter} onChange={setFilter} options={[{ value: 'all', label: pt('All') }, ...visOptions()]} />
              <input className={cn(field, 'ms-auto max-w-56')} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={pt('Search files')} aria-label={pt('Search files')} />
            </div>
          )}
          {chosen.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-accent px-3 py-2 text-sm">
              <span className="me-auto font-medium">{pt('{n} selected', { n: chosen.length })}</span>
              <DropdownMenu>
                <DropdownMenuTrigger asChild><Button size="sm" variant="outline"><KeyRound />{pt('Change access')}</Button></DropdownMenuTrigger>
                <DropdownMenuContent align="end">{VIS_KEYS.map((v) => <DropdownMenuItem key={v} onSelect={() => void bulk(v)}>{VIS[v].label()}</DropdownMenuItem>)}</DropdownMenuContent>
              </DropdownMenu>
              <Button size="sm" variant="ghost" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => setConfirm(chosen)}><Trash2 />{pt('Delete')}</Button>
            </div>
          )}
          {state.downloads.length === 0 ? null : rows.length === 0 ? (
            <p className="rounded-2xl border border-dashed px-6 py-10 text-center text-sm text-muted-foreground">{pt('No files match.')}</p>
          ) : (
            <ul className="overflow-hidden rounded-2xl border bg-card shadow-tile" aria-label={pt('Files')}>
              {rows.map((r) => (
                <li key={r.id} className="flex items-center gap-2 border-b py-2 pe-2 ps-3 last:border-b-0 sm:gap-3 sm:pe-3">
                  <input type="checkbox" className="size-4 shrink-0 accent-[color:var(--foreground)]" checked={selected.has(r.id)} onChange={() => pick(r.id)} aria-label={pt('Select “{title}”', { title: r.title })} />
                  <Ext name={r.current?.fileName ?? ''} />
                  <button type="button" className="min-w-0 flex-1 text-start" onClick={() => setEditing({ id: r.id, key: Date.now() })}>
                    <span className="block truncate text-sm font-medium">{r.title}</span>
                    <span className="tnum block truncate text-xs text-muted-foreground">
                      {r.current ? `${r.current.fileName} · ${size(r.current.size)}` : pt('No file uploaded')}
                      {r.versions.length > 1 && ` · ${pt('{n} versions', { n: r.versions.length })}`}
                    </span>
                  </button>
                  <StatusBadge visibility={r.visibility} state={r.state} />
                  <span className="hidden items-center gap-3 md:flex" title={pt('{n} {n|download|downloads} in total', { n: r.downloadCount })}>
                    <Spark series={r.series} />
                    <span className="w-14 text-end">
                      <span className="tnum block text-sm font-medium">{r.last30 || '—'}</span>
                      <span className="block text-[0.7rem] text-muted-foreground">{pt('30 days')}</span>
                    </span>
                  </span>
                  <div className="flex shrink-0 items-center">
                    {r.visibility !== 'closed' && <span className="hidden sm:block"><CopyButton url={addressOf(r)} small /></span>}
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="size-10 sm:size-8" aria-label={pt('{title}: options', { title: r.title })}><MoreHorizontal /></Button></DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="min-w-44">
                        <DropdownMenuItem onSelect={() => setEditing({ id: r.id, key: Date.now() })}><Pencil />{pt('Edit')}</DropdownMenuItem>
                        <DropdownMenuItem asChild><a href={`${base}/${encodeURIComponent(r.slug)}`} target="_blank" rel="noopener"><ExternalLink />{r.visibility === 'closed' ? pt('Preview ##verb') : pt('View on the site')}</a></DropdownMenuItem>
                        {r.current && <DropdownMenuItem asChild><a href={`/api/admin/download-file?version=${r.current.id}`}><Download />{pt('Download')}</a></DropdownMenuItem>}
                        <DropdownMenuSeparator />
                        <DropdownMenuItem variant="destructive" onSelect={() => setConfirm([r.id])}><Trash2 />{pt('Delete')}</DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {tab === 'collections' && (
        <div className="grid gap-3">
          <div><Button size="sm" onClick={() => setCollection('new')}><Plus />{pt('New collection')}</Button></div>
          {state.collections.length === 0 ? (
            <div className="grid place-items-center rounded-2xl border border-dashed px-6 py-12 text-center">
              <FolderOpen className="size-7 text-muted-foreground" />
              <p className="mt-3 font-medium">{pt('No collections yet')}</p>
              <p className="mt-1 max-w-sm text-sm text-muted-foreground">{pt('Put several files behind one link, such as a press kit or the files of a talk.')}</p>
            </div>
          ) : (
            <ul className="overflow-hidden rounded-2xl border bg-card shadow-tile" aria-label={pt('Collections')}>
              {state.collections.map((c) => (
                <li key={c.id} className="flex items-center gap-3 border-b py-2 pe-2 ps-3 last:border-b-0">
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-muted"><FolderOpen className="size-4" /></span>
                  <button type="button" className="min-w-0 flex-1 text-start" onClick={() => setCollection(c.id)}>
                    <span className="block truncate text-sm font-medium">{c.title}</span>
                    <span className="tnum block text-xs text-muted-foreground">{pt('{n} {n|file|files}', { n: c.files.length })}{c.links.length > 0 && ` · ${pt('{n} extra {n|link|links}', { n: c.links.length })}`}</span>
                  </button>
                  <StatusBadge visibility={c.visibility} />
                  {c.visibility !== 'closed' && <CopyButton url={addressOf(c)} small />}
                  <Button variant="ghost" size="icon" className="size-10 sm:size-8" onClick={() => setCollection(c.id)} aria-label={pt('Edit')}><Pencil /></Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {editingRow && <FileDialog key={editing!.key} row={editingRow} state={state} languages={languages} urlOf={urlOf} call={call} setState={setState} onClose={() => setEditing(null)} onDelete={() => setConfirm([editingRow.id])} />}
      {collection !== null && (collection === 'new' || collectionRow) && (
        <CollectionDialog key={String(collection)} row={collectionRow} state={state} urlOf={urlOf} call={call} onClose={(id) => setCollection(id ?? null)} />
      )}

      <AlertDialog open={Boolean(confirm)} onOpenChange={(o) => !o && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{pt('Delete {n} {n|file|files}?', { n: confirm?.length ?? 1 })}</AlertDialogTitle>
            <AlertDialogDescription>{pt('The files, all their versions, links and download counts are deleted for good. Links that were shared stop working.')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{pt('Cancel')}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => confirm && void remove(confirm)}>{pt('Delete')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
