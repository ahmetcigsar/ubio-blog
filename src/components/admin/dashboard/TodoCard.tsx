// Özet'in odak kartı: gelen kutusunun yapılacakları satırın içinde bitirilir, kritik sorunlar altta durur.
// Telefonda satır sağa kaydırılınca biter (yorum: onaylanır; mesaj: okundu ya da yanıt gerekmiyor), sola kaydırılınca
// spam'e gider (yalnızca yorum). İşlem anında görünür; bildirimdeki "Geri al" ters işlemi gönderir.
import { pt } from '@/lib/pt';
import { Rich } from '@/components/admin/Rich';
import { adm } from '../../../lib/admin-path';
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { toast } from 'sonner';
import { AlertTriangle, ArrowUpRight, Check, CheckCircle2, Mail, ShieldBan } from 'lucide-react';
import { api } from '../api';
import { cn } from '@/lib/utils';

type Act = 'approve' | 'spam' | 'read' | 'close' | 'seen';
export interface TodoItem {
  key: string;
  type: 'comment' | 'message';
  name: string;
  body: string;
  ago: string;
  /** Yorumun yazısı ya da mesajın konusu. */
  detail: string | null;
  unanswered: boolean;
  /** Satırı bitiren işlem ve uygulanacağı kayıtlar. */
  action: Act;
  ids: number[];
}
export interface TodoIssue { key: string; label: string; n: number; href: string }

/** Görüldü işaretinin geri dönüşü yoktur (gerek de yok). */
const UNDO: Partial<Record<Act, string>> = { approve: 'pending', spam: 'pending', read: 'unread', close: 'reopen' };
const DONE: Record<Act, string> = {
  get approve() { return pt('Comment approved'); },
  get spam() { return pt('Marked as spam'); },
  get read() { return pt('Marked as read'); },
  get close() { return pt('Marked as needing no reply'); },
  get seen() { return pt('Marked as seen'); },
};
const LABEL: Record<Act, string> = {
  get approve() { return pt('Approve'); },
  get spam() { return pt('Spam'); },
  get read() { return pt('Read ##status'); },
  get close() { return pt('No reply needed'); },
  get seen() { return pt('Seen'); },
};
const SHOW = 4;
const SWIPE = 88;

const send = (item: TodoItem, action: string) =>
  api<{ counts: { open: number } }>('/api/admin/inbox', { method: 'POST', json: { items: item.ids.map((id) => ({ type: item.type, id })), action } });

/** Menüdeki gelen kutusu rozetleri (sunucuda çizilir) işlem yapıldıkça güncellensin. */
function syncBadges(n: number) {
  document.querySelectorAll<HTMLElement>('[data-gelen-sayac]').forEach((el) => {
    el.textContent = String(n);
    el.hidden = n === 0;
  });
}

export default function TodoCard({ items: initial, total: initialTotal, issues }: { items: TodoItem[]; total: number; issues: TodoIssue[] }) {
  const [items, setItems] = useState(initial);
  const [total, setTotal] = useState(initialTotal);
  const first = useRef(true);

  useEffect(() => {
    if (first.current) return void (first.current = false);
    syncBadges(total);
  }, [total]);

  const act = async (item: TodoItem, action: Act) => {
    const at = items.findIndex((i) => i.key === item.key);
    const restore = () => {
      setItems((list) => (list.some((i) => i.key === item.key) ? list : [...list.slice(0, at), item, ...list.slice(at)]));
      setTotal((n) => n + 1);
    };
    const undo = UNDO[action];
    setItems((list) => list.filter((i) => i.key !== item.key));
    setTotal((n) => Math.max(0, n - 1));
    try {
      // Soru soran yorum onaylanınca yanıt bekler: sayı sunucudan alınır.
      setTotal((await send(item, action)).counts.open);
      toast.success(DONE[action], {
        ...(undo ? {
          action: {
            label: pt('Undo'),
            onClick: () => {
              restore();
              send(item, undo).then((r) => setTotal(r.counts.open)).catch((e: Error) => toast.error(e.message));
            },
          },
        } : {}),
        duration: 8000,
      });
    } catch (e) {
      restore();
      toast.error((e as Error).message);
    }
  };

  const shown = items.slice(0, SHOW);
  const more = total - shown.length;
  const clear = total === 0 && issues.length === 0;

  return (
    <section className="rounded-2xl border bg-card p-4 shadow-tile sm:p-5" aria-labelledby="h-yapilacak">
      <div className="flex items-center gap-2">
        <h2 id="h-yapilacak" className="text-sm font-semibold">{pt('To do')}</h2>
        {total > 0 && <span data-gelen-sayac className="tnum rounded-full bg-watch px-1.5 text-2xs font-semibold leading-[1.15rem] text-white dark:text-black">{total}</span>}
        <a href={adm('/inbox')} className="-my-3 ms-auto inline-flex min-h-11 items-center gap-1 text-ui text-muted-foreground no-underline hover:text-foreground">
          {pt('Inbox')} <ArrowUpRight className="size-3.5" />
        </a>
      </div>

      {clear ? (
        <p className="mt-3 flex items-center gap-2 text-sm text-muted-foreground">
          <CheckCircle2 className="size-4 shrink-0 text-success" />{pt('All is well: no pending comments, messages or problems.')}
        </p>
      ) : (
        <>
          {shown.length > 0 && (
            <ul className="-mx-2 mt-2 grid gap-0.5">
              {shown.map((item) => <Row key={item.key} item={item} onAct={(a) => void act(item, a)} />)}
            </ul>
          )}
          {more > 0 && (
            <a href={adm('/inbox')} className="mt-1 block rounded-lg px-2 py-2 pointer-coarse:py-2.5 text-ui font-medium text-muted-foreground no-underline hover:bg-accent hover:text-foreground">
              <Rich text={pt('<0>{more}</0> more {more|item|items}', { more })} tags={[<span className="tnum" />]} />
            </a>
          )}
          {total === 0 && issues.length > 0 && (
            <p className="mt-2 flex items-center gap-2 text-sm text-muted-foreground"><CheckCircle2 className="size-4 shrink-0 text-success" />{pt('No pending comments or messages.')}</p>
          )}
          {issues.length > 0 && (
            <ul className={cn('-mx-2 grid gap-0.5', 'mt-2 border-t pt-2')}>
              {issues.map((i) => (
                <li key={i.key}>
                  <a href={i.href} className="flex min-h-11 items-center gap-3 rounded-lg px-2 text-sm no-underline hover:bg-accent">
                    <AlertTriangle className="size-4 shrink-0 text-destructive" />
                    <span className="flex-1">{i.n > 1 ? <><span className="tnum font-semibold">{i.n}</span> {i.label}</> : i.label}</span>
                    <ArrowUpRight className="size-4 shrink-0 text-muted-foreground" />
                  </a>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

function Row({ item, onAct }: { item: TodoItem; onAct: (a: Act) => void }) {
  const [dx, setDx] = useState(0);
  const start = useRef<{ x: number; y: number; id: number; locked: boolean | null } | null>(null);
  const isComment = item.type === 'comment';
  const primary = item.action;

  // Kaydırma yalnızca dokunmatikte: yatay hareket netleşince satır parmağı izler, dikey harekette sayfa kayar.
  const down = (e: ReactPointerEvent) => {
    if (e.pointerType !== 'touch') return;
    start.current = { x: e.clientX, y: e.clientY, id: e.pointerId, locked: null };
  };
  const move = (e: ReactPointerEvent) => {
    const s = start.current;
    if (!s || s.id !== e.pointerId) return;
    const x = e.clientX - s.x;
    const y = e.clientY - s.y;
    if (s.locked === null && Math.hypot(x, y) > 8) s.locked = Math.abs(x) > Math.abs(y);
    if (s.locked) setDx(isComment ? x : Math.max(0, x));
  };
  const up = () => {
    const s = start.current;
    start.current = null;
    if (!s?.locked) return setDx(0);
    if (dx > SWIPE) onAct(primary);
    else if (dx < -SWIPE && isComment) onAct('spam');
    setDx(0);
  };

  const href = adm(`/inbox?selected=${item.key}`);
  return (
    <li className="relative overflow-hidden rounded-lg">
      {dx !== 0 && (
        <div aria-hidden dir="ltr" className={cn('absolute inset-0 flex items-center px-4 text-sm font-semibold', dx > 0 ? 'justify-start bg-success/20 text-success' : 'justify-end bg-destructive/10 text-destructive')}>
          {dx > 0 ? LABEL[primary] : LABEL.spam}
        </div>
      )}
      <div
        className="relative flex items-start gap-3 bg-card px-2 py-2.5"
        style={{ transform: dx ? `translateX(${dx}px)` : undefined, transition: dx ? 'none' : 'transform 0.2s', touchAction: 'pan-y' }}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
      >
        <span className={cn('mt-0.5 grid size-8 shrink-0 place-items-center rounded-full text-xs font-semibold', isComment ? 'bg-write/10 text-write' : 'bg-signal/10 text-signal')} aria-hidden>
          {isComment ? item.name.charAt(0).toLocaleUpperCase('tr') : <Mail className="size-4" />}
        </span>
        <a href={href} className="min-w-0 flex-1 text-foreground no-underline" draggable={false}>
          <span className="flex items-baseline gap-2 text-sm">
            <b className="truncate font-medium">{item.name}</b>
            <span className="shrink-0 text-xs text-muted-foreground">{item.ago}</span>
          </span>
          <span className="line-clamp-2 text-ui text-muted-foreground">{item.body}</span>
          <span className="block truncate text-xs text-muted-foreground">{[isComment ? pt('Comment') : pt('Message'), item.detail, item.unanswered && pt('awaiting a reply')].filter(Boolean).join(' · ')}</span>
        </a>
        <span className="flex shrink-0 gap-1 self-center">
          {isComment && (
            <button type="button" onClick={() => onAct('spam')} title={pt('Spam')} aria-label={pt('{name}: mark as spam', { name: item.name })}
              className="grid size-10 place-items-center rounded-full text-muted-foreground hover:bg-destructive/10 hover:text-destructive lg:size-8">
              <ShieldBan className="size-4" />
            </button>
          )}
          <button type="button" onClick={() => onAct(primary)} title={LABEL[primary]} aria-label={`${item.name}: ${LABEL[primary]}`}
            className="grid size-10 place-items-center rounded-full border bg-card text-success shadow-xs hover:bg-success/10 lg:size-8">
            <Check className="size-4" />
          </button>
        </span>
      </div>
    </li>
  );
}
