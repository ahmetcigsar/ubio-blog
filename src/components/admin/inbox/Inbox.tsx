import { defaultLocale } from '@/lib/locale';
import { pt } from '@/lib/pt';
import { api } from '@/components/admin/api';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlarmClock, ArrowLeft, Ban, Check, CheckCheck, ChevronDown, ExternalLink, Loader2, Mail, MailCheck, MailOpen, MessageSquare, Search, ShieldAlert, Star, StickyNote, Trash2, UserRound, X,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/admin/ui/button';
import { Kbd } from '@/components/admin/ui/kbd';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/admin/ui/alert-dialog';
import { SwipeRow } from '@/components/admin/SwipeRow';
import { cn } from '@/lib/utils';
import type { InboxNotices } from '@/lib/server/inbox-digest';
import { writeInboxFilter } from '../../../lib/inbox-filter';
import { Actions } from './Actions';
import { Composer } from './Composer';
import { CommentThread, MessageThread } from './Conversation';
import { chipsOf, FilterChips, FilterMenu } from './FilterMenu';
import { Note } from './Note';
import { Notices } from './Notices';
import { PersonCard } from './PersonCard';
import { SnoozeMenu } from './SnoozeMenu';
import { TemplateDialog } from './Templates';
import {
  ago, applies, DONE_LABEL, dotOf, draftKey, full, initial, isOpen, isSnoozed, patchOf, readDraft, refsOf, samePerson, SPAM_REASON, STATUS, tone, typing, undoOf, VIEWS, when, writeDraft,
  type ConversationMessage, type InboxAction, type InboxCounts, type InboxFacets, type InboxFilter, type InboxItem, type InboxView, type MessageReply, type ReplyTemplate, type Step, type Thread,
} from './shared';

const POLL_MS = 30_000;
const UNDO_MS = 6_000;
const URL_API = '/api/admin/inbox';
const WIDE = '(min-width: 64rem)';

interface ListResponse { items: InboxItem[]; more?: boolean; cursor?: string | null; counts: InboxCounts; now: string }
interface ActOpts { advance?: boolean; quiet?: boolean; until?: string }

const rank = (t: InboxItem['type']) => (t === 'comment' ? 0 : 1);
const byDate = (a: InboxItem, b: InboxItem) => b.sortAt.localeCompare(a.sortAt) || rank(a.type) - rank(b.type) || b.id - a.id;
/** Aramada ve kaynak listesinde görünüm uygulanmaz: spam dahil her yere bakılır. */
const query = (f: InboxFilter) => writeInboxFilter(f.q || f.source ? { ...f, view: undefined } : f);

function useWide() {
  const [wide, setWide] = useState(true);
  useEffect(() => {
    const m = window.matchMedia(WIDE);
    const on = () => setWide(m.matches);
    on();
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return wide;
}

/**
 * Yorumlar ve mesajlar tek listede; aynı kişinin mesajları tek satırdır. Geniş ekranda iki panel, telefonda liste → tam ekran ayrıntı.
 * Klavye: j/k gezin, x seç (Shift ile aralık), a onayla, r yanıtla, e bitti, h ertele, f yıldız, n not, u okundu/okunmadı, s spam, # sil, / ara.
 * Seçim varken a, s, u, e, f ve # seçilenlerin hepsine uygulanır.
 * Süzme sunucuda yapılır. İşlem gören öğe süzgeçten düşse de liste yeniden yüklenene kadar yerinde kalır; böylece liste altınızdan kaymaz.
 * Silme hemen gönderilmez: birkaç saniye "Geri al" bekler (sayfadan çıkılırsa o an gönderilir).
 */
export default function Inbox(props: {
  items: InboxItem[]; more: boolean; cursor: string | null; now: string; counts: InboxCounts; facets: InboxFacets; templates: ReplyTemplate[]; notices: InboxNotices; mailReady: boolean; initialFilter: InboxFilter; initialSelected?: string | null;
}) {
  const { facets, mailReady } = props;
  const wide = useWide();
  const [items, setItems] = useState(props.items);
  const [counts, setCounts] = useState(props.counts);
  const [more, setMore] = useState(props.more);
  const [cursor, setCursor] = useState(props.cursor);
  const [filter, setFilter] = useState<InboxFilter>(props.initialFilter);
  const [text, setText] = useState(props.initialFilter.q ?? '');
  const [sourceName, setSourceName] = useState('');
  const [loading, setLoading] = useState<'list' | 'more' | null>(null);
  const [selected, setSelected] = useState<string | null>(props.initialSelected ?? props.items[0]?.key ?? null);
  // Yöneticinin kendisinin açtığı öğe: listenin başında kendiliğinden gösterilen öğe okunmuş sayılmaz.
  const [opened, setOpened] = useState<string | null>(props.initialSelected ?? null);
  const [mobileDetail, setMobileDetail] = useState(Boolean(props.initialSelected));
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const anchor = useRef<string | null>(null);
  const [replyOpen, setReplyOpen] = useState(false);
  const [reply, setReplyText] = useState('');
  const [emailToo, setEmailToo] = useState(true);
  const [templates, setTemplates] = useState(props.templates);
  const [templateEdit, setTemplateEdit] = useState<'list' | 'save' | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [noting, setNoting] = useState(false);
  const [snoozeOpen, setSnoozeOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [confirmEmpty, setConfirmEmpty] = useState(0);
  const [dropReply, setDropReply] = useState<number | null>(null);
  const [forget, setForget] = useState<string | null>(null);
  const lastForget = useRef('');
  if (forget) lastForget.current = forget;
  const [threads, setThreads] = useState<Map<number, Thread>>(new Map());
  const [talks, setTalks] = useState<Map<number, ConversationMessage[]>>(new Map());
  const [personOpen, setPersonOpen] = useState(false);
  const [version, setVersion] = useState(0);
  const replyRef = useRef<HTMLTextAreaElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const pendingDelete = useRef<{ items: InboxItem[]; timer: ReturnType<typeof setTimeout> } | null>(null);
  const request = useRef(0);

  const current = useMemo(() => items.find((i) => i.key === selected) ?? null, [items, selected]);
  const targets = useMemo(() => items.filter((i) => checked.has(i.key)), [items, checked]);
  const view = filter.view ?? 'todo';
  const searching = Boolean(filter.q || filter.source);
  const locales = useMemo(() => [...new Set([defaultLocale() as string, ...facets.locales])], [facets]);

  // Menüdeki rozet ve sekme başlığı yapılacak işlerin sayısını göstersin.
  useEffect(() => {
    document.querySelectorAll<HTMLElement>('[data-gelen-sayac]').forEach((el) => {
      el.textContent = String(counts.open);
      el.hidden = counts.open === 0;
    });
    const base = document.title.replace(/^\(\d+\) /, '');
    document.title = counts.open ? `(${counts.open}) ${base}` : base;
  }, [counts.open]);

  // Seçili öğe listede yoksa ilki gösterilir (geniş ekranda ayrıntı hep dolu olsun).
  useEffect(() => {
    if (!current) setSelected(items[0]?.key ?? null);
  }, [current, items]);

  // Adres: süzgeç ve seçili öğe (sayfa yenilenince aynı yerden devam edilir).
  useEffect(() => {
    const p = writeInboxFilter(filter);
    if (opened) p.set('selected', opened);
    history.replaceState(history.state, '', `${location.pathname}?${p}`);
  }, [filter, opened]);

  const key = current ? draftKey(current) : '';
  useEffect(() => {
    const saved = key ? readDraft(key) : '';
    setReplyText(saved);
    setReplyOpen(Boolean(saved));
    setEditing(null);
    setNoting(false);
    setSnoozeOpen(false);
    setEmailToo(mailReady);
    if (selected) listRef.current?.querySelector(`[data-key="${selected}"]`)?.scrollIntoView({ block: 'nearest' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected]);

  // --- Konuşma ve yazışma ---

  const rootId = current?.type === 'comment' ? current.parentId ?? current.id : 0;
  const thread = rootId ? threads.get(rootId) : undefined;
  const talk = current?.type === 'message' ? talks.get(current.id) : undefined;
  const loadThread = useCallback((id: number) => api<Thread>(`${URL_API}?thread=${id}`).then((t) => setThreads((m) => new Map(m).set(t.root.id, t))).catch(() => {}), []);
  const loadTalk = useCallback((id: number) => api<{ messages: ConversationMessage[] }>(`${URL_API}?conversation=${id}`).then((r) => setTalks((m) => new Map(m).set(id, r.messages))).catch(() => {}), []);
  const currentId = current?.id;
  const currentType = current?.type;
  const isMention = Boolean(current?.mention);
  useEffect(() => {
    if (!currentId) return;
    if (currentType === 'message') { if (!talk) void loadTalk(currentId); } else if (!isMention && !thread) void loadThread(currentId);
  }, [currentId, currentType, isMention, talk, thread, loadTalk, loadThread]);

  // Gönderilmekte olan yanıtın sonucu: giderek seyrekleşen aralıklarla sorulur.
  const waiting = talk?.some((m) => m.replies.some((r) => r.status === 'sending')) || [thread?.root, ...(thread?.replies ?? [])].some((r) => r?.mailStatus === 'sending');
  const tries = useRef(0);
  useEffect(() => { tries.current = 0; }, [selected]);
  useEffect(() => {
    if (!waiting || !currentId) return;
    const t = setTimeout(() => {
      tries.current++;
      void (currentType === 'message' ? loadTalk(currentId) : loadThread(currentId));
    }, Math.min(30_000, 2_000 * 2 ** tries.current));
    return () => clearTimeout(t);
  }, [waiting, talk, thread, currentId, currentType, loadTalk, loadThread]);

  // --- Liste: süzgeç, arama, sayfalar ---

  const load = useCallback(async (f: InboxFilter) => {
    const mine = ++request.current;
    setFilter(f);
    setChecked(new Set());
    setOpened(null);
    setLoading('list');
    try {
      const res = await api<ListResponse>(`${URL_API}?${query(f)}`);
      if (mine !== request.current) return;
      const gone = new Set(pendingDelete.current?.items.map((i) => i.key));
      setItems(res.items.filter((i) => !gone.has(i.key)));
      setSelected(res.items[0]?.key ?? null);
      setMore(Boolean(res.more));
      setCursor(res.cursor ?? null);
      setCounts(res.counts);
      since.current = res.now;
      listRef.current?.scrollTo({ top: 0 });
    } catch (e) {
      if (mine === request.current) toast.error((e as Error).message);
    } finally {
      if (mine === request.current) setLoading(null);
    }
  }, []);

  const changeView = (v: InboxView) => {
    setText('');
    // Görünüm değişince arama ve kaynak kalkar, öteki süzgeçler kalır.
    void load({ ...filter, q: undefined, source: undefined, view: v });
  };
  const narrow = (patch: Partial<InboxFilter>) => void load({ ...filter, ...patch });
  const search = (raw: string) => {
    const q = raw.trim();
    if (q.length < 2) {
      if (searching) void load({ ...filter, q: undefined, source: undefined });
      return;
    }
    void load({ ...filter, q, source: undefined });
  };
  const clearSearch = () => {
    setText('');
    void load({ ...filter, q: undefined, source: undefined });
  };
  const searchFor = (q: string) => {
    setText(q);
    setPersonOpen(false);
    closeDetail();
    void load({ view, q });
  };

  const loadMore = async () => {
    if (!cursor) return;
    const mine = request.current;
    setLoading('more');
    try {
      const p = query(filter);
      p.set('before', cursor);
      const res = await api<ListResponse>(`${URL_API}?${p}`);
      if (mine !== request.current) return;
      setItems((all) => {
        const known = new Set(all.map((i) => i.key));
        return [...all, ...res.items.filter((i) => !known.has(i.key))];
      });
      setMore(Boolean(res.more) && res.cursor !== cursor);
      setCursor(res.cursor ?? null);
      setCounts(res.counts);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      if (mine === request.current) setLoading(null);
    }
  };

  // --- Canlı güncelleme ---

  const since = useRef(props.now);
  const live = useRef({ filter, searching, items });
  live.current = { filter, searching, items };
  useEffect(() => {
    const poll = async () => {
      if (document.visibilityState !== 'visible') return;
      const mine = request.current;
      try {
        const p = query(live.current.filter);
        p.set('since', since.current);
        const res = await api<ListResponse>(`${URL_API}?${p}`);
        if (mine !== request.current) return;
        setCounts(res.counts);
        since.current = res.now;
        // Arama açıkken liste değişmez.
        if (live.current.searching) return;
        const known = new Map(live.current.items.map((i) => [i.key, i]));
        const gone = new Set(pendingDelete.current?.items.map((i) => i.key));
        // Ertelemeden dönen öğe listede (ertelenmiş hâliyle) duruyor olabilir.
        const added = res.items.filter((i) => !gone.has(i.key) && (!known.has(i.key) || known.get(i.key)!.sortAt !== i.sortAt));
        if (!added.length) return;
        const keys = new Set(added.map((i) => i.key));
        setItems((all) => [...added, ...all.filter((i) => !keys.has(i.key) && (live.current.filter.view === 'spam' || !added.some((a) => samePerson(a, i))))].sort(byDate));
        // Açık yazışmaya yeni mesaj geldiyse seçim yeni satıra geçer.
        setSelected((s) => {
          const old = s ? known.get(s) : undefined;
          return (old && !keys.has(old.key) && added.find((a) => samePerson(a, old))?.key) || s;
        });
        toast(pt('{n} new {n|item|items} in the inbox', { n: added.length }));
      } catch {
        // Bağlantı yoksa bir sonraki turda yeniden denenir.
      }
    };
    const t = setInterval(poll, POLL_MS);
    const onVisible = () => document.visibilityState === 'visible' && void poll();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  // --- Gezinme ---

  // Telefonda ayrıntı geçmişe yazılır: geri tuşu sayfadan çıkmak yerine listeye döndürür.
  const openDetail = () => {
    if (wide || mobileDetail) return;
    history.pushState({ inboxDetail: true }, '', location.href);
    setMobileDetail(true);
  };
  const closeDetail = () => {
    if (!mobileDetail) return;
    if ((history.state as { inboxDetail?: boolean } | null)?.inboxDetail) history.back();
    else setMobileDetail(false);
  };
  useEffect(() => {
    const onPop = () => setMobileDetail(false);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const fullscreen = mobileDetail && !wide && Boolean(current);
  useEffect(() => {
    if (!fullscreen) return;
    document.documentElement.style.overflow = 'hidden';
    return () => void (document.documentElement.style.overflow = '');
  }, [fullscreen]);

  const select = (k: string) => {
    setSelected(k);
    setOpened(k);
  };
  const move = (delta: number) => {
    if (!items.length) return;
    const i = Math.max(0, items.findIndex((x) => x.key === selected));
    select(items[Math.min(items.length - 1, Math.max(0, i + delta))]!.key);
  };
  /** Sıradaki yapılacak işe geçer: önce aşağıdakiler, yoksa yukarıdakiler. Kalmadıysa telefonda listeye dönülür. */
  const advance = (skip: Set<string>) => {
    const i = items.findIndex((x) => skip.has(x.key));
    const free = (x: InboxItem) => !skip.has(x.key) && (view === 'todo' && !searching ? isOpen(x) : true);
    const next = items.slice(i + 1).find(free) ?? items.slice(0, Math.max(0, i)).findLast(free);
    if (next) select(next.key);
    else closeDetail();
  };

  // --- İşlemler ---

  const patch = (keys: Set<string>, fn: (i: InboxItem) => InboxItem) => setItems((all) => all.map((i) => (keys.has(i.key) ? fn(i) : i)));
  const replace = (next: InboxItem) => patch(new Set([next.key]), () => next);

  const post = async (json: Record<string, unknown>) => {
    const res = await api<{ counts?: InboxCounts; reply?: MessageReply; done?: number }>(URL_API, { method: 'POST', json });
    if (res.counts) setCounts(res.counts);
    setVersion((v) => v + 1);
    return res;
  };
  const one = (i: InboxItem) => ({ type: i.type, id: i.id });

  /** Bir ya da birden çok öğeye işlem: önce ekranda, sonra sunucuda; hata olursa geri alınır. "Geri al" önceki duruma döndürür. */
  const apply = async (list: InboxItem[], action: InboxAction, opts: ActOpts = {}) => {
    const fits = list.filter((i) => applies(i, action) && patchOf(i, action, opts.until));
    if (!fits.length) return void (opts.quiet || toast(pt('This action does not apply to the selected items.')));
    const before = new Map(fits.map((i) => [i.key, i]));
    const keys = new Set(before.keys());
    const restore = () => patch(keys, (i) => before.get(i.key) ?? i);
    patch(keys, (i) => ({ ...i, ...patchOf(i, action, opts.until) }));
    if (opts.advance) advance(keys);
    try {
      await post({ items: fits.flatMap((i) => refsOf(i, action)), action, until: opts.until });
      if (opts.quiet) return;
      // Aynı işlemle geri dönenler tek istekte birleşir; sıra korunur (önce "yanıt bekliyor", sonra "okunmadı").
      const steps = new Map<string, Step>();
      for (const s of fits.flatMap((i) => undoOf(i, action))) {
        const k = `${s.action} ${s.until ?? ''}`;
        steps.set(k, steps.has(k) ? { ...s, items: [...steps.get(k)!.items, ...s.items] } : s);
      }
      const label = fits.length > 1 ? pt('{n} {n|item|items} updated', { n: fits.length })
        : action === 'snooze' ? pt('Snoozed until {when}', { when: when(opts.until!) })
        : action === 'approve' && fits[0]!.asks ? pt('Comment approved; it stays in To do until you reply') : DONE_LABEL[action];
      if (!label) return;
      toast(label, steps.size ? {
        duration: UNDO_MS,
        action: {
          label: pt('Undo'),
          onClick: async () => {
            restore();
            try {
              for (const s of steps.values()) await post({ items: s.items, action: s.action, until: s.until });
            } catch {
              toast.error(pt('Could not be undone.'));
            }
          },
        },
      } : undefined);
    } catch (e) {
      restore();
      toast.error((e as Error).message);
    }
  };
  const act = (item: InboxItem, action: InboxAction, opts?: ActOpts) => void apply([item], action, opts);
  const actMany = (action: InboxAction, opts?: ActOpts) => {
    setChecked(new Set());
    void apply(targets, action, opts);
  };

  /** Bekleyen silmeyi hemen gönderir (yeni bir silme ya da sayfadan çıkış). */
  const flushDelete = (keepalive = false) => {
    const p = pendingDelete.current;
    if (!p) return;
    clearTimeout(p.timer);
    pendingDelete.current = null;
    const json = { items: p.items.flatMap((i) => refsOf(i, 'delete')), action: 'delete' };
    if (keepalive) void fetch(URL_API, { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(json) });
    else post(json).catch((e: Error) => toast.error(e.message));
  };
  useEffect(() => {
    const onHide = () => flushDelete(true);
    window.addEventListener('pagehide', onHide);
    return () => window.removeEventListener('pagehide', onHide);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const remove = (gone: InboxItem[]) => {
    if (!gone.length) return;
    flushDelete();
    const keys = new Set(gone.map((i) => i.key));
    if (current && keys.has(current.key)) advance(keys);
    setItems((all) => all.filter((i) => !keys.has(i.key)));
    setChecked(new Set());
    const timer = setTimeout(() => flushDelete(), UNDO_MS);
    pendingDelete.current = { items: gone, timer };
    const count = gone.reduce((n, i) => n + refsOf(i, 'delete').length, 0);
    toast(gone.length > 1 ? pt('{n} {n|item|items} deleted', { n: gone.length }) : gone[0]!.type === 'comment' ? pt('Comment deleted') : count > 1 ? pt('Conversation deleted ({n} {n|message|messages})', { n: count }) : pt('Message deleted'), {
      duration: UNDO_MS,
      action: {
        label: pt('Undo'),
        onClick: () => {
          if (pendingDelete.current?.timer !== timer) return toast.error(pt('Could not be undone.'));
          clearTimeout(timer);
          pendingDelete.current = null;
          setItems((all) => [...all.filter((i) => !keys.has(i.key)), ...gone].sort(byDate));
        },
      },
    });
  };

  const toggleBlock = async (item: InboxItem) => {
    const block = !item.blocked;
    try {
      await post({ ...one(item), action: block ? 'block' : 'unblock' });
      const hit = new Set(items.filter((i) => i.source && i.source === item.source).map((i) => i.key));
      patch(hit, (i) => ({ ...i, blocked: block, ...(block && (i.status === 'pending' || i.status === 'unread') ? { status: 'spam' as const, spamReason: 'blocked' as const, unanswered: false } : {}) }));
      toast(block ? pt('Source blocked: its future comments and messages go straight to spam') : pt('Block removed'));
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const emptySpam = async () => {
    setConfirmEmpty(0);
    try {
      await post({ type: 'comment', id: 0, action: 'empty-spam' });
      toast(pt('Spam emptied'));
      void load(filter);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const forgetPerson = async (email: string) => {
    setForget(null);
    try {
      const res = await api<{ comments: number; messages: number }>(URL_API, { method: 'POST', json: { action: 'forget', email } });
      setPersonOpen(false);
      closeDetail();
      toast(pt('Deleted: {c} {c|comment|comments} and {m} {m|message|messages}', { c: res.comments, m: res.messages }));
      void load(filter);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const setReply = (item: InboxItem, value: string) => {
    setReplyText(value);
    writeDraft(draftKey(item), value);
  };

  const submitReply = async () => {
    if (!current || reply.trim().length < 2 || sending) return;
    const target = current;
    const byMail = target.type === 'comment' && Boolean(target.email) && mailReady && emailToo;
    setSending(true);
    try {
      const res = await post({ ...one(target), action: 'reply', text: reply, email: byMail });
      const now = res.reply?.createdAt ?? new Date().toISOString();
      if (target.type === 'comment') {
        const root = target.parentId ?? target.id;
        // Yanıt konuşmanın tamamını yanıtlar.
        setItems((all) => all.map((i) => (i.key === target.key ? { ...i, status: 'approved', unseen: false, unanswered: false, asks: false, authorReplied: true, snoozedUntil: null }
          : i.type === 'comment' && (i.parentId ?? i.id) === root ? { ...i, unanswered: false, asks: false } : i)));
        void loadThread(target.id);
      } else {
        replace({ ...target, status: 'read', unanswered: false, repliedAt: now, snoozedUntil: null, replies: [...(target.replies ?? []), ...(res.reply ? [res.reply] : [])], group: target.group?.map((g) => ({ ...g, read: true, unanswered: false })) });
        void loadTalk(target.id);
      }
      writeDraft(draftKey(target), '');
      setReplyText('');
      setReplyOpen(false);
      toast.success(target.type === 'comment' ? (byMail ? pt('Your reply was published on the site and is being emailed to {name}', { name: target.name }) : pt('Your reply was published on the site')) : pt('Your reply to {email} is on its way', { email: target.email }));
      // Yapılacaklarda sıradaki işe geçilir; gönderilemeyen yanıt yapılacaklara geri döner.
      if (view === 'todo' && !searching) advance(new Set([target.key]));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSending(false);
    }
  };

  const retryReply = async (replyId: number) => {
    if (!current) return;
    const target = current;
    try {
      await post({ ...one(target), action: 'retry', replyId });
      tries.current = 0;
      await (target.type === 'message' ? loadTalk(target.id) : loadThread(target.id));
      if (target.type === 'message') patch(new Set([target.key]), (i) => ({ ...i, unanswered: false, repliedAt: i.repliedAt ?? new Date().toISOString() }));
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  /** Konuşmadaki kendi yanıtımızı düzeltir. */
  const saveOwn = async (id: number, body: string) => {
    try {
      await post({ type: 'comment', id, action: 'edit', text: body });
      if (current) await loadThread(current.id);
      toast(pt('Reply updated'));
      return true;
    } catch (e) {
      toast.error((e as Error).message);
      return false;
    }
  };
  const deleteOwn = async (id: number) => {
    setDropReply(null);
    try {
      await post({ type: 'comment', id, action: 'delete' });
      if (current) await loadThread(current.id);
      toast(pt('Reply deleted'));
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const saveEdit = async () => {
    if (!current || editing === null) return;
    const body = editing.trim();
    if (body.length < 2) return;
    setSending(true);
    try {
      await post({ ...one(current), action: 'edit', text: body });
      replace({ ...current, body, editedAt: new Date().toISOString() });
      setEditing(null);
      toast(pt('Comment updated'));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSending(false);
    }
  };

  const saveNote = async (value: string) => {
    if (!current) return;
    const target = current;
    const note = value.trim() || null;
    setNoting(false);
    if (note === target.note) return;
    patch(new Set([target.key]), (i) => ({ ...i, note }));
    try {
      await post({ ...one(target), action: 'note', text: value });
    } catch (e) {
      patch(new Set([target.key]), (i) => ({ ...i, note: target.note }));
      toast.error((e as Error).message);
    }
  };

  const applyTemplate = (t: ReplyTemplate) => {
    if (!current) return;
    const body = t.body.replaceAll('{name}', current.name.split(/\s+/)[0] ?? current.name);
    setReply(current, reply.trim() ? `${reply.trimEnd()}\n\n${body}` : body);
    setTimeout(() => replyRef.current?.focus());
  };
  const openReply = () => {
    setReplyOpen(true);
    setEditing(null);
    setTimeout(() => replyRef.current?.focus());
  };

  /** Kişi kartındaki bir kayda gider; listede yoksa en üste eklenir. */
  const openKey = async (k: string) => {
    if (items.some((i) => i.key === k)) return select(k);
    try {
      const { item } = await api<{ item: InboxItem }>(`${URL_API}?item=${encodeURIComponent(k)}`);
      setItems((all) => [item, ...all.filter((i) => i.key !== item.key)]);
      select(item.key);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  // Yöneticinin açtığı mesaj okundu, yorum görüldü sayılır (sessizce).
  useEffect(() => {
    if (!current || opened !== current.key || !(wide || mobileDetail)) return;
    const action: InboxAction | null = current.type === 'message' && current.status === 'unread' ? 'read' : current.unseen ? 'seen' : null;
    if (!action) return;
    const t = setTimeout(() => act(current, action, { quiet: true }), 800);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, opened, wide, mobileDetail]);

  /** "Bitti": yorumu onayla ya da görüldü say, yanıt bekleyeni kapat; sonra sıradakine geç. */
  const done = (item: InboxItem) => {
    if (item.type === 'comment' && item.status === 'pending') act(item, 'approve', { advance: true });
    else if (item.unanswered) act(item, 'close', { advance: true });
    else if (item.unseen) act(item, 'seen', { advance: true, quiet: true });
    else if (item.status === 'unread') act(item, 'read', { advance: true });
    else advance(new Set([item.key]));
  };
  /** Seçilenlerin "Bitti"si: bekleyen yorumlar onaylanır, geri kalanlar kapatılır. */
  const doneMany = () => {
    const pending = targets.filter((i) => i.status === 'pending');
    const rest = targets.filter((i) => i.status !== 'pending' && i.status !== 'spam');
    setChecked(new Set());
    if (pending.length) void apply(pending, 'approve');
    if (rest.length) void apply(rest, 'close');
  };

  const toggleCheck = (k: string, range: boolean) => {
    const keys = items.map((i) => i.key);
    const next = new Set(checked);
    const a = range && anchor.current ? keys.indexOf(anchor.current) : -1;
    const b = keys.indexOf(k);
    if (a >= 0 && b >= 0) for (const x of keys.slice(Math.min(a, b), Math.max(a, b) + 1)) next.add(x);
    else if (!next.delete(k)) next.add(k);
    anchor.current = k;
    setChecked(next);
  };

  // İşlevler her çizimde yenilenir: dinleyici bir kez kurulur, en güncel hâli çağırır.
  const onKey = useRef<(e: KeyboardEvent) => void>(() => {});
  onKey.current = (e) => {
    if (e.defaultPrevented || document.querySelector('[role="menu"], [role="dialog"], [role="alertdialog"]')) return;
    if (typing(e.target) || e.metaKey || e.ctrlKey || e.altKey) {
      if (e.key === 'Escape' && typing(e.target)) {
        (e.target as HTMLElement).blur();
        if (editing !== null) setEditing(null);
        else if (e.target === replyRef.current) setReplyOpen(false);
      }
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        if (editing !== null) { e.preventDefault(); void saveEdit(); } else if (replyOpen && e.target === replyRef.current) { e.preventDefault(); void submitReply(); }
      }
      return;
    }
    const k = e.key;
    const many = targets.length > 0;
    const run = (fn: () => void) => { e.preventDefault(); fn(); };
    if (k === 'j' || k === 'ArrowDown') run(() => move(1));
    else if (k === 'k' || k === 'ArrowUp') run(() => move(-1));
    else if (k === '/') run(() => searchRef.current?.focus());
    else if (k === 'Escape' && many) setChecked(new Set());
    else if (k === 'Escape' && mobileDetail && !wide) closeDetail();
    else if (k === 'Escape' && searching) clearSearch();
    else if (many && k === 'a') actMany('approve');
    else if (many && k === 's') actMany('spam');
    else if (many && k === 'u') actMany(targets.some((i) => i.status === 'unread') ? 'read' : 'unread');
    else if (many && k === 'f') actMany(targets.every((i) => i.starred) ? 'unstar' : 'star');
    else if (many && k === 'e') doneMany();
    else if (many && (k === '#' || k === 'Delete')) run(() => remove(targets));
    else if (!current) return;
    else if (k === 'x') run(() => toggleCheck(current.key, e.shiftKey));
    else if (k === 'a' && current.type === 'comment' && current.status !== 'approved') act(current, 'approve', { advance: true });
    else if (k === 's' && current.status !== 'spam') act(current, 'spam', { advance: true });
    else if (k === 'u' && current.type === 'message' && current.status !== 'spam') act(current, current.status === 'unread' ? 'read' : 'unread');
    else if (k === 'f') act(current, current.starred ? 'unstar' : 'star');
    else if (k === 'e' && current.status !== 'spam') done(current);
    else if (k === 'h' && current.status !== 'spam') run(() => setSnoozeOpen(true));
    else if (k === 'n') run(() => setNoting(true));
    else if (k === 'r' && current.status !== 'spam') run(openReply);
    else if (k === '#' || k === 'Delete') run(() => remove([current]));
    else if (k === 'Enter' && document.activeElement === document.body) { select(current.key); openDetail(); }
  };
  useEffect(() => {
    const on = (e: KeyboardEvent) => onKey.current(e);
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, []);

  const allChecked = items.length > 0 && items.every((i) => checked.has(i.key));
  const filtered = chipsOf(filter, facets).length > 0;
  const tabs = VIEWS.filter((v) => !v.optional || counts[v.count!] > 0 || view === v.key);

  const line = (i: InboxItem) => {
    const n = i.group?.length ?? 1;
    const state = i.unanswered ? (i.type === 'comment' ? pt('awaiting a reply') : null) : i.type === 'comment' ? (i.authorReplied ? pt('answered') : null) : i.repliedAt ? pt('answered') : i.closed ? pt('no reply needed') : null;
    return i.type === 'comment'
      ? [i.page ? pt('Comment · {title}', { title: i.page.title }) : pt('Comment'), state].filter(Boolean).join(' · ')
      : [i.topic ? pt('Message · {topic}', { topic: i.topic }) : pt('Message'), n > 1 && pt('{n} {n|message|messages}', { n }), state].filter(Boolean).join(' · ');
  };

  const actions = current && (
    <Actions
      item={current} wide={wide} snoozeOpen={snoozeOpen} onSnoozeOpen={setSnoozeOpen}
      onAct={(action, opts) => act(current, action, opts)} onReply={openReply} onNote={() => setNoting(true)} onRemove={() => remove([current])}
      onEdit={() => { setEditing(current.body); setReplyOpen(false); }}
    />
  );

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <nav className="filters !mb-0" aria-label={pt('View')}>
          {tabs.map((v) => {
            const n = v.count ? counts[v.count] : 0;
            return (
              <a key={v.key} href={`?view=${v.key}`} aria-current={!searching && view === v.key ? 'true' : undefined} onClick={(e) => { e.preventDefault(); changeView(v.key); }}>
                {v.label}
                {n > 0 && <span className={cn('tnum ms-1.5 text-xs', v.key === 'todo' ? 'font-semibold text-watch' : 'text-muted-foreground')}>{n}</span>}
              </a>
            );
          })}
        </nav>
        <FilterMenu filter={filter} facets={facets} onChange={narrow} />
        <Notices initial={props.notices} />
        <form role="search" className="relative ms-auto w-full sm:w-64" onSubmit={(e) => { e.preventDefault(); search(text); }}>
          {loading === 'list' ? <Loader2 className="pointer-events-none absolute start-2.5 top-1/2 size-4 -translate-y-1/2 animate-spin text-muted-foreground" /> : <Search className="pointer-events-none absolute start-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />}
          <input
            ref={searchRef}
            type="search"
            value={text}
            onChange={(e) => { setText(e.target.value); if (!e.target.value && searching) clearSearch(); }}
            placeholder={pt('Search name, email or text')}
            aria-label={pt('Search the inbox')}
            className="input h-9 w-full ps-8"
          />
        </form>
      </div>
      <FilterChips filter={filter} facets={facets} onChange={narrow} />

      {searching && (
        <p className="mb-3 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          {filter.source ? pt('Everything from the same source as {name}', { name: sourceName }) : more ? pt('Results for “{q}”', { q: filter.q }) : pt('{n} {n|result|results} for “{q}”', { n: items.length, q: filter.q })}
          <Button size="sm" variant="ghost" onClick={clearSearch}><X />{pt('Clear search')}</Button>
        </p>
      )}

      {!searching && view === 'spam' && counts.spam > 0 && (
        <p className="mb-3 flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
          {pt('Comments and messages marked as spam are not published and send no notification.')}
          <Button size="sm" variant="outline" className="text-destructive hover:text-destructive" onClick={() => setConfirmEmpty(counts.spam)}><Trash2 />{pt('Empty spam')}</Button>
        </p>
      )}

      {targets.length > 0 && (
        <div className="sticky top-2 z-10 mb-3 flex flex-wrap items-center gap-1 rounded-xl border bg-card px-3 py-2 shadow-tile">
          <span className="me-2 text-sm font-medium">{pt('{n} selected', { n: targets.length })}</span>
          <Button size="sm" variant="ghost" onClick={() => actMany('approve')}><Check />{pt('Approve')}</Button>
          <Button size="sm" variant="ghost" onClick={() => actMany('read')}><MailOpen />{pt('Mark as read')}</Button>
          <Button size="sm" variant="ghost" onClick={() => actMany('close')}><MailCheck />{pt('No reply needed')}</Button>
          <SnoozeMenu snoozed={targets.some(isSnoozed)} onSnooze={(until) => actMany('snooze', { until })} onWake={() => actMany('unsnooze')}>
            <Button size="sm" variant="ghost"><AlarmClock />{pt('Snooze')}</Button>
          </SnoozeMenu>
          <Button size="sm" variant="ghost" onClick={() => actMany(targets.every((i) => i.starred) ? 'unstar' : 'star')}><Star />{pt('Star')}</Button>
          <Button size="sm" variant="ghost" onClick={() => actMany('spam')}><ShieldAlert />{pt('Spam')}</Button>
          <Button size="sm" variant="ghost" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => remove(targets)}><Trash2 />{pt('Delete')}</Button>
          <Button size="icon-sm" variant="ghost" className="ms-auto" onClick={() => setChecked(new Set())} aria-label={pt('Clear selection')}><X /></Button>
        </div>
      )}

      {items.length === 0 ? (
        <div className="grid place-items-center rounded-2xl border border-dashed px-6 py-20 text-center" aria-busy={loading === 'list'}>
          {loading === 'list' ? <Loader2 className="size-7 animate-spin text-muted-foreground" /> : (
            <>
              <CheckCheck className="size-9 text-read" />
              <p className="mt-3 font-medium">{searching ? pt('No results') : filtered ? pt('Nothing matches this filter') : view === 'todo' ? pt('All done') : view === 'snoozed' ? pt('Nothing is snoozed') : view === 'spam' ? pt('No spam') : pt('Your inbox is empty')}</p>
              <p className="mt-1 text-sm text-muted-foreground">{searching ? pt('Try another word or an email address.') : filtered ? pt('Choose another filter.') : view === 'todo' ? pt('Nothing is waiting for approval or a reply. New comments and messages appear here.') : view === 'snoozed' ? pt('Snoozed items wait here and return to To do when their time comes.') : pt('New comments and messages appear here.')}</p>
            </>
          )}
        </div>
      ) : (
        <div className={cn('grid gap-4 transition-opacity lg:h-[calc(100dvh-15rem)] lg:min-h-[28rem] lg:grid-cols-[minmax(18rem,24rem)_minmax(0,1fr)]', loading === 'list' && 'opacity-60')} aria-busy={loading === 'list'}>
          {/* Liste */}
          <div className="flex min-h-0 flex-col overflow-hidden rounded-2xl border bg-card shadow-tile">
            <label className="flex items-center gap-3 border-b px-4 py-2 text-xs text-muted-foreground">
              <input type="checkbox" checked={allChecked} onChange={() => setChecked(allChecked ? new Set() : new Set(items.map((i) => i.key)))} className="size-4 accent-[color:var(--write)] pointer-coarse:size-5" />
              {pt('Select all ({n})', { n: items.length })}
            </label>
            <ul ref={listRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain" aria-label={pt('Inbox')}>
              {items.map((i) => {
                const open = isOpen(i);
                const active = i.key === selected;
                const dot = dotOf(i);
                return (
                  <li key={i.key} data-key={i.key} className="border-b last:border-b-0">
                    {/* Telefonda sağa kaydırma onaylar (mesajda okundu/okunmadı), sola kaydırma spam'e gönderir. */}
                    <SwipeRow
                      right={i.type === 'comment'
                        ? (i.status !== 'approved' ? { label: pt('Approve'), tone: 'var(--read)', run: () => act(i, 'approve') } : undefined)
                        : i.status === 'spam' ? undefined : { label: i.status === 'unread' ? pt('Read ##status') : pt('Unread'), tone: 'var(--signal)', run: () => act(i, i.status === 'unread' ? 'read' : 'unread') }}
                      left={i.status !== 'spam' ? { label: pt('Spam'), tone: 'var(--destructive)', run: () => act(i, 'spam') } : undefined}
                    >
                      <div className={cn('relative flex w-full items-start transition-colors', active ? 'lg:bg-accent' : checked.has(i.key) ? 'bg-accent/60' : 'hover:bg-accent/50')}>
                        {active && <span className="absolute inset-y-2 start-0 hidden w-0.5 rounded-full lg:block" style={{ background: tone(i) }} />}
                        <label className="grid shrink-0 place-items-center py-4 ps-4 pe-1">
                          <input type="checkbox" checked={checked.has(i.key)} onChange={() => {}} onClick={(e) => toggleCheck(i.key, e.shiftKey)} aria-label={pt('Select {name}', { name: i.name })} className="size-4 accent-[color:var(--write)] pointer-coarse:size-5" />
                        </label>
                        <button type="button" aria-current={active ? 'true' : undefined} onClick={() => { select(i.key); openDetail(); }} className={cn('flex min-w-0 flex-1 gap-3 py-3.5 ps-2 pe-4 text-start', !open && 'opacity-65')}>
                          <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-full text-xs font-semibold" style={{ background: `color-mix(in srgb, ${tone(i)} 14%, transparent)`, color: tone(i) }}>
                            {i.type === 'message' ? <Mail className="size-3.5" /> : initial(i.name)}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center gap-1.5">
                              <span className={cn('truncate text-sm', open ? 'font-semibold' : 'font-medium')}>{i.name}</span>
                              {i.starred && <Star className="size-3.5 shrink-0 fill-caution text-caution" role="img" aria-label={pt('Starred')} />}
                              {i.note && <StickyNote className="size-3.5 shrink-0 text-muted-foreground" role="img" aria-label={pt('Has a note')} />}
                              <span className="ms-auto shrink-0 text-xs text-muted-foreground">{ago(i.createdAt)}</span>
                            </span>
                            <span className="block truncate text-xs text-muted-foreground">{line(i)}</span>
                            <span className="mt-0.5 line-clamp-2 text-[0.8125rem] text-muted-foreground/90">{i.body}</span>
                            {isSnoozed(i) && <span className="mt-1 flex items-center gap-1 text-xs text-signal"><AlarmClock className="size-3" />{when(i.snoozedUntil!)}</span>}
                          </span>
                          {dot && <span className="mt-2 size-2 shrink-0 rounded-full" style={{ background: dot.tone }} role="img" aria-label={dot.label} title={dot.label} />}
                        </button>
                      </div>
                    </SwipeRow>
                  </li>
                );
              })}
              {more && (
                <li className="p-3 text-center">
                  <Button size="sm" variant="ghost" onClick={loadMore} disabled={loading === 'more'}>{loading === 'more' ? <Loader2 className="animate-spin" /> : <ChevronDown />}{pt('Load older items')}</Button>
                </li>
              )}
            </ul>
          </div>

          {/* Ayrıntı: telefonda tam ekran, işlemler altta */}
          <section className={cn('flex min-h-0 flex-col overflow-hidden bg-card lg:rounded-2xl lg:border lg:shadow-tile', mobileDetail ? 'max-lg:fixed max-lg:inset-0 max-lg:z-40 max-lg:pt-[env(safe-area-inset-top)]' : 'max-lg:hidden')} aria-label={pt('Details')}>
            {current ? (
              <>
                <header className="flex items-center gap-2 border-b px-4 py-3 sm:px-5">
                  <Button variant="ghost" size="icon" className="-ms-2 size-10 lg:hidden" onClick={closeDetail} aria-label={pt('Back to the list')}><ArrowLeft className="rtl:rotate-180" /></Button>
                  <span className="flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium" style={{ color: STATUS[current.status].tone }}>
                    <span className="size-1.5 rounded-full" style={{ background: STATUS[current.status].tone }} />{STATUS[current.status].label}
                  </span>
                  {isSnoozed(current)
                    ? <span className="truncate rounded-full border px-2 py-0.5 text-xs text-signal">{pt('Snoozed until {when}', { when: when(current.snoozedUntil!) })}</span>
                    : current.unanswered ? <span className="truncate rounded-full border px-2 py-0.5 text-xs text-caution">{pt('Awaiting a reply')}</span>
                    : current.closed && !current.repliedAt && <span className="truncate rounded-full border px-2 py-0.5 text-xs text-muted-foreground">{pt('No reply needed')}</span>}
                  {wide && <div className="ms-auto flex items-center gap-1">{actions}</div>}
                </header>

                <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-5 sm:px-6">
                  <div className="flex items-start gap-3">
                    <span className="grid size-10 shrink-0 place-items-center rounded-full text-sm font-semibold" style={{ background: `color-mix(in srgb, ${tone(current)} 14%, transparent)`, color: tone(current) }}>
                      {initial(current.name)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <h2 className="flex items-center gap-1.5 text-base font-semibold"><span className="truncate">{current.name}</span>
                        <button type="button" onClick={() => act(current, current.starred ? 'unstar' : 'star')} aria-pressed={current.starred} aria-label={pt('Star')} title={pt('Star')} className="-m-1 p-1 text-muted-foreground hover:text-caution pointer-coarse:p-2"><Star className={cn('size-4', current.starred && 'fill-caution text-caution')} /></button>
                      </h2>
                      <p className="text-[0.8125rem] break-words text-muted-foreground">
                        {current.mention ? <a href={current.mention} target="_blank" rel="noopener noreferrer" className="hover:text-foreground">Webmention · {new URL(current.mention).hostname}</a> : current.email ? <a href={`mailto:${current.email}`} className="hover:text-foreground">{current.email}</a> : pt('No email')}
                        {' · '}{full(current.createdAt)}
                      </p>
                    </div>
                    {current.email && !current.mention && (
                      <Button size="sm" variant={personOpen ? 'secondary' : 'ghost'} onClick={() => setPersonOpen((o) => !o)} aria-expanded={personOpen}><UserRound />{pt('Person')}</Button>
                    )}
                  </div>

                  {personOpen && current.email && (
                    <div className="mt-4 rounded-xl border bg-muted/30 p-4">
                      <PersonCard email={current.email} version={version} onSearch={searchFor} onOpen={openKey} onForget={setForget} />
                    </div>
                  )}

                  <Note note={current.note} editing={noting} onEdit={setNoting} onSave={(v) => void saveNote(v)} />

                  {current.type === 'comment' && current.page && (
                    <a href={current.page.url} target="_blank" rel="noopener" className="mt-4 flex items-center gap-2 rounded-lg border bg-muted/50 px-3 py-2 text-sm no-underline hover:bg-muted">
                      <MessageSquare className="size-4 shrink-0" style={{ color: 'var(--write)' }} />
                      <span className="min-w-0 flex-1 truncate"><span className="text-muted-foreground">{pt('Post:')}</span> {current.page.title}</span>
                      <span className="text-xs text-muted-foreground uppercase">{current.locale}</span>
                      <ExternalLink className="size-3.5 text-muted-foreground" />
                    </a>
                  )}
                  {current.unseen && <p className="mt-3 text-xs text-muted-foreground">{pt('Published without waiting because the commenter was approved before.')}</p>}
                  {current.notify && current.status === 'pending' && <p className="mt-3 text-xs text-muted-foreground">{pt('The commenter asked to be emailed when the comment is approved.')}</p>}
                  {current.status === 'spam' && current.spamReason && <p className="mt-3 text-xs text-muted-foreground">{pt('Marked as spam because {reason}.', { reason: SPAM_REASON[current.spamReason] ?? current.spamReason })}</p>}

                  {current.type === 'message' ? <MessageThread key={current.key} item={current} messages={talk} onRetry={(id) => void retryReply(id)} /> : (
                    <CommentThread key={current.key} item={current} thread={thread} onSave={saveOwn} onDelete={setDropReply} onRetry={(id) => void retryReply(id)}>
                      {editing !== null ? (
                        <form className="mt-5" onSubmit={(e) => { e.preventDefault(); void saveEdit(); }}>
                          <textarea value={editing} onChange={(e) => setEditing(e.target.value)} autoFocus aria-label={pt('Comment text')} lang={current.locale ?? defaultLocale()} className="input min-h-32 w-full resize-none py-2 text-[0.9375rem] leading-relaxed [field-sizing:content]" />
                          <div className="mt-2 flex flex-wrap items-center gap-2">
                            <Button type="submit" size="sm" disabled={sending || editing.trim().length < 2}>{sending && <Loader2 className="animate-spin" />}{pt('Save')}</Button>
                            <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(null)}>{pt('Cancel')}</Button>
                            <span className="ms-auto text-xs text-muted-foreground">{pt('The change appears on the site at once.')}</span>
                          </div>
                        </form>
                      ) : <p className="mt-5 text-[0.9375rem] leading-relaxed break-words whitespace-pre-line">{current.body}</p>}
                      {current.editedAt && editing === null && <p className="mt-1 text-xs text-muted-foreground">{pt('Edited {when}', { when: ago(current.editedAt) })}</p>}
                    </CommentThread>
                  )}

                  {current.source && (
                    <p className="mt-6 flex flex-wrap items-center gap-x-3 gap-y-1 border-t pt-3 text-xs text-muted-foreground">
                      {current.blocked ? <span>{pt('This source is blocked.')}</span> : (current.sameSource ?? 0) > 0 ? (
                        <button type="button" className="underline-offset-4 hover:text-foreground hover:underline" onClick={() => { setText(''); setSourceName(current.name); closeDetail(); void load({ view, source: current.source! }); }}>
                          {pt('{sameSource} more from the same source.', { sameSource: current.sameSource })}
                        </button>
                      ) : <span>{pt('Nothing else from this source.')}</span>}
                      <button type="button" onClick={() => void toggleBlock(current)} className="inline-flex items-center gap-1 underline-offset-4 hover:text-foreground hover:underline pointer-coarse:py-2">
                        <Ban className="size-3" />{current.blocked ? pt('Unblock') : pt('Block source')}
                      </button>
                    </p>
                  )}
                </div>

                {replyOpen ? (
                  <Composer
                    item={current} text={reply} onText={(t) => setReply(current, t)} emailToo={emailToo} onEmailToo={setEmailToo} mailReady={mailReady} sending={sending} area={replyRef}
                    templates={templates} onUse={applyTemplate} onEditTemplates={(save) => setTemplateEdit(save ? 'save' : 'list')} onSubmit={() => void submitReply()} onCancel={() => setReplyOpen(false)}
                  />
                ) : !wide && <div className="flex items-stretch gap-1 border-t px-2 pt-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom))]">{actions}</div>}
              </>
            ) : (
              <div className="grid flex-1 place-items-center text-sm text-muted-foreground">{pt('Select an item.')}</div>
            )}
          </section>
        </div>
      )}

      <p className="mt-4 hidden flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground lg:flex">
        <span className="flex items-center gap-1"><Kbd>J</Kbd><Kbd>K</Kbd> {pt('navigate')}</span>
        <span className="flex items-center gap-1"><Kbd>X</Kbd> {pt('select')}</span>
        <span className="flex items-center gap-1"><Kbd>R</Kbd> {pt('reply')}</span>
        <span className="flex items-center gap-1"><Kbd>E</Kbd> {pt('done')}</span>
        <span className="flex items-center gap-1"><Kbd>A</Kbd> {pt('approve')}</span>
        <span className="flex items-center gap-1"><Kbd>H</Kbd> {pt('snooze')}</span>
        <span className="flex items-center gap-1"><Kbd>F</Kbd> {pt('star')}</span>
        <span className="flex items-center gap-1"><Kbd>N</Kbd> {pt('note')}</span>
        <span className="flex items-center gap-1"><Kbd>U</Kbd> {pt('read ##status')}</span>
        <span className="flex items-center gap-1"><Kbd>S</Kbd> {pt('spam')}</span>
        <span className="flex items-center gap-1"><Kbd>#</Kbd> {pt('delete')}</span>
        <span className="flex items-center gap-1"><Kbd>/</Kbd> {pt('search')}</span>
      </p>

      {templateEdit && (
        <TemplateDialog templates={templates} locales={locales} initial={templateEdit === 'save' ? { body: reply, locale: current?.locale ?? '' } : null} onClose={() => setTemplateEdit(null)} onChange={setTemplates} />
      )}
      <AlertDialog open={confirmEmpty > 0} onOpenChange={(o) => !o && setConfirmEmpty(0)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{pt('Empty the spam filter?')}</AlertDialogTitle>
            <AlertDialogDescription>{pt('{confirmEmpty} spam {confirmEmpty|item|items} will be permanently deleted. This cannot be undone.', { confirmEmpty })}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{pt('Cancel')}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => void emptySpam()}>{pt('Delete permanently')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={dropReply !== null} onOpenChange={(o) => !o && setDropReply(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{pt('Delete your reply?')}</AlertDialogTitle>
            <AlertDialogDescription>{pt('Your reply is removed from the site. This cannot be undone.')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{pt('Cancel')}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => dropReply !== null && void deleteOwn(dropReply)}>{pt('Delete')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={Boolean(forget)} onOpenChange={(o) => !o && setForget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{pt('Delete all data of {email}?', { email: lastForget.current })}</AlertDialogTitle>
            <AlertDialogDescription>{pt('All comments (with their replies), contact messages and the newsletter subscription of this address will be permanently deleted. Use this for a deletion request under KVKK or GDPR. This cannot be undone.')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{pt('Cancel')}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => forget && void forgetPerson(forget)}>{pt('Delete permanently')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
