// Seçili öğenin işlemleri. Tanım tektir: geniş ekranda başlıkta, telefonda alttaki çubukta yazılı düğmeler; geri kalanı "Diğer" menüsünde.
import { pt } from '@/lib/pt';
import type { ComponentType } from 'react';
import { AlarmClock, Check, Ellipsis, Inbox as InboxIcon, Mail, MailCheck, MailOpen, MessageCircleQuestion, Pencil, Reply, ShieldAlert, Star, StickyNote, Trash2, Undo2 } from 'lucide-react';
import { Button } from '@/components/admin/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/admin/ui/dropdown-menu';
import { isSnoozed, type InboxAction, type InboxItem } from './shared';
import { SnoozeMenu } from './SnoozeMenu';

interface Act { key: string; label: string; icon: ComponentType<{ className?: string }>; run: () => void; danger?: boolean }

export function Actions({ item, wide, snoozeOpen, onSnoozeOpen, onAct, onReply, onEdit, onNote, onRemove }: {
  item: InboxItem; wide: boolean; snoozeOpen: boolean; onSnoozeOpen: (o: boolean) => void;
  onAct: (action: InboxAction, opts?: { advance?: boolean; until?: string }) => void; onReply: () => void; onEdit: () => void; onNote: () => void; onRemove: () => void;
}) {
  const comment = item.type === 'comment';
  const spam = item.status === 'spam';
  const act = (key: InboxAction, label: string, icon: Act['icon'], advance = false): Act => ({ key, label, icon, run: () => onAct(key, { advance }) });

  const main: Act[] = [
    ...(comment && item.status !== 'approved' ? [act('approve', pt('Approve'), Check, true)] : []),
    ...(spam ? [act(comment ? 'pending' : 'read', pt('Not spam'), InboxIcon)] : [{ key: 'reply', label: pt('Reply'), icon: Reply, run: onReply }]),
    ...(item.unanswered ? [act('close', pt('No reply needed'), MailCheck, true)] : []),
  ];
  const more: Act[] = [
    act(item.starred ? 'unstar' : 'star', item.starred ? pt('Remove the star') : pt('Star'), Star),
    { key: 'note', label: item.note ? pt('Edit the note') : pt('Add a note'), icon: StickyNote, run: onNote },
    ...(!comment && !spam ? [item.status === 'unread' ? act('read', pt('Mark as read'), MailOpen) : act('unread', pt('Mark as unread'), Mail)] : []),
    ...(!item.unanswered && !item.repliedAt && (comment ? item.status === 'approved' : !spam) ? [act('reopen', pt('Needs a reply'), MessageCircleQuestion)] : []),
    ...(comment && !item.mention ? [{ key: 'edit', label: pt('Edit the comment'), icon: Pencil, run: onEdit }] : []),
    ...(comment && item.status === 'approved' ? [act('pending', pt('Unpublish'), Undo2)] : []),
    ...(!spam ? [act('spam', pt('Mark as spam'), ShieldAlert, true)] : []),
    { key: 'delete', label: pt('Delete'), icon: Trash2, run: onRemove, danger: true },
  ];

  // Telefonda simge üstte, yazı altta; geniş ekranda yan yana.
  const cls = wide ? '' : 'h-14 min-w-0 flex-1 flex-col gap-1 px-1 py-1 text-[0.7rem] leading-tight pointer-coarse:h-14 [&>span]:max-w-full whitespace-normal [&>span]:line-clamp-2 [&>span]:shrink-0';
  const size = wide ? ('sm' as const) : ('default' as const);
  return (
    <>
      {main.map((a, n) => (
        <Button key={a.key} size={size} variant={n === 0 ? (wide ? 'default' : 'ghost') : 'ghost'} className={`${cls} ${n === 0 && !wide ? 'text-primary' : ''}`} onClick={a.run}><a.icon /><span>{a.label}</span></Button>
      ))}
      {!spam && (
        <SnoozeMenu open={snoozeOpen} onOpenChange={onSnoozeOpen} snoozed={isSnoozed(item)} onSnooze={(until) => onAct('snooze', { advance: true, until })} onWake={() => onAct('unsnooze')}>
          <Button size={size} variant="ghost" className={cls}><AlarmClock /><span>{pt('Snooze')}</span></Button>
        </SnoozeMenu>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size={wide ? 'icon-sm' : 'default'} variant="ghost" className={cls} aria-label={pt('More actions')}><Ellipsis />{!wide && <span>{pt('More ##menu')}</span>}</Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          {more.map((a) => <DropdownMenuItem key={a.key} variant={a.danger ? 'destructive' : 'default'} onSelect={a.run} className="pointer-coarse:min-h-11"><a.icon />{a.label}</DropdownMenuItem>)}
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}
