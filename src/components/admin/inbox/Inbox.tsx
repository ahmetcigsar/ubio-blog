import { defaultLocale } from '@/lib/locale';
import { panelTag, pt } from '@/lib/pt';
import { timeZone } from '../../../lib/time';
import { api } from '@/components/admin/api';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Ban, Check, CheckCheck, ExternalLink, Inbox as InboxIcon, Loader2, Mail, MailOpen, MessageSquare, Reply, ShieldAlert, Trash2, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import type { InboxItem } from '@/lib/server/inbox';
import { Button } from '@/components/admin/ui/button';
import { Kbd } from '@/components/admin/ui/kbd';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/admin/ui/alert-dialog';
import { SwipeRow } from '@/components/admin/SwipeRow';
import { cn } from '@/lib/utils';

type Filter = 'open' | 'all' | 'comments' | 'messages' | 'spam';
type Action = 'approve' | 'pending' | 'spam' | 'delete' | 'read' | 'unread' | 'reply' | 'block' | 'unblock' | 'empty-spam';
const FILTERS: { key: Filter; label: string; match: (i: InboxItem) => boolean }[] = [
  { key: 'open', get label() { return pt('Pending'); }, match: (i) => i.status === 'pending' || i.status === 'unread' },
  { key: 'all', get label() { return pt('All'); }, match: (i) => i.status !== 'spam' },
  { key: 'comments', get label() { return pt('Comments'); }, match: (i) => i.type === 'comment' && i.status !== 'spam' },
  { key: 'messages', get label() { return pt('Messages'); }, match: (i) => i.type === 'message' },
  { key: 'spam', get label() { return pt('Spam'); }, match: (i) => i.status === 'spam' },
];
const STATUS: Record<InboxItem['status'], { label: string; tone: string }> = {
  pending: { get label() { return pt('Awaiting approval'); }, tone: 'var(--watch)' },
  approved: { get label() { return pt('Published'); }, tone: 'var(--read)' },
  spam: { get label() { return pt('Spam'); }, tone: 'var(--muted-foreground)' },
  unread: { get label() { return pt('Unread'); }, tone: 'var(--signal)' },
  read: { get label() { return pt('Read ##status'); }, tone: 'var(--muted-foreground)' },
};

const ago = (iso: string) => {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (mins < 1) return pt('just now');
  if (mins < 60) return pt('{n} min', { n: mins });
  const h = Math.round(mins / 60);
  if (h < 24) return pt('{n} h', { n: h });
  const d = Math.round(h / 24);
  return d < 7 ? pt('{d} {d|day|days}', { d }) : new Intl.DateTimeFormat(panelTag(), { day: 'numeric', month: 'short' }).format(new Date(iso));
};
const full = (iso: string) => new Intl.DateTimeFormat(panelTag(), { dateStyle: 'long', timeStyle: 'short', timeZone: timeZone() }).format(new Date(iso));
const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName));

/**
 * Yorumlar ve mesajlar tek listede. Geniş ekranda iki panel, telefonda liste → ayrıntı.
 * Klavye: j/k gezin, a onayla, s spam, u okundu/okunmadı, r yanıtla, e bitti (onayla ya da okundu + sonraki), # sil.
 * Bir öğe işlem görünce süzgeçten düşse de süzgeç değişene kadar listede kalır; böylece liste altınızdan kaymaz.
 */
export default function Inbox({ items: initial, initialFilter, initialSelected }: { items: InboxItem[]; initialFilter?: string | null; initialSelected?: string | null }) {
  const [items, setItems] = useState(initial);
  const [filter, setFilter] = useState<Filter>(FILTERS.some((f) => f.key === initialFilter) ? (initialFilter as Filter) : 'open');
  const [visible, setVisible] = useState<string[]>(() => initial.filter(FILTERS.find((f) => f.key === (initialFilter ?? 'open'))?.match ?? FILTERS[0]!.match).map((i) => i.key));
  const [selected, setSelected] = useState<string | null>(initialSelected ?? null);
  const [mobileDetail, setMobileDetail] = useState(Boolean(initialSelected));
  const [replyOpen, setReplyOpen] = useState(false);
  const [reply, setReplyText] = useState('');
  // Yarım kalan yanıtlar öğe başına saklanır: başka öğeye geçip dönünce kaybolmaz.
  const replyDrafts = useRef(new Map<string, string>());
  const [confirmEmpty, setConfirmEmpty] = useState(0);
  const [sending, setSending] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<InboxItem | null>(null);
  const replyRef = useRef<HTMLTextAreaElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  // Onay penceresi kapanırken metin boşalmasın.
  const lastDelete = useRef<InboxItem | null>(null);
  if (confirmDelete) lastDelete.current = confirmDelete;

  const byKey = useMemo(() => new Map(items.map((i) => [i.key, i])), [items]);
  const list = useMemo(() => visible.map((k) => byKey.get(k)).filter((i): i is InboxItem => Boolean(i)), [visible, byKey]);
  const current = selected ? byKey.get(selected) ?? null : null;
  const counts = useMemo(() => Object.fromEntries(FILTERS.map((f) => [f.key, items.filter(f.match).length])) as Record<Filter, number>, [items]);

  // Menüdeki bekleyen sayısı (sunucuda çizilir) işlem yapıldıkça güncellensin.
  useEffect(() => {
    document.querySelectorAll<HTMLElement>('[data-gelen-sayac]').forEach((el) => {
      el.textContent = String(counts.open);
      el.hidden = counts.open === 0;
    });
  }, [counts.open]);

  // Seçili öğe silinmişse ya da listede yoksa ilkini seç (geniş ekranda ayrıntı hep dolu olsun).
  useEffect(() => {
    if (!selected || !list.some((i) => i.key === selected)) setSelected(list[0]?.key ?? null);
  }, [list, selected]);

  useEffect(() => {
    const saved = selected ? replyDrafts.current.get(selected) ?? '' : '';
    setReplyText(saved);
    setReplyOpen(Boolean(saved));
    if (selected) {
      const url = new URL(location.href);
      url.searchParams.set('selected', selected);
      history.replaceState(null, '', url);
      listRef.current?.querySelector(`[data-key="${selected}"]`)?.scrollIntoView({ block: 'nearest' });
    }
  }, [selected]);

  const changeFilter = (f: Filter) => {
    setFilter(f);
    const match = FILTERS.find((x) => x.key === f)!.match;
    const next = items.filter(match).map((i) => i.key);
    setVisible(next);
    setSelected(next[0] ?? null);
    const url = new URL(location.href);
    url.searchParams.set('status', f);
    url.searchParams.delete('selected');
    history.replaceState(null, '', url);
  };

  const move = useCallback(
    (delta: number) => {
      if (!list.length) return;
      const i = Math.max(0, list.findIndex((x) => x.key === selected));
      const n = Math.min(list.length - 1, Math.max(0, i + delta));
      setSelected(list[n]!.key);
    },
    [list, selected],
  );

  const send = useCallback(async (item: InboxItem, action: Action, extra?: { reply?: string }) => {
    await api('/api/admin/inbox', { method: 'POST', json: { type: item.type, id: item.id, action, ...extra } });
  }, []);

  /** Durum değiştiren işlemler: önce ekranda, sonra sunucuda; hata olursa geri alınır. "Geri al" bildirimi önceki duruma döndürür. */
  const act = useCallback(
    async (item: InboxItem, action: 'approve' | 'pending' | 'spam' | 'read' | 'unread', opts: { advance?: boolean; quiet?: boolean } = {}) => {
      const status: InboxItem['status'] = action === 'approve' ? 'approved' : action === 'read' ? 'read' : action === 'unread' ? 'unread' : action;
      if (status === item.status) return;
      const before = item.status;
      setItems((all) => all.map((i) => (i.key === item.key ? { ...i, status } : i)));
      if (opts.advance) move(1);
      try {
        await send(item, action);
        if (opts.quiet) return;
        const label = { approve: pt('Comment approved'), pending: pt('Comment unpublished'), spam: pt('Marked as spam'), read: pt('Read ##status'), unread: pt('Marked as unread') }[action];
        const undo: Action = before === 'approved' ? 'approve' : before;
        toast(label, {
          action: {
            label: pt('Undo'),
            onClick: () => {
              setItems((all) => all.map((i) => (i.key === item.key ? { ...i, status: before } : i)));
              send(item, undo).catch(() => toast.error(pt('Could not be undone.')));
            },
          },
        });
      } catch (e) {
        setItems((all) => all.map((i) => (i.key === item.key ? { ...i, status: before } : i)));
        toast.error((e as Error).message);
      }
    },
    [move, send],
  );

  /** Yorumun kaynağını engeller ya da engeli kaldırır. Engellenince aynı kaynağın bekleyen yorumları spam'e alınır. */
  const toggleBlock = async (item: InboxItem) => {
    const block = !item.blocked;
    try {
      await send(item, block ? 'block' : 'unblock');
      setItems((all) =>
        all.map((i) => (i.source && i.source === item.source ? { ...i, blocked: block, status: block && i.status === 'pending' ? 'spam' : i.status } : i)),
      );
      toast(block ? pt('Source blocked: its future comments go straight to spam') : pt('Block removed'));
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const askEmptySpam = () => {
    const n = items.filter((i) => i.status === 'spam').length;
    if (n) setConfirmEmpty(n);
  };
  const emptySpam = async () => {
    setConfirmEmpty(0);
    const spam = items.filter((i) => i.status === 'spam');
    if (!spam.length) return;
    try {
      await send(spam[0]!, 'empty-spam');
      const gone = new Set(spam.map((i) => i.key));
      setItems((all) => all.filter((i) => !gone.has(i.key)));
      setVisible((v) => v.filter((k) => !gone.has(k)));
      toast(pt('{spam} spam {spam|comment|comments} deleted', { spam: spam.length }));
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const remove = async (item: InboxItem) => {
    setConfirmDelete(null);
    try {
      await send(item, 'delete');
      move(1);
      setItems((all) => all.filter((i) => i.key !== item.key));
      setVisible((v) => v.filter((k) => k !== item.key));
      toast(item.type === 'comment' ? pt('Comment deleted') : pt('Message deleted'));
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const submitReply = async () => {
    if (!current || reply.trim().length < 2) return;
    setSending(true);
    try {
      await send(current, 'reply', { reply });
      setItems((all) =>
        all.map((i) =>
          i.key !== current.key ? i : i.type === 'comment' ? { ...i, status: 'approved' } : { ...i, status: 'read', repliedAt: new Date().toISOString() },
        ),
      );
      replyDrafts.current.delete(current.key);
      setReplyText('');
      setReplyOpen(false);
      toast.success(current.type === 'comment' ? pt('Your reply was published on the site') : pt('Reply sent to {email}', { email: current.email }));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSending(false);
    }
  };

  // Mesaj açılınca okundu sayılır (sessizce). Dar ekranda ayrıntı ancak öğeye dokununca açılır;
  // liste görünürken kendiliğinden seçilen ilk mesaj okunmuş sayılmaz.
  useEffect(() => {
    const open = mobileDetail || window.matchMedia('(min-width: 64rem)').matches;
    if (open && current?.type === 'message' && current.status === 'unread') {
      const t = setTimeout(() => act(current, 'read', { quiet: true }), 800);
      return () => clearTimeout(t);
    }
  }, [current, act, mobileDetail]);

  const done = useCallback(
    (item: InboxItem) => {
      if (item.type === 'comment') act(item, item.status === 'approved' ? 'pending' : 'approve', { advance: item.status !== 'approved' });
      else act(item, 'read', { advance: true });
    },
    [act],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (typing(e.target) || e.metaKey || e.ctrlKey || e.altKey || confirmDelete || confirmEmpty) {
        if (e.key === 'Escape' && replyOpen) setReplyOpen(false);
        if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && replyOpen) {
          e.preventDefault();
          submitReply();
        }
        return;
      }
      const k = e.key;
      if (k === 'j' || k === 'ArrowDown') { e.preventDefault(); move(1); }
      else if (k === 'k' || k === 'ArrowUp') { e.preventDefault(); move(-1); }
      else if (!current) return;
      else if (k === 'a' && current.type === 'comment') act(current, 'approve', { advance: true });
      else if (k === 's' && current.type === 'comment') act(current, 'spam', { advance: true });
      else if (k === 'u' && current.type === 'message') act(current, current.status === 'unread' ? 'read' : 'unread');
      else if (k === 'e') done(current);
      else if (k === 'r' && current.status !== 'spam') { e.preventDefault(); setReplyOpen(true); setTimeout(() => replyRef.current?.focus()); }
      else if (k === '#' || k === 'Delete') { e.preventDefault(); setConfirmDelete(current); }
      else if (k === 'Enter') setMobileDetail(true);
      else if (k === 'Escape') setMobileDetail(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // submitReply her çizimde yenilenir; en güncel hali kullanılsın.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, move, act, done, replyOpen, confirmDelete, confirmEmpty, reply]);

  const tone = (i: InboxItem) => (i.type === 'comment' ? 'var(--write)' : 'var(--signal)');

  return (
    <>
      <nav className="filters" aria-label={pt('Filter')}>
        {FILTERS.map((f) => (
          <a
            key={f.key}
            href={`?status=${f.key}`}
            aria-current={filter === f.key ? 'true' : undefined}
            onClick={(e) => { e.preventDefault(); changeFilter(f.key); }}
          >
            {f.label}
            {counts[f.key] > 0 && <span className={cn('tnum ms-1.5 text-xs', f.key === 'open' ? 'font-semibold text-watch' : 'text-muted-foreground')}>{counts[f.key]}</span>}
          </a>
        ))}
      </nav>
      {filter === 'spam' && counts.spam > 0 && (
        <p className="mb-3 flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
          {pt('Comments marked as spam are not published and send no notification.')}
          <Button size="sm" variant="outline" className="text-destructive hover:text-destructive" onClick={askEmptySpam}><Trash2 />{pt('Empty spam')}</Button>
        </p>
      )}

      {list.length === 0 ? (
        <div className="grid place-items-center rounded-2xl border border-dashed px-6 py-20 text-center">
          <CheckCheck className="size-9 text-read" />
          <p className="mt-3 font-medium">{filter === 'open' ? pt('Your inbox is empty') : pt('Nothing matches this filter')}</p>
          <p className="mt-1 text-sm text-muted-foreground">{filter === 'open' ? pt('No pending comments or messages. New ones appear here.') : pt('Choose another filter.')}</p>
        </div>
      ) : (
        <div className="grid gap-4 lg:h-[calc(100dvh-14rem)] lg:min-h-[28rem] lg:grid-cols-[minmax(18rem,24rem)_minmax(0,1fr)]">
          {/* Liste */}
          <ul ref={listRef} className={cn('overflow-y-auto overscroll-contain rounded-2xl border bg-card shadow-tile', mobileDetail && 'hidden lg:block')} role="listbox" aria-label={pt('Inbox')}>
            {list.map((i) => {
              const open = i.status === 'pending' || i.status === 'unread';
              const active = i.key === selected;
              return (
                <li key={i.key} data-key={i.key} role="option" aria-selected={active} className="border-b last:border-b-0">
                  {/* Telefonda sağa kaydırma onaylar (mesajda okundu/okunmadı), sola kaydırma spam'e gönderir (yalnızca yorum). */}
                  <SwipeRow
                    right={i.type === 'comment'
                      ? (i.status !== 'approved' ? { label: pt('Approve'), tone: 'var(--read)', run: () => void act(i, 'approve') } : undefined)
                      : { label: i.status === 'unread' ? pt('Read ##status') : pt('Unread'), tone: 'var(--signal)', run: () => void act(i, i.status === 'unread' ? 'read' : 'unread') }}
                    left={i.type === 'comment' && i.status !== 'spam' ? { label: pt('Spam'), tone: 'var(--destructive)', run: () => void act(i, 'spam') } : undefined}
                  >
                  <button
                    type="button"
                    onClick={() => { setSelected(i.key); setMobileDetail(true); }}
                    className={cn('relative flex w-full gap-3 px-4 py-3.5 text-start transition-colors', active ? 'bg-accent' : 'hover:bg-accent/50', !open && 'opacity-65')}
                  >
                    {active && <span className="absolute inset-y-2 start-0 w-0.5 rounded-full" style={{ background: tone(i) }} />}
                    <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-full text-xs font-semibold" style={{ background: `color-mix(in srgb, ${tone(i)} 14%, transparent)`, color: tone(i) }}>
                      {i.type === 'message' ? <Mail className="size-3.5" /> : i.name.charAt(0).toLocaleUpperCase('tr')}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline gap-2">
                        <span className={cn('truncate text-sm', open ? 'font-semibold' : 'font-medium')}>{i.name}</span>
                        <span className="ms-auto shrink-0 text-xs text-muted-foreground">{ago(i.createdAt)}</span>
                      </span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {i.type === 'comment' ? (i.page ? pt('Comment · {title}', { title: i.page.title }) : pt('Comment')) : i.repliedAt ? pt('Message · answered') : pt('Message')}
                      </span>
                      <span className="mt-0.5 line-clamp-2 text-[0.8125rem] text-muted-foreground/90">{i.body}</span>
                    </span>
                    {open && <span className="mt-2 size-2 shrink-0 rounded-full" style={{ background: STATUS[i.status].tone }} aria-label={STATUS[i.status].label} />}
                  </button>
                  </SwipeRow>
                </li>
              );
            })}
          </ul>

          {/* Ayrıntı */}
          <section className={cn('flex min-h-0 flex-col overflow-hidden rounded-2xl border bg-card shadow-tile', !mobileDetail && 'hidden lg:flex')} aria-label={pt('Details')}>
            {current ? (
              <>
                <header className="flex flex-wrap items-center gap-2 border-b px-4 py-3 sm:px-5">
                  <Button variant="ghost" size="icon" className="-ms-2 size-10 lg:hidden" onClick={() => setMobileDetail(false)} aria-label={pt('Back to the list')}><ArrowLeft /></Button>
                  <span className="flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium" style={{ color: STATUS[current.status].tone }}>
                    <span className="size-1.5 rounded-full" style={{ background: STATUS[current.status].tone }} />{STATUS[current.status].label}
                  </span>
                  <div className="ms-auto flex flex-wrap items-center gap-1">
                    {current.type === 'comment' ? (
                      <>
                        {current.status !== 'approved' && <Button size="sm" onClick={() => act(current, 'approve', { advance: true })}><Check />{pt('Approve')}</Button>}
                        {current.status === 'approved' && <Button size="sm" variant="outline" onClick={() => act(current, 'pending')} aria-label={pt('Unpublish')}><Undo2 /><span className="hidden sm:inline">{pt('Unpublish')}</span></Button>}
                        {current.status !== 'spam' && <Button size="sm" variant="ghost" onClick={() => act(current, 'spam', { advance: true })} aria-label={pt('Spam')}><ShieldAlert /><span className="hidden sm:inline">{pt('Spam')}</span></Button>}
                        {current.status === 'spam' && <Button size="sm" variant="outline" onClick={() => act(current, 'pending')} aria-label={pt('Not spam')}><InboxIcon /><span className="hidden sm:inline">{pt('Not spam')}</span></Button>}
                      </>
                    ) : (
                      <Button size="sm" variant="ghost" onClick={() => act(current, current.status === 'unread' ? 'read' : 'unread')} aria-label={current.status === 'unread' ? pt('Mark as read') : pt('Mark as unread')}>
                        {current.status === 'unread' ? <><MailOpen /><span className="hidden sm:inline">{pt('Read ##status')}</span></> : <><Mail /><span className="hidden sm:inline">{pt('Unread')}</span></>}
                      </Button>
                    )}
                    {current.status !== 'spam' && <Button size="sm" variant="ghost" onClick={() => { setReplyOpen(true); setTimeout(() => replyRef.current?.focus()); }} aria-label={pt('Reply')}><Reply /><span className="hidden sm:inline">{pt('Reply')}</span></Button>}
                    <Button size="icon-sm" variant="ghost" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => setConfirmDelete(current)} aria-label={pt('Delete')} title={pt('Delete (#)')}><Trash2 /></Button>
                  </div>
                </header>

                <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6">
                  <div className="flex items-start gap-3">
                    <span className="grid size-10 shrink-0 place-items-center rounded-full text-sm font-semibold" style={{ background: `color-mix(in srgb, ${tone(current)} 14%, transparent)`, color: tone(current) }}>
                      {current.name.charAt(0).toLocaleUpperCase('tr')}
                    </span>
                    <div className="min-w-0">
                      <h2 className="text-base font-semibold">{current.name}</h2>
                      <p className="text-[0.8125rem] text-muted-foreground">
                        {current.mention ? <a href={current.mention} target="_blank" rel="noopener noreferrer" className="hover:text-foreground">Webmention · {new URL(current.mention).hostname}</a> : current.email ? <a href={`mailto:${current.email}`} className="hover:text-foreground">{current.email}</a> : pt('No email')}
                        {' · '}{full(current.createdAt)}
                      </p>
                    </div>
                  </div>

                  {current.type === 'comment' && current.page && (
                    <a href={current.page.url} target="_blank" rel="noopener" className="mt-4 flex items-center gap-2 rounded-lg border bg-muted/50 px-3 py-2 text-sm no-underline hover:bg-muted">
                      <MessageSquare className="size-4 shrink-0" style={{ color: 'var(--write)' }} />
                      <span className="min-w-0 flex-1 truncate"><span className="text-muted-foreground">{current.page.kind === 'list' ? pt('List:') : pt('Post:')}</span> {current.page.title}</span>
                      <span className="text-xs text-muted-foreground uppercase">{current.locale}</span>
                      <ExternalLink className="size-3.5 text-muted-foreground" />
                    </a>
                  )}
                  {current.notify && current.status === 'pending' && <p className="mt-3 text-xs text-muted-foreground">{pt('The commenter asked to be emailed when the comment is approved.')}</p>}
                  {current.type === 'comment' && current.source && (
                    <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      <span>
                        {current.blocked ? pt('This source is blocked.') : (current.sameSource ?? 0) > 0 ? pt('{sameSource} more {sameSource|comment|comments} from the same source.', { sameSource: current.sameSource }) : pt('No other comments from this source.')}
                      </span>
                      <button type="button" onClick={() => toggleBlock(current)} className="inline-flex items-center gap-1 underline-offset-4 hover:text-foreground hover:underline">
                        <Ban className="size-3" />{current.blocked ? pt('Unblock') : pt('Block source')}
                      </button>
                    </p>
                  )}
                  {current.repliedAt && <p className="mt-3 text-xs text-read">{pt('You replied on {repliedAt}.', { repliedAt: full(current.repliedAt) })}</p>}

                  <p className="mt-5 text-[0.9375rem] leading-relaxed break-words whitespace-pre-line">{current.body}</p>
                </div>

                {replyOpen && (
                  <form className="border-t bg-muted/30 p-4 sm:px-5" onSubmit={(e) => { e.preventDefault(); submitReply(); }}>
                    <p className="mb-2 text-xs text-muted-foreground">
                      {current.type === 'comment'
                        ? pt('Your reply is published on the site as a comment with the author badge.') + (current.status === 'pending' ? pt(' This comment is approved as well.') : '')
                        : pt('Your reply is emailed to {email}; answers come back to you.', { email: current.email })}
                    </p>
                    <textarea
                      ref={replyRef}
                      value={reply}
                      onChange={(e) => {
                        setReplyText(e.target.value);
                        if (e.target.value.trim()) replyDrafts.current.set(current.key, e.target.value);
                        else replyDrafts.current.delete(current.key);
                      }}
                      aria-label={current.type === 'comment' ? pt('Reply to {name}', { name: current.name }) : pt('Reply to {name}', { name: current.name })}
                      lang={current.locale ?? defaultLocale()}
                      placeholder={current.type === 'comment' ? pt('Reply to {name}…', { name: current.name }) : pt('Your reply…')}
                      className="min-h-24 w-full resize-none rounded-md border border-input bg-card px-3 py-2 text-[0.9375rem] leading-relaxed shadow-xs outline-none [field-sizing:content] focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25"
                    />
                    <div className="mt-2 flex items-center gap-2">
                      <Button type="submit" size="sm" disabled={sending || reply.trim().length < 2}>
                        {sending && <Loader2 className="animate-spin" />}
                        {current.type === 'comment' ? (current.status === 'pending' ? pt('Approve and reply') : pt('Publish reply')) : pt('Send')}
                      </Button>
                      <Button type="button" size="sm" variant="ghost" onClick={() => setReplyOpen(false)}>{pt('Cancel')}</Button>
                      <span className="ms-auto hidden items-center gap-1 text-xs text-muted-foreground sm:flex"><Kbd>⌘</Kbd><Kbd>↵</Kbd> {pt('send')}</span>
                    </div>
                  </form>
                )}
              </>
            ) : (
              <div className="grid flex-1 place-items-center text-sm text-muted-foreground">{pt('Select an item.')}</div>
            )}
          </section>
        </div>
      )}

      <p className="mt-4 hidden flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground lg:flex">
        <span className="flex items-center gap-1"><Kbd>J</Kbd><Kbd>K</Kbd> {pt('navigate')}</span>
        <span className="flex items-center gap-1"><Kbd>E</Kbd> {pt('done')}</span>
        <span className="flex items-center gap-1"><Kbd>A</Kbd> {pt('approve')}</span>
        <span className="flex items-center gap-1"><Kbd>S</Kbd> {pt('spam')}</span>
        <span className="flex items-center gap-1"><Kbd>U</Kbd> {pt('read ##status')}</span>
        <span className="flex items-center gap-1"><Kbd>R</Kbd> {pt('reply')}</span>
        <span className="flex items-center gap-1"><Kbd>#</Kbd> {pt('delete')}</span>
      </p>

      <AlertDialog open={Boolean(confirmDelete)} onOpenChange={(o) => !o && setConfirmDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{lastDelete.current?.type === 'comment' ? pt('Delete this comment?') : pt('Delete this message?')}</AlertDialogTitle>
            <AlertDialogDescription>{pt('{v2} from {name} will be permanently deleted. This cannot be undone.{v3}', { name: lastDelete.current?.name, v2: lastDelete.current?.type === 'comment' ? pt('The comment') : pt('The message'), v3: lastDelete.current?.type === 'comment' && pt(' To hide it without deleting, use “Spam” or “Unpublish”.') })}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{pt('Cancel')}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => confirmDelete && remove(confirmDelete)}>{pt('Delete permanently')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={confirmEmpty > 0} onOpenChange={(o) => !o && setConfirmEmpty(0)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{pt('Empty the spam filter?')}</AlertDialogTitle>
            <AlertDialogDescription>{pt('{confirmEmpty} spam {confirmEmpty|comment|comments} will be permanently deleted. This cannot be undone.', { confirmEmpty })}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{pt('Cancel')}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={emptySpam}>{pt('Delete permanently')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
