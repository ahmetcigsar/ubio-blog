import { useEffect, useState } from 'react';
import { ArrowUpRight, Monitor, Smartphone } from 'lucide-react';
import { api, ApiError } from '@/components/admin/api';
import { adm } from '@/lib/admin-path';
import { panelTag, pt } from '@/lib/pt';
import { cn } from '@/lib/utils';
import type { LiveVisitors as Live } from '@/lib/server/live';

const EVERY_MS = 5_000;

/**
 * Şu anda sitede olanlar, Google Analytics'in anlık görünümü gibi: sayı, cihaz, son 30 dakikanın dakika dakika
 * çizelgesi, hangi sayfalarda oldukları, nereden ve hangi ülkeden geldikleri. Sekme öndeyken beş saniyede bir tazelenir.
 * `compact`: Özet sayfasındaki kısa hâli (sayı, çizelge ve en kalabalık üç sayfa; ayrıntısı İstatistikler'de); kimse yokken tek satır.
 */
export default function LiveVisitors({ initial, className, compact = false }: { initial: Live; className?: string; compact?: boolean }) {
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

  const title = (
    <div className="flex items-center gap-2">
      <span className="relative grid size-4 place-items-center" aria-hidden="true">
        {on && <span className="absolute size-2.5 rounded-full bg-read/40 motion-safe:animate-ping" />}
        <span className={cn('size-2 rounded-full', on ? 'bg-read' : 'bg-muted-foreground/40')} />
      </span>
      <h2 id={compact ? 'h-anlik-ozet' : 'h-anlik'} className={cn('text-sm', compact ? 'font-medium text-muted-foreground' : 'font-semibold')}>{pt('On the site right now')}</h2>
    </div>
  );
  const count = (
    <p className={cn('tnum leading-none font-bold tracking-tight [font-stretch:88%]', compact ? 'mt-3 text-4xl' : 'mt-4 text-5xl')}>
      {n(live.total)}<span className="sr-only"> {pt('{n|visitor|visitors}', { n: live.total })}</span>
    </p>
  );
  const devices = live.total > 0 && (
    <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {desktops > 0 && <span className="inline-flex items-center gap-1.5"><Monitor className="size-3.5" aria-hidden="true" />{pt('{n} on a computer', { n: n(desktops) })}</span>}
      {live.phones > 0 && <span className="inline-flex items-center gap-1.5"><Smartphone className="size-3.5" aria-hidden="true" />{pt('{n} on a phone', { n: n(live.phones) })}</span>}
    </p>
  );
  const pages = (limit: number) =>
    live.pages.length === 0 ? (
      <p className="text-sm text-muted-foreground">{pt('Nobody is on the site at the moment. When someone arrives, the page they are on appears here.')}</p>
    ) : (
      <ol className="grid gap-1.5">
        {live.pages.slice(0, limit).map((p) => (
          <li key={p.path} className="relative flex items-center gap-3 overflow-hidden rounded-lg px-2.5 py-1.5 text-sm">
            <span className="absolute inset-y-0 start-0 rounded-lg bg-read/10 transition-[width] duration-500 motion-reduce:transition-none" style={{ width: `${Math.round((p.n / live.total) * 100)}%` }} aria-hidden="true" />
            <a href={p.path} target="_blank" rel="noopener" title={p.path} dir="auto" className="relative min-w-0 flex-1 truncate font-medium text-foreground no-underline hover:underline">{p.name}</a>
            <span className="tnum relative font-semibold">{n(p.n)}</span>
          </li>
        ))}
      </ol>
    );

  // Özet'te kimse yokken kart tek satırdır: boş bir çizelge yer kaplamaz.
  if (compact && live.total === 0)
    return (
      <section className={cn('flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl border bg-card px-4 py-1 shadow-tile sm:px-5', className)} aria-labelledby="h-anlik-ozet">
        {title}
        <span className="tnum text-sm font-semibold">0<span className="sr-only"> {pt('{n|visitor|visitors}', { n: 0 })}</span></span>
        {live.recent > 0 && <span className="text-ui text-muted-foreground max-sm:hidden">{pt('Last 30 minutes')} <b className="tnum font-semibold text-foreground">{n(live.recent)}</b></span>}
        {stale && <span className="text-xs text-destructive" role="status">{stale}</span>}
        <a href={adm('/stats#h-anlik')} className="ms-auto inline-flex min-h-11 items-center gap-1 text-ui text-muted-foreground no-underline hover:text-foreground">{pt('Statistics')} <ArrowUpRight className="size-3.5" aria-hidden="true" /></a>
      </section>
    );

  if (compact)
    return (
      <section className={cn('grid min-w-0 gap-4 rounded-2xl border bg-card p-4 shadow-tile sm:p-5 lg:grid-cols-[minmax(0,11rem)_minmax(0,1fr)_minmax(0,18rem)] lg:gap-6', className)} aria-labelledby="h-anlik-ozet">
        <div className="flex flex-col">
          {title}
          {count}
          {devices}
        </div>
        <Minutes live={live} n={n} />
        <div className="flex min-w-0 flex-col">
          <div className="-mt-1 mb-1 flex items-center">
            <a href={adm('/stats#h-anlik')} className="-my-2 ms-auto inline-flex min-h-11 items-center gap-1 text-ui text-muted-foreground no-underline hover:text-foreground">{pt('Statistics')} <ArrowUpRight className="size-3.5" aria-hidden="true" /></a>
          </div>
          {pages(3)}
          {stale && <p className="mt-2 text-xs text-destructive" role="status">{stale}</p>}
        </div>
      </section>
    );

  return (
    <section className={cn('grid min-w-0 gap-5 rounded-2xl border bg-card p-5 shadow-tile sm:grid-cols-[minmax(0,17rem)_minmax(0,1fr)] sm:gap-8', className)} aria-labelledby="h-anlik">
      <div className="flex min-w-0 flex-col">
        {title}
        {count}
        {devices}
        <Minutes live={live} n={n} className="mt-6" />
      </div>
      <div className="flex min-w-0 flex-col">
        {pages(live.pages.length)}
        {live.more > 0 && <p className="mt-2 px-2.5 text-xs text-muted-foreground">{pt('and {n} more {n|page|pages}', { n: live.more })}</p>}
        {live.total > 0 && (
          <div className="mt-5 grid gap-5 border-t pt-4 sm:grid-cols-2">
            <Groups title={pt('Where they came from')} rows={live.sources.map((s) => ({ label: s.label ?? pt('Direct'), n: s.n, muted: !s.label }))} total={live.total} n={n} />
            {live.countries.length > 0 && <Groups title={pt('Countries')} rows={live.countries} total={live.total} n={n} />}
          </div>
        )}
        <p className={cn('mt-auto pt-3 text-xs', stale ? 'text-destructive' : 'text-muted-foreground')} role={stale ? 'status' : undefined}>
          {stale ?? pt('Refreshed every few seconds. Your own visits and browsers that ask not to be tracked are not counted.')}
        </p>
      </div>
    </section>
  );
}

/** Son 30 dakika: dakika başına sitede olanlar, en sağda bu dakika. */
function Minutes({ live, n, className }: { live: Live; n: (v: number) => string; className?: string }) {
  const max = Math.max(1, ...live.perMinute);
  const last = live.perMinute.length - 1;
  return (
    <div className={cn('flex min-w-0 flex-col', className)}>
      <p className="flex items-baseline gap-2 text-xs text-muted-foreground">
        <span>{pt('Last 30 minutes')}</span>
        <b className="tnum text-sm font-semibold text-foreground">{n(live.recent)}</b>
        <span className="sr-only">{pt('{n|visitor|visitors}', { n: live.recent })}</span>
      </p>
      <div className="mt-2 flex h-16 min-h-12 flex-1 items-end gap-[2px]" role="img" aria-label={pt('Visitors per minute')}>
        {live.perMinute.map((v, i) => {
          const ago = last - i;
          return (
            <span key={i} className="flex h-full min-w-0 flex-1 items-end" title={`${n(v)} · ${ago === 0 ? pt('just now') : pt('{mins} min ago', { mins: ago })}`}>
              <span
                className={cn('w-full rounded-t-[2px] transition-[height] duration-500 motion-reduce:transition-none', v ? 'bg-read' : 'bg-muted-foreground/15')}
                style={{ height: v ? `${Math.max(8, (v / max) * 100)}%` : '2px', opacity: v ? (ago === 0 ? 1 : 0.55) : 1 }}
              />
            </span>
          );
        })}
      </div>
    </div>
  );
}

/** Gelinen siteler ya da ülkeler: ad ve sayı, çubuk şu anda sitede olanlara göre. */
function Groups({ title, rows, total, n }: { title: string; rows: { label: string; n: number; muted?: boolean }[]; total: number; n: (v: number) => string }) {
  return (
    <div className="min-w-0">
      <h3 className="px-2.5 text-xs font-medium text-muted-foreground">{title}</h3>
      <ol className="mt-1.5 grid gap-1">
        {rows.map((r) => (
          <li key={r.label} className="relative flex items-center gap-3 overflow-hidden rounded-lg px-2.5 py-1 text-sm">
            <span className="absolute inset-y-0 start-0 rounded-lg bg-muted-foreground/10 transition-[width] duration-500 motion-reduce:transition-none" style={{ width: `${Math.round((r.n / total) * 100)}%` }} aria-hidden="true" />
            <span dir="auto" className={cn('relative min-w-0 flex-1 truncate', r.muted && 'text-muted-foreground')}>{r.label}</span>
            <span className="tnum relative font-semibold">{n(r.n)}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
