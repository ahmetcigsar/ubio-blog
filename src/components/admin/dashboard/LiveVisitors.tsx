import { useEffect, useState } from 'react';
import { Monitor, Smartphone } from 'lucide-react';
import { api, ApiError } from '@/components/admin/api';
import { panelTag, pt } from '@/lib/pt';
import { cn } from '@/lib/utils';
import type { LiveVisitors as Live } from '@/lib/server/live';

const EVERY_MS = 5_000;

/** Şu anda sitede olanlar: sayı, cihaz ve hangi sayfalarda oldukları. Sekme öndeyken beş saniyede bir tazelenir. */
export default function LiveVisitors({ initial, className }: { initial: Live; className?: string }) {
  const [live, setLive] = useState(initial);
  const [stale, setStale] = useState<string | null>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    const load = async () => {
      clearTimeout(timer);
      if (stopped || document.hidden) return;
      try {
        const next = await api<Live>('/api/admin/live', {}, pt('Live visitors could not be refreshed.'));
        if (stopped) return;
        setLive(next);
        setStale(null);
      } catch (e) {
        if (stopped) return;
        setStale((e as Error).message);
        // Oturum kapandıysa sormaya devam etmenin anlamı yok.
        if (e instanceof ApiError && e.status === 401) return;
      }
      clearTimeout(timer);
      timer = setTimeout(load, EVERY_MS);
    };
    timer = setTimeout(load, EVERY_MS);
    document.addEventListener('visibilitychange', load);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', load);
    };
  }, []);

  const n = (v: number) => v.toLocaleString(panelTag());
  const desktops = live.total - live.phones;
  const on = live.total > 0 && !stale;
  return (
    <section className={cn('grid min-w-0 gap-5 rounded-2xl border bg-card p-5 shadow-tile sm:grid-cols-[minmax(0,15rem)_minmax(0,1fr)] sm:gap-8', className)} aria-labelledby="h-anlik">
      <div className="flex flex-col">
        <div className="flex items-center gap-2">
          <span className="relative grid size-4 place-items-center" aria-hidden="true">
            {on && <span className="absolute size-2.5 rounded-full bg-read/50 motion-safe:animate-ping" />}
            <span className={cn('size-2 rounded-full', on ? 'bg-read' : 'bg-muted-foreground/40')} />
          </span>
          <h2 id="h-anlik" className="text-sm font-semibold">{pt('On the site right now')}</h2>
        </div>
        <p className="tnum mt-4 text-5xl leading-none font-bold tracking-tight [font-stretch:88%]">
          {n(live.total)}<span className="sr-only"> {pt('{n|visitor|visitors}', { n: live.total })}</span>
        </p>
        {live.total > 0 && (
          <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            {desktops > 0 && <span className="inline-flex items-center gap-1.5"><Monitor className="size-3.5" aria-hidden="true" />{pt('{n} on a computer', { n: n(desktops) })}</span>}
            {live.phones > 0 && <span className="inline-flex items-center gap-1.5"><Smartphone className="size-3.5" aria-hidden="true" />{pt('{n} on a phone', { n: n(live.phones) })}</span>}
          </p>
        )}
      </div>
      <div className="flex min-w-0 flex-col">
        {live.pages.length === 0 ? (
          <p className="text-sm text-muted-foreground">{pt('Nobody is on the site at the moment. When someone arrives, the page they are on appears here.')}</p>
        ) : (
          <ol className="grid gap-1.5">
            {live.pages.map((p) => (
              <li key={p.path} className="relative flex items-center gap-3 overflow-hidden rounded-lg px-2.5 py-1.5 text-sm">
                <span className="absolute inset-y-0 start-0 rounded-lg bg-read/10 transition-[width] duration-500 motion-reduce:transition-none" style={{ width: `${Math.round((p.n / live.total) * 100)}%` }} aria-hidden="true" />
                <a href={p.path} target="_blank" rel="noopener" title={p.path} dir="auto" className="relative min-w-0 flex-1 truncate font-medium text-foreground no-underline hover:underline">{p.name}</a>
                <span className="tnum relative font-semibold">{n(p.n)}</span>
              </li>
            ))}
          </ol>
        )}
        {live.more > 0 && <p className="mt-2 px-2.5 text-xs text-muted-foreground">{pt('and {n} more {n|page|pages}', { n: live.more })}</p>}
        <p className={cn('mt-auto pt-3 text-xs', stale ? 'text-destructive' : 'text-muted-foreground')} role={stale ? 'status' : undefined}>
          {stale ?? pt('Refreshed every few seconds. Your own visits and browsers that ask not to be tracked are not counted.')}
        </p>
      </div>
    </section>
  );
}
