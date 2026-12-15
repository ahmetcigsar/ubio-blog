// Özet'in odak kartı: bekleyen yorum ve mesajlar satırın içinde yanıtlanır, kritik sorunlar altta durur.
// Telefonda satır sağa kaydırılınca onaylanır (mesaj: okundu), sola kaydırılınca spam'e gider (yalnızca yorum).
// İşlem anında görünür; bildirimdeki "Geri al" ters işlemi gönderir.
import { adm } from '../../../lib/admin-path';
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { toast } from 'sonner';
import { AlertTriangle, ArrowUpRight, Check, CheckCircle2, Mail, ShieldBan } from 'lucide-react';
import { api } from '../api';
import { cn } from '@/lib/utils';

export interface TodoItem {
  key: string;
  type: 'comment' | 'message';
  id: number;
  name: string;
  body: string;
  ago: string;
  post: string | null;
}
export interface TodoIssue { key: string; label: string; n: number; href: string }

type Act = 'approve' | 'spam' | 'read';
const UNDO: Record<Act, 'pending' | 'unread'> = { approve: 'pending', spam: 'pending', read: 'unread' };
const DONE: Record<Act, string> = { approve: 'Yorum onaylandı', spam: 'Spam olarak işaretlendi', read: 'Okundu olarak işaretlendi' };
const SHOW = 5;
const SWIPE = 88;

const send = (item: TodoItem, action: string) => api('/api/admin/inbox', { method: 'POST', json: { type: item.type, id: item.id, action } });

interface Counts { comments: number; messages: number }

/** Menüdeki gelen kutusu rozetleri (sunucuda çizilir) ve karşılamadaki bildirimler işlem yapıldıkça güncellensin. */
function syncBadges(counts: Counts) {
  const n = counts.comments + counts.messages;
  document.querySelectorAll<HTMLElement>('[data-gelen-sayac]').forEach((el) => {
    el.textContent = String(n);
    el.hidden = n === 0;
  });
  dispatchEvent(new CustomEvent('gelen-sayilari', { detail: counts }));
}

export default function TodoCard({ items: initial, counts: initialCounts, issues }: { items: TodoItem[]; counts: Counts; issues: TodoIssue[] }) {
  const [items, setItems] = useState(initial);
  const [counts, setCounts] = useState(initialCounts);
  const total = counts.comments + counts.messages;
  const first = useRef(true);

  useEffect(() => {
    if (first.current) return void (first.current = false);
    syncBadges(counts);
  }, [counts]);

  const bump = (item: TodoItem, by: number) =>
    setCounts((c) => (item.type === 'comment' ? { ...c, comments: Math.max(0, c.comments + by) } : { ...c, messages: Math.max(0, c.messages + by) }));

  const act = async (item: TodoItem, action: Act) => {
    const at = items.findIndex((i) => i.key === item.key);
    const restore = () => {
      setItems((list) => (list.some((i) => i.key === item.key) ? list : [...list.slice(0, at), item, ...list.slice(at)]));
      bump(item, 1);
    };
    setItems((list) => list.filter((i) => i.key !== item.key));
    bump(item, -1);
    try {
      await send(item, action);
      toast.success(DONE[action], {
        action: {
          label: 'Geri al',
          onClick: () => {
            restore();
            send(item, UNDO[action]).catch((e: Error) => toast.error(e.message));
          },
        },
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
        <h2 id="h-yapilacak" className="text-sm font-semibold">Yapılacaklar</h2>
        {total > 0 && <span data-gelen-sayac className="tnum rounded-full bg-watch px-1.5 text-[0.7rem] font-semibold leading-[1.15rem] text-white dark:text-black">{total}</span>}
        <a href={adm('/inbox')} className="ml-auto inline-flex items-center gap-1 text-xs text-muted-foreground no-underline hover:text-foreground">
          Gelen kutusu <ArrowUpRight className="size-3.5" />
        </a>
      </div>

      {clear ? (
        <p className="mt-3 flex items-center gap-2 text-sm text-muted-foreground">
          <CheckCircle2 className="size-4 shrink-0 text-read" />Her şey yolunda: bekleyen yorum, mesaj ya da sorun yok.
        </p>
      ) : (
        <>
          {shown.length > 0 && (
            <ul className="-mx-2 mt-2 grid gap-0.5">
              {shown.map((item) => <Row key={item.key} item={item} onAct={(a) => void act(item, a)} />)}
            </ul>
          )}
          {more > 0 && (
            <a href={adm('/inbox')} className="mt-1 block rounded-lg px-2 py-2 text-[0.8125rem] font-medium text-muted-foreground no-underline hover:bg-accent hover:text-foreground">
              <span className="tnum">{more}</span> öğe daha
            </a>
          )}
          {total === 0 && issues.length > 0 && (
            <p className="mt-2 flex items-center gap-2 text-sm text-muted-foreground"><CheckCircle2 className="size-4 shrink-0 text-read" />Bekleyen yorum ya da mesaj yok.</p>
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
  const primary: Act = isComment ? 'approve' : 'read';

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
        <div aria-hidden className={cn('absolute inset-0 flex items-center px-4 text-sm font-semibold', dx > 0 ? 'justify-start bg-read/15 text-read' : 'justify-end bg-destructive/12 text-destructive')}>
          {dx > 0 ? (isComment ? 'Onayla' : 'Okundu') : 'Spam'}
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
        <span className={cn('mt-0.5 grid size-8 shrink-0 place-items-center rounded-full text-xs font-semibold', isComment ? 'bg-write/12 text-write' : 'bg-signal/12 text-signal')} aria-hidden>
          {isComment ? item.name.charAt(0).toLocaleUpperCase('tr') : <Mail className="size-4" />}
        </span>
        <a href={href} className="min-w-0 flex-1 text-foreground no-underline" draggable={false}>
          <span className="flex items-baseline gap-2 text-sm">
            <b className="truncate font-medium">{item.name}</b>
            <span className="shrink-0 text-xs text-muted-foreground">{item.ago}</span>
          </span>
          <span className="line-clamp-2 text-[0.8125rem] text-muted-foreground">{item.body}</span>
          <span className="block truncate text-xs text-muted-foreground/80">{isComment ? `Yorum${item.post ? ` · ${item.post}` : ''}` : 'Mesaj'}</span>
        </a>
        <span className="flex shrink-0 gap-1 self-center">
          {isComment && (
            <button type="button" onClick={() => onAct('spam')} title="Spam" aria-label={`${item.name}: spam olarak işaretle`}
              className="grid size-10 place-items-center rounded-full text-muted-foreground hover:bg-destructive/10 hover:text-destructive lg:size-8">
              <ShieldBan className="size-4" />
            </button>
          )}
          <button type="button" onClick={() => onAct(primary)} title={isComment ? 'Onayla' : 'Okundu'} aria-label={`${item.name}: ${isComment ? 'onayla' : 'okundu olarak işaretle'}`}
            className="grid size-10 place-items-center rounded-full border bg-card text-read shadow-xs hover:bg-read/10 lg:size-8">
            <Check className="size-4" />
          </button>
        </span>
      </div>
    </li>
  );
}
