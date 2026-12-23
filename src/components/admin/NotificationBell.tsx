import { panelTag, pt } from '@/lib/pt';
import { Bell, CheckCircle2 } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/admin/ui/dropdown-menu';
import type { AdminAlert } from '@/lib/server/alerts';
import { cn } from '@/lib/utils';

const DOT: Record<AdminAlert['tone'], string> = { destructive: 'bg-destructive', caution: 'bg-caution', info: 'bg-info' };

/** Bildirimler (telefonda üst çubukta, geniş ekranda yan menünün başında; `side`): bekleyen işler ve sorunlar; her satır ilgili sayfaya gider. Sayı rozeti satır sayısıdır,
 *  hemen bakılması gereken bir sorun varsa kırmızıdır. Bildirimler durumdan hesaplanır: ilgili iş yapılınca kendiliğinden kalkar. */
export default function NotificationBell({ alerts, side = false }: { alerts: AdminAlert[]; side?: boolean }) {
  const urgent = alerts.some((a) => a.tone === 'destructive');
  const label = alerts.length ? pt('Notifications: {alerts}', { alerts: alerts.length }) : pt('Notifications: none');
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" aria-label={label} title={label}
          className="relative grid size-10 place-items-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-foreground/5 hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/60 lg:size-9 data-[state=open]:bg-foreground/5 data-[state=open]:text-foreground">
          <Bell className="size-[1.1rem]" />
          {alerts.length > 0 && (
            <span className={cn('tnum absolute top-0.5 end-0.5 lg:-top-0.5 lg:-end-0.5 grid min-w-[1.1rem] place-items-center rounded-full px-1 text-2xs font-bold leading-[1.1rem] text-white ring-2 ring-background lg:ring-canvas', urgent ? 'bg-destructive' : 'bg-info dark:text-black')} aria-hidden="true">
              {alerts.length}
            </span>
          )}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align={side ? 'start' : 'end'} className="w-[min(92vw,22rem)] p-1">
        <DropdownMenuLabel className="text-sm font-semibold">{pt('Notifications')}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {alerts.length === 0 ? (
          <p className="flex items-center gap-2 px-2 py-3 text-sm text-muted-foreground">
            <CheckCircle2 className="size-4 text-success" aria-hidden="true" />{pt('Nothing needs your attention.')}
          </p>
        ) : (
          alerts.map((a) => (
            <DropdownMenuItem key={a.key} asChild className="cursor-pointer items-start gap-2.5 py-2">
              <a href={a.href} className="no-underline">
                <span className={cn('mt-1.5 size-2 shrink-0 rounded-full', DOT[a.tone])} aria-hidden="true" />
                <span className="min-w-0 flex-1 text-sm leading-snug">{a.label}</span>
                {a.n !== null && <span className="tnum shrink-0 rounded-md bg-muted px-1.5 text-xs font-semibold leading-5">{a.n.toLocaleString(panelTag())}</span>}
              </a>
            </DropdownMenuItem>
          ))
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
