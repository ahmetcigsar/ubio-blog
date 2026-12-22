import { panelPercent, pt } from '@/lib/pt';
import { api } from '@/components/admin/api';
import { useEffect, useRef, useState } from 'react';
import { Check, Loader2, RefreshCw, Tag, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/admin/ui/button';
import { Progress } from '@/components/admin/ui/progress';
import { cn } from '@/lib/utils';
import { control, size, Thumb } from './shared';
import { isPicture, type Asset } from './types';
import { uploadFile } from './upload';

export interface Job { key: number; file: File; /** Dosyanın küçük resmi (yalnızca görselde). */ preview: string; state: 'wait' | 'run' | 'done' | 'same' | 'fail'; part: number; error?: string; asset?: Asset }
/** Aynı anda yüklenen dosya sayısı. */
const PARALLEL = 3;

/** Yükleme kuyruğu: dosyalar üçer üçer gider; her birinin ilerlemesi görünür, başarısız olan yeniden denenir.
 *  `onSettled` kuyruk boşalınca bir kez çağrılır. */
export function useUploads(onSettled: (jobs: Job[]) => void) {
  const [jobs, setJobs] = useState<Job[]>([]);
  const all = useRef<Job[]>([]);
  const active = useRef(0);
  const nextKey = useRef(1);
  const settled = useRef(onSettled);
  settled.current = onSettled;
  const commit = (list: Job[]) => {
    for (const j of all.current) if (j.preview && !list.some((x) => x.key === j.key)) URL.revokeObjectURL(j.preview);
    all.current = list;
    setJobs(list);
  };
  const patch = (key: number, change: Partial<Job>) => commit(all.current.map((j) => (j.key === key ? { ...j, ...change } : j)));
  const pump = () => {
    while (active.current < PARALLEL) {
      const job = all.current.find((j) => j.state === 'wait');
      if (!job) break;
      active.current++;
      patch(job.key, { state: 'run', part: 0, error: undefined });
      uploadFile(job.file, '', (part) => patch(job.key, { part }))
        .then((res) => patch(job.key, { state: res.duplicate ? 'same' : 'done', part: 1, asset: res.asset }))
        .catch((e: Error) => patch(job.key, { state: 'fail', error: e.message || pt('could not be uploaded') }))
        .finally(() => {
          active.current--;
          pump();
          if (!active.current) settled.current(all.current);
        });
    }
  };
  const add = (files: File[]) => {
    if (!files.length) return;
    // Bitmiş tur listeden düşer; süren ve başarısız olanlar kalır.
    const busy = all.current.some((j) => j.state === 'wait' || j.state === 'run');
    commit([
      ...all.current.filter((j) => busy || j.state === 'fail'),
      ...files.map((file): Job => ({ key: nextKey.current++, file, preview: file.type.startsWith('image/') ? URL.createObjectURL(file) : '', state: 'wait', part: 0 })),
    ]);
    pump();
  };
  const retry = (key: number) => {
    patch(key, { state: 'wait', error: undefined });
    pump();
  };
  useEffect(() => () => all.current.forEach((j) => j.preview && URL.revokeObjectURL(j.preview)), []);
  // Yükleme sürerken sayfadan çıkılırsa tarayıcı sorar.
  const left = jobs.filter((j) => j.state === 'wait' || j.state === 'run').length;
  useEffect(() => {
    if (!left) return;
    const stop = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', stop);
    return () => window.removeEventListener('beforeunload', stop);
  }, [Boolean(left)]);
  return { jobs, left, add, retry, clear: () => commit([]), patchAsset: (a: Asset) => commit(all.current.map((j) => (j.asset?.id === a.id ? { ...j, asset: a } : j))) };
}

/** Yükleme tepsisi: ilerleme, sonra her görselin alt metni ve hepsine birden etiket. */
export function UploadTray({ jobs, left, knownTags, onRetry, onClose, onUpdated, onOpen }: { jobs: Job[]; left: number; knownTags: string[]; onRetry: (key: number) => void; onClose: () => void; onUpdated: (a: Asset) => void; onOpen: (a: Asset) => void }) {
  const [tag, setTag] = useState('');
  const [tagging, setTagging] = useState(false);
  const total = jobs.reduce((a, j) => a + j.file.size, 0) || 1;
  const sent = jobs.reduce((a, j) => a + j.file.size * (j.state === 'fail' ? 1 : j.part), 0);
  const failed = jobs.filter((j) => j.state === 'fail').length;
  const ready = jobs.flatMap((j) => (j.asset ? [j.asset] : []));
  const addTag = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    const t = tag.trim();
    if (!t || !ready.length) return;
    setTagging(true);
    try {
      await api('/api/admin/images', { method: 'PATCH', json: { ids: ready.map((a) => a.id), addTag: t } }, pt('The image could not be saved.'));
      for (const a of ready) onUpdated({ ...a, tags: [...new Set([...a.tags, t])].sort() });
      toast.success(pt('Tag added to {n} {n|image|images}', { n: ready.length }));
      setTag('');
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setTagging(false);
    }
  };
  return (
    <div className="mb-4 rounded-xl border bg-card p-3 shadow-tile" role="region" aria-label={pt('Uploads')}>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="min-w-40 flex-1 font-medium" aria-live="polite">
          {left ? pt('Uploading {done}/{total}', { done: jobs.length - left, total: jobs.length }) : failed ? pt('{failed} {failed|upload|uploads} failed', { failed }) : pt('{n} {n|file|files} uploaded. Write alt text for them here.', { n: ready.length })}
        </span>
        {!left && ready.length > 1 && (
          <form onSubmit={addTag} className="flex items-center gap-1">
            <input value={tag} onChange={(e) => setTag(e.target.value)} maxLength={40} list="yukleme-etiketleri" placeholder={pt('Tag all of them')} aria-label={pt('Tag all of them')} className={cn(control, 'h-8 w-40')} />
            <datalist id="yukleme-etiketleri">{knownTags.map((t) => <option key={t} value={t} />)}</datalist>
            <Button type="submit" variant="outline" size="icon-sm" disabled={!tag.trim() || tagging} aria-label={pt('Add a tag')}>{tagging ? <Loader2 className="animate-spin" /> : <Tag />}</Button>
          </form>
        )}
        {!left && <Button variant="ghost" size="sm" onClick={onClose}>{pt('Done')}</Button>}
      </div>
      {left > 0 && <Progress value={(sent / total) * 100} className="mt-2" />}
      <ul className="mt-3 grid max-h-80 gap-2 overflow-y-auto">
        {jobs.map((j) => (
          <li key={j.key} className="flex items-center gap-3 text-sm">
            <span className="relative size-11 shrink-0 overflow-hidden rounded-md bg-muted">
              {j.asset ? <Thumb asset={j.asset} className="size-full" /> : j.preview ? <img src={j.preview} alt="" className="size-full object-cover" /> : null}
              {j.state === 'run' && <span className="tnum absolute inset-0 grid place-items-center bg-black/55 text-[0.7rem] font-medium text-white">{j.part < 1 ? panelPercent(Math.round(j.part * 100)) : <Loader2 className="size-4 animate-spin" />}</span>}
            </span>
            <span className="min-w-0 flex-1">
              {j.asset && isPicture(j.asset) ? (
                <AltField key={j.asset.id} asset={j.asset} onSaved={onUpdated} />
              ) : (
                <span className="block truncate">{j.file.name}</span>
              )}
              <span className={cn('block truncate text-xs', j.state === 'fail' ? 'text-destructive' : 'text-muted-foreground')}>
                {j.state === 'fail' ? j.error : j.state === 'same' ? pt('Already in the library') : j.state === 'wait' ? pt('Waiting') : j.state === 'run' ? (j.part < 1 ? size(j.file.size) : pt('Preparing the sizes…')) : j.file.name}
              </span>
            </span>
            {j.state === 'fail' && <Button variant="ghost" size="sm" className="shrink-0" onClick={() => onRetry(j.key)}><RefreshCw />{pt('Try again')}</Button>}
            {j.asset && <Button variant="ghost" size="sm" className="shrink-0" onClick={() => onOpen(j.asset!)}>{pt('Details')}</Button>}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Alt metin satırda yazılır; alandan çıkınca ya da ↵ ile kaydedilir. */
function AltField({ asset, onSaved }: { asset: Asset; onSaved: (a: Asset) => void }) {
  const [alt, setAlt] = useState(asset.alt);
  const [state, setState] = useState<'' | 'busy' | 'ok'>('');
  const save = async () => {
    if (alt.trim() === asset.alt || state === 'busy') return;
    setState('busy');
    try {
      const res = await api<{ asset: Asset }>(`/api/admin/images?id=${asset.id}`, { method: 'PATCH', json: { alt } }, pt('The alt text could not be saved.'));
      onSaved(res.asset);
      setState('ok');
    } catch (err) {
      setState('');
      toast.error((err as Error).message);
    }
  };
  return (
    <span className="relative mb-1 block">
      <input value={alt} onChange={(e) => (setAlt(e.target.value), setState(''))} onBlur={() => void save()} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} maxLength={200} placeholder={pt('Describe the image in one sentence')} aria-label={pt('Alt text: {name}', { name: asset.name ?? '' })} className={cn(control, 'h-8 w-full pe-8')} />
      {state && <span className="absolute end-2 top-2">{state === 'busy' ? <Loader2 className="size-4 animate-spin text-muted-foreground" /> : <Check className="size-4 text-read" />}</span>}
    </span>
  );
}
