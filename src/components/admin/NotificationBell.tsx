import { panelTag, pt } from '@/lib/pt';
import { useRef, useState, type ReactNode } from 'react';
import { Bell, CheckCircle2, Mail } from 'lucide-react';
import { api } from '@/components/admin/api';
import { Button } from '@/components/admin/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/admin/ui/popover';
import type { AdminAlert } from '@/lib/server/alerts';
import { cn } from '@/lib/utils';
import { adm } from '../../lib/admin-path';
import { ago, dotOf, initial, isOpen, tone, type InboxItem } from './inbox/shared';

const DOT: Record<AdminAlert['tone'], string> = { destructive: 'bg-destructive', caution: 'bg-caution', info: 'bg-info' };
const SHOW = 5;
const ROW = 'flex min-h-11 items-start gap-3 rounded-md px-2 py-2 no-underline outline-none transition-colors hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/60';

/** Bildirimler (telefonda üst çubukta, geniş ekranda yan menünün başında; `side`). İki bölümdür: son yorum ve mesajlar, altında
 *  sistem uyarıları. Rozet yalnızca uyarıları sayar, çünkü bekleyen yorum ve mesajların sayısı menüde Gelen kutusu'nun yanındadır;
 *  hemen bakılması gereken bir sorun varsa kırmızıdır. Uyarılar durumdan hesaplanır: ilgili iş yapılınca kendiliğinden kalkar.
 *  Son gelenler kutu her açıldığında sunucudan istenir: açık duran sayfada eskimez, sayfa açılışına da yük olmaz. */
export default function NotificationBell({ alerts, side = false }: { alerts: AdminAlert[]; side?: boolean }) {
  const [latest, setLatest] = useState<InboxItem[] | null>(null);
  const [error, setError] = useState('');
  const request = useRef(0);
  const urgent = alerts.some((a) => a.tone === 'destructive');
  const label = alerts.length ? pt('Notifications: {alerts}', { alerts: alerts.length }) : pt('Notifications: none');

  const load = async () => {
    const mine = ++request.current;
    setError('');
    try {
      const res = await api<{ items: InboxItem[] }>(`/api/admin/inbox?view=all&limit=${SHOW}`);
      if (mine === request.current) setLatest(res.items);
    } catch (e) {
      if (mine === request.current) setError((e as Error).message);
    }
  };

  return (
    <Popover onOpenChange={(open) => { if (open) void load(); }}>
      <PopoverTrigger asChild>
        <button type="button" aria-label={label} title={label}
          className="relative grid size-10 place-items-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-foreground/5 hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/60 lg:size-9 data-[state=open]:bg-foreground/5 data-[state=open]:text-foreground">
          <Bell className="size-[1.1rem]" />
          {alerts.length > 0 && (
            <span className={cn('tnum absolute top-0.5 end-0.5 lg:-top-0.5 lg:-end-0.5 grid min-w-[1.1rem] place-items-center rounded-full px-1 text-2xs font-bold leading-[1.1rem] text-white ring-2 ring-background lg:ring-canvas', urgent ? 'bg-destructive' : 'bg-info dark:text-black')} aria-hidden="true">
              {alerts.length}
            </span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent sheet align={side ? 'start' : 'end'} sideOffset={6} className="w-96 p-2" aria-label={pt('Notifications')} onOpenAutoFocus={(e) => { if (matchMedia('(pointer: coarse)').matches) e.preventDefault(); }}>
        <Section id="zil-gelenler" title={pt('Latest comments and messages')}
          action={<a href={adm('/inbox?view=all')} className="-my-2 inline-flex min-h-10 items-center rounded-md px-2 text-ui text-muted-foreground no-underline outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/60">{pt('Show all')}</a>}>
          {error ? (
            <div className="flex items-center gap-3 px-2 py-2 text-sm" role="alert">
              <p className="min-w-0 flex-1 text-muted-foreground">{error}</p>
              <Button variant="outline" size="sm" onClick={() => void load()}>{pt('Try again')}</Button>
            </div>
          ) : !latest ? (
            <div role="status" aria-busy="true">
              <span className="sr-only">{pt('Loading…')}</span>
              {[0, 1, 2].map((i) => (
                <div key={i} className="flex items-center gap-3 px-2 py-2">
                  <span className="iskelet size-8 shrink-0" />
                  <span className="grid flex-1 gap-2"><span className="iskelet h-3.5 w-1/3" /><span className="iskelet h-3 w-3/4" /></span>
                </div>
              ))}
            </div>
          ) : latest.length === 0 ? (
            <p className="px-2 py-2 text-sm text-muted-foreground">{pt('New comments and messages appear here.')}</p>
          ) : (
            <ul>{latest.map((i) => <li key={i.key}><Latest item={i} /></li>)}</ul>
          )}
        </Section>
        <Section id="zil-sistem" title={pt('System')} className="mt-2 border-t pt-2">
          {alerts.length === 0 ? (
            <p className="flex items-center gap-2 px-2 py-2 text-sm text-muted-foreground">
              <CheckCircle2 className="size-4 shrink-0 text-success" aria-hidden="true" />{pt('Nothing needs your attention.')}
            </p>
          ) : (
            <ul>
              {alerts.map((a) => (
                <li key={a.key}>
                  <a href={a.href} className={cn(ROW, 'items-center')}>
                    <span className={cn('size-2 shrink-0 rounded-full', DOT[a.tone])} aria-hidden="true" />
                    <span className="min-w-0 flex-1 text-sm leading-snug">{a.label}</span>
                    {a.n !== null && <span className="tnum shrink-0 rounded-md bg-muted px-1.5 text-xs font-semibold leading-5">{a.n.toLocaleString(panelTag())}</span>}
                  </a>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </PopoverContent>
    </Popover>
  );
}

function Section({ id, title, action, className, children }: { id: string; title: string; action?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className={className}>
      <div className="flex min-h-9 items-center justify-between gap-2 ps-2">
        <h2 id={id} className="text-sm font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

/** Son gelen yorum ya da mesaj: Gelen kutusu'nda kendisi açılır. İşi bitmemiş olan kalın yazılır ve noktalıdır. */
function Latest({ item }: { item: InboxItem }) {
  const dot = dotOf(item);
  return (
    <a href={adm(`/inbox?selected=${item.key}`)} className={ROW}>
      <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-full text-xs font-semibold" style={{ background: `color-mix(in srgb, ${tone(item)} 14%, transparent)`, color: tone(item) }} aria-hidden="true">
        {item.type === 'message' ? <Mail className="size-3.5" /> : initial(item.name)}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className={cn('min-w-0 truncate text-sm', isOpen(item) ? 'font-semibold' : 'font-medium')}>{item.name}</span>
          <span className="ms-auto shrink-0 text-xs text-muted-foreground">{ago(item.createdAt)}</span>
          {dot && <span className="size-2 shrink-0 rounded-full" style={{ background: dot.tone }} role="img" aria-label={dot.label} title={dot.label} />}
        </span>
        <span className="block truncate text-ui text-muted-foreground">{item.body}</span>
      </span>
    </a>
  );
}
