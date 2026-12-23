// Yazılar → Takvim: yayın tarihi olan yazılar aylık ızgarada. Zamanlanmış yazılar ve taslaklar sürüklenerek ya da
// (dokunmatik ekranda, klavyede) takvim simgesinden gün seçilerek başka güne taşınır.
import { panelTag, pt } from '@/lib/pt';
import { adm } from '../../../lib/admin-path';
import { useRef, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/admin/ui/button';
import { cn } from '@/lib/utils';
import type { PostListRow } from '@/lib/server/post-list';
import { isoDay, LABEL, onDay, TONE } from './dates';

const weekdays = () => [pt('Mon'), pt('Tue'), pt('Wed'), pt('Thu'), pt('Fri'), pt('Sat'), pt('Sun')];

/** Ay takvimi: yayımlanmış ve zamanlanmış yazılar yayın gününde, tarihli taslaklar planlanan gününde.
 *  Zamanlanmış ve taslak yazılar sürüklenip başka bir güne bırakılabilir (saat korunur); tarihsiz taslak
 *  bir güne bırakılınca o güne 09.00 olarak yerleşir. Boş bir günün "+" düğmesi o tarihle yeni yazı açar. */
/** Sürükle-bırakın çalışmadığı dokunmatik ekranda (ve klavyede) yazının tarihini değiştirmek: telefonun tarih
 *  seçicisi açılır, seçilen güne taşınır (saat korunur). */
function MoveDate({ r, min, onPick }: { r: PostListRow; min?: string; onPick: (day: string) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <span className="relative shrink-0">
      <button
        type="button"
        aria-label={pt('Change the date of “{title}”', { title: r.title })}
        title={pt('Change date')}
        className="grid size-5 place-items-center rounded-sm text-muted-foreground hover:bg-background hover:text-foreground"
        onClick={() => {
          const el = ref.current;
          if (!el) return;
          try {
            el.showPicker();
          } catch {
            el.focus();
          }
        }}
      >
        <CalendarDays className="size-3.5" />
      </button>
      <input
        ref={ref}
        type="date"
        tabIndex={-1}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 size-5 opacity-0"
        min={min}
        defaultValue={r.publishedAt ? isoDay(new Date(r.publishedAt)) : undefined}
        onChange={(e) => e.target.value && onPick(e.target.value)}
      />
    </span>
  );
}

export function Calendar({ rows, month, onMonth, onMove }: { rows: PostListRow[]; month: string; onMonth: (m: string) => void; onMove: (id: number, iso: string) => Promise<boolean> }) {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const [drag, setDrag] = useState<PostListRow | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lead = (first.getUTCDay() + 6) % 7;
  const byDay = new Map<string, PostListRow[]>();
  for (const r of rows) {
    if (!r.publishedAt) continue;
    const k = isoDay(new Date(r.publishedAt));
    byDay.set(k, [...(byDay.get(k) ?? []), r]);
  }
  const undated = rows.filter((r) => r.state === 'draft' && !r.publishedAt);
  const shift = (n: number) => {
    const d = new Date(Date.UTC(y, m - 1 + n, 1));
    onMonth(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
  };
  const today = isoDay(new Date());
  const title = new Intl.DateTimeFormat(panelTag(), { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(first);
  // Yayındaki yazının tarihi takvimden değişmez; zamanlanmış yazı yalnızca bugüne ve sonrasına taşınır.
  const movable = (r: PostListRow) => r.state === 'draft' || r.state === 'scheduled';
  /** Tarih seçiciden gelen gün: zamanlanmış yazı geçmişe taşınamaz (yayımlanırdı). */
  const pick = (r: PostListRow, day: string) => {
    if (r.state === 'scheduled' && day < today) return void toast.error(pt('A scheduled post cannot be moved to a past day.'));
    if (r.publishedAt && isoDay(new Date(r.publishedAt)) === day) return;
    void onMove(r.id, onDay(day, r.publishedAt));
  };
  const accepts = (day: string) => Boolean(drag) && (drag!.state === 'draft' || day >= today) && (!drag!.publishedAt || isoDay(new Date(drag!.publishedAt)) !== day);
  const dragProps = (r: PostListRow) =>
    movable(r)
      ? {
          draggable: true,
          onDragStart: (e: React.DragEvent) => {
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', String(r.id));
            setDrag(r);
          },
          onDragEnd: () => (setDrag(null), setOver(null)),
        }
      : {};
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_16rem]">
      <section className="rounded-2xl border bg-card p-3 shadow-tile sm:p-4" aria-label={`${title} takvimi`}>
        <div className="mb-3 flex items-center gap-2">
          <h2 className="flex-1 text-base font-semibold capitalize">{title}</h2>
          <Button variant="ghost" size="sm" onClick={() => onMonth(today.slice(0, 7))}>{pt('Today')}</Button>
          <Button variant="ghost" size="icon-sm" onClick={() => shift(-1)} aria-label={pt('Previous month')}><ChevronLeft /></Button>
          <Button variant="ghost" size="icon-sm" onClick={() => shift(1)} aria-label={pt('Next month')}><ChevronRight /></Button>
        </div>
        <div className="grid grid-cols-7 gap-1 text-center text-xs text-muted-foreground">{weekdays().map((d) => <div key={d} className="py-1">{d}</div>)}</div>
        <div className="grid grid-cols-7 gap-1">
          {Array.from({ length: lead }, (_, i) => <div key={`b${i}`} />)}
          {Array.from({ length: days }, (_, i) => {
            const k = `${month}-${String(i + 1).padStart(2, '0')}`;
            const items = byDay.get(k) ?? [];
            const ok = accepts(k);
            return (
              <div
                key={k}
                onDragOver={(e) => {
                  if (!ok) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  if (over !== k) setOver(k);
                }}
                onDragLeave={() => over === k && setOver(null)}
                onDrop={(e) => {
                  e.preventDefault();
                  const r = drag;
                  setDrag(null);
                  setOver(null);
                  if (r && ok) void onMove(r.id, onDay(k, r.publishedAt));
                }}
                className={cn(
                  'group/day min-h-24 min-w-0 overflow-hidden rounded-lg border p-1.5 text-start transition-colors',
                  k === today && 'border-ring',
                  !items.length && 'bg-muted/50',
                  drag && !ok && 'opacity-50',
                  over === k && 'border-ring bg-accent',
                )}
              >
                <div className="mb-1 flex items-center justify-between">
                  <span className={cn('tnum text-xs', k === today ? 'font-bold text-foreground' : 'text-muted-foreground')}>{i + 1}</span>
                  {k >= today && (
                    <a
                      href={adm(`/posts/new?date=${k}`)}
                      className="grid size-5 place-items-center rounded-sm text-muted-foreground no-underline opacity-0 group-hover/day:opacity-100 hover:bg-background hover:text-foreground focus-visible:opacity-100"
                      aria-label={pt('New post for {v1} {title}', { v1: i + 1, title })}
                      title={pt('New post on this day')}
                    >
                      <Plus className="size-3.5" />
                    </a>
                  )}
                </div>
                <ul className="grid gap-1">
                  {items.map((r) => (
                    <li key={r.id} {...dragProps(r)} className={cn('flex min-w-0 items-center gap-0.5', movable(r) && 'cursor-grab active:cursor-grabbing', drag?.id === r.id && 'opacity-40')}>
                      <a href={adm(`/posts/${r.id}`)} draggable={false} className="block min-w-0 flex-1 truncate rounded-sm px-1.5 py-0.5 text-xs font-medium no-underline hover:underline" style={{ background: `color-mix(in srgb, ${TONE[r.state]} 14%, transparent)`, color: 'var(--foreground)' }} title={`${r.title} · ${LABEL[r.state]}${movable(r) ? pt(' · you can drag it to another day') : ''}`}>
                        <span className="me-1 inline-block size-1.5 rounded-full align-middle" style={{ background: TONE[r.state] }} />{r.title}
                      </a>
                      {movable(r) && <MoveDate r={r} min={r.state === 'scheduled' ? today : undefined} onPick={(day) => pick(r, day)} />}
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
        <p className="mt-3 flex flex-wrap gap-4 text-xs text-muted-foreground">
          {(['published', 'scheduled', 'draft'] as const).map((s) => <span key={s} className="flex items-center gap-1.5"><span className="size-2 rounded-full" style={{ background: TONE[s] }} />{s === 'draft' ? pt('Draft with a date') : LABEL[s]}</span>)}
          <span className="hidden md:inline">{pt('You can drag scheduled posts and drafts to another day.')}</span>
        </p>
      </section>
      <aside className="rounded-2xl border bg-card p-4 shadow-tile" aria-label={pt('Drafts without a date')}>
        <h2 className="mb-2 text-sm font-semibold">{pt('Drafts without a date')}</h2>
        {undated.length === 0 ? (
          <p className="text-sm text-muted-foreground">{pt('None. Give a draft a publish date and it appears on the calendar.')}</p>
        ) : (
          <>
            <ul className="grid gap-1">
              {undated.map((r) => (
                <li key={r.id} {...dragProps(r)} className={cn('flex min-w-0 items-center gap-1 cursor-grab active:cursor-grabbing', drag?.id === r.id && 'opacity-40')}>
                  <a href={adm(`/posts/${r.id}`)} draggable={false} className="block min-w-0 flex-1 truncate rounded-md px-2 py-1 text-sm no-underline hover:bg-accent">{r.title}</a>
                  <MoveDate r={r} onPick={(day) => pick(r, day)} />
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-muted-foreground">{pt('Drag to a day in the calendar, or pick a day from the calendar icon, to plan it for that day (it is not published).')}</p>
          </>
        )}
        <a href={adm('/posts/new')} className="mt-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground no-underline hover:text-foreground"><Plus className="size-4" />{pt('New post')}</a>
      </aside>
    </div>
  );
}
