import { pt } from '@/lib/pt';
import { api } from '@/components/admin/api';
import { useEffect, useState } from 'react';
import { ChevronRight, Loader2 } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/admin/ui/dialog';
import { HealthCheck } from './HealthCheck';
import { count, KIND_NAME, size, Thumb } from './shared';
import type { Filter, Stats } from './types';

/** Depolama: yerin neye gittiği, en büyük dosyalar, boşaltılabilecek yer ve dosya denetimi. */
export function StorageDialog({ open, backup, onClose, onRepaired, onView, onOpen }: { open: boolean; backup: { done: number; total: number } | null; onClose: () => void; onRepaired: () => void; /** Kütüphanede ilgili görünüme geçer. */ onView: (view: Filter | 'trash') => void; onOpen: (id: string) => void }) {
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!open) return;
    setError('');
    api<Stats>('/api/admin/images?stats=1').then(setStats, (e: Error) => setError(e.message));
  }, [open]);
  const most = Math.max(1, ...(stats?.kinds.map((k) => k.bytes) ?? []));
  const free = stats
    ? ([
        { view: 'unused', name: pt('Unused files'), ...stats.unused },
        { view: 'dupes', name: pt('Extra copies'), ...stats.copies },
        { view: 'trash', name: pt('In the trash'), ...stats.trash },
      ] as const).filter((f) => f.n > 0)
    : [];
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{pt('Storage')}</DialogTitle>
          <DialogDescription>
            {stats ? `${pt('{size} in storage', { size: size(stats.bytes) })}${stats.pending ? ` ${pt('({n} still being measured)', { n: stats.pending })}` : ''}` : pt('What takes up space in the library')}
          </DialogDescription>
        </DialogHeader>
        {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
        {!stats && !error && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
        {stats && (
          <>
            <ul className="grid gap-2.5">
              {stats.kinds.map((k) => (
                <li key={k.kind} className="grid gap-1 text-sm">
                  <span className="flex items-baseline justify-between gap-3">
                    <span>{KIND_NAME[k.kind]} <span className="tnum text-xs text-muted-foreground">{count(k.n)}</span></span>
                    <span className="tnum text-xs text-muted-foreground">{size(k.bytes)}</span>
                  </span>
                  <span className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true"><span className="block h-full rounded-full bg-primary" style={{ width: `${Math.max(1, (k.bytes / most) * 100)}%` }} /></span>
                </li>
              ))}
            </ul>
            {free.length > 0 && (
              <section className="grid gap-1.5">
                <h3 className="text-sm font-semibold">{pt('Space you can free')}</h3>
                <ul className="overflow-hidden rounded-lg border">
                  {free.map((f) => (
                    <li key={f.view} className="border-b last:border-b-0">
                      <button type="button" onClick={() => onView(f.view)} className="flex w-full items-center gap-3 px-3 py-2 text-start text-sm outline-none hover:bg-accent focus-visible:bg-accent">
                        <span className="flex-1">{f.name}</span>
                        <span className="tnum text-xs text-muted-foreground">{pt('{v1} {v1|file|files}', { v1: count(f.n) })} · {size(f.bytes)}</span>
                        <ChevronRight className="size-4 text-muted-foreground rtl:rotate-180" />
                      </button>
                    </li>
                  ))}
                </ul>
                {stats.versions.n > 0 && <p className="text-xs text-muted-foreground">{pt('{n} earlier {n|version|versions} of replaced files take up {size} more. They are removed on their own after 45 days.', { n: stats.versions.n, size: size(stats.versions.bytes) })}</p>}
              </section>
            )}
            {stats.largest.length > 0 && (
              <section className="grid gap-1.5">
                <h3 className="text-sm font-semibold">{pt('Largest files')}</h3>
                <ul className="grid gap-1">
                  {stats.largest.map((f) => (
                    <li key={f.id}>
                      <button type="button" onClick={() => onOpen(f.id)} className="flex w-full items-center gap-3 rounded-md p-1 text-start text-sm outline-none hover:bg-accent focus-visible:bg-accent">
                        <Thumb asset={f} className="size-9 shrink-0 rounded-md" />
                        <span className="min-w-0 flex-1 truncate">{f.name || f.alt || pt('Untitled')}</span>
                        <span className="tnum text-xs text-muted-foreground">{size(f.bytes)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
        <HealthCheck backup={backup} onRepaired={onRepaired} />
      </DialogContent>
    </Dialog>
  );
}
