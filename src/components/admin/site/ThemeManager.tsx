import { useRef, useState, type DragEvent } from 'react';
import { Check, ChevronDown, ExternalLink, Loader2, Trash2, TriangleAlert, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { pt } from '@/lib/pt';
import { cn } from '@/lib/utils';
import { THEME_COLORS, type ThemeColor } from '@/lib/theme';
import type { ThemeRow } from '@/lib/server/themes';
import ownPreview from '@/assets/ubio-theme.webp?url';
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
        <span key={i} className="grid content-center gap-1 p-2" style={{ background: of('bg', i) }}>
          <span className="grid gap-1.5 rounded-md p-2" style={{ background: of('tile', i), boxShadow: `inset 0 0 0 1px ${of('line', i)}` }}>
            <span className="h-2 w-3/4 rounded-full" style={{ background: of('ink', i) }} />
            <span className="h-1.5 w-full rounded-full" style={{ background: of('ink-2', i) }} />
          </span>
          <span className="grid grid-cols-4 gap-1">
            {(['write', 'watch', 'read', 'listen'] as const).map((c) => <span key={c} className="h-2.5 rounded-sm" style={{ background: of(c, i) }} />)}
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
  const current = themes.find((t) => t.active) ?? null;
  const others = themes.filter((t) => !t.active);
  // Yazılımla gelen temalar kapalı bir satırın içinde gözden kaçmasın: henüz tema seçilmemişse liste açık gelir.
  const [open, setOpen] = useState(!current);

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
      setOpen(true);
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

  const builtIn = pt('Ubio Theme');
  const meta = (t: ThemeRow) => (
    <p className="truncate text-xs text-muted-foreground">
      {t.url ? <a href={t.url} target="_blank" rel="noopener noreferrer">{t.author}</a> : t.author} · {t.version}{t.license && ` · ${t.license}`}{t.builtIn && ` · ${pt('Code theme')}`}
    </p>
  );
  const picture = (t: ThemeRow | null) => {
    const src = t ? t.preview : ownPreview;
    return src ? <img src={src} alt="" loading="lazy" className="size-full object-cover object-top" /> : <Swatch colors={t?.colors} />;
  };
  const activateButton = (id: string | null, name: string) => (
    <Button type="button" size="sm" variant="outline" disabled={busy !== null} onClick={() => activate(id, name)} aria-label={pt('Activate {name}', { name })}>
      {busy === (id ?? 'default') && !removing && <Loader2 className="animate-spin" />}{pt('Activate')}
    </Button>
  );

  return (
    <div className={cn('grid gap-3 rounded-2xl', over && 'outline-2 outline-offset-4 outline-dashed outline-ring')} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); }} onDrop={drop}>
      {previewing && (
        <p className="notice flex flex-wrap items-center gap-x-3 gap-y-1" role="status">
          {pt('You are previewing {name}. Only you see it, in this browser.', { name: previewing })}
          <a href={PREVIEW} className="font-medium underline underline-offset-2">{pt('End preview')}</a>
        </p>
      )}
      {error && <p className="notice error" role="alert">{error}</p>}
      {warned && (
        <div className="grid gap-1.5 rounded-lg border ton-caution kutu-ton p-3.5 text-sm" role="status">
          <p className="flex items-center gap-2 font-medium"><TriangleAlert className="size-4 shrink-0" />{pt('{name} is installed, but some text may be hard to read', { name: warned.name })}</p>
          <ul className="grid list-disc gap-1 ps-9 text-ui">{warned.list.map((w) => <li key={w}>{w}</li>)}</ul>
        </div>
      )}

      <div className="overflow-hidden rounded-2xl border bg-card shadow-tile">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3 p-4">
          <span className="block aspect-[16/9] w-32 shrink-0 overflow-hidden rounded-lg border sm:w-44">{picture(current)}</span>
          <div className="grid min-w-32 flex-1 gap-0.5">
            <h3 className="truncate text-base font-semibold">{current?.name ?? builtIn}</h3>
            {current ? meta(current) : <p className="text-xs text-muted-foreground">{pt('The look the software comes with')}</p>}
            <p className="mt-1.5 inline-flex items-center gap-1.5 text-xs font-medium"><Check className="size-3.5" />{pt('In use')}</p>
          </div>
          <Button type="button" variant="outline" disabled={busy !== null} onClick={() => input.current?.click()}>{busy === 'upload' ? <Loader2 className="animate-spin" /> : <Upload />}{pt('Upload theme')}</Button>
          <input ref={input} type="file" accept=".zip,application/zip" className="sr-only" tabIndex={-1} aria-label={pt('Theme file (.zip, up to {max} MB)', { max: maxMb })} onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ''; }} />
        </div>

        <details className="group border-t" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
          <summary className="flex min-h-13 cursor-pointer list-none items-center gap-3 px-4 py-2.5 -outline-offset-2 [&::-webkit-details-marker]:hidden">
            <span className="min-w-0 flex-1 text-sm font-medium">{pt('Other themes')}</span>
            <span className="tnum text-xs text-muted-foreground">{others.length + (current ? 1 : 0)}</span>
            <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
          </summary>
          <div className="grid gap-6 px-4 pt-2 pb-4">
            {(current || others.length > 0) && (
              <ul className="grid gap-x-4 gap-y-6 sm:grid-cols-2 2xl:grid-cols-3">
                {current && (
                  <li className="grid grid-rows-[auto_1fr_auto] gap-2.5">
                    <span className="block aspect-[16/9] overflow-hidden rounded-lg border">{picture(null)}</span>
                    <div className="grid content-start gap-0.5">
                      <h3 className="text-sm font-semibold">{builtIn}</h3>
                      <p className="text-xs text-muted-foreground">{pt('The look the software comes with')}</p>
                    </div>
                    <div className="flex items-center gap-2">{activateButton(null, builtIn)}</div>
                  </li>
                )}
                {others.map((t) => (
                  <li key={t.id} className="grid min-w-0 grid-rows-[auto_1fr_auto] gap-2.5">
                    <span className="block aspect-[16/9] overflow-hidden rounded-lg border">{picture(t)}</span>
                    <div className="grid min-w-0 content-start gap-0.5">
                      <h3 className="truncate text-sm font-semibold">{t.name}</h3>
                      {meta(t)}
                      {t.description && <p className="mt-1 line-clamp-2 text-ui">{t.description}</p>}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {activateButton(t.id, t.name)}
                      <Button asChild size="sm" variant="ghost"><a href={`${PREVIEW}?id=${encodeURIComponent(t.id)}`} target="_blank" rel="noopener" className="no-underline" aria-label={pt('Preview {name} (opens in a new tab)', { name: t.name })}><ExternalLink />{pt('Preview')}</a></Button>
                      {!t.builtIn && <Button type="button" size="icon-sm" variant="ghost" className="ms-auto" disabled={busy !== null} onClick={() => setRemoving(t)} aria-label={pt('Delete {name}', { name: t.name })}><Trash2 /></Button>}
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <p className="text-xs text-muted-foreground">
              {pt('Want to make your own theme?')}{' '}
              <a href="/api/admin/theme-starter" download className="underline underline-offset-2">{pt('Download the starter theme')}</a>{' '}
              <a href={GUIDE} target="_blank" rel="noopener noreferrer" className="ms-2 underline underline-offset-2">{pt('Theme guide (in English)')}</a>
            </p>
          </div>
        </details>
      </div>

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
