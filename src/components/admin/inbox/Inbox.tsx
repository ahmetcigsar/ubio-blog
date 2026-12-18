import { defaultLocale } from '@/lib/locale';
import { pt } from '@/lib/pt';
import { api } from '@/components/admin/api';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft, Ban, BookmarkPlus, Check, CheckCheck, ChevronDown, CornerDownRight, ExternalLink, Inbox as InboxIcon, Loader2, Mail, MailCheck, MailOpen, MessageSquare,
  Pencil, Reply, Search, ShieldAlert, Trash2, Undo2, UserRound, X,
} from 'lucide-react';
import { toast } from 'sonner';
import type { ReplyTemplate, ThreadComment } from '@/lib/server/inbox';
import { Button } from '@/components/admin/ui/button';
import { Kbd } from '@/components/admin/ui/kbd';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/admin/ui/alert-dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/admin/ui/dropdown-menu';
import { SwipeRow } from '@/components/admin/SwipeRow';
import { cn } from '@/lib/utils';
import { PersonCard } from './PersonCard';
import { PushToggle } from './PushToggle';
import {
  ago, DONE_LABEL, dotOf, FILTERS, filterOf, full, initial, isOpen, isUnanswered, patchOf, SPAM_REASON, STATUS, tone, typing, undoOf,
  type Filter, type InboxAction, type InboxCounts, type InboxItem,
} from './shared';

const POLL_MS = 30_000;
const UNDO_MS = 6_000;
const URL_API = '/api/admin/inbox';

interface Thread { root: ThreadComment; replies: ThreadComment[] }
interface ListResponse { items: InboxItem[]; more?: boolean; cursor?: string | null; counts: InboxCounts }

const ref = (i: InboxItem) => ({ type: i.type, id: i.id });
const byDate = (a: InboxItem, b: InboxItem) => b.createdAt.localeCompare(a.createdAt) || (a.type === b.type ? 0 : a.type === 'comment' ? -1 : 1) || b.id - a.id;
const newestOf = (items: InboxItem[]) => items.reduce((a, i) => (i.createdAt > a ? i.createdAt : a), '');

/**
 * Yorumlar ve mesajlar tek listede. Geniş ekranda iki panel, telefonda liste → ayrıntı.
 * Klavye: j/k gezin, x seç (Shift ile aralık), a onayla, s spam, u okundu/okunmadı, r yanıtla, e bitti, # sil, / ara.
 * Seçim varken a, s, u, e ve # seçilenlerin hepsine uygulanır.
 * Bir öğe işlem görünce süzgeçten düşse de süzgeç değişene kadar listede kalır; böylece liste altınızdan kaymaz.
 * Silme hemen gönderilmez: birkaç saniye "Geri al" bekler (sayfadan çıkılırsa o an gönderilir).
 */
export default function Inbox({
  items: initialItems, more: initialMore, cursor: initialCursor, counts: initialCounts, templates: initialTemplates, initialFilter, initialSelected, initialQuery,
}: {
  items: InboxItem[]; more: boolean; cursor: string | null; counts: InboxCounts; templates: ReplyTemplate[]; initialFilter?: string | null; initialSelected?: string | null; initialQuery?: string | null;
}) {
  const [items, setItems] = useState(initialItems);
  const [counts, setCounts] = useState(initialCounts);
  const [more, setMore] = useState(initialMore);
  const [cursor, setCursor] = useState(initialCursor);
  const [loadingMore, setLoadingMore] = useState(false);
  const [filter, setFilter] = useState<Filter>(filterOf(initialFilter).key);
  // Arama ya da kaynak: sunucudan gelen sonuçlar listenin yerine geçer.
  const [query, setQuery] = useState(initialQuery ?? '');
  const [found, setFound] = useState<{ label: string; items: InboxItem[] } | null>(null);
  const [searching, setSearching] = useState(false);
  const [pageFilter, setPageFilter] = useState('');
  const [localeFilter, setLocaleFilter] = useState('');
  const [visible, setVisible] = useState<string[]>(() => {
    const keys = initialItems.filter(filterOf(initialFilter).match).map((i) => i.key);
    // E-postadaki ya da Özet'teki bağlantıyla açılan öğe süzgece uymasa da listede olsun.
    return initialSelected && !keys.includes(initialSelected) && initialItems.some((i) => i.key === initialSelected) ? [initialSelected, ...keys] : keys;
  });
  const [selected, setSelected] = useState<string | null>(initialSelected ?? null);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const anchor = useRef<string | null>(null);
  const [mobileDetail, setMobileDetail] = useState(Boolean(initialSelected));
  const [replyOpen, setReplyOpen] = useState(false);
  const [reply, setReplyText] = useState('');
  const [emailToo, setEmailToo] = useState(true);
  // Yarım kalan yanıtlar öğe başına saklanır: başka öğeye geçip dönünce kaybolmaz.
  const replyDrafts = useRef(new Map<string, string>());
  const [templates, setTemplates] = useState(initialTemplates);
  const [templateName, setTemplateName] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [confirmEmpty, setConfirmEmpty] = useState(0);
  const [forget, setForget] = useState<string | null>(null);
  const lastForget = useRef('');
  if (forget) lastForget.current = forget;
  const [threads, setThreads] = useState<Map<number, Thread>>(new Map());
  const [personOpen, setPersonOpen] = useState(false);
  const [version, setVersion] = useState(0);
  const replyRef = useRef<HTMLTextAreaElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const pendingDelete = useRef<{ items: InboxItem[]; timer: ReturnType<typeof setTimeout> } | null>(null);

  const source = found?.items ?? items;
  const byKey = useMemo(() => {
    const m = new Map(items.map((i) => [i.key, i]));
    for (const i of found?.items ?? []) if (!m.has(i.key)) m.set(i.key, i);
    return m;
  }, [items, found]);
  const list = useMemo(() => visible.map((k) => byKey.get(k)).filter((i): i is InboxItem => Boolean(i)), [visible, byKey]);
  const current = selected ? byKey.get(selected) ?? null : null;
  const pages = useMemo(() => [...new Set(items.filter((i) => i.page).map((i) => i.page!.title))].sort((a, b) => a.localeCompare(b)), [items]);
  const locales = useMemo(() => [...new Set(items.map((i) => i.locale).filter((l): l is string => Boolean(l)))].sort(), [items]);
  const targets = useMemo(() => (checked.size ? [...checked].map((k) => byKey.get(k)).filter((i): i is InboxItem => Boolean(i)) : []), [checked, byKey]);

  const matches = useCallback(
    (i: InboxItem) => (found ? true : filterOf(filter).match(i)) && (!pageFilter || i.page?.title === pageFilter) && (!localeFilter || i.locale === localeFilter),
    [filter, found, pageFilter, localeFilter],
  );

  // Süzgeç, arama ya da sayfa/dil seçimi değişince liste yeniden kurulur.
  const firstBuild = useRef(true);
  useEffect(() => {
    if (firstBuild.current) return void (firstBuild.current = false);
    setVisible(source.filter(matches).map((i) => i.key));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter, found, pageFilter, localeFilter]);

  // Menüdeki rozet ve sekme başlığı açık işlerin sayısını göstersin.
  useEffect(() => {
    document.querySelectorAll<HTMLElement>('[data-gelen-sayac]').forEach((el) => {
      el.textContent = String(counts.open);
      el.hidden = counts.open === 0;
    });
    const base = document.title.replace(/^\(\d+\) /, '');
    document.title = counts.open ? `(${counts.open}) ${base}` : base;
  }, [counts.open]);

  // Seçili öğe listede yoksa ilkini seç (geniş ekranda ayrıntı hep dolu olsun).
  useEffect(() => {
    if (!selected || !list.some((i) => i.key === selected)) setSelected(list[0]?.key ?? null);
  }, [list, selected]);

  useEffect(() => {
    const saved = selected ? replyDrafts.current.get(selected) ?? '' : '';
    setReplyText(saved);
    setReplyOpen(Boolean(saved));
    setEditing(null);
    setTemplateName(null);
    setEmailToo(true);
    if (selected) {
      const url = new URL(location.href);
      url.searchParams.set('selected', selected);
      history.replaceState(null, '', url);
      listRef.current?.querySelector(`[data-key="${selected}"]`)?.scrollIntoView({ block: 'nearest' });
    }
  }, [selected]);

  // Yorumun konuşması (yanıtladığı yorum ve altındaki yanıtlar) seçilince yüklenir.
  useEffect(() => {
    if (current?.type !== 'comment' || current.mention) return;
    const id = current.parentId ?? current.id;
    if (threads.has(id)) return;
    api<Thread>(`${URL_API}?thread=${current.id}`).then((t) => setThreads((m) => new Map(m).set(t.root.id, t))).catch(() => {});
  }, [current, threads]);

  const setUrl = (key: string, value: string | null) => {
    const url = new URL(location.href);
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
    url.searchParams.delete('selected');
    history.replaceState(null, '', url);
  };

  const changeFilter = (f: Filter) => {
    setFound(null);
    setQuery('');
    setFilter(f);
    setChecked(new Set());
    setSelected(null);
    setUrl('status', f);
    setUrl('q', null);
  };

  const mergeItems = (incoming: InboxItem[]) =>
    setItems((all) => {
      const m = new Map(all.map((i) => [i.key, i]));
      for (const i of incoming) m.set(i.key, i);
      return [...m.values()].sort(byDate);
    });

  // --- Arama ---

  const runSearch = useCallback(async (q: string, label?: string, param = 'q') => {
    const text = q.trim();
    if (text.length < 2) {
      setFound(null);
      setUrl('q', null);
      return;
    }
    setSearching(true);
    try {
      const res = await api<ListResponse>(`${URL_API}?${param}=${encodeURIComponent(text)}`);
      setFound({ label: label ?? text, items: res.items });
      setCounts(res.counts);
      setChecked(new Set());
      setSelected(res.items[0]?.key ?? null);
      if (param === 'q') setUrl('q', text);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSearching(false);
    }
  }, []);

  useEffect(() => {
    if (initialQuery) void runSearch(initialQuery);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const searchFor = (q: string) => {
    setQuery(q);
    setPersonOpen(false);
    setMobileDetail(false);
    void runSearch(q);
  };
  const clearSearch = () => {
    setQuery('');
    setFound(null);
    setUrl('q', null);
  };

  // --- Sayfalar ve canlı güncelleme ---

  const loadMore = async () => {
    if (!cursor) return;
    setLoadingMore(true);
    try {
      const res = await api<ListResponse>(`${URL_API}?before=${encodeURIComponent(cursor)}`);
      const known = new Set(items.map((i) => i.key));
      const fresh = res.items.filter((i) => !known.has(i.key));
      mergeItems(res.items);
      setVisible((v) => [...v, ...fresh.filter(matches).map((i) => i.key)]);
      setMore(Boolean(res.more) && res.cursor !== cursor);
      setCursor(res.cursor ?? null);
      setCounts(res.counts);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLoadingMore(false);
    }
  };

  const newest = useRef(newestOf(initialItems));
  const live = useRef({ items, found });
  live.current = { items, found };
  useEffect(() => {
    const poll = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const since = newest.current || new Date(Date.now() - 60_000).toISOString();
        const res = await api<ListResponse>(`${URL_API}?since=${encodeURIComponent(since)}`);
        setCounts(res.counts);
        if (!res.items.length) return;
        newest.current = newestOf(res.items) || newest.current;
        const known = new Set(live.current.items.map((i) => i.key));
        const added = res.items.filter((i) => !known.has(i.key));
        if (!added.length) return;
        mergeItems(added);
        // Arama açıkken liste değişmez; yeni gelenler süzgece uyuyorsa en üste eklenir.
        if (!live.current.found) setVisible((v) => [...added.filter(matches).map((i) => i.key).filter((k) => !v.includes(k)), ...v]);
        toast(pt('{n} new {n|item|items} in the inbox', { n: added.length }));
      } catch {
        // Bağlantı yoksa bir sonraki turda yeniden denenir.
      }
    };
    const t = setInterval(poll, POLL_MS);
    const onVisible = () => document.visibilityState === 'visible' && poll();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [matches]);

  // --- İşlemler ---

  const patch = (keys: Set<string>, fn: (i: InboxItem) => InboxItem) => {
    setItems((all) => all.map((i) => (keys.has(i.key) ? fn(i) : i)));
    setFound((f) => (f ? { ...f, items: f.items.map((i) => (keys.has(i.key) ? fn(i) : i)) } : f));
  };
  const replace = (next: InboxItem) => patch(new Set([next.key]), () => next);

  const move = useCallback(
    (delta: number) => {
      if (!list.length) return;
      const i = Math.max(0, list.findIndex((x) => x.key === selected));
      setSelected(list[Math.min(list.length - 1, Math.max(0, i + delta))]!.key);
    },
    [list, selected],
  );

  const post = async (json: Record<string, unknown>) => {
    const res = await api<{ counts?: InboxCounts; reply?: { body: string; createdAt: string }; done?: number }>(URL_API, { method: 'POST', json });
    if (res.counts) setCounts(res.counts);
    setVersion((v) => v + 1);
    return res;
  };

  /** Durum değiştiren işlem: önce ekranda, sonra sunucuda; hata olursa geri alınır. "Geri al" önceki duruma döndürür. */
  const act = useCallback(
    async (item: InboxItem, action: InboxAction, opts: { advance?: boolean; quiet?: boolean } = {}) => {
      const change = patchOf(item, action);
      if (!change) return;
      const before = item;
      replace({ ...item, ...change });
      if (opts.advance) move(1);
      try {
        await post({ ...ref(item), action });
        const undo = undoOf(before, action);
        if (opts.quiet || !undo) return;
        toast(DONE_LABEL[action] ?? pt('Done'), {
          action: {
            label: pt('Undo'),
            onClick: () => {
              replace(before);
              post({ ...ref(item), action: undo }).catch(() => toast.error(pt('Could not be undone.')));
            },
          },
        });
      } catch (e) {
        replace(before);
        toast.error((e as Error).message);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [move],
  );

  /** Seçilen öğelerin hepsine aynı işlem; uymayan öğe (mesajı onaylamak gibi) atlanır. */
  const actMany = async (action: InboxAction) => {
    const fits = targets.filter((i) => (i.type === 'comment' ? !['read', 'unread', 'close'].includes(action) : !['approve', 'pending', 'seen'].includes(action)));
    if (!fits.length) return toast(pt('This action does not apply to the selected items.'));
    const before = new Map(fits.map((i) => [i.key, i]));
    patch(new Set(before.keys()), (i) => ({ ...i, ...patchOf(i, action) }));
    setChecked(new Set());
    try {
      const res = await post({ items: fits.map(ref), action });
      toast(pt('{n} {n|item|items} updated', { n: res.done ?? fits.length }), {
        action: {
          label: pt('Undo'),
          onClick: () => {
            patch(new Set(before.keys()), (i) => before.get(i.key) ?? i);
            // Öğeler farklı durumlardan gelmiş olabilir: her durum için ayrı toplu istek.
            const groups = new Map<InboxAction, InboxItem[]>();
            for (const b of before.values()) {
              const u = undoOf(b, action);
              if (u) groups.set(u, [...(groups.get(u) ?? []), b]);
            }
            for (const [u, group] of groups) post({ items: group.map(ref), action: u }).catch(() => toast.error(pt('Could not be undone.')));
          },
        },
      });
    } catch (e) {
      patch(new Set(before.keys()), (i) => before.get(i.key) ?? i);
      toast.error((e as Error).message);
    }
  };

  /** Bekleyen silmeyi hemen gönderir (yeni bir silme ya da sayfadan çıkış). */
  const flushDelete = useCallback((keepalive = false) => {
    const p = pendingDelete.current;
    if (!p) return;
    clearTimeout(p.timer);
    pendingDelete.current = null;
    const json = { items: p.items.map(ref), action: 'delete' };
    if (keepalive) void fetch(URL_API, { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(json) });
    else post(json).catch((e) => toast.error((e as Error).message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onHide = () => flushDelete(true);
    window.addEventListener('pagehide', onHide);
    return () => window.removeEventListener('pagehide', onHide);
  }, [flushDelete]);

  const remove = (gone: InboxItem[]) => {
    if (!gone.length) return;
    flushDelete();
    const keys = new Set(gone.map((i) => i.key));
    const at = new Map(visible.map((k, n) => [k, n]));
    if (current && keys.has(current.key)) move(1);
    setVisible((v) => v.filter((k) => !keys.has(k)));
    setChecked(new Set());
    const timer = setTimeout(() => flushDelete(), UNDO_MS);
    pendingDelete.current = { items: gone, timer };
    const label = gone.length > 1 ? pt('{n} {n|item|items} deleted', { n: gone.length }) : gone[0]!.type === 'comment' ? pt('Comment deleted') : pt('Message deleted');
    toast(label, {
      duration: UNDO_MS,
      action: {
        label: pt('Undo'),
        onClick: () => {
          if (pendingDelete.current?.timer !== timer) return toast.error(pt('Could not be undone.'));
          clearTimeout(timer);
          pendingDelete.current = null;
          setVisible((v) => {
            const next = [...v];
            for (const k of [...keys].sort((a, b) => (at.get(a) ?? 0) - (at.get(b) ?? 0))) next.splice(Math.min(at.get(k) ?? 0, next.length), 0, k);
            return next;
          });
        },
      },
    });
  };

  const toggleBlock = async (item: InboxItem) => {
    const block = !item.blocked;
    try {
      await post({ ...ref(item), action: block ? 'block' : 'unblock' });
      const same = (i: InboxItem) => Boolean(i.source && i.source === item.source);
      const hit = new Set([...items, ...(found?.items ?? [])].filter(same).map((i) => i.key));
      patch(hit, (i) => ({ ...i, blocked: block, status: block && (i.status === 'pending' || i.status === 'unread') ? 'spam' : i.status, spamReason: block && (i.status === 'pending' || i.status === 'unread') ? 'blocked' : i.spamReason }));
      toast(block ? pt('Source blocked: its future comments and messages go straight to spam') : pt('Block removed'));
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const emptySpam = async () => {
    setConfirmEmpty(0);
    try {
      await post({ type: 'comment', id: 0, action: 'empty-spam' });
      const gone = new Set(items.filter((i) => i.status === 'spam').map((i) => i.key));
      setItems((all) => all.filter((i) => !gone.has(i.key)));
      setVisible((v) => v.filter((k) => !gone.has(k)));
      toast(pt('Spam emptied'));
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const forgetPerson = async (email: string) => {
    setForget(null);
    try {
      const res = await api<{ comments: number; messages: number; counts?: InboxCounts }>(URL_API, { method: 'POST', json: { action: 'forget', email } });
      const gone = (i: InboxItem) => i.email?.toLowerCase() === email.toLowerCase();
      setItems((all) => all.filter((i) => !gone(i)));
      setFound((f) => (f ? { ...f, items: f.items.filter((i) => !gone(i)) } : f));
      setVisible((v) => v.filter((k) => !gone(byKey.get(k) ?? ({} as InboxItem))));
      setPersonOpen(false);
      setVersion((v) => v + 1);
      toast(pt('Deleted: {c} {c|comment|comments} and {m} {m|message|messages}', { c: res.comments, m: res.messages }));
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const submitReply = async () => {
    if (!current || reply.trim().length < 2) return;
    setSending(true);
    const target = current;
    try {
      const res = await post({ ...ref(target), action: 'reply', text: reply, email: target.type === 'comment' && Boolean(target.email) && emailToo });
      const now = res.reply?.createdAt ?? new Date().toISOString();
      if (target.type === 'comment') {
        replace({ ...target, status: 'approved', unseen: false, authorReplied: true });
        setThreads((m) => {
          const next = new Map(m);
          next.delete(target.parentId ?? target.id);
          return next;
        });
      } else {
        replace({ ...target, status: 'read', repliedAt: now, replies: [...(target.replies ?? []), { body: reply.trim(), createdAt: now }] });
      }
      replyDrafts.current.delete(target.key);
      setReplyText('');
      setReplyOpen(false);
      toast.success(target.type === 'comment' ? (target.email && emailToo ? pt('Your reply was published on the site and emailed to {name}', { name: target.name }) : pt('Your reply was published on the site')) : pt('Reply sent to {email}', { email: target.email }));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSending(false);
    }
  };

  const saveEdit = async () => {
    if (!current || editing === null) return;
    const text = editing.trim();
    if (text.length < 2) return;
    setSending(true);
    try {
      await post({ ...ref(current), action: 'edit', text });
      replace({ ...current, body: text, editedAt: new Date().toISOString() });
      setEditing(null);
      toast(pt('Comment updated'));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSending(false);
    }
  };

  const saveTemplate = async () => {
    if (!templateName?.trim() || reply.trim().length < 2) return;
    try {
      const res = await api<{ templates: ReplyTemplate[] }>('/api/admin/inbox-templates', { method: 'POST', json: { title: templateName, body: reply } });
      setTemplates(res.templates);
      setTemplateName(null);
      toast(pt('Saved reply added'));
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  const dropTemplate = async (id: string) => {
    try {
      const res = await api<{ templates: ReplyTemplate[] }>(`/api/admin/inbox-templates?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
      setTemplates(res.templates);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  const applyTemplate = (t: ReplyTemplate) => {
    if (!current) return;
    const text = t.body.replaceAll('{name}', current.name.split(/\s+/)[0] ?? current.name);
    const next = reply.trim() ? `${reply.trimEnd()}\n\n${text}` : text;
    setReplyText(next);
    replyDrafts.current.set(current.key, next);
    setTimeout(() => replyRef.current?.focus());
  };

  const openReply = () => {
    setReplyOpen(true);
    setEditing(null);
    setTimeout(() => replyRef.current?.focus());
  };

  // Açılan mesaj okundu, açılan yorum görüldü sayılır (sessizce). Dar ekranda ayrıntı ancak öğeye dokununca açılır;
  // liste görünürken kendiliğinden seçilen ilk öğe okunmuş sayılmaz.
  useEffect(() => {
    const open = mobileDetail || window.matchMedia('(min-width: 64rem)').matches;
    if (!open || !current) return;
    const action: InboxAction | null = current.type === 'message' && current.status === 'unread' ? 'read' : current.unseen ? 'seen' : null;
    if (!action) return;
    const t = setTimeout(() => act(current, action, { quiet: true }), 800);
    return () => clearTimeout(t);
  }, [current, act, mobileDetail]);

  /** "Bitti": yorumu onayla ya da görüldü say, mesajı yanıt gerektirmiyor say; sonra sıradakine geç. */
  const done = useCallback(
    (item: InboxItem) => {
      if (item.type === 'comment') {
        if (item.status === 'pending') act(item, 'approve', { advance: true });
        else if (item.unseen) act(item, 'seen', { advance: true, quiet: true });
        else move(1);
      } else if (isUnanswered(item)) act(item, 'close', { advance: true });
      else if (item.status === 'unread') act(item, 'read', { advance: true });
      else move(1);
    },
    [act, move],
  );

  const toggleCheck = useCallback(
    (key: string, range: boolean) => {
      setChecked((prev) => {
        const next = new Set(prev);
        if (range && anchor.current) {
          const a = visible.indexOf(anchor.current);
          const b = visible.indexOf(key);
          if (a >= 0 && b >= 0) {
            for (const k of visible.slice(Math.min(a, b), Math.max(a, b) + 1)) next.add(k);
            return next;
          }
        }
        if (next.has(key)) next.delete(key);
        else next.add(key);
        return next;
      });
      anchor.current = key;
    },
    [visible],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (typing(e.target) || e.metaKey || e.ctrlKey || e.altKey || confirmEmpty || forget || document.querySelector('[role="menu"]')) {
        if (e.key === 'Escape' && (replyOpen || editing !== null)) {
          setReplyOpen(false);
          setEditing(null);
        }
        if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
          e.preventDefault();
          if (editing !== null) saveEdit();
          else if (replyOpen) submitReply();
        }
        return;
      }
      const k = e.key;
      const many = targets.length > 0;
      if (k === 'j' || k === 'ArrowDown') { e.preventDefault(); move(1); }
      else if (k === 'k' || k === 'ArrowUp') { e.preventDefault(); move(-1); }
      else if (k === '/') { e.preventDefault(); searchRef.current?.focus(); }
      else if (k === 'Escape' && many) setChecked(new Set());
      else if (k === 'Escape' && found) clearSearch();
      else if (k === 'Escape') setMobileDetail(false);
      else if (many && k === 'a') actMany('approve');
      else if (many && k === 's') actMany('spam');
      else if (many && k === 'u') actMany('read');
      else if (many && k === 'e') actMany(targets.some((i) => i.type === 'comment') ? 'approve' : 'close');
      else if (many && (k === '#' || k === 'Delete')) { e.preventDefault(); remove(targets); }
      else if (!current) return;
      else if (k === 'x') { e.preventDefault(); toggleCheck(current.key, e.shiftKey); }
      else if (k === 'a' && current.type === 'comment') act(current, 'approve', { advance: true });
      else if (k === 's' && current.status !== 'spam') act(current, 'spam', { advance: true });
      else if (k === 'u' && current.type === 'message') act(current, current.status === 'unread' ? 'read' : 'unread');
      else if (k === 'e') done(current);
      else if (k === 'r' && current.status !== 'spam') { e.preventDefault(); openReply(); }
      else if (k === '#' || k === 'Delete') { e.preventDefault(); remove([current]); }
      else if (k === 'Enter') setMobileDetail(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // İşlevler her çizimde yenilenir; en güncel hâlleri kullanılsın.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, move, act, done, replyOpen, editing, confirmEmpty, forget, reply, targets, found, toggleCheck]);

  const allChecked = list.length > 0 && list.every((i) => checked.has(i.key));
  const thread = current?.type === 'comment' ? threads.get(current.parentId ?? current.id) : undefined;
  const parent = thread && current && thread.root.id !== current.id ? thread.root : null;
  // Konuşmada bu yorumdan önce ve sonra yazılanlar (asıl yorum hariç).
  const others = thread && current ? thread.replies.filter((r) => r.id !== current.id) : [];
  const earlier = current ? others.filter((r) => r.createdAt < current.createdAt) : [];
  const below = current ? others.filter((r) => r.createdAt >= current.createdAt) : [];

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <nav className="filters !mb-0" aria-label={pt('Filter')}>
          {FILTERS.map((f) => {
            const n = f.count ? counts[f.count] : 0;
            return (
              <a key={f.key} href={`?status=${f.key}`} aria-current={!found && filter === f.key ? 'true' : undefined} onClick={(e) => { e.preventDefault(); changeFilter(f.key); }}>
                {f.label}
                {n > 0 && <span className={cn('tnum ms-1.5 text-xs', f.key === 'open' ? 'font-semibold text-watch' : 'text-muted-foreground')}>{n}</span>}
              </a>
            );
          })}
        </nav>
        <form role="search" className="relative ms-auto w-full sm:w-64" onSubmit={(e) => { e.preventDefault(); void runSearch(query); }}>
          {searching ? <Loader2 className="pointer-events-none absolute start-2.5 top-1/2 size-4 -translate-y-1/2 animate-spin text-muted-foreground" /> : <Search className="pointer-events-none absolute start-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />}
          <input
            ref={searchRef}
            type="search"
            value={query}
            onChange={(e) => { setQuery(e.target.value); if (!e.target.value) clearSearch(); }}
            placeholder={pt('Search name, email or text')}
            aria-label={pt('Search the inbox')}
            className="input h-9 w-full ps-8"
          />
        </form>
      </div>

      {(pages.length > 1 || locales.length > 1) && !found && (
        <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
          {pages.length > 1 && (
            <select value={pageFilter} onChange={(e) => setPageFilter(e.target.value)} aria-label={pt('Filter by post or list')} className="input h-8 max-w-64 py-0 text-sm">
              <option value="">{pt('All posts and lists')}</option>
              {pages.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          )}
          {locales.length > 1 && (
            <select value={localeFilter} onChange={(e) => setLocaleFilter(e.target.value)} aria-label={pt('Filter by language')} className="input h-8 w-auto py-0 text-sm">
              <option value="">{pt('All languages')}</option>
              {locales.map((l) => <option key={l} value={l}>{l.toUpperCase()}</option>)}
            </select>
          )}
          {(pageFilter || localeFilter) && <Button size="sm" variant="ghost" onClick={() => { setPageFilter(''); setLocaleFilter(''); }}><X />{pt('Clear')}</Button>}
        </div>
      )}

      {found && (
        <p className="mb-3 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          {pt('{n} {n|result|results} for “{q}”', { n: found.items.length, q: found.label })}
          <Button size="sm" variant="ghost" onClick={clearSearch}><X />{pt('Clear search')}</Button>
        </p>
      )}

      {!found && filter === 'spam' && counts.spam > 0 && (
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
          <Button size="sm" variant="ghost" onClick={() => actMany('spam')}><ShieldAlert />{pt('Spam')}</Button>
          <Button size="sm" variant="ghost" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => remove(targets)}><Trash2 />{pt('Delete')}</Button>
          <Button size="icon-sm" variant="ghost" className="ms-auto" onClick={() => setChecked(new Set())} aria-label={pt('Clear selection')}><X /></Button>
        </div>
      )}

      {list.length === 0 ? (
        <div className="grid place-items-center rounded-2xl border border-dashed px-6 py-20 text-center">
          <CheckCheck className="size-9 text-read" />
          <p className="mt-3 font-medium">{found ? pt('No results') : filter === 'open' ? pt('Your inbox is empty') : pt('Nothing matches this filter')}</p>
          <p className="mt-1 text-sm text-muted-foreground">{found ? pt('Try another word or an email address.') : filter === 'open' ? pt('No pending comments or messages. New ones appear here.') : pt('Choose another filter.')}</p>
          {more && !found && <Button size="sm" variant="outline" className="mt-4" onClick={loadMore} disabled={loadingMore}>{loadingMore && <Loader2 className="animate-spin" />}{pt('Load older items')}</Button>}
        </div>
      ) : (
        <div className="grid gap-4 lg:h-[calc(100dvh-15rem)] lg:min-h-[28rem] lg:grid-cols-[minmax(18rem,24rem)_minmax(0,1fr)]">
          {/* Liste */}
          <div className={cn('flex min-h-0 flex-col overflow-hidden rounded-2xl border bg-card shadow-tile', mobileDetail && 'hidden lg:flex')}>
            <label className="flex items-center gap-3 border-b px-4 py-2 text-xs text-muted-foreground">
              <input type="checkbox" checked={allChecked} onChange={() => setChecked(allChecked ? new Set() : new Set(list.map((i) => i.key)))} className="size-4 accent-[color:var(--write)] pointer-coarse:size-5" />
              {pt('Select all ({n})', { n: list.length })}
            </label>
            <ul ref={listRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain" role="listbox" aria-label={pt('Inbox')} aria-multiselectable="true">
              {list.map((i) => {
                const open = isOpen(i) || isUnanswered(i);
                const active = i.key === selected;
                const dot = dotOf(i);
                return (
                  <li key={i.key} data-key={i.key} role="option" aria-selected={active} className="border-b last:border-b-0">
                    {/* Telefonda sağa kaydırma onaylar (mesajda okundu/okunmadı), sola kaydırma spam'e gönderir. */}
                    <SwipeRow
                      right={i.type === 'comment'
                        ? (i.status !== 'approved' ? { label: pt('Approve'), tone: 'var(--read)', run: () => void act(i, 'approve') } : undefined)
                        : { label: i.status === 'unread' ? pt('Read ##status') : pt('Unread'), tone: 'var(--signal)', run: () => void act(i, i.status === 'unread' ? 'read' : 'unread') }}
                      left={i.status !== 'spam' ? { label: pt('Spam'), tone: 'var(--destructive)', run: () => void act(i, 'spam') } : undefined}
                    >
                      <div className={cn('relative flex w-full items-start transition-colors', active ? 'bg-accent' : checked.has(i.key) ? 'bg-accent/60' : 'hover:bg-accent/50')}>
                        {active && <span className="absolute inset-y-2 start-0 w-0.5 rounded-full" style={{ background: tone(i) }} />}
                        <label className="grid shrink-0 place-items-center py-4 ps-4 pe-1">
                          <input type="checkbox" checked={checked.has(i.key)} onChange={() => {}} onClick={(e) => toggleCheck(i.key, e.shiftKey)} aria-label={pt('Select {name}', { name: i.name })} className="size-4 accent-[color:var(--write)] pointer-coarse:size-5" />
                        </label>
                        <button type="button" onClick={() => { setSelected(i.key); setMobileDetail(true); }} className={cn('flex min-w-0 flex-1 gap-3 py-3.5 ps-2 pe-4 text-start', !open && 'opacity-65')}>
                          <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-full text-xs font-semibold" style={{ background: `color-mix(in srgb, ${tone(i)} 14%, transparent)`, color: tone(i) }}>
                            {i.type === 'message' ? <Mail className="size-3.5" /> : initial(i.name)}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex items-baseline gap-2">
                              <span className={cn('truncate text-sm', open ? 'font-semibold' : 'font-medium')}>{i.name}</span>
                              <span className="ms-auto shrink-0 text-xs text-muted-foreground">{ago(i.createdAt)}</span>
                            </span>
                            <span className="block truncate text-xs text-muted-foreground">
                              {i.type === 'comment'
                                ? [i.page ? pt('Comment · {title}', { title: i.page.title }) : pt('Comment'), i.authorReplied && pt('answered')].filter(Boolean).join(' · ')
                                : i.repliedAt ? pt('Message · answered') : i.closed ? pt('Message · no reply needed') : pt('Message')}
                            </span>
                            <span className="mt-0.5 line-clamp-2 text-[0.8125rem] text-muted-foreground/90">{i.body}</span>
                          </span>
                          {dot && <span className="mt-2 size-2 shrink-0 rounded-full" style={{ background: dot.tone }} aria-label={dot.label} title={dot.label} />}
                        </button>
                      </div>
                    </SwipeRow>
                  </li>
                );
              })}
              {more && !found && (
                <li className="p-3 text-center">
                  <Button size="sm" variant="ghost" onClick={loadMore} disabled={loadingMore}>{loadingMore ? <Loader2 className="animate-spin" /> : <ChevronDown />}{pt('Load older items')}</Button>
                </li>
              )}
            </ul>
          </div>

          {/* Ayrıntı */}
          <section className={cn('flex min-h-0 flex-col overflow-hidden rounded-2xl border bg-card shadow-tile', !mobileDetail && 'hidden lg:flex')} aria-label={pt('Details')}>
            {current ? (
              <>
                <header className="flex flex-wrap items-center gap-2 border-b px-4 py-3 sm:px-5">
                  <Button variant="ghost" size="icon" className="-ms-2 size-10 lg:hidden" onClick={() => setMobileDetail(false)} aria-label={pt('Back to the list')}><ArrowLeft /></Button>
                  <span className="flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium" style={{ color: STATUS[current.status].tone }}>
                    <span className="size-1.5 rounded-full" style={{ background: STATUS[current.status].tone }} />{STATUS[current.status].label}
                  </span>
                  {current.closed && !current.repliedAt && <span className="rounded-full border px-2 py-0.5 text-xs text-muted-foreground">{pt('No reply needed')}</span>}
                  <div className="ms-auto flex flex-wrap items-center gap-1">
                    {current.type === 'comment' ? (
                      <>
                        {current.status !== 'approved' && <Button size="sm" onClick={() => act(current, 'approve', { advance: true })}><Check />{pt('Approve')}</Button>}
                        {current.status === 'approved' && <Button size="sm" variant="outline" onClick={() => act(current, 'pending')} aria-label={pt('Unpublish')}><Undo2 /><span className="hidden sm:inline">{pt('Unpublish')}</span></Button>}
                        {current.status === 'spam' && <Button size="sm" variant="outline" onClick={() => act(current, 'pending')} aria-label={pt('Not spam')}><InboxIcon /><span className="hidden sm:inline">{pt('Not spam')}</span></Button>}
                      </>
                    ) : current.status === 'spam' ? (
                      <Button size="sm" variant="outline" onClick={() => act(current, 'read')} aria-label={pt('Not spam')}><InboxIcon /><span className="hidden sm:inline">{pt('Not spam')}</span></Button>
                    ) : (
                      <>
                        <Button size="sm" variant="ghost" onClick={() => act(current, current.status === 'unread' ? 'read' : 'unread')} aria-label={current.status === 'unread' ? pt('Mark as read') : pt('Mark as unread')}>
                          {current.status === 'unread' ? <><MailOpen /><span className="hidden sm:inline">{pt('Read ##status')}</span></> : <><Mail /><span className="hidden sm:inline">{pt('Unread')}</span></>}
                        </Button>
                        {!current.repliedAt && (
                          <Button size="sm" variant="ghost" onClick={() => act(current, current.closed ? 'reopen' : 'close')} aria-label={current.closed ? pt('Needs a reply') : pt('No reply needed')}>
                            <MailCheck /><span className="hidden sm:inline">{current.closed ? pt('Needs a reply') : pt('No reply needed')}</span>
                          </Button>
                        )}
                      </>
                    )}
                    {current.status !== 'spam' && <Button size="sm" variant="ghost" onClick={openReply} aria-label={pt('Reply')}><Reply /><span className="hidden sm:inline">{pt('Reply')}</span></Button>}
                    {current.type === 'comment' && !current.mention && <Button size="icon-sm" variant="ghost" onClick={() => { setEditing(current.body); setReplyOpen(false); }} aria-label={pt('Edit')} title={pt('Edit')}><Pencil /></Button>}
                    {current.status !== 'spam' && <Button size="icon-sm" variant="ghost" onClick={() => act(current, 'spam', { advance: true })} aria-label={pt('Spam')} title={pt('Spam (S)')}><ShieldAlert /></Button>}
                    <Button size="icon-sm" variant="ghost" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => remove([current])} aria-label={pt('Delete')} title={pt('Delete (#)')}><Trash2 /></Button>
                  </div>
                </header>

                <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6">
                  <div className="flex items-start gap-3">
                    <span className="grid size-10 shrink-0 place-items-center rounded-full text-sm font-semibold" style={{ background: `color-mix(in srgb, ${tone(current)} 14%, transparent)`, color: tone(current) }}>
                      {initial(current.name)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <h2 className="text-base font-semibold">{current.name}</h2>
                      <p className="text-[0.8125rem] text-muted-foreground">
                        {current.mention ? <a href={current.mention} target="_blank" rel="noopener noreferrer" className="hover:text-foreground">Webmention · {new URL(current.mention).hostname}</a> : current.email ? <a href={`mailto:${current.email}`} className="hover:text-foreground">{current.email}</a> : pt('No email')}
                        {' · '}{full(current.createdAt)}
                      </p>
                    </div>
                    {current.email && !current.mention && (
                      <Button size="sm" variant={personOpen ? 'secondary' : 'ghost'} onClick={() => setPersonOpen((o) => !o)} aria-expanded={personOpen}><UserRound /><span className="hidden sm:inline">{pt('Person')}</span></Button>
                    )}
                  </div>

                  {personOpen && current.email && (
                    <div className="mt-4 rounded-xl border bg-muted/30 p-4">
                      <PersonCard
                        email={current.email}
                        version={version}
                        onSearch={searchFor}
                        onOpen={(key) => { if (byKey.has(key)) { setSelected(key); if (!visible.includes(key)) setVisible((v) => [key, ...v]); } else searchFor(current.email!); }}
                        onForget={setForget}
                      />
                    </div>
                  )}

                  {current.type === 'comment' && current.page && (
                    <a href={current.page.url} target="_blank" rel="noopener" className="mt-4 flex items-center gap-2 rounded-lg border bg-muted/50 px-3 py-2 text-sm no-underline hover:bg-muted">
                      <MessageSquare className="size-4 shrink-0" style={{ color: 'var(--write)' }} />
                      <span className="min-w-0 flex-1 truncate"><span className="text-muted-foreground">{current.page.kind === 'list' ? pt('List:') : pt('Post:')}</span> {current.page.title}</span>
                      <span className="text-xs text-muted-foreground uppercase">{current.locale}</span>
                      <ExternalLink className="size-3.5 text-muted-foreground" />
                    </a>
                  )}
                  {current.unseen && <p className="mt-3 text-xs text-muted-foreground">{pt('Published without waiting because the commenter was approved before.')}</p>}
                  {current.notify && current.status === 'pending' && <p className="mt-3 text-xs text-muted-foreground">{pt('The commenter asked to be emailed when the comment is approved.')}</p>}
                  {current.status === 'spam' && current.spamReason && <p className="mt-3 text-xs text-muted-foreground">{pt('Marked as spam because {reason}.', { reason: SPAM_REASON[current.spamReason] ?? current.spamReason })}</p>}
                  {current.source && (
                    <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      {current.blocked ? <span>{pt('This source is blocked.')}</span> : (current.sameSource ?? 0) > 0 ? (
                        <button type="button" className="underline-offset-4 hover:text-foreground hover:underline" onClick={() => { setQuery(''); void runSearch(current.source!, pt('same source as {name}', { name: current.name }), 'source'); }}>
                          {pt('{sameSource} more from the same source.', { sameSource: current.sameSource })}
                        </button>
                      ) : <span>{pt('Nothing else from this source.')}</span>}
                      <button type="button" onClick={() => toggleBlock(current)} className="inline-flex items-center gap-1 underline-offset-4 hover:text-foreground hover:underline">
                        <Ban className="size-3" />{current.blocked ? pt('Unblock') : pt('Block source')}
                      </button>
                    </p>
                  )}

                  {parent && (
                    <div className="mt-5 space-y-2 border-s-2 ps-3 text-[0.8125rem] text-muted-foreground">
                      <div>
                        <p className="text-xs">{pt('In reply to {name}', { name: parent.name })} · {ago(parent.createdAt)}</p>
                        <p className="mt-1 line-clamp-4 whitespace-pre-line">{parent.body}</p>
                      </div>
                      {earlier.map((r) => (
                        <div key={r.id}>
                          <p className="text-xs"><span className={cn('font-medium', r.isAuthor && 'text-read')}>{r.isAuthor ? pt('You') : r.name}</span> · {ago(r.createdAt)}</p>
                          <p className="mt-0.5 line-clamp-3 whitespace-pre-line">{r.body}</p>
                        </div>
                      ))}
                    </div>
                  )}

                  {editing !== null ? (
                    <form className="mt-5" onSubmit={(e) => { e.preventDefault(); saveEdit(); }}>
                      <textarea
                        value={editing}
                        onChange={(e) => setEditing(e.target.value)}
                        autoFocus
                        aria-label={pt('Comment text')}
                        lang={current.locale ?? defaultLocale()}
                        className="input min-h-32 w-full resize-none py-2 text-[0.9375rem] leading-relaxed [field-sizing:content]"
                      />
                      <div className="mt-2 flex items-center gap-2">
                        <Button type="submit" size="sm" disabled={sending || editing.trim().length < 2}>{sending && <Loader2 className="animate-spin" />}{pt('Save')}</Button>
                        <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(null)}>{pt('Cancel')}</Button>
                        <span className="ms-auto text-xs text-muted-foreground">{pt('The change appears on the site at once.')}</span>
                      </div>
                    </form>
                  ) : (
                    <p className="mt-5 text-[0.9375rem] leading-relaxed break-words whitespace-pre-line">{current.body}</p>
                  )}
                  {current.editedAt && editing === null && <p className="mt-1 text-xs text-muted-foreground">{pt('Edited {when}', { when: ago(current.editedAt) })}</p>}

                  {below.length > 0 && (
                    <ul className="mt-5 space-y-3">
                      {below.map((r) => (
                        <li key={r.id} className="flex gap-2 text-[0.8125rem]">
                          <CornerDownRight className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                          <div className="min-w-0">
                            <p className="text-xs text-muted-foreground">
                              <span className={cn('font-medium', r.isAuthor ? 'text-read' : 'text-foreground')}>{r.isAuthor ? pt('You') : r.name}</span> · {ago(r.createdAt)}
                              {r.status === 'pending' && ` · ${STATUS.pending.label}`}
                            </p>
                            <p className="mt-0.5 whitespace-pre-line break-words">{r.body}</p>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}

                  {current.type === 'message' && (current.replies?.length ?? 0) > 0 && (
                    <ul className="mt-5 space-y-3">
                      {current.replies!.map((r, n) => (
                        <li key={n} className="rounded-lg border-s-2 border-read bg-muted/40 px-3 py-2 text-[0.8125rem]">
                          <p className="text-xs text-muted-foreground"><span className="font-medium text-read">{pt('You')}</span> · {full(r.createdAt)}</p>
                          <p className="mt-1 whitespace-pre-line break-words">{r.body}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                  {current.repliedAt && !(current.replies?.length) && <p className="mt-3 text-xs text-read">{pt('You replied on {repliedAt}.', { repliedAt: full(current.repliedAt) })}</p>}
                </div>

                {replyOpen && (
                  <form className="border-t bg-muted/30 p-4 sm:px-5" onSubmit={(e) => { e.preventDefault(); submitReply(); }}>
                    <div className="mb-2 flex flex-wrap items-center gap-2">
                      <p className="me-auto text-xs text-muted-foreground">
                        {current.type === 'comment'
                          ? pt('Your reply is published on the site as a comment with the author badge.') + (current.status === 'pending' ? pt(' This comment is approved as well.') : '')
                          : pt('Your reply is emailed to {email}; answers come back to you.', { email: current.email })}
                      </p>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button type="button" size="xs" variant="ghost"><BookmarkPlus />{pt('Saved replies')}</Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-72">
                          {templates.length === 0 && <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">{pt('No saved replies yet. Write one and choose “Save as a saved reply”.')}</DropdownMenuLabel>}
                          {templates.map((t) => (
                            <DropdownMenuItem key={t.id} onSelect={() => applyTemplate(t)} className="flex items-start gap-2">
                              <span className="min-w-0 flex-1">
                                <span className="block truncate font-medium">{t.title}</span>
                                <span className="block truncate text-xs text-muted-foreground">{t.body}</span>
                              </span>
                              <button type="button" className="rounded p-1 text-muted-foreground hover:text-destructive" aria-label={pt('Delete {title}', { title: t.title })} onClick={(e) => { e.preventDefault(); e.stopPropagation(); dropTemplate(t.id); }}><X className="size-3.5" /></button>
                            </DropdownMenuItem>
                          ))}
                          <DropdownMenuSeparator />
                          <DropdownMenuItem disabled={reply.trim().length < 2} onSelect={() => setTemplateName('')}>{pt('Save as a saved reply')}</DropdownMenuItem>
                          <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">{pt('{name} in a saved reply becomes the first name.')}</DropdownMenuLabel>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                    <textarea
                      ref={replyRef}
                      value={reply}
                      onChange={(e) => {
                        setReplyText(e.target.value);
                        if (e.target.value.trim()) replyDrafts.current.set(current.key, e.target.value);
                        else replyDrafts.current.delete(current.key);
                      }}
                      aria-label={pt('Reply to {name}', { name: current.name })}
                      lang={current.locale ?? defaultLocale()}
                      placeholder={current.type === 'comment' ? pt('Reply to {name}…', { name: current.name }) : pt('Your reply…')}
                      className="min-h-24 w-full resize-none rounded-md border border-input bg-card px-3 py-2 text-[0.9375rem] leading-relaxed shadow-xs outline-none [field-sizing:content] focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25"
                    />
                    {templateName !== null && (
                      <div className="mt-2 flex items-center gap-2">
                        <input value={templateName} onChange={(e) => setTemplateName(e.target.value)} autoFocus placeholder={pt('Name of the saved reply')} aria-label={pt('Name of the saved reply')} maxLength={80} className="input h-8 flex-1 text-sm" onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); saveTemplate(); } }} />
                        <Button type="button" size="sm" variant="outline" onClick={saveTemplate} disabled={!templateName.trim()}>{pt('Save')}</Button>
                        <Button type="button" size="sm" variant="ghost" onClick={() => setTemplateName(null)}>{pt('Cancel')}</Button>
                      </div>
                    )}
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <Button type="submit" size="sm" disabled={sending || reply.trim().length < 2}>
                        {sending && <Loader2 className="animate-spin" />}
                        {current.type === 'comment' ? (current.status === 'pending' ? pt('Approve and reply') : pt('Publish reply')) : pt('Send')}
                      </Button>
                      <Button type="button" size="sm" variant="ghost" onClick={() => setReplyOpen(false)}>{pt('Cancel')}</Button>
                      {current.type === 'comment' && current.email && (
                        <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                          <input type="checkbox" checked={emailToo} onChange={(e) => setEmailToo(e.target.checked)} className="size-3.5 accent-[color:var(--write)]" />
                          {pt('Also email {name}', { name: current.name })}
                        </label>
                      )}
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

      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
        <p className="hidden flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground lg:flex">
          <span className="flex items-center gap-1"><Kbd>J</Kbd><Kbd>K</Kbd> {pt('navigate')}</span>
          <span className="flex items-center gap-1"><Kbd>X</Kbd> {pt('select')}</span>
          <span className="flex items-center gap-1"><Kbd>E</Kbd> {pt('done')}</span>
          <span className="flex items-center gap-1"><Kbd>A</Kbd> {pt('approve')}</span>
          <span className="flex items-center gap-1"><Kbd>S</Kbd> {pt('spam')}</span>
          <span className="flex items-center gap-1"><Kbd>U</Kbd> {pt('read ##status')}</span>
          <span className="flex items-center gap-1"><Kbd>R</Kbd> {pt('reply')}</span>
          <span className="flex items-center gap-1"><Kbd>#</Kbd> {pt('delete')}</span>
          <span className="flex items-center gap-1"><Kbd>/</Kbd> {pt('search')}</span>
        </p>
        <span className="ms-auto"><PushToggle /></span>
      </div>

      <AlertDialog open={confirmEmpty > 0} onOpenChange={(o) => !o && setConfirmEmpty(0)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{pt('Empty the spam filter?')}</AlertDialogTitle>
            <AlertDialogDescription>{pt('{confirmEmpty} spam {confirmEmpty|item|items} will be permanently deleted. This cannot be undone.', { confirmEmpty })}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{pt('Cancel')}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={emptySpam}>{pt('Delete permanently')}</AlertDialogAction>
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
            <AlertDialogAction variant="destructive" onClick={() => forget && forgetPerson(forget)}>{pt('Delete permanently')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
