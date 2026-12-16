import { useRef, useState, type DragEvent } from 'react';
import { Check, ExternalLink, Loader2, Trash2, TriangleAlert, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { pt } from '@/lib/pt';
import { cn } from '@/lib/utils';
import { THEME_COLORS, type ThemeColor } from '@/lib/theme';
import type { ThemeRow } from '@/lib/server/themes';
import { api } from '@/components/admin/api';
import { Button } from '@/components/admin/ui/button';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/admin/ui/alert-dialog';

const URL = '/api/admin/themes';
const GUIDE = 'https://github.com/ahmetcigsar/ubio-blog/blob/main/docs/themes.md';
const PREVIEW = '/api/admin/theme-preview';

/** Önizleme görseli olmayan temanın küçük resmi: solda açık, sağda koyu renkleri. */
function Swatch({ colors = {} }: { colors?: ThemeRow['colors'] }) {
  const of = (name: ThemeColor, i: 0 | 1) => colors[name]?.[i] ?? THEME_COLORS[name][i];
  return (
    <span className="grid size-full grid-cols-2" aria-hidden="true">
      {([0, 1] as const).map((i) => (
        <span key={i} className="grid content-center gap-1.5 p-3" style={{ background: of('bg', i) }}>
          <span className="grid gap-1.5 rounded-md p-2.5" style={{ background: of('tile', i), boxShadow: `inset 0 0 0 1px ${of('line', i)}` }}>
            <span className="h-2 w-3/4 rounded-full" style={{ background: of('ink', i) }} />
            <span className="h-1.5 w-full rounded-full" style={{ background: of('ink-2', i) }} />
          </span>
          <span className="grid grid-cols-4 gap-1.5">
            {(['write', 'watch', 'read', 'listen'] as const).map((c) => <span key={c} className="h-3 rounded-sm" style={{ background: of(c, i) }} />)}
          </span>
        </span>
      ))}
    </span>
  );
}

export default function ThemeManager({ initial, previewing, maxMb }: { initial: ThemeRow[]; previewing: string | null; maxMb: number }) {
  const [themes, setThemes] = useState(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const [error, setError] = useState('');
  const [warned, setWarned] = useState<{ name: string; list: string[] } | null>(null);
  const [removing, setRemoving] = useState<ThemeRow | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const none = !themes.some((t) => t.active);

  const run = async (slot: string, fn: () => Promise<{ themes: ThemeRow[] }>) => {
    if (busy) return;
    setBusy(slot);
    setError('');
    try {
      setThemes((await fn()).themes);
    } catch (e) {
      // Paket hataları uzun ve düzeltilecek yeri söyler: kaybolan bildirim yerine kartta durur.
      if (slot === 'upload') setError((e as Error).message);
      else toast.error((e as Error).message);
    }
    setBusy(null);
  };

  const upload = (file: File | undefined) => {
    if (!file) return;
    void run('upload', async () => {
      setWarned(null);
      const body = new FormData();
      body.append('file', file);
      const json = await api<{ themes: ThemeRow[]; name: string; replaced: boolean; warnings: string[] }>(URL, { method: 'POST', body });
      toast.success(json.replaced ? pt('{name} was updated.', { name: json.name }) : pt('{name} was installed. Preview it, then activate it.', { name: json.name }));
      if (json.warnings.length) setWarned({ name: json.name, list: json.warnings });
      return json;
    });
  };
  const activate = (id: string | null, name: string) =>
    run(id ?? 'default', async () => {
      const json = await api<{ themes: ThemeRow[] }>(URL, { method: 'PATCH', json: { id } });
      toast.success(pt('{name} is now the theme of the site.', { name }));
      return json;
    });
  const remove = (t: ThemeRow) =>
    run(t.id, async () => {
      const json = await api<{ themes: ThemeRow[] }>(`${URL}?id=${encodeURIComponent(t.id)}`, { method: 'DELETE' });
      toast.success(pt('Deleted: {name}', { name: t.name }));
      return json;
    }).then(() => setRemoving(null));

  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    upload(e.dataTransfer.files[0]);
  };

  const builtIn = pt('Built-in look');
  const card = (active: boolean) => cn('grid grid-rows-[auto_1fr_auto] overflow-hidden rounded-xl border', active && 'border-foreground ring-1 ring-foreground');
  const actions = (id: string | null, name: string, active: boolean) =>
    active ? (
      <span className="inline-flex h-8 items-center gap-1.5 text-sm font-medium"><Check className="size-4" />{pt('In use')}</span>
    ) : (
      <Button type="button" size="sm" variant="outline" disabled={busy !== null} onClick={() => activate(id, name)} aria-label={pt('Activate {name}', { name })}>
        {busy === (id ?? 'default') && !removing && <Loader2 className="animate-spin" />}{pt('Activate')}
      </Button>
    );

  return (
    <div className={cn('grid gap-4 rounded-xl', over && 'outline-2 outline-offset-8 outline-dashed outline-ring')} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); }} onDrop={drop}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-prose text-xs text-muted-foreground">{pt('A theme changes only how the site looks: your content and settings stay as they are. Pages kept in a cache can show the old look for a few more minutes.')}</p>
        <Button type="button" variant="outline" disabled={busy !== null} onClick={() => input.current?.click()}>{busy === 'upload' ? <Loader2 className="animate-spin" /> : <Upload />}{pt('Upload theme')}</Button>
        <input ref={input} type="file" accept=".zip,application/zip" className="sr-only" tabIndex={-1} aria-label={pt('Theme file (.zip, up to {max} MB)', { max: maxMb })} onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ''; }} />
      </div>

      {previewing && (
        <p className="notice flex flex-wrap items-center gap-x-3 gap-y-1" role="status">
          {pt('You are previewing {name}. Only you see it, in this browser.', { name: previewing })}
          <a href={PREVIEW} className="font-medium underline underline-offset-2">{pt('End preview')}</a>
        </p>
      )}
      {error && <p className="notice error" role="alert">{error}</p>}
      {warned && (
        <div className="grid gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-sm" role="status">
          <p className="flex items-center gap-2 font-medium"><TriangleAlert className="size-4 shrink-0" />{pt('{name} is installed, but some text may be hard to read', { name: warned.name })}</p>
          <ul className="grid list-disc gap-1 ps-9 text-[0.8125rem]">{warned.list.map((w) => <li key={w}>{w}</li>)}</ul>
        </div>
      )}

      <ul className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
        <li className={card(none)}>
          <span className="block aspect-[16/9] border-b"><Swatch /></span>
          <div className="grid content-start gap-1 p-3.5 pb-0">
            <h3 className="text-sm font-semibold">{builtIn}</h3>
            <p className="text-xs text-muted-foreground">{pt('The look the software comes with')}</p>
          </div>
          <div className="flex items-center gap-2 p-3.5">{actions(null, builtIn, none)}</div>
        </li>
        {themes.map((t) => (
          <li key={t.id} className={card(t.active)}>
            <span className="block aspect-[16/9] overflow-hidden border-b">{t.preview ? <img src={t.preview} alt="" loading="lazy" className="size-full object-cover" /> : <Swatch colors={t.colors} />}</span>
            <div className="grid min-w-0 content-start gap-1 p-3.5 pb-0">
              <h3 className="truncate text-sm font-semibold">{t.name}</h3>
              <p className="truncate text-xs text-muted-foreground">
                {t.url ? <a href={t.url} target="_blank" rel="noopener noreferrer">{t.author}</a> : t.author} · {t.version}{t.license && ` · ${t.license}`}
              </p>
              {t.description && <p className="line-clamp-2 text-[0.8125rem]">{t.description}</p>}
            </div>
            <div className="flex flex-wrap items-center gap-2 p-3.5">
              {actions(t.id, t.name, t.active)}
              {!t.active && (
                <>
                  <Button asChild size="sm" variant="ghost"><a href={`${PREVIEW}?id=${t.id}`} target="_blank" rel="noopener" className="no-underline" aria-label={pt('Preview {name} (opens in a new tab)', { name: t.name })}><ExternalLink />{pt('Preview')}</a></Button>
                  <Button type="button" size="icon-sm" variant="ghost" className="ms-auto" disabled={busy !== null} onClick={() => setRemoving(t)} aria-label={pt('Delete {name}', { name: t.name })}><Trash2 /></Button>
                </>
              )}
            </div>
          </li>
        ))}
      </ul>

      <p className="text-xs text-muted-foreground">
        {pt('Want to make your own theme?')}{' '}
        <a href="/api/admin/theme-starter" download className="underline underline-offset-2">{pt('Download the starter theme')}</a>{' '}
        <a href={GUIDE} target="_blank" rel="noopener noreferrer" className="ms-2 underline underline-offset-2">{pt('Theme guide (in English)')}</a>
      </p>

      <AlertDialog open={removing !== null} onOpenChange={(o) => !o && !busy && setRemoving(null)}>
        {removing && (
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{pt('Delete {name}?', { name: removing.name })}</AlertDialogTitle>
              <AlertDialogDescription>{pt('The theme and its files are removed from the site. To use it again you need to upload it again.')}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={busy !== null}>{pt('Cancel')}</AlertDialogCancel>
              <AlertDialogAction disabled={busy !== null} onClick={(e) => { e.preventDefault(); void remove(removing); }}>{busy === removing.id && <Loader2 className="animate-spin" />}{pt('Delete')}</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        )}
      </AlertDialog>
    </div>
  );
}
