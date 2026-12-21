import { panelPercent, panelTag, pt } from '@/lib/pt';
import { Rich } from '@/components/admin/Rich';
import { adm } from '../../../lib/admin-path';
import { timeZone } from '../../../lib/time';
import { api } from '@/components/admin/api';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarDays, Check, CopyPlus, Pencil, SlidersHorizontal, Download, Ellipsis, ExternalLink, EyeOff, FileText, FolderTree, Lightbulb, TrendingDown, TrendingUp, List as ListIcon, Mail, MessageSquare, PenLine, Plus, RotateCcw, Search, Star, Tags, Trash2, Undo2,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/admin/ui/button';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/admin/ui/alert-dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/admin/ui/dropdown-menu';
import { Segmented } from '@/components/admin/ui/segmented';
import { cn } from '@/lib/utils';
import { useListKeys } from '@/components/admin/useListKeys';
import { Calendar } from './Calendar';
import { isoDay, LABEL, TONE } from './dates';
import type { PostListRow } from '@/lib/server/post-list';

type Filter = 'all' | 'draft' | 'scheduled' | 'published' | 'reviews' | 'untranslated' | 'stale-translation' | 'needs-update' | 'featured' | 'weak-seo' | 'no-keyword' | 'no-cover' | 'noindex' | 'ideas' | 'trash';
type Sort = 'edited' | 'published' | 'views' | 'comments' | 'seo' | 'words' | 'title';
type Action = 'publish' | 'draft' | 'feature' | 'unfeature' | 'trash' | 'restore' | 'undoTrash' | 'delete' | 'addTag' | 'removeTag' | 'reschedule' | 'setCategory';

const MAIN: { key: Filter; label: string }[] = [
  { key: 'all', get label() { return pt('All'); } },
  { key: 'draft', get label() { return pt('Draft'); } },
  // Fikir: yalnızca başlığı olan (metni boş) taslak; listeden hızlıca eklenir.
  { key: 'ideas', get label() { return pt('Ideas'); } },
  { key: 'scheduled', get label() { return pt('Scheduled'); } },
  { key: 'published', get label() { return pt('Published'); } },
  // İncelemeler (Reviews modülü): "Bu bir inceleme" işaretli yazılar; hiç yoksa düğme görünmez.
  { key: 'reviews', get label() { return pt('Reviews'); } },
  { key: 'untranslated', get label() { return pt('Missing a translation'); } },
];
const MORE: { key: Filter; label: string }[] = [
  { key: 'needs-update', get label() { return pt('Waiting for an update'); } },
  { key: 'stale-translation', get label() { return pt('Outdated translation'); } },
  { key: 'weak-seo', get label() { return pt('Low SEO score'); } },
  { key: 'featured', get label() { return pt('Featured'); } },
  { key: 'no-keyword', get label() { return pt('No focus keyword'); } },
  { key: 'no-cover', get label() { return pt('No cover'); } },
  { key: 'noindex', get label() { return pt('Hidden from search'); } },
];
const SORTS: { key: Sort; label: string }[] = [
  { key: 'edited', get label() { return pt('Last edited'); } },
  { key: 'published', get label() { return pt('Publish date'); } },
  { key: 'views', get label() { return pt('Views (30 days)'); } },
  { key: 'comments', get label() { return pt('Number of comments'); } },
  { key: 'seo', get label() { return pt('SEO score (lowest first)'); } },
  { key: 'words', get label() { return pt('Word count'); } },
  { key: 'title', get label() { return pt('Title (A–Z)'); } },
];
/** "Diğer" menüsünün başındaki, ilgilenilmesi gereken yazılar: sayıları menü düğmesinde de görünür. */
const ATTENTION: Filter[] = ['needs-update', 'stale-translation', 'weak-seo'];
const SEO_TONE = (s: number) => (s >= 80 ? 'var(--read)' : s >= 50 ? 'var(--caution)' : 'var(--destructive)');

const fold = (s: string) => s.toLocaleLowerCase('tr').replace(/[çğıöşüâîû]/g, (c) => ({ ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u' })[c] ?? c).normalize('NFKD').replace(/[̀-ͯ]/g, '');
const minScore = (r: PostListRow) => Math.min(...Object.values(r.seo).map((s) => s.score), 100);
// İşlev olarak: sitenin saat dilimi her çizimde okunur (ayar değişince sunucudaki ilk çizim de değişir).
const dayFmt = { format: (d: Date) => new Intl.DateTimeFormat(panelTag(), { day: 'numeric', month: 'short', year: 'numeric', timeZone: timeZone() }).format(d) };
const rel = () => new Intl.RelativeTimeFormat(panelTag(), { numeric: 'auto' });
/** "3 gün sonra", "yarın", "2 saat sonra" */
function relative(iso: string) {
  const diff = new Date(iso).getTime() - Date.now();
  const h = Math.round(diff / 3_600_000);
  return Math.abs(h) < 24 ? rel().format(h, 'hour') : rel().format(Math.round(diff / 86_400_000), 'day');
}

/** Alıntıyı aranan kelimelerin geçtiği ve geçmediği parçalara böler (vurgulamak için); eşleşme katlanmış metinde aranır. */
function mark(text: string, terms: string[]) {
  const origin: number[] = [];
  let folded = '';
  for (let i = 0; i < text.length; i++) {
    const f = fold(text[i]!);
    for (let k = 0; k < f.length; k++) origin.push(i);
    folded += f;
  }
  const hit = new Array<boolean>(text.length).fill(false);
  for (const t of terms) for (let at = folded.indexOf(t); at >= 0; at = folded.indexOf(t, at + t.length)) for (let k = at; k < at + t.length; k++) hit[origin[k]!] = true;
  const out: { text: string; hit: boolean }[] = [];
  for (let i = 0; i < text.length; i++) {
    const last = out[out.length - 1];
    if (last && last.hit === hit[i]) last.text += text[i];
    else out.push({ text: text[i]!, hit: hit[i]! });
  }
  return out;
}

/** Yayındaki yazının neden güncellenmesi gerektiği: bir yıldır metni değişmedi ya da görüntülenmesi önceki 30 güne göre
 *  yarıdan fazla düştü (en az 20 görüntülemeden). Gerekmiyorsa null. */
function updateReason(r: PostListRow): string | null {
  if (r.state !== 'published') return null;
  const at = new Date(r.contentUpdatedAt ?? r.publishedAt ?? r.updatedAt).getTime();
  const months = Math.floor((Date.now() - at) / (30.44 * 86_400_000));
  if (months >= 12) return months >= 24 ? pt('Not updated for {v1} {v1|year|years}', { v1: Math.floor(months / 12) }) : pt('Not updated for {months} {months|month|months}', { months });
  if (r.viewsPrev >= 20 && r.views <= r.viewsPrev * 0.5) return pt('Views down {v1}%', { v1: Math.round((1 - r.views / r.viewsPrev) * 100) });
  return null;
}
/** Önceki 30 güne göre görüntülenme değişimi (%); az veride ya da küçük oynamada gösterilmez. */
function trend(r: PostListRow): number | null {
  if (r.viewsPrev < 10) return null;
  const t = Math.round(((r.views - r.viewsPrev) / r.viewsPrev) * 100);
  return Math.abs(t) >= 10 ? t : null;
}

const MATCH: Record<Filter, (r: PostListRow) => boolean> = {
  all: (r) => r.state !== 'trash',
  draft: (r) => r.state === 'draft',
  scheduled: (r) => r.state === 'scheduled',
  published: (r) => r.state === 'published',
  reviews: (r) => r.state !== 'trash' && r.review !== null,
  untranslated: (r) => r.state !== 'trash' && r.missing.length > 0,
  'stale-translation': (r) => r.state !== 'trash' && r.stale.length > 0,
  'needs-update': (r) => updateReason(r) !== null,
  'featured': (r) => r.state !== 'trash' && r.featured,
  'weak-seo': (r) => r.state !== 'trash' && minScore(r) < 50,
  'no-keyword': (r) => r.state !== 'trash' && Object.values(r.seo).some((s) => !s.keyword),
  'no-cover': (r) => r.state !== 'trash' && !r.cover,
  noindex: (r) => r.state !== 'trash' && r.noindex,
  ideas: (r) => r.state === 'draft' && r.words === 0,
  trash: (r) => r.state === 'trash',
};

const SORTERS: Record<Sort, (a: PostListRow, b: PostListRow) => number> = {
  edited: (a, b) => b.updatedAt.localeCompare(a.updatedAt),
  published: (a, b) => (b.publishedAt ?? '').localeCompare(a.publishedAt ?? '') || b.updatedAt.localeCompare(a.updatedAt),
  views: (a, b) => b.views - a.views,
  comments: (a, b) => b.comments - a.comments,
  seo: (a, b) => minScore(a) - minScore(b),
  words: (a, b) => b.words - a.words,
  title: (a, b) => a.title.localeCompare(b.title, panelTag()),
};

/** Panelin yazılar listesi: durum ve nitelik süzgeçleri, sıralama, arama (başlık ve etiket anında, metin sunucuda),
 *  satır menüsü, toplu işlemler, çöp kutusu ve takvim görünümü. Süzgeçler adreste tutulur (paylaşılabilir, geri tuşu çalışır). */
export default function PostList({ rows, categories, languages, enabled, query, trashDays }: {
  rows: PostListRow[];
  /** Yazı kategorileri, panelde verilen sırayla. */
  categories: { id: number; title: string }[];
  languages: { code: string; name: string }[];
  enabled: string[];
  query: Record<string, string>;
  trashDays: number;
}) {
  // Liste işlemlerden sonra sunucunun döndürdüğü yeni hâlle güncellenir; sayfa yenilenmez.
  const [items, setItems] = useState(rows);
  // Hızlı düzenlemede açık satır (başlıklar ve kategori).
  const [editing, setEditing] = useState<number | null>(null);
  // ?review=1: İncelemeler sayfasındaki "İncelemeleri gör" bağlantısı.
  const [filter, setFilter] = useState<Filter>((query.status as Filter) in MATCH ? (query.status as Filter) : query.review ? 'reviews' : 'all');
  const [sort, setSort] = useState<Sort>((query.sort as Sort) in SORTERS ? (query.sort as Sort) : 'edited');
  const [tag, setTag] = useState(query.tag ?? '');
  // Kategori süzgeci: kategorinin kimliği, 'none' (kategorisiz) ya da boş (hepsi).
  const [category, setCategory] = useState(query.category === 'none' || categories.some((c) => String(c.id) === query.category) ? query.category! : '');
  const categoryTitle = useMemo(() => new Map(categories.map((c) => [c.id, c.title])), [categories]);
  const [view, setView] = useState<'list' | 'calendar'>(query.view === 'calendar' ? 'calendar' : 'list');
  const [month, setMonth] = useState(() => (/^\d{4}-\d{2}$/.test(query.month ?? '') ? query.month! : isoDay(new Date()).slice(0, 7)));
  const [q, setQ] = useState(query.q ?? '');
  // Telefonda etiket, sıralama ve Etiketler bağlantısı "Süzgeç" düğmesinin arkasında; geniş ekranda hep görünür.
  const [moreOpen, setMoreOpen] = useState(false);
  const [bodyHits, setBodyHits] = useState<Map<number, string>>(new Map());
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<{ title: string; text: string; action: Action | 'empty-trash'; ids: number[]; destructive?: boolean; cta: string } | null>(null);
  // Shift ile aralık seçimi için son tıklanan satır.
  const anchor = useRef<number | null>(null);
  // Klavyeyle gezinmede imlecin bulunduğu satır (listedeki sırası); -1: yok.
  const searchRef = useRef<HTMLInputElement>(null);

  // Süzgeçler adrese yazılır.
  useEffect(() => {
    const p = new URLSearchParams();
    if (filter !== 'all') p.set('status', filter);
    if (sort !== 'edited') p.set('sort', sort);
    if (tag) p.set('tag', tag);
    if (category) p.set('category', category);
    if (view === 'calendar') (p.set('view', 'calendar'), p.set('month', month));
    if (q.trim()) p.set('q', q.trim());
    const next = `${location.pathname}${p.size ? `?${p}` : ''}`;
    if (next !== location.pathname + location.search) history.replaceState(null, '', next);
  }, [filter, sort, tag, category, view, month, q]);

  // Gövdede arama: yazmayı bırakınca sunucuya sorulur; başlık ve etiketle birleştirilir.
  useEffect(() => {
    if (q.trim().length < 2) return setBodyHits(new Map());
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      fetch(`/api/admin/post-search?q=${encodeURIComponent(q)}`, { signal: ctrl.signal })
        .then((r) => (r.ok ? r.json() : { hits: [] }))
        .then((j: { hits: { id: number; snippet: string }[] }) => setBodyHits(new Map(j.hits.map((h) => [h.id, h.snippet]))))
        .catch(() => {});
    }, 250);
    return () => (clearTimeout(t), ctrl.abort());
  }, [q]);

  // Seçim süzgeç değişince sıfırlanır: görünmeyen yazıya habersizce işlem yapılmasın.
  useEffect(() => {
    setSelected(new Set());
    anchor.current = null;
    setCursor(-1);
  }, [filter, tag, category, q, view]);

  const counts = useMemo(() => Object.fromEntries((Object.keys(MATCH) as Filter[]).map((k) => [k, items.filter(MATCH[k]).length])) as Record<Filter, number>, [items]);
  const attention = useMemo(() => items.filter((r) => ATTENTION.some((k) => MATCH[k](r))).length, [items]);
  const allTags = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of items) if (r.state !== 'trash') for (const g of r.tags) m.set(g, (m.get(g) ?? 0) + 1);
    return [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], panelTag()));
  }, [items]);
  const terms = useMemo(() => fold(q).split(/\s+/).filter(Boolean), [q]);
  const list = useMemo(
    () => items
      .filter(MATCH[filter])
      .filter((r) => !tag || r.tags.includes(tag))
      .filter((r) => !category || (category === 'none' ? r.categoryId === null : String(r.categoryId) === category))
      .filter((r) => !terms.length || terms.every((t) => r.search.includes(t)) || bodyHits.has(r.id))
      .sort(SORTERS[sort]),
    [items, filter, tag, category, terms, bodyHits, sort],
  );
  const inTrash = filter === 'trash';
  const allChecked = list.length > 0 && list.every((r) => selected.has(r.id));
  const filtered = filter !== 'all' || Boolean(tag) || Boolean(category) || Boolean(q.trim());
  const clearFilters = () => (setFilter('all'), setTag(''), setCategory(''), setQ(''));

  // Klavye (Gelen kutusundaki gibi): j/k satırda gezinir, x seçer (Shift ile aralık), ↵ ya da o açar,
  // / aramaya, n yeni fikre gider, Esc seçimi temizler (bkz. useListKeys).
  const { cursor, setCursor } = useListKeys({
    items: list,
    enabled: view === 'list' && !confirm && editing === null,
    rowSelector: (r) => `[data-satir="${r.id}"]`,
    onOpen: (r) => (location.href = adm(`/posts/${r.id}`)),
    onToggle: (r, range) => toggle(r.id, range),
    onClear: () => setSelected(new Set()),
    onSearch: () => searchRef.current?.focus(),
    extra: (k, e) => {
      // e: imlecin olduğu satırı hızlı düzenle.
      if (k === 'e' && list[cursor] && list[cursor]!.state !== 'trash') {
        e.preventDefault();
        setEditing(list[cursor]!.id);
        return true;
      }
      if (k !== 'n') return false;
      const idea = document.getElementById('yeni-fikir');
      if (!idea) return false;
      e.preventDefault();
      idea.focus();
      return true;
    },
  });

  /** Kutuya tıklama; Shift basılıysa son tıklanan satırdan bu satıra kadar hepsi aynı duruma gelir. */
  const toggle = (id: number, range: boolean) => {
    const on = !selected.has(id);
    const from = anchor.current === null ? -1 : list.findIndex((r) => r.id === anchor.current);
    const to = list.findIndex((r) => r.id === id);
    setSelected((s) => {
      const n = new Set(s);
      const ids = range && from >= 0 ? list.slice(Math.min(from, to), Math.max(from, to) + 1).map((r) => r.id) : [id];
      for (const x of ids) if (on) n.add(x); else n.delete(x);
      return n;
    });
    anchor.current = id;
  };

  const DONE: Partial<Record<Action | 'empty-trash', (n: number) => string>> = {
    publish: (n) => pt('{n} {n|post|posts} published', { n }),
    draft: (n) => pt('{n} {n|post|posts} unpublished', { n }),
    feature: (n) => pt('{n} {n|post|posts} featured', { n }),
    unfeature: (n) => pt('{n} {n|post|posts} no longer featured', { n }),
    restore: (n) => pt('{n} {n|post|posts} restored as {n|a draft|drafts}', { n }),
    undoTrash: (n) => pt('{n} {n|post|posts} restored', { n }),
    delete: (n) => pt('{n} {n|post|posts} permanently deleted', { n }),
    'empty-trash': (n) => pt('Trash emptied ({n} {n|post|posts})', { n }),
    reschedule: () => pt('Publish date changed'),
    setCategory: (n) => pt('Category changed for {n} {n|post|posts}', { n }),
  };
  const run = async (action: Action | 'empty-trash', ids: number[], extra: { tag?: string; date?: string; restore?: number[]; category?: number | null } = {}) => {
    setBusy(true);
    try {
      const json = await api('/api/admin/posts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, ids, ...extra }) }, pt('The action could not be completed.'));
      setItems(json.rows as PostListRow[]);
      setConfirm(null);
      // Ortadan kalkan ya da süzgeçten çıkan yazılar seçimde kalmasın.
      if (action !== 'addTag' && action !== 'removeTag' && action !== 'reschedule') setSelected(new Set());
      if (action === 'trash') {
        // Çöpe taşıma onay sormaz; hemen ardından "Geri al" ile önceki hâline (yayındaysa yayına) döner.
        const republish = items.filter((r) => ids.includes(r.id) && (r.state === 'published' || r.state === 'scheduled')).map((r) => r.id);
        toast.success(pt('{changed} {changed|post|posts} moved to the trash', { changed: json.changed }), { action: { label: pt('Undo'), onClick: () => void run('undoTrash', ids, { restore: republish }) }, duration: 10_000 });
      } else if (action === 'addTag' || action === 'removeTag') {
        toast.success(pt('“{tag}” {v2} · {changed} {changed|post|posts}', { tag: extra.tag, v2: action === 'addTag' ? pt('added') : pt('removed'), changed: json.changed }));
      } else {
        toast.success(DONE[action]?.(json.changed) ?? pt('{changed} {changed|post|posts} updated', { changed: json.changed }));
      }
      return true;
    } catch (e) {
      toast.error((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const quickSave = async (id: number, titles: Record<string, string>, category: number | null) => {
    try {
      const json = await api('/api/admin/posts', { method: 'POST', json: { action: 'quick-edit', id, titles, category } }, pt('The changes could not be saved.'));
      setItems(json.rows as PostListRow[]);
      setEditing(null);
      if (json.changed) toast.success(pt('Saved'));
      // Satır yerinde kalır; klavyeyle gezinme oradan sürer.
      requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-satir="${id}"] a`)?.focus());
      return true;
    } catch (e) {
      toast.error((e as Error).message);
      return false;
    }
  };
  // Düzenleyiciden gelen bildirim (örn. çöpe taşıma; varsa "Geri al" ile).
  useEffect(() => {
    const raw = sessionStorage.getItem('yazilar-bildirim');
    if (!raw) return;
    sessionStorage.removeItem('yazilar-bildirim');
    let note: { text: string; undo?: { ids: number[]; restore: number[] } };
    try {
      note = raw.startsWith('{') ? JSON.parse(raw) : { text: raw };
    } catch {
      note = { text: raw };
    }
    const undo = note.undo;
    toast.success(note.text, undo ? { action: { label: pt('Undo'), onClick: () => void run('undoTrash', undo.ids, { restore: undo.restore }) }, duration: 10_000 } : undefined);
    // Yalnızca açılışta.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /** Hızlı fikir: başlığı yazılan yeni bir taslak; liste sayfadan çıkmadan güncellenir. */
  const addIdea = async (title: string) => {
    try {
      const json = await api('/api/admin/posts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'idea', title }) }, pt('The idea could not be saved.'));
      setItems(json.rows as PostListRow[]);
      toast.success(pt('Idea added to drafts'), { action: { label: pt('Start writing'), onClick: () => (location.href = adm(`/posts/${json.id}`)) } });
      return true;
    } catch (e) {
      toast.error((e as Error).message);
      return false;
    }
  };
  const duplicate = async (id: number) => {
    const res = await fetch(`/api/admin/post?id=${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'duplicate' }) });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return toast.error(json.error || pt('Could not copy.'));
    location.href = adm(`/posts/${json.id}`);
  };
  const ask = (action: Action | 'empty-trash', ids: number[]) => {
    const n = ids.length;
    if (action === 'publish') setConfirm({ action, ids, title: pt('Publish {n} {n|post|posts}?', { n }), text: pt('Posts without a date are published now; those with a future date are scheduled. An email goes out for posts with “Announce to subscribers” on.'), cta: pt('Publish') });
    else if (action === 'draft') setConfirm({ action, ids, title: pt('Unpublish {n} {n|post|posts}?', { n }), text: pt('The posts become drafts and disappear from the site; their addresses are kept.'), cta: pt('Unpublish') });
    else if (action === 'delete') setConfirm({ action, ids, title: pt('Delete {n} {n|post|posts} permanently?', { n }), text: pt('They are deleted with their text, versions and comments. This cannot be undone.'), cta: pt('Delete permanently'), destructive: true });
    else if (action === 'empty-trash') setConfirm({ action, ids: [], title: pt('Empty the trash?'), text: pt('{trash} {trash|post is|posts are} permanently deleted with all comments. This cannot be undone.', { trash: counts.trash }), cta: pt('Empty ##verb'), destructive: true });
    else void run(action, ids);
  };

  const filterBtn = (f: { key: Filter; label: string }) => (
    <button
      key={f.key}
      type="button"
      aria-pressed={filter === f.key}
      onClick={() => setFilter(f.key)}
      className={cn('inline-flex h-8 items-center rounded-md px-3 text-sm font-medium', filter === f.key ? 'bg-card text-foreground shadow-sm dark:bg-white/12' : 'text-muted-foreground hover:text-foreground')}
    >
      {f.label}<span className="tnum ms-1.5 text-xs text-muted-foreground">{counts[f.key]}</span>
    </button>
  );
  const select = 'h-8 rounded-md border border-input bg-card px-2 text-[0.8125rem] shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25';
  const activeMore = MORE.find((m) => m.key === filter);

  if (!items.length) {
    return (
      <div className="grid place-items-center rounded-2xl border border-dashed px-6 py-16 text-center">
        <FileText className="size-8 text-muted-foreground" />
        <p className="mt-3 font-medium">{pt('No posts yet')}</p>
        <p className="mt-1 text-sm text-muted-foreground">{pt('Your first post is saved automatically as a draft.')}</p>
        <a className="btn mt-5" href={adm('/posts/new')}>{pt('Start writing')}</a>
      </div>
    );
  }

  return (
    <div className="pb-20">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="yana-kay inline-flex max-w-full gap-1 rounded-lg bg-muted p-1 [&>*]:shrink-0" role="group" aria-label={pt('Status')}>
          {MAIN.filter((f) => counts[f.key] > 0 || f.key === 'all' || f.key === filter).map(filterBtn)}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" className={cn('inline-flex h-8 items-center gap-1 rounded-md px-3 text-sm font-medium', activeMore ? 'bg-card text-foreground shadow-sm dark:bg-white/12' : 'text-muted-foreground hover:text-foreground')}>
                {activeMore ? <>{activeMore.label}<span className="tnum ms-1 text-xs text-muted-foreground">{counts[activeMore.key]}</span></> : pt('Other')}
                {!activeMore && attention > 0 && (
                  <span className="tnum ms-1 rounded-full bg-[color:var(--caution)]/15 px-1.5 text-xs font-semibold text-[color:var(--caution)]" title={pt('{n} {n|post needs|posts need} attention', { n: attention })}>{attention}</span>
                )}
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-60">
              {MORE.map((m, i) => (
                <div key={m.key} className="contents">
                  {i === 0 && <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">{pt('Needs attention')}</DropdownMenuLabel>}
                  {i === ATTENTION.length && <DropdownMenuSeparator />}
                  <DropdownMenuItem onSelect={() => setFilter(m.key)} disabled={!counts[m.key]}>
                    <span className="flex-1">{m.label}</span>
                    <span className={cn('tnum text-xs', ATTENTION.includes(m.key) && counts[m.key] ? 'font-semibold text-[color:var(--caution)]' : 'text-muted-foreground')}>{counts[m.key]}</span>
                  </DropdownMenuItem>
                </div>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          {counts.trash > 0 && (
            <button type="button" aria-pressed={inTrash} onClick={() => setFilter('trash')} className={cn('inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-sm font-medium', inTrash ? 'bg-card text-foreground shadow-sm dark:bg-white/12' : 'text-muted-foreground hover:text-foreground')}>
              <Trash2 className="size-3.5" /><Rich text={pt('Trash<0>{trash}</0>', { trash: counts.trash })} tags={[<span className="tnum text-xs text-muted-foreground" />]} />
            </button>
          )}
        </div>
        <div className="ms-auto flex flex-wrap items-center gap-2">
          <Segmented label={pt('View')} value={view} onChange={setView} options={[{ value: 'list', label: <><ListIcon className="size-3.5" />{pt('List')}</> }, { value: 'calendar', label: <><CalendarDays className="size-3.5" />{pt('Calendar')}</> }]} />
        </div>
      </div>

      {view === 'list' && (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <label className="relative min-w-0 flex-1 sm:min-w-56">
            <Search className="pointer-events-none absolute top-1/2 start-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <input ref={searchRef} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={pt('Search posts')} aria-label={pt('Search posts')} autoComplete="off" className="h-10 w-full rounded-md border border-input bg-card pe-3 ps-8 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25 sm:h-9" />
          </label>
          <button type="button" onClick={() => setMoreOpen((v) => !v)} aria-expanded={moreOpen} aria-label={pt('Filter and sort')}
            className={cn('relative grid size-10 shrink-0 place-items-center rounded-md border bg-card text-muted-foreground shadow-xs sm:hidden', moreOpen && 'border-ring text-foreground')}>
            <SlidersHorizontal className="size-4" />
            {(tag || category || sort !== 'edited') && <span className="absolute -top-1 -end-1 size-2.5 rounded-full border-2 border-background bg-write" />}
          </button>
          <div className={cn('w-full flex-wrap items-center gap-2 sm:flex sm:w-auto', moreOpen ? 'flex' : 'hidden')}>
          {allTags.length > 0 && (
            <select value={tag} onChange={(e) => setTag(e.target.value)} aria-label={pt('Filter by tag')} className={cn(select, 'h-10 flex-1 sm:h-9 sm:flex-none')}>
              <option value="">{pt('All tags')}</option>
              {allTags.map(([g, n]) => <option key={g} value={g}>{g} ({n})</option>)}
            </select>
          )}
          {categories.length > 0 && (
            <select value={category} onChange={(e) => setCategory(e.target.value)} aria-label={pt('Filter by category')} className={cn(select, 'h-10 flex-1 sm:h-9 sm:flex-none')}>
              <option value="">{pt('All categories')}</option>
              {categories.map((c) => <option key={c.id} value={String(c.id)}>{c.title} ({items.filter((r) => r.state !== 'trash' && r.categoryId === c.id).length})</option>)}
              <option value="none">{pt('No category')} ({items.filter((r) => r.state !== 'trash' && r.categoryId === null).length})</option>
            </select>
          )}
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label={pt('Sort')} className={cn(select, 'h-10 flex-1 sm:h-9 sm:flex-none')}>
            {SORTS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
          </select>
          <a href={adm('/posts/tags')} className="inline-flex h-10 items-center gap-1.5 rounded-md px-2.5 text-sm text-muted-foreground hover:bg-accent hover:text-foreground sm:h-9"><Tags className="size-4" />{pt('Tags')}</a>
          <a href={adm('/posts/categories')} className="inline-flex h-10 items-center gap-1.5 rounded-md px-2.5 text-sm text-muted-foreground hover:bg-accent hover:text-foreground sm:h-9"><FolderTree className="size-4" />{pt('Categories')}</a>
          </div>
        </div>
      )}

      {inTrash && view === 'list' && (
        <div className="mb-3 flex flex-wrap items-center gap-3 rounded-xl border px-4 py-3 text-sm">
          <span className="flex-1 text-muted-foreground">{pt('Posts in the trash are permanently deleted after {trashDays} days. A restored post comes back as a draft.', { trashDays })}</span>
          <Button size="sm" variant="outline" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => ask('empty-trash', [])}>{pt('Empty the trash')}</Button>
        </div>
      )}

      {view === 'calendar' ? (
        <Calendar rows={items.filter((r) => r.state !== 'trash')} month={month} onMonth={setMonth} onMove={(id, date) => run('reschedule', [id], { date })} />
      ) : list.length === 0 ? (
        <div className="grid justify-items-center gap-3 rounded-2xl border border-dashed px-6 py-10 text-center text-sm text-muted-foreground" role="status">
          <p>{q ? pt('No posts match the search.') : pt('No posts match this filter.')}</p>
          {filtered && <Button variant="outline" size="sm" onClick={clearFilters}>{pt('Clear filter')}</Button>}
        </div>
      ) : (
        <ul className="overflow-hidden rounded-2xl border bg-card shadow-tile">
          <li className="flex items-center gap-3 border-b bg-muted/40 px-4 py-2 text-xs text-muted-foreground sm:px-5">
            <label className="-m-2 grid place-items-center p-2"><input type="checkbox" checked={allChecked} onChange={() => setSelected(allChecked ? new Set() : new Set(list.map((r) => r.id)))} aria-label={pt('Select all visible posts')} className="size-4 accent-[color:var(--write)] pointer-coarse:size-5" /></label>
            <span className="tnum">{selected.size ? pt('{size} selected', { size: selected.size }) : pt('{list} {list|post|posts}', { list: list.length })}</span>
            {!selected.size && list.length > 2 && <span className="hidden text-muted-foreground/70 md:inline">{pt('· j/k move · x select · ↵ open · e quick edit · hold Shift to select a range')}</span>}
          </li>
          {(filter === 'all' || filter === 'draft' || filter === 'ideas') && !q.trim() && !tag && <IdeaRow onAdd={addIdea} />}
          {list.map((r, i) => editing === r.id ? (
            <QuickEdit
              key={r.id}
              r={r}
              languages={languages}
              categories={categories}
              onSave={(titles, category) => quickSave(r.id, titles, category)}
              onCancel={() => {
                setEditing(null);
                requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-satir="${r.id}"] a`)?.focus());
              }}
            />
          ) : (
            <Row
              key={r.id}
              r={r}
              active={i === cursor}
              reason={filter === 'needs-update' ? updateReason(r) : null}
              onExport={() => (location.href = `/api/admin/posts-export?ids=${r.id}`)}
              checked={selected.has(r.id)}
              onCheck={(range) => toggle(r.id, range)}
              languages={languages}
              enabled={enabled}
              onAction={(a) => ask(a, [r.id])}
              onDuplicate={() => duplicate(r.id)}
              onQuickEdit={() => setEditing(r.id)}
              trashDays={trashDays}
              snippet={terms.length && !terms.every((t) => r.search.includes(t)) ? bodyHits.get(r.id) : undefined}
              terms={terms}
              category={r.categoryId ? categoryTitle.get(r.categoryId) ?? null : null}
            />
          ))}
        </ul>
      )}

      {selected.size > 0 && view === 'list' && (
        <div className="fixed inset-x-3 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-30 mx-auto flex max-w-3xl flex-wrap items-center gap-1.5 rounded-2xl border bg-popover p-2 shadow-2xl lg:bottom-6" role="toolbar" aria-label={pt('Bulk actions')}>
          <span className="tnum px-2 text-sm font-medium">{pt('{size} selected', { size: selected.size })}</span>
          <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>{pt('Clear')}</Button>
          <span className="mx-1 h-5 w-px bg-border" />
          {inTrash ? (
            <>
              <Button variant="outline" size="sm" disabled={busy} onClick={() => ask('restore', [...selected])}><RotateCcw />{pt('Undo')}</Button>
              <Button variant="outline" size="sm" disabled={busy} className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => ask('delete', [...selected])}><Trash2 />{pt('Delete permanently')}</Button>
            </>
          ) : (
            <>
              <Button variant="outline" size="sm" disabled={busy} onClick={() => ask('publish', [...selected])}>{pt('Publish')}</Button>
              <Button variant="outline" size="sm" disabled={busy} onClick={() => ask('draft', [...selected])}>{pt('Move to drafts')}</Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild><Button variant="outline" size="sm" disabled={busy}><Star />{pt('Feature ##verb')}</Button></DropdownMenuTrigger>
                <DropdownMenuContent>
                  <DropdownMenuItem onSelect={() => ask('feature', [...selected])}>{pt('Feature ##verb')}</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => ask('unfeature', [...selected])}>{pt('Stop featuring')}</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              {categories.length > 0 && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild><Button variant="outline" size="sm" disabled={busy}><FolderTree />{pt('Category')}</Button></DropdownMenuTrigger>
                  <DropdownMenuContent className="max-h-80 overflow-y-auto">
                    <DropdownMenuLabel>{pt('Move to category')}</DropdownMenuLabel>
                    {categories.map((c) => <DropdownMenuItem key={c.id} onSelect={() => void run('setCategory', [...selected], { category: c.id })}>{c.title}</DropdownMenuItem>)}
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onSelect={() => void run('setCategory', [...selected], { category: null })}>{pt('No category')}</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
              <TagMenu
                disabled={busy}
                all={allTags.map(([g]) => g)}
                onSelected={[...new Set(items.filter((r) => selected.has(r.id)).flatMap((r) => r.tags))]}
                onRun={(action, t) => run(action, [...selected], { tag: t })}
              />
              <Button variant="outline" size="sm" disabled={busy} onClick={() => (location.href = `/api/admin/posts-export?ids=${[...selected].join(',')}`)} title={pt('Download the selected posts as Markdown')}><Download />{pt('Export ##verb')}</Button>
              <Button variant="outline" size="sm" disabled={busy} className="ms-auto text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => ask('trash', [...selected])}><Trash2 />{pt('Move to trash')}</Button>
            </>
          )}
        </div>
      )}

      <AlertDialog open={Boolean(confirm)} onOpenChange={(v) => !v && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm?.title}</AlertDialogTitle>
            <AlertDialogDescription>{confirm?.text}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{pt('Cancel')}</AlertDialogCancel>
            <AlertDialogAction variant={confirm?.destructive ? 'destructive' : 'default'} disabled={busy} onClick={(e) => { e.preventDefault(); if (confirm) void run(confirm.action, confirm.ids); }}>{confirm?.cta}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** Listenin başındaki hızlı fikir satırı: başlık yazılıp Enter'a basılınca yalnızca başlıklı bir taslak oluşur. */
function IdeaRow({ onAdd }: { onAdd: (title: string) => Promise<boolean> }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <li className="flex items-center gap-3 border-b px-4 py-1.5 sm:gap-4 sm:px-5">
      <Lightbulb className="size-4 shrink-0 text-muted-foreground" />
      <form
        className="min-w-0 flex-1"
        onSubmit={async (e) => {
          e.preventDefault();
          const t = text.trim();
          if (!t || busy) return;
          setBusy(true);
          if (await onAdd(t)) setText('');
          setBusy(false);
        }}
      >
        <input
          id="yeni-fikir"
          value={text}
          maxLength={200}
          disabled={busy}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && (setText(''), e.currentTarget.blur())}
          placeholder={pt('New idea: type its title and press Enter')}
          aria-label={pt('New idea')}
          autoComplete="off"
          className="h-8 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
        />
      </form>
      {text.trim() && <span className="hidden shrink-0 text-xs text-muted-foreground sm:inline">{pt('↵ save as draft')}</span>}
    </li>
  );
}

/** Toplu etiket işlemi: yazılan ya da seçilen etiket seçili yazılara eklenir veya onlardan kaldırılır. */
function TagMenu({ disabled, all, onSelected, onRun }: { disabled: boolean; all: string[]; onSelected: string[]; onRun: (action: 'addTag' | 'removeTag', tag: string) => Promise<boolean> }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const t = text.trim();
  const hints = all.filter((g) => !t || fold(g).includes(fold(t))).slice(0, 6);
  const go = async (action: 'addTag' | 'removeTag', tag: string) => {
    setOpen(false);
    if (await onRun(action, tag)) setText('');
  };
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild><Button variant="outline" size="sm" disabled={disabled}><Tags />{pt('Tag')}</Button></DropdownMenuTrigger>
      <DropdownMenuContent className="w-64" onCloseAutoFocus={(e) => e.preventDefault()}>
        <div className="p-1">
          <input
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
            // Menü yazılan harfle öğe arar; kutuya yazarken araya girmesin.
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter' && !e.nativeEvent.isComposing && t) (e.preventDefault(), void go('addTag', t));
            }}
            placeholder={pt('Type a tag')}
            aria-label={pt('Tag')}
            className="h-8 w-full rounded-md border border-input bg-card px-2 text-sm outline-none focus-visible:border-ring"
          />
        </div>
        {t && (
          <>
            <DropdownMenuItem onSelect={() => void go('addTag', t)}><Plus />{pt('Add “{t}”', { t })}</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void go('removeTag', t)}><Trash2 />{pt('Remove “{t}”', { t })}</DropdownMenuItem>
          </>
        )}
        {!t && onSelected.length > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="text-xs text-muted-foreground">{pt('Remove from selected')}</DropdownMenuLabel>
            {onSelected.slice(0, 6).map((g) => <DropdownMenuItem key={`r${g}`} onSelect={() => void go('removeTag', g)}><Trash2 />{g}</DropdownMenuItem>)}
          </>
        )}
        {hints.length > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="text-xs text-muted-foreground">{pt('Add')}</DropdownMenuLabel>
            {hints.map((g) => <DropdownMenuItem key={`a${g}`} onSelect={() => void go('addTag', g)}><Plus />{g}</DropdownMenuItem>)}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Satır içinde başlıkları (yazının bulunduğu her dilde) ve kategoriyi düzenler. Enter kaydeder, Esc vazgeçer. */
function QuickEdit({ r, languages, categories, onSave, onCancel }: {
  r: PostListRow;
  languages: { code: string; name: string }[];
  categories: { id: number; title: string }[];
  onSave: (titles: Record<string, string>, category: number | null) => Promise<boolean>;
  onCancel: () => void;
}) {
  const langs = languages.filter((l) => l.code in r.titles);
  const [titles, setTitles] = useState<Record<string, string>>(() => Object.fromEntries(langs.map((l) => [l.code, r.titles[l.code] ?? ''])));
  const [category, setCategory] = useState<number | null>(r.categoryId);
  const [saving, setSaving] = useState(false);
  const empty = langs.some((l) => !titles[l.code]?.trim());
  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (saving || empty) return;
    setSaving(true);
    const ok = await onSave(titles, category);
    if (!ok) setSaving(false);
  };
  return (
    <li data-satir={r.id} className="border-b bg-accent/40 px-4 py-3 last:border-b-0 sm:px-5">
      <form onSubmit={submit} onKeyDown={(e) => e.key === 'Escape' && (e.stopPropagation(), onCancel())} className="grid gap-2" aria-label={pt('Quick edit: {title}', { title: r.title })}>
        {langs.map((l, i) => (
          <label key={l.code} className="flex items-center gap-2">
            {langs.length > 1 && <span className="w-8 shrink-0 text-[0.7rem] font-semibold text-muted-foreground">{l.code.toUpperCase()}</span>}
            <input
              autoFocus={i === 0}
              value={titles[l.code] ?? ''}
              maxLength={200}
              onChange={(e) => setTitles({ ...titles, [l.code]: e.target.value })}
              aria-label={pt('Title ({langName})', { langName: l.name })}
              className="h-9 min-w-0 flex-1 rounded-md border border-input bg-card px-3 text-sm font-medium shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25"
            />
          </label>
        ))}
        <div className="flex flex-wrap items-center gap-2">
          {categories.length > 0 && (
            <select value={category ? String(category) : ''} onChange={(e) => setCategory(Number(e.target.value) || null)} aria-label={pt('Category')} className="h-8 rounded-md border border-input bg-card px-2 text-[0.8125rem] shadow-xs outline-none focus-visible:border-ring">
              <option value="">{pt('No category')}</option>
              {categories.map((c) => <option key={c.id} value={String(c.id)}>{c.title}</option>)}
            </select>
          )}
          <span className="text-xs text-muted-foreground">{r.state === 'published' ? pt('The address stays the same; the change is live at once.') : pt('The address stays the same.')}</span>
          <span className="ms-auto flex gap-1.5">
            <Button type="button" size="sm" variant="ghost" onClick={onCancel}>{pt('Cancel')}</Button>
            <Button type="submit" size="sm" disabled={saving || empty} title={empty ? pt('The title cannot be empty.') : '↵'}>{pt('Save')}</Button>
          </span>
        </div>
      </form>
    </li>
  );
}

function Row({ r, checked, onCheck, languages, enabled, onAction, onDuplicate, onQuickEdit, onExport, trashDays, snippet, terms, active, reason, category }: {
  /** Yazının kategorisinin adı; kategorisizse boş. */
  category: string | null;
  r: PostListRow;
  checked: boolean;
  /** Klavyeyle gezinmede imlecin bulunduğu satır. */
  active: boolean;
  /** "Güncelleme bekleyen" süzgecinde nedeni. */
  reason: string | null;
  onExport: () => void;
  /** range: Shift basılıydı (aralık seçimi). */
  onCheck: (range: boolean) => void;
  /** Arama metinde eşleştiyse eşleşmenin geçtiği yerden alıntı. */
  snippet?: string;
  terms: string[];
  languages: { code: string; name: string }[];
  enabled: string[];
  onAction: (a: Action) => void;
  onDuplicate: () => void;
  onQuickEdit: () => void;
  trashDays: number;
}) {
  const edit = adm(`/posts/${r.id}`);
  const date =
    r.state === 'trash' && r.deletedAt
      ? pt('Moved to the trash {v1} · will be deleted in {v2} {v2|day|days}', { v1: dayFmt.format(new Date(r.deletedAt)), v2: Math.max(0, trashDays - Math.floor((Date.now() - new Date(r.deletedAt).getTime()) / 86_400_000)) })
      : r.state === 'draft'
        ? pt('Edited {v1}', { v1: dayFmt.format(new Date(r.updatedAt)) })
        : r.state === 'scheduled' && r.publishedAt
          ? `${dayFmt.format(new Date(r.publishedAt))} · ${relative(r.publishedAt)}`
          : r.publishedAt
            ? dayFmt.format(new Date(r.publishedAt))
            : '';
  return (
    <li data-satir={r.id} className={cn('group relative flex items-center gap-3 border-b px-4 py-3 last:border-b-0 hover:bg-accent/50 sm:gap-4 sm:px-5', checked && 'bg-accent/60', active && 'ring-2 ring-ring/50 ring-inset')}>
      <label className="relative z-10 -m-2.5 grid shrink-0 place-items-center p-2.5"><input type="checkbox" checked={checked} onChange={() => {}} onClick={(e) => onCheck(e.shiftKey)} aria-label={pt('Select {title}', { title: r.title })} className="size-4 accent-[color:var(--write)] pointer-coarse:size-5" /></label>
      <span className={cn('hidden aspect-[1.91/1] w-20 shrink-0 overflow-hidden rounded-md sm:block', r.cover ? 'border bg-muted' : 'border border-dashed')}>
        {r.cover ? <img src={r.cover} alt="" loading="lazy" className="size-full object-cover" /> : <span className="grid size-full place-items-center text-muted-foreground/40" title={pt('No cover')}><FileText className="size-4" /></span>}
      </span>
      <span className="min-w-0 flex-1">
        <a href={edit} className="block truncate font-medium no-underline after:absolute after:inset-0 group-hover:underline group-hover:underline-offset-4">
          {r.featured && <Star className="me-1 mb-0.5 inline size-3.5 fill-current text-[color:var(--caution)]" aria-label={pt('Featured')} />}
          {r.title}
        </a>
        <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[0.8125rem] text-muted-foreground">
          {/* Dar ekranda sağdaki durum sütunu yok; durum burada gösterilir. */}
          <span className="inline-flex items-center gap-1 font-medium sm:hidden" style={{ color: TONE[r.state] }}><span className="size-1.5 rounded-full" style={{ background: TONE[r.state] }} />{LABEL[r.state]}</span>
          <span aria-hidden="true" className="sm:hidden">·</span>
          <span>{date}</span>
          {category && <><span aria-hidden="true">·</span><span className="inline-flex items-center gap-1"><FolderTree className="size-3" />{category}</span></>}
          {r.review && <><span aria-hidden="true">·</span><span className="tnum inline-flex items-center gap-1" title={pt('Review')}><Star className="size-3 text-[color:var(--sun)]" aria-label={pt('Review')} />{[r.review.rating, r.review.category].filter(Boolean).join(' · ') || pt('No rating')}</span></>}
          <span aria-hidden="true">·</span>
          <span className="tnum">{pt('{words} {words|word|words}', { words: r.words })}</span>
          {(r.views > 0 || trend(r) !== null) && (
            <>
              <span aria-hidden="true">·</span>
              <span className="tnum inline-flex items-center gap-1" title={pt('Views in the last 30 days')}>
                {pt('{v1} views', { v1: r.views.toLocaleString(panelTag()) })}
                {trend(r) !== null && (
                  <span className={cn('inline-flex items-center gap-0.5 text-xs font-medium', trend(r)! > 0 ? 'text-[color:var(--read)]' : 'text-[color:var(--caution)]')} title={pt('Compared with the previous 30 days ({v1} views)', { v1: r.viewsPrev.toLocaleString(panelTag()) })}>
                    {trend(r)! > 0 ? <TrendingUp className="size-3" /> : <TrendingDown className="size-3" />}{panelPercent(Math.abs(trend(r)!))}
                  </span>
                )}
              </span>
            </>
          )}
          {r.comments > 0 && <><span aria-hidden="true">·</span><span className="tnum inline-flex items-center gap-1"><MessageSquare className="size-3" />{r.comments}</span></>}
          {r.series && <><span aria-hidden="true">·</span><span>{pt('Series: {series}', { series: r.series })}</span></>}
          {r.noindex && <span className="inline-flex items-center gap-1" title={pt('Not shown in search engines (noindex)')}><EyeOff className="size-3" />{pt('hidden')}</span>}
          {r.notified && <span className="inline-flex items-center gap-1" title={pt('Announced to subscribers')}><Mail className="size-3" />{pt('announced')}</span>}
          {reason && <span className="font-medium text-[color:var(--caution)]">{reason}</span>}
        </span>
        {snippet && (
          <span className="mt-1 line-clamp-2 text-[0.8125rem] text-muted-foreground">
            {mark(snippet, terms).map((p, i) => (p.hit ? <mark key={i} className="rounded-sm bg-[color:var(--caution)]/25 px-0.5 text-foreground">{p.text}</mark> : p.text))}
          </span>
        )}
      </span>
      <span className="hidden shrink-0 gap-1 md:flex" aria-label={pt('Languages and SEO score')}>
        {languages.filter((l) => enabled.includes(l.code) || l.code in r.titles).map((l) => {
          const s = r.seo[l.code];
          return (
            <span
              key={l.code}
              className={cn('tnum inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[0.7rem] font-semibold', l.code in r.titles ? 'bg-muted text-foreground' : 'border border-dashed text-muted-foreground', r.stale.includes(l.code) && 'ring-1 ring-[color:var(--caution)]/60')}
              title={s ? `${l.name} · SEO ${s.score} / 100${s.tip ? pt(' · biggest gap: {tip}', { tip: s.tip }) : ''}${s.keyword ? '' : pt(' · no focus keyword')}${r.stale.includes(l.code) ? pt(' · translation out of date: the source text has changed since') : ''}` : pt('{name} missing', { name: l.name })}
            >
              {l.code.toUpperCase()}
              {s && <><span className="size-1.5 rounded-full" style={{ background: SEO_TONE(s.score) }} />{s.score}</>}
            </span>
          );
        })}
      </span>
      <span className="hidden w-24 shrink-0 items-center justify-end gap-1.5 text-xs font-medium sm:flex" style={{ color: TONE[r.state] }}>
        <span className="size-1.5 rounded-full" style={{ background: TONE[r.state] }} />{LABEL[r.state]}
      </span>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" className="relative z-10 grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-background hover:text-foreground" aria-label={pt('{title}: actions', { title: r.title })}>
            <Ellipsis className="size-4" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52">
          {r.state === 'trash' ? (
            <>
              <DropdownMenuItem onSelect={() => onAction('restore')}><Undo2 />{pt('Undo')}</DropdownMenuItem>
              <DropdownMenuItem variant="destructive" onSelect={() => onAction('delete')}><Trash2 />{pt('Delete permanently')}</DropdownMenuItem>
            </>
          ) : (
            <>
              <DropdownMenuItem asChild><a href={edit}><PenLine />{pt('Edit')}</a></DropdownMenuItem>
              <DropdownMenuItem onSelect={onQuickEdit}><Pencil />{pt('Quick edit')}<span className="ms-auto text-xs text-muted-foreground">E</span></DropdownMenuItem>
              {r.href && <DropdownMenuItem asChild><a href={r.href} target="_blank" rel="noopener"><ExternalLink />{r.state === 'published' ? pt('View on the site') : pt('Preview ##verb')}</a></DropdownMenuItem>}
              <DropdownMenuItem onSelect={onDuplicate}><CopyPlus />{pt('Copy as draft')}</DropdownMenuItem>
              <DropdownMenuItem onSelect={onExport}><Download />{pt('Download Markdown')}</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => onAction(r.featured ? 'unfeature' : 'feature')}><Star />{r.featured ? pt('Stop featuring') : pt('Feature ##verb')}</DropdownMenuItem>
              {r.state === 'draft' ? (
                <DropdownMenuItem onSelect={() => onAction('publish')}><Check />{pt('Publish')}</DropdownMenuItem>
              ) : (
                <DropdownMenuItem onSelect={() => onAction('draft')}><EyeOff />{pt('Unpublish')}</DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={() => onAction('trash')}><Trash2 />{pt('Move to the trash')}</DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  );
}
