// Gelen kutusunun bildirimleri: bu cihazda anlık bildirim ve yöneticiye giden e-posta (her öğe için ayrı ya da günde bir özet).
import { panelTag, pt } from '@/lib/pt';
import { useState } from 'react';
import { Bell } from 'lucide-react';
import { toast } from 'sonner';
import type { InboxNotices } from '@/lib/server/inbox-digest';
import { adm } from '../../../lib/admin-path';
import { Rich } from '@/components/admin/Rich';
import { api } from '@/components/admin/api';
import { Button } from '@/components/admin/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/admin/ui/dialog';
import { PushToggle } from './PushToggle';

const hourLabel = (h: number) => new Intl.DateTimeFormat(panelTag(), { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, 0, 1, h)));

export function Notices({ initial }: { initial: InboxNotices }) {
  const [n, setN] = useState(initial);
  const save = async (next: { digest: boolean; hour: number }) => {
    const before = n;
    setN({ ...n, ...next });
    try {
      setN(await api<InboxNotices>('/api/admin/inbox-notices', { method: 'POST', json: next }));
      toast(pt('Saved.'));
    } catch (e) {
      setN(before);
      toast.error((e as Error).message);
    }
  };
  const row = 'flex items-start gap-3 rounded-lg border px-3 py-2.5 has-checked:border-ring has-checked:bg-accent cursor-pointer';
  return (
    <Dialog>
      <DialogTrigger asChild><Button variant="outline" className="max-sm:px-3" title={pt('Notification settings')}><Bell /><span className="max-sm:sr-only">{pt('Notification settings')}</span></Button></DialogTrigger>
      <DialogContent>
        <DialogTitle>{pt('Inbox notifications')}</DialogTitle>
        <DialogDescription>{pt('How you hear about new comments and messages.')}</DialogDescription>
        <section className="grid gap-2">
          <h3 className="text-sm font-semibold">{pt('On this device')}</h3>
          <div><PushToggle /></div>
        </section>
        <section className="grid gap-2 text-sm">
          <h3 className="font-semibold">{pt('By email')}</h3>
          {!n.email && <p className="text-xs text-muted-foreground">{pt('Notifications cannot be sent because ADMIN_EMAIL is not set (see System).')}</p>}
          <label className={row}>
            <input type="radio" name="inbox-digest" className="mt-0.5" checked={!n.digest} onChange={() => void save({ digest: false, hour: n.hour })} />
            <span><span className="block font-medium">{pt('One email for each item')}</span><span className="text-xs text-muted-foreground">{pt('Sent as soon as a comment or message arrives.')}</span></span>
          </label>
          <label className={row}>
            <input type="radio" name="inbox-digest" className="mt-0.5" checked={n.digest} onChange={() => void save({ digest: true, hour: n.hour })} />
            <span><span className="block font-medium">{pt('One summary a day')}</span><span className="text-xs text-muted-foreground">{pt('Everything new in one email. On days with nothing new, no email is sent.')}</span></span>
          </label>
          {n.digest && (
            <label className="flex items-center gap-2 ps-1">{pt('Time of the summary')}
              <select className="input h-9 w-auto py-0" value={n.hour} onChange={(e) => void save({ digest: true, hour: Number(e.target.value) })}>
                {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
              </select>
            </label>
          )}
          <p className="text-xs text-muted-foreground">
            <Rich text={pt('Email can be switched off separately for <0>comments</0> and for <1>messages</1>.')} tags={[<a href={adm('/modules/comments')} className="underline underline-offset-4" />, <a href={adm('/pages/contact#form')} className="underline underline-offset-4" />]} />
          </p>
        </section>
      </DialogContent>
    </Dialog>
  );
}
