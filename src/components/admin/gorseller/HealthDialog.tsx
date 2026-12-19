import { panelTag, pt } from '@/lib/pt';
import { timeZone } from '../../../lib/time';
import { api } from '@/components/admin/api';
import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Loader2, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/admin/ui/button';
import { Progress } from '@/components/admin/ui/progress';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/admin/ui/dialog';
import type { Health } from './types';

/** Dosya denetimi: her görselin özgün dosyası ve boyutları depoda duruyor mu. Eksik boyutlar özgün dosyadan,
 *  eksik özgün dosya (görsel yedeği açıksa) yedekten geri getirilir. */
export function HealthDialog({ open, backup, onClose, onRepaired }: { open: boolean; /** Görsel yedeğinin durumu; yedek deposu S3 değilse null. */ backup: { done: number; total: number } | null; onClose: () => void; onRepaired: () => void }) {
  const [state, setState] = useState<Health | null>(null);
  const [fixing, setFixing] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // Denetim sürerken ilerleme sorulur; pencere kapanınca sorma durur (denetim sunucuda sürer).
  useEffect(() => {
    if (!open) return;
    let alive = true;
    const ask = async () => {
      try {
        const next = await api<Health>('/api/admin/images?health=1');
        if (!alive) return;
        setState(next);
        if (next.running) timer.current = setTimeout(ask, 1500);
      } catch (e) {
        if (alive) toast.error((e as Error).message);
      }
    };
    void ask();
    return () => {
      alive = false;
      clearTimeout(timer.current);
    };
  }, [open]);

  const start = async () => {
    try {
      const next = await api<Health>('/api/admin/images', { method: 'PATCH', json: { health: true } });
      setState(next);
      const ask = async () => {
        const s = await api<Health>('/api/admin/images?health=1').catch(() => null);
        if (!s) return;
        setState(s);
        if (s.running) timer.current = setTimeout(ask, 1500);
      };
      timer.current = setTimeout(ask, 1000);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  /** Görselin boyutlarını yeniden üretir (özgün dosya eksikse yedekten alınır); `all`: listedekilerin hepsi sırayla. */
  const repair = async (ids: string[]) => {
    let failed = 0;
    for (const id of ids) {
      setFixing(id);
      try {
        await api(`/api/admin/images?id=${id}`, { method: 'PATCH', json: { regenerate: true } }, pt('The image could not be saved.'));
        setState((s) => (s?.last ? { ...s, last: { ...s.last, problems: s.last.problems.filter((p) => p.id !== id) } } : s));
      } catch (e) {
        failed++;
        if (ids.length === 1) toast.error((e as Error).message);
      }
    }
    setFixing(null);
    if (ids.length > 1) (failed ? toast.error : toast.success)(pt('{done} repaired, {failed} could not be repaired', { done: ids.length - failed, failed }));
    onRepaired();
  };

  const running = state?.running;
  const last = state?.last;
  const date = (at: number) => new Intl.DateTimeFormat(panelTag(), { dateStyle: 'medium', timeStyle: 'short', timeZone: timeZone() }).format(new Date(at));
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{pt('File check')}</DialogTitle>
          <DialogDescription>{pt('Looks in storage for the original file and the sizes of every image. Missing sizes are produced again from the original file.')}</DialogDescription>
        </DialogHeader>
        {running ? (
          <div className="grid gap-2">
            <Progress value={running.total ? (running.done / running.total) * 100 : 0} />
            <p className="tnum text-sm text-muted-foreground">{pt('Checking {done}/{total}…', { done: running.done, total: running.total })}</p>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={start}><RefreshCw />{last ? pt('Check again') : pt('Check now')}</Button>
            {last && <span className="text-sm text-muted-foreground">{pt('Last check: {date} · {checked} {checked|file|files}', { date: date(last.at), checked: last.checked })}</span>}
          </div>
        )}
        {last && !running && (
          last.problems.length === 0 ? (
            <p className="flex items-center gap-2 text-sm"><CheckCircle2 className="size-4 text-read" />{pt('Every file is in place.')}</p>
          ) : (
            <div className="grid gap-2">
              <div className="flex items-center gap-2">
                <p className="flex-1 text-sm font-medium">{pt('{n} {n|image has|images have} missing files', { n: last.problems.length })}</p>
                <Button variant="outline" size="sm" disabled={Boolean(fixing)} onClick={() => void repair(last.problems.map((p) => p.id))}>{fixing ? <Loader2 className="animate-spin" /> : <RefreshCw />}{pt('Repair all')}</Button>
              </div>
              <ul className="grid max-h-[40dvh] gap-1 overflow-y-auto">
                {last.problems.map((p) => (
                  <li key={p.id} className="flex items-center gap-2 rounded-md border px-3 py-2 text-sm">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{p.label}</span>
                      <span className="block text-xs text-muted-foreground">{p.original ? pt('The original file is missing') : pt('{n} {n|size is|sizes are} missing', { n: p.variants })}</span>
                    </span>
                    <Button variant="ghost" size="sm" disabled={Boolean(fixing)} onClick={() => void repair([p.id])}>{fixing === p.id && <Loader2 className="animate-spin" />}{pt('Repair')}</Button>
                  </li>
                ))}
              </ul>
            </div>
          )
        )}
        <p className="border-t pt-3 text-xs text-muted-foreground">
          {backup
            ? pt('Image backup: {done} of {total} original files are copied to the backup bucket. A missing original file is restored from there.', { done: backup.done, total: backup.total })
            : pt('Images are not backed up: the database backup does not contain them. Choose an S3 bucket under System → Backup and data and the original files are copied there too.')}
        </p>
      </DialogContent>
    </Dialog>
  );
}
