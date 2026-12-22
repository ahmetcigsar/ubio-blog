// Ayrıntıdaki yazışma: kişinin mesajları ve verilen yanıtlar zaman sırasıyla; yorumda konuşmanın öncesi ve sonrası.
import { defaultLocale } from '@/lib/locale';
import { pt } from '@/lib/pt';
import { useState, type ReactNode } from 'react';
import { ChevronsUpDown, CornerDownRight, Loader2, Pencil, RotateCw, Trash2 } from 'lucide-react';
import { Button } from '@/components/admin/ui/button';
import { cn } from '@/lib/utils';
import { ago, full, STATUS, type ConversationMessage, type InboxItem, type Thread, type ThreadComment } from './shared';

/** Yanıt e-postasının durumu. Başarısız deneme kendiliğinden yinelenir; beklemeden de yeniden denenebilir. */
function MailState({ status, error, onRetry }: { status: 'sending' | 'sent' | 'failed'; error?: string | null; onRetry: () => void }) {
  if (status === 'sent') return null;
  const retry = <button type="button" onClick={onRetry} className="inline-flex items-center gap-1 font-medium underline underline-offset-4 pointer-coarse:py-2"><RotateCw className="size-3" />{pt('Send again')}</button>;
  if (status === 'failed') return <p className="mt-1.5 flex flex-wrap items-center gap-x-2 text-xs text-destructive" role="status">{pt('The email could not be sent.')}{error && <span className="text-muted-foreground">{error}</span>}{retry}</p>;
  return error
    ? <p className="mt-1.5 flex flex-wrap items-center gap-x-2 text-xs text-caution" role="status">{pt('Not sent yet; it will be tried again.')}<span className="text-muted-foreground">{error}</span>{retry}</p>
    : <p className="mt-1.5 flex items-center gap-1.5 text-xs text-muted-foreground" role="status"><Loader2 className="size-3 animate-spin" />{pt('Sending the email…')}</p>;
}

const SHOWN = 6;

export function MessageThread({ item, messages, onRetry }: { item: InboxItem; messages: ConversationMessage[] | undefined; onRetry: (replyId: number) => void }) {
  const [all, setAll] = useState(false);
  const list = messages ?? [{ id: item.id, body: item.body, createdAt: item.createdAt, topic: item.topic ?? null, replies: item.replies ?? [] }];
  const entries = list
    .flatMap((m) => [{ key: `m${m.id}`, mine: false as const, at: m.createdAt, body: m.body, topic: m.topic }, ...m.replies.map((r) => ({ key: `r${r.id}`, mine: true as const, at: r.createdAt, body: r.body, reply: r }))])
    // Aynı saniyede: önce mesaj, sonra yanıt.
    .sort((a, b) => a.at.localeCompare(b.at) || Number(a.mine) - Number(b.mine));
  const hidden = all ? 0 : Math.max(0, entries.length - SHOWN);
  return (
    <div className="mt-5 grid gap-3">
      {hidden > 0 && <Button size="sm" variant="ghost" className="justify-self-center" onClick={() => setAll(true)}><ChevronsUpDown />{pt('Show {n} earlier {n|message|messages}', { n: hidden })}</Button>}
      {entries.slice(hidden).map((e) => (
        <article key={e.key} className={cn('min-w-0', e.mine ? 'rounded-lg border border-read/35 bg-read/8 px-3 py-2.5' : entries.length > 1 && 'rounded-lg border px-3 py-2.5')}>
          {(entries.length > 1 || (!e.mine && e.topic)) && (
            <p className="mb-1 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
              <span className={cn('font-medium', e.mine ? 'text-read' : 'text-foreground')}>{e.mine ? pt('You') : item.name}</span>{full(e.at)}
              {!e.mine && e.topic && <span className="rounded-full border px-2 py-0.5">{e.topic}</span>}
            </p>
          )}
          <p className="text-[0.9375rem] leading-relaxed break-words whitespace-pre-line">{e.body}</p>
          {e.mine && <MailState status={e.reply.status} error={e.reply.error} onRetry={() => onRetry(e.reply.id)} />}
        </article>
      ))}
      {item.repliedAt && !list.some((m) => m.replies.length) && <p className="text-xs text-read">{pt('You replied on {repliedAt}.', { repliedAt: full(item.repliedAt) })}</p>}
    </div>
  );
}

/** Konuşmadaki bir yorum. Yazarın kendi yanıtı buradan düzeltilir ve silinir. */
function Entry({ c, canDelete, onSave, onDelete, onRetry }: { c: ThreadComment; canDelete: boolean; onSave: (id: number, text: string) => Promise<boolean>; onDelete: (id: number) => void; onRetry: (id: number) => void }) {
  const [text, setText] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (text !== null) {
    return (
      <form className="grid gap-2" onSubmit={async (e) => { e.preventDefault(); setBusy(true); if (await onSave(c.id, text)) setText(null); setBusy(false); }}>
        <textarea value={text} onChange={(e) => setText(e.target.value)} autoFocus aria-label={pt('Your reply')} lang={defaultLocale()} className="input min-h-24 w-full resize-none py-2 text-sm leading-relaxed [field-sizing:content]" />
        <div className="flex gap-2">
          <Button type="submit" size="sm" disabled={busy || text.trim().length < 2}>{busy && <Loader2 className="animate-spin" />}{pt('Save')}</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setText(null)}>{pt('Cancel')}</Button>
        </div>
      </form>
    );
  }
  return (
    <div className="min-w-0">
      <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
        <span className={cn('font-medium', c.isAuthor ? 'text-read' : 'text-foreground')}>{c.isAuthor ? pt('You') : c.name}</span> · {ago(c.createdAt)}
        {c.status === 'pending' && ` · ${STATUS.pending.label}`}
        {c.isAuthor && (
          <span className="inline-flex">
            <Button size="icon-xs" variant="ghost" className="pointer-coarse:size-9" onClick={() => setText(c.body)} aria-label={pt('Edit your reply')} title={pt('Edit your reply')}><Pencil /></Button>
            {canDelete && <Button size="icon-xs" variant="ghost" className="hover:text-destructive pointer-coarse:size-9" onClick={() => onDelete(c.id)} aria-label={pt('Delete your reply')} title={pt('Delete your reply')}><Trash2 /></Button>}
          </span>
        )}
      </p>
      <p className="mt-0.5 text-[0.8125rem] break-words whitespace-pre-line">{c.body}</p>
      {c.mailStatus && <MailState status={c.mailStatus} onRetry={() => onRetry(c.id)} />}
    </div>
  );
}

type EntryActions = { onSave: (id: number, text: string) => Promise<boolean>; onDelete: (id: number) => void; onRetry: (id: number) => void };

/** Yorumun konuşması; `children` seçili yorumun kendisidir. */
export function CommentThread({ item, thread, children, ...actions }: { item: InboxItem; thread: Thread | undefined; children: ReactNode } & EntryActions) {
  const parent = thread && thread.root.id !== item.id ? thread.root : null;
  const others = thread ? thread.replies.filter((r) => r.id !== item.id) : [];
  const earlier = parent ? others.filter((r) => r.createdAt < item.createdAt) : [];
  const later = others.filter((r) => !earlier.includes(r));
  return (
    <>
      {parent && (
        <div className="mt-5 space-y-3 rounded-lg border bg-muted/40 px-3 py-2.5 text-muted-foreground">
          <p className="text-xs">{pt('In reply to {name}', { name: parent.isAuthor ? pt('You') : parent.name })}</p>
          {/* Asıl yorum silinirse altındaki bütün konuşma da silinir: buradan yalnızca düzeltilir. */}
          <Entry c={parent} canDelete={false} {...actions} />
          {earlier.map((r) => <Entry key={r.id} c={r} canDelete {...actions} />)}
        </div>
      )}
      {children}
      {later.length > 0 && (
        <ul className="mt-5 space-y-3">
          {later.map((r) => (
            <li key={r.id} className="flex gap-2"><CornerDownRight className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" /><div className="min-w-0 flex-1"><Entry c={r} canDelete {...actions} /></div></li>
          ))}
        </ul>
      )}
    </>
  );
}
