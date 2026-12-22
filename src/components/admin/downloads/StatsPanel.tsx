// Dosyanın indirme istatistiği: dönem seçimi, günlük sütunlar, sürüm ve kaynak kırılımı, CSV.
import { panelTag, pt } from '@/lib/pt';
import { useEffect, useMemo, useState } from 'react';
import { Download, Loader2 } from 'lucide-react';
import type { DownloadStats } from '@/lib/server/download-stats';
import { api } from '@/components/admin/api';
import { Button } from '@/components/admin/ui/button';
import { Segmented } from '@/components/admin/ui/segmented';
import { hint, label } from './shared';

const DAYS = ['30', '90', '365'] as const;
type Days = (typeof DAYS)[number];

const num = (n: number) => new Intl.NumberFormat(panelTag()).format(n);
const dayName = (day: string) => new Intl.DateTimeFormat(panelTag(), { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`));

/** Kaynağın adı: sitenin sayfası ve başka site olduğu gibi yazar. */
function sourceName(s: string) {
  switch (s) {
    case 'direct': return pt('Opened directly');
    case 'list': return pt('Downloads page');
    case 'collection': return pt('Collection page');
    case 'zip': return pt('In a ZIP');
    case 'other': return pt('Elsewhere');
    default: return s;
  }
}

function Breakdown({ title, rows, name = (s) => s }: { title: string; rows: { label: string; n: number }[]; name?: (s: string) => string }) {
  const top = Math.max(1, ...rows.map((r) => r.n));
  return (
    <div className="grid content-start gap-2">
      <span className={label}>{title}</span>
      {rows.length === 0 ? <span className={hint}>{pt('Nothing in this period.')}</span> : (
        <ul className="grid gap-1.5">
          {rows.map((r) => (
            <li key={r.label} className="relative flex items-center justify-between gap-3 overflow-hidden rounded-md px-2.5 py-1.5 text-sm">
              <span className="absolute inset-y-0 start-0 rounded-md bg-signal/12" style={{ width: `${(r.n / top) * 100}%` }} aria-hidden="true" />
              <span className="relative truncate" title={r.label}>{name(r.label)}</span>
              <span className="tnum relative font-medium">{num(r.n)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function StatsPanel({ id }: { id: number }) {
  const [days, setDays] = useState<Days>('30');
  const [data, setData] = useState<DownloadStats | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const ctrl = new AbortController();
    setError('');
    api<DownloadStats>(`/api/admin/download-stats?id=${id}&days=${days}`, { signal: ctrl.signal }, pt('The statistics could not be loaded.'))
      .then(setData)
      .catch((e: Error) => e.name !== 'AbortError' && setError(e.message));
    return () => ctrl.abort();
  }, [id, days]);

  // Bir yıl haftalık, kısa dönemler günlük sütunlarla.
  const bars = useMemo(() => {
    if (!data) return [];
    const step = data.days > 100 ? 7 : 1;
    const out: { from: string; to: string; n: number }[] = [];
    for (let end = data.series.length; end > 0; end -= step) {
      const part = data.series.slice(Math.max(0, end - step), end);
      out.unshift({ from: part[0]!.day, to: part[part.length - 1]!.day, n: part.reduce((a, d) => a + d.n, 0) });
    }
    return out;
  }, [data]);
  const top = Math.max(1, ...bars.map((b) => b.n));

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center gap-2">
        <Segmented label={pt('Period')} value={days} onChange={setDays} options={DAYS.map((d) => ({ value: d, label: pt('{n} days', { n: Number(d) }) }))} />
        <span className="me-auto" />
        <Button size="sm" variant="outline" asChild><a href={`/api/admin/download-stats.csv?id=${id}&days=${days}`}><Download />CSV</a></Button>
      </div>
      {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : !data ? <p className="grid place-items-center py-10 text-muted-foreground"><Loader2 className="size-5 animate-spin" /></p> : (
        <>
          <div className="grid gap-2">
            <p className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
              <span className="tnum text-3xl font-bold tracking-tight">{num(data.total)}</span>
              <span className="text-sm text-muted-foreground">{pt('{previous} in the period before · {all} in total', { previous: num(data.previous), all: num(data.allTime) })}</span>
            </p>
            <div className="flex h-28 items-end gap-px" role="img" aria-label={pt('Downloads over time')}>
              {bars.map((b) => (
                <span key={b.from} className="flex h-full min-w-0 flex-1 items-end" title={`${b.from === b.to ? dayName(b.from) : `${dayName(b.from)} – ${dayName(b.to)}`}: ${num(b.n)}`}>
                  <span className="w-full rounded-sm" style={{ height: b.n ? `${Math.max(4, (b.n / top) * 100)}%` : '2px', background: b.n ? 'var(--signal)' : 'var(--border)' }} />
                </span>
              ))}
            </div>
            {bars.length > 0 && <p className="flex justify-between text-xs text-muted-foreground"><span>{dayName(bars[0]!.from)}</span><span>{dayName(bars[bars.length - 1]!.to)}</span></p>}
          </div>
          <div className="grid gap-5 sm:grid-cols-2">
            <Breakdown title={pt('By version')} rows={data.versions} />
            <Breakdown title={pt('Where visitors came from')} rows={data.sources} name={sourceName} />
          </div>
          <p className={hint}>{pt('A visitor who downloads the same version again on the same day is counted once. Who downloaded it is not stored.')}</p>
        </>
      )}
    </div>
  );
}
