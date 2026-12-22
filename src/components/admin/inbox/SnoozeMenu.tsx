// Erteleme menüsü: hazır zamanlar ya da seçilen bir gün ve saat (sitenin saat diliminde).
import { pt } from '@/lib/pt';
import { useState, type ReactNode } from 'react';
import { CalendarClock, Undo2 } from 'lucide-react';
import { zoned, zonedInput } from '../../../lib/time';
import { Button } from '@/components/admin/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/admin/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/admin/ui/dropdown-menu';
import { snoozeTimes, when } from './shared';

export function SnoozeMenu({ children, open, onOpenChange, snoozed, onSnooze, onWake }: {
  children: ReactNode; open?: boolean; onOpenChange?: (o: boolean) => void; snoozed: boolean; onSnooze: (until: string) => void; onWake: () => void;
}) {
  const [custom, setCustom] = useState<string | null>(null);
  const at = custom ? zoned(custom) : null;
  const valid = Boolean(at && !Number.isNaN(at.getTime()) && at.getTime() > Date.now());
  return (
    <>
      <DropdownMenu open={open} onOpenChange={onOpenChange}>
        <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60">
          {snoozed && <><DropdownMenuItem onSelect={onWake}><Undo2 />{pt('Bring back now')}</DropdownMenuItem><DropdownMenuSeparator /></>}
          {snoozeTimes().map((t) => (
            <DropdownMenuItem key={t.key} onSelect={() => onSnooze(t.at.toISOString())}>
              <span className="flex-1">{t.label}</span><span className="text-xs text-muted-foreground">{when(t.at)}</span>
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setCustom(zonedInput(snoozeTimes().find((t) => t.key === 'tomorrow')!.at))}><CalendarClock />{pt('Choose a date…')}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={custom !== null} onOpenChange={(o) => !o && setCustom(null)}>
        <DialogContent className="sm:max-w-sm" aria-describedby={undefined}>
          <DialogTitle>{pt('Snooze until')}</DialogTitle>
          <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); if (valid) { onSnooze(at!.toISOString()); setCustom(null); } }}>
            <input type="datetime-local" className="input h-10 w-full" aria-label={pt('Date and time')} value={custom ?? ''} min={zonedInput(new Date())} onChange={(e) => setCustom(e.target.value)} />
            <Button type="submit" disabled={!valid}>{pt('Snooze')}</Button>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
