import { panelTag, pt } from '@/lib/pt';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check, CopyPlus, CornerDownRight, Ellipsis, ExternalLink, Eye, EyeOff, FileText, Link2, LockKeyhole, Mail, Menu, PenLine, Plus, RotateCcw, Search, ShieldCheck, SquareCheck, Trash2, TrendingDown, TrendingUp, Undo2, UserRound,
} from 'lucide-react';
import { toast } from 'sonner';
import type { PageListRow } from '@/lib/server/page-list';
import { api } from '@/components/admin/api';
import { BulkAction, BulkBar } from '@/components/admin/BulkBar';
import { EmptyState, FilterField, filterSelect, FilterTabs, ListBar, useChunk } from '@/components/admin/ListBar';
import { SwipeRow } from '@/components/admin/SwipeRow';
import { Button } from '@/components/admin/ui/button';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/admin/ui/alert-dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/admin/ui/dropdown-menu';
import { useListKeys } from '@/components/admin/useListKeys';
import { cn } from '@/lib/utils';
import { adm } from '../../../lib/admin-path';
import { timeZone } from '../../../lib/time';
import { LABEL, TONE } from '../post/dates';

type Filter = 'all' | 'published' | 'draft' | 'scheduled' | 'untranslated' | 'weak-seo' | 'noindex' | 'no-menu' | 'trash';
type Sort = 'title' | 'edited' | 'views' | 'seo';
type Action = 'publish' | 'draft' | 'trash' | 'restore' | 'undoTrash' | 'delete' | 'hide' | 'show' | 'addMenu' | 'removeMenu' | 'empty-trash';

const FILTERS: { key: Filter; label: () => string }[] = [
  { key: 'all', label: () => pt('All') },
  { key: 'published', label: () => pt('Published') },
  { key: 'draft', label: () => pt('Draft') },
  { key: 'scheduled', label: () => pt('Scheduled') },
  { key: 'untranslated', label: () => pt('Missing a translation') },
  { key: 'weak-seo', label: () => pt('Low SEO score') },
  { key: 'noindex', label: () => pt('Hidden from search') },
  { key: 'no-menu', label: () => pt('Not in the menu') },
];
const DEFAULT_SORT: Sort = 'title';
const SORTS: { key: Sort; label: () => string }[] = [
  { key: 'title', label: () => pt('Title (A–Z)') },
  { key: 'edited', label: () => pt('Last edited') },
  { key: 'views', label: () => pt('Views (30 days)') },
  { key: 'seo', label: () => pt('SEO score (lowest first)') },
];
const minScore = (r: PageListRow) => Math.min(...Object.values(r.seo).map((s) => s.score), 100);
const MATCH: Record<Filter, (r: PageListRow) => boolean> = {
  all: (r) => r.state !== 'trash',
  published: (r) => r.state === 'published',
  draft: (r) => r.state === 'draft',
  scheduled: (r) => r.state === 'scheduled',
  untranslated: (r) => r.state !== 'trash' && r.missing.length > 0,
  'weak-seo': (r) => r.state !== 'trash' && minScore(r) < 50,
  noindex: (r) => r.state !== 'trash' && (r.noindex || r.password),
  'no-menu': (r) => !r.fixed && r.state !== 'trash' && !r.inMenu && !r.parentId,
  trash: (r) => r.state === 'trash',
};
const byTitle = (a: PageListRow, b: PageListRow) => a.title.localeCompare(b.title, panelTag());
const SORTERS: Record<Sort, (a: PageListRow, b: PageListRow) => number> = {
  title: byTitle,
  edited: (a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '') || byTitle(a, b),
  views: (a, b) => b.views - a.views || byTitle(a, b),
  seo: (a, b) => minScore(a) - minScore(b) || byTitle(a, b),
};
const SEO_TONE = (s: number) => (s >= 80 ? 'var(--success)' : s >= 50 ? 'var(--caution)' : 'var(--destructive)');
const FIXED_ICON = { about: UserRound, contact: Mail, privacy: ShieldCheck };
const fold = (s: string) => s.toLocaleLowerCase('tr').replace(/ı/g, 'i').normalize('NFKD').replace(/[̀-ͯ]/g, '');
const day = (iso: string) => new Intl.DateTimeFormat(panelTag(), { day: 'numeric', month: 'short', year: 'numeric', timeZone: timeZone() }).format(new Date(iso));

/** Panelin sayfa listesi: sitenin kendi sayfaları ve eklenenler birlikte. Süzgeç, sıralama ve arama tarayıcıda yapılır, adreste
 *  tutulur; işlemlerden sonra liste sunucunun döndürdüğü yeni hâlle güncellenir. */
export default function PageList({ rows, languages, enabled, query, trashDays }: { rows: PageListRow[]; languages: { code: string; name: string }[]; enabled: string[]; query: Record<string, string>; trashDays: number }) {
  const [items, setItems] = useState(rows);
  const [filter, setFilter] = useState<Filter>((query.status as Filter) in MATCH ? (query.status as Filter) : 'all');
  const [sort, setSort] = useState<Sort>((query.sort as Sort) in SORTERS ? (query.sort as Sort) : DEFAULT_SORT);
  const [q, setQ] = useState(query.q ?? '');
  const [hits, setHits] = useState<Map<number, string>>(new Map());
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<{ title: string; text: string; cta: string; action: Action; ids: number[]; destructive?: boolean } | null>(null);
  const anchor = useRef<number | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const p = new URLSearchParams();
    if (filter !== 'all') p.set('status', filter);
    if (sort !== 'title') p.set('sort', sort);
    if (q.trim()) p.set('q', q.trim());
    const next = `${location.pathname}${p.size ? `?${p}` : ''}`;
    if (next !== location.pathname + location.search) history.replaceState(null, '', next);
  }, [filter, sort, q]);
  // Başlık ve adres anında, metin sunucuda aranır.
  useEffect(() => {
    if (q.trim().length < 2) return setHits(new Map());
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      api<{ hits: { id: number; snippet: string }[] }>(`/api/admin/pages?q=${encodeURIComponent(q)}`, { signal: ctrl.signal }).then((j) => setHits(new Map(j.hits.map((h) => [h.id, h.snippet])))).catch(() => {});
    }, 250);
    return () => (clearTimeout(t), ctrl.abort());
  }, [q]);

  const counts = useMemo(() => Object.fromEntries((Object.keys(MATCH) as Filter[]).map((k) => [k, items.filter(MATCH[k]).length])) as Record<Filter, number>, [items]);
  const terms = useMemo(() => fold(q).split(/\s+/).filter(Boolean), [q]);
  const list = useMemo(() => {
    const found = items.filter(MATCH[filter]).filter((r) => !terms.length || terms.every((t) => r.search.includes(t)) || hits.has(r.id)).sort(SORTERS[sort]);
    if (sort !== 'title') return found;
    // Ada göre sırada alt sayfalar üst sayfalarının altında durur.
    const ids = new Set(found.map((r) => r.id));
    return found.filter((r) => !r.parentId || !ids.has(r.parentId)).flatMap((r) => [r, ...found.filter((c) => c.parentId === r.id)]);
  }, [items, filter, terms, hits, sort]);
  const pickable = list.filter((r) => !r.fixed);
  const inTrash = filter === 'trash';
  const allChecked = pickable.length > 0 && pickable.every((r) => selected.has(r.id));

  const toggle = (id: number, range: boolean) => {
    const on = !selected.has(id);
    const from = anchor.current === null ? -1 : pickable.findIndex((r) => r.id === anchor.current);
    const to = pickable.findIndex((r) => r.id === id);
    setSelected((s) => {
      const n = new Set(s);
      for (const x of range && from >= 0 ? pickable.slice(Math.min(from, to), Math.max(from, to) + 1).map((r) => r.id) : [id]) if (on) n.add(x); else n.delete(x);
      return n;
    });
    anchor.current = id;
  };
  const { cursor, setCursor } = useListKeys({
    items: list, enabled: !confirm, rowSelector: (r) => `[data-satir="${r.id}"]`, onOpen: (r) => (location.href = r.edit),
    onToggle: (r, range) => !r.fixed && toggle(r.id, range), onClear: () => setSelected(new Set()), onSearch: () => searchRef.current?.focus(),
    extra: (k, e) => k === 'n' && (e.preventDefault(), (location.href = adm('/pages/new')), true),
  });
  const chunk = useChunk(list.length, cursor + 1);
  // Görünmeyen sayfaya habersizce işlem yapılmasın.
  useEffect(() => {
    setSelected(new Set());
    anchor.current = null;
    setCursor(-1);
  }, [filter, q, setCursor]);

  const DONE: Record<Action, (n: number) => string> = {
    publish: (n) => pt('{n} {n|page|pages} published', { n }),
    draft: (n) => pt('{n} {n|page|pages} unpublished', { n }),
    trash: (n) => pt('{n} {n|page|pages} moved to the trash', { n }),
    restore: (n) => pt('{n} {n|page|pages} restored as {n|a draft|drafts}', { n }),
    undoTrash: (n) => pt('{n} {n|page|pages} restored', { n }),
    delete: (n) => pt('{n} {n|page|pages} permanently deleted', { n }),
    'empty-trash': (n) => pt('{n} {n|page|pages} permanently deleted', { n }),
    hide: (n) => pt('{n} {n|page|pages} hidden from search engines', { n }),
    show: (n) => pt('{n} {n|page|pages} shown in search engines', { n }),
    addMenu: () => pt('Added to the menu'),
    removeMenu: () => pt('Removed from the menu'),
  };
  const run = async (action: Action, ids: number[], restore: number[] = []) => {
    setBusy(true);
    try {
      const json = await api<{ changed: number; rows: PageListRow[] }>('/api/admin/pages', { method: 'POST', json: { action, ids, restore } });
      setItems(json.rows);
      setConfirm(null);
      setSelected(new Set());
      const back = items.filter((r) => ids.includes(r.id) && (r.state === 'published' || r.state === 'scheduled')).map((r) => r.id);
      toast.success(DONE[action](json.changed), action === 'trash' ? { action: { label: pt('Undo'), onClick: () => void run('undoTrash', ids, back) }, duration: 10_000 } : undefined);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    const raw = sessionStorage.getItem('sayfalar-bildirim');
    if (!raw) return;
    sessionStorage.removeItem('sayfalar-bildirim');
    try {
      const note = JSON.parse(raw) as { text: string; undo: { ids: number[]; restore: number[] } };
      toast.success(note.text, { action: { label: pt('Undo'), onClick: () => void run('undoTrash', note.undo.ids, note.undo.restore) }, duration: 10_000 });
    } catch {
      /* bozuk bildirim yok sayılır */
    }
    // Yalnızca açılışta.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const ask = (action: Action, ids: number[]) => {
    const n = ids.length;
    if (action === 'publish') setConfirm({ action, ids, title: pt('Publish {n} {n|page|pages}?', { n }), text: pt('Pages without a date are published now; those with a future date are scheduled.'), cta: pt('Publish') });
    else if (action === 'draft') setConfirm({ action, ids, title: pt('Unpublish {n} {n|page|pages}?', { n }), text: pt('The pages become drafts and disappear from the site; their addresses are kept.'), cta: pt('Unpublish') });
    else if (action === 'delete') setConfirm({ action, ids, title: pt('Delete {n} {n|page|pages} permanently?', { n }), text: pt('They are deleted with their text and versions. This cannot be undone.'), cta: pt('Delete permanently'), destructive: true });
    else if (action === 'empty-trash') setConfirm({ action, ids, title: pt('Empty the trash?'), text: pt('{n} {n|page is|pages are} permanently deleted. This cannot be undone.', { n: counts.trash }), cta: pt('Empty ##verb'), destructive: true });
    else void run(action, ids);
  };
  const duplicate = async (id: number) => {
    try {
      location.href = adm(`/pages/${(await api(`/api/admin/page?id=${id}`, { method: 'PATCH', json: { action: 'duplicate' } })).id}`);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  const copyAddress = async (path: string) => {
    try {
      await navigator.clipboard.writeText(location.origin + path);
      toast.success(pt('Link copied'));
    } catch {
      toast.error(pt('Could not copy; select the link and copy it by hand.'));
    }
  };

  const bulk = (action: Action, icon: React.ReactNode, text: string, look: { main?: boolean; danger?: boolean } = {}) => (
    <BulkAction key={action} {...look} icon={icon} label={text} disabled={busy} onClick={() => ask(action, [...selected])} />
  );
  const picked = items.filter((r) => selected.has(r.id));
  const sortChoice = (
    <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label={pt('Sort')} className={filterSelect}>
      {SORTS.map((s) => <option key={s.key} value={s.key}>{s.label()}</option>)}
    </select>
  );

  return (
    <div className="pb-20">
      <ListBar
        search={{ value: q, onChange: setQ, label: pt('Search pages'), inputRef: searchRef }}
        active={sort === DEFAULT_SORT ? 0 : 1}
        onClear={() => setSort(DEFAULT_SORT)}
        inline={sortChoice}
        sheet={<FilterField label={pt('Sort')}>{sortChoice}</FilterField>}
        tabs={(
          <FilterTabs
            label={pt('Status')} value={filter} onChange={setFilter}
            tabs={[...FILTERS, { key: 'trash' as const, label: () => pt('In the trash') }].filter((f) => f.key === 'all' || f.key === filter || counts[f.key] > 0)
              .map((f) => ({ key: f.key, label: f.label(), count: counts[f.key], icon: f.key === 'trash' ? <Trash2 className="size-3.5" /> : undefined }))}
          />
        )}
      />

      {inTrash && (
        <div className="mb-3 flex flex-wrap items-center gap-3 rounded-lg border px-4 py-3 text-sm">
          <span className="flex-1 text-muted-foreground">{pt('Pages in the trash are permanently deleted after {trashDays} days. A restored page comes back as a draft.', { trashDays })}</span>
          {counts.trash > 0 && <Button size="sm" variant="outline" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => ask('empty-trash', [])}>{pt('Empty the trash')}</Button>}
        </div>
      )}

      {list.length === 0 ? (
        <EmptyState icon={<Search />} title={q ? pt('No pages match the search.') : pt('No pages match this filter.')}>
          <Button variant="outline" onClick={() => (setFilter('all'), setQ(''))}>{pt('Clear filter')}</Button>
        </EmptyState>
      ) : (
        <ul className="liste group/liste">
          <li className={cn('flex items-center gap-3 border-b bg-accent/50 px-4 py-2 text-xs text-muted-foreground sm:px-5', !selected.size && 'pointer-coarse:hidden')}>
            {/* Sabit sayfalar seçilemez; seçilecek sayfa yoksa kutu da yoktur. */}
            {pickable.length > 0 && <label className="-m-2 grid place-items-center p-2"><input type="checkbox" checked={allChecked} onChange={() => setSelected(allChecked ? new Set() : new Set(pickable.map((r) => r.id)))} aria-label={pt('Select all visible pages')} className="size-4 pointer-coarse:size-5" /></label>}
            <span className="tnum">{selected.size ? pt('{size} selected', { size: selected.size }) : pt('{n} {n|page|pages}', { n: list.length })}</span>
            {!selected.size && list.length > 2 && <span className="ms-auto hidden opacity-0 transition-opacity group-hover/liste:opacity-100 lg:inline">{pt('j/k move · x select · ↵ open · n new page')}</span>}
          </li>
          {list.slice(0, chunk.limit).map((r, i) => (
            <Row
              selecting={selected.size > 0}
              key={r.id} r={r} gap={pickable.length > 0} active={i === cursor} checked={selected.has(r.id)} onCheck={(range) => toggle(r.id, range)} nested={sort === 'title' && Boolean(r.parentId) && list.some((x) => x.id === r.parentId)}
              languages={languages.filter((l) => enabled.includes(l.code) || r.written.includes(l.code))} trashDays={trashDays}
              snippet={terms.length && !terms.every((t) => r.search.includes(t)) ? hits.get(r.id) : undefined}
              onAction={(a) => ask(a, [r.id])} onDuplicate={() => duplicate(r.id)} onCopy={() => copyAddress(r.path)}
            />
          ))}
          {chunk.end}
        </ul>
      )}
      {!items.some((r) => !r.fixed) && !q && (
        <a href={adm('/pages/new')} className="mt-3 flex items-center gap-4 rounded-2xl border border-dashed px-4 py-4 no-underline hover:bg-accent sm:px-5">
          <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground"><Plus className="size-4" /></span>
          <span className="min-w-0 flex-1">
            <span className="block font-medium">{pt('Create your first page')}</span>
            <span className="block text-ui text-muted-foreground">{pt('Start from a template: résumé, what you use, projects, now, or questions and answers.')}</span>
          </span>
        </a>
      )}

      {selected.size > 0 && (
        <BulkBar count={selected.size} onClear={() => setSelected(new Set())}>
          {inTrash ? [
            bulk('restore', <RotateCcw />, pt('Undo'), { main: true }),
            bulk('delete', <Trash2 />, pt('Delete permanently'), { main: true, danger: true }),
          ] : [
            picked.some((r) => r.state === 'draft') && bulk('publish', <Check />, pt('Publish'), { main: true }),
            picked.some((r) => r.state !== 'draft') && bulk('draft', <PenLine />, pt('Move to drafts'), { main: true }),
            picked.some((r) => !r.inMenu) && bulk('addMenu', <Menu />, pt('Add to the menu')),
            picked.some((r) => !r.noindex) ? bulk('hide', <EyeOff />, pt('Hide from search')) : bulk('show', <Eye />, pt('Show in search')),
            bulk('trash', <Trash2 />, pt('Move to trash'), { danger: true }),
          ]}
        </BulkBar>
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

function Row({ r, selecting, gap, active, checked, nested, onCheck, languages, trashDays, snippet, onAction, onDuplicate, onCopy }: {
  r: PageListRow;
  /** Seçim sürüyor: kutular görünür, dokunmak satırı seçer. */
  selecting: boolean;
  /** Seçim kutusu olan satırlar varsa sabit sayfalar da aynı hizada durur. */
  gap: boolean;
  active: boolean; checked: boolean; nested: boolean; onCheck: (range: boolean) => void; languages: { code: string; name: string }[]; trashDays: number; snippet?: string;
  onAction: (a: Action) => void; onDuplicate: () => void; onCopy: () => void;
}) {
  const Icon = r.fixed ? FIXED_ICON[r.fixed] : FileText;
  const trash = r.state === 'trash';
  const change = r.viewsPrev >= 10 ? Math.round(((r.views - r.viewsPrev) / r.viewsPrev) * 100) : 0;
  const date = trash && r.deletedAt
    ? pt('Moved to the trash {v1} · will be deleted in {v2} {v2|day|days}', { v1: day(r.deletedAt), v2: Math.max(0, trashDays - Math.floor((Date.now() - new Date(r.deletedAt).getTime()) / 86_400_000)) })
    : r.state === 'scheduled' && r.publishedAt ? pt('Goes live {date}', { date: day(r.publishedAt) }) : r.updatedAt ? pt('Edited {v1}', { v1: day(r.updatedAt) }) : null;
  return (
    <li data-satir={r.id} className="border-b last:border-b-0">
      {/* Telefonda sola kaydırma çöpe taşır, sağa kaydırma taslağı yayımlar; sabit sayfalarda işlem yoktur. */}
      <SwipeRow
        right={r.fixed ? undefined : trash ? { label: pt('Undo'), tone: 'var(--success)', run: () => onAction('restore') } : r.state === 'draft' ? { label: pt('Publish'), tone: 'var(--success)', run: () => onAction('publish') } : undefined}
        left={r.fixed || trash ? undefined : { label: pt('Move to trash'), tone: 'var(--destructive)', run: () => onAction('trash') }}
        onHold={r.fixed ? undefined : () => onCheck(false)}
        onTap={selecting && !r.fixed ? () => onCheck(false) : undefined}
      >
      <div className={cn('group relative flex items-center gap-3 px-4 py-3 hover:bg-accent/50 sm:gap-4 sm:px-5', checked && 'bg-accent/50', active && 'ring-2 ring-ring/60 ring-inset', nested && 'ps-9 sm:ps-12')}>
      {r.fixed
        ? gap && <span className={cn('size-4 shrink-0 pointer-coarse:size-5', !selecting && 'pointer-coarse:hidden')} />
        : <label className={cn('relative z-10 -m-2.5 grid shrink-0 place-items-center p-2.5', !selecting && 'pointer-coarse:hidden')}><input type="checkbox" checked={checked} onChange={() => {}} onClick={(e) => onCheck(e.shiftKey)} aria-label={pt('Select {title}', { title: r.title })} className="size-4 pointer-coarse:size-5" /></label>}
      {nested && <CornerDownRight className="size-4 shrink-0 text-muted-foreground/70 rtl:-scale-x-100" aria-hidden="true" />}
      <span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-lg bg-muted text-muted-foreground sm:size-9">{r.cover ? <img src={r.cover} alt="" loading="lazy" className="size-full object-cover" /> : <Icon className="size-4" />}</span>
      <span className="min-w-0 flex-1">
        <a href={r.edit} draggable={false} className="block truncate font-medium no-underline after:absolute after:inset-0 group-hover:underline group-hover:underline-offset-4">{r.title}</a>
        <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-ui text-muted-foreground max-sm:gap-x-3 max-sm:[&>[aria-hidden]]:hidden">
          <span className="inline-flex items-center gap-1 font-medium sm:hidden" style={{ color: TONE[r.state] }}><span className="size-1.5 rounded-full" style={{ background: TONE[r.state] }} />{LABEL[r.state]}</span>
          <span className="adres max-w-full truncate" dir="ltr">{decodeURI(r.path)}</span>
          {r.fixed && <span className="rounded-sm border px-1.5 text-2xs">{pt('Site page')}</span>}
          {r.note && <span><span aria-hidden="true" className="me-1 max-sm:hidden">·</span>{r.note}</span>}
          {date && <span><span aria-hidden="true" className="me-1 max-sm:hidden">·</span>{date}</span>}
          {r.views > 0 && (
            <span className="tnum inline-flex items-center gap-1" title={pt('Views in the last 30 days')}>
              <span aria-hidden="true" className="me-1 max-sm:hidden">·</span>{pt('{v1} views', { v1: r.views.toLocaleString(panelTag()) })}
              {Math.abs(change) >= 10 && <span className={cn('inline-flex', change > 0 ? 'text-success' : 'text-caution')} title={pt('Compared with the previous 30 days ({v1} views)', { v1: r.viewsPrev.toLocaleString(panelTag()) })}>{change > 0 ? <TrendingUp className="size-3" /> : <TrendingDown className="size-3" />}</span>}
            </span>
          )}
          {r.inMenu && <span className="inline-flex items-center gap-1" title={pt('In the site menu')}><span aria-hidden="true" className="me-1 max-sm:hidden">·</span><Menu className="size-3" />{pt('in the menu')}</span>}
          {r.password && <span className="inline-flex items-center gap-1" title={pt('Visitors are asked for a password')}><span aria-hidden="true" className="me-1 max-sm:hidden">·</span><LockKeyhole className="size-3" />{pt('password')}</span>}
          {r.noindex && !r.password && <span className="inline-flex items-center gap-1" title={pt('Not shown in search engines (noindex)')}><span aria-hidden="true" className="me-1 max-sm:hidden">·</span><EyeOff className="size-3" />{pt('hidden')}</span>}
          {!nested && r.parentTitle && <span><span aria-hidden="true" className="me-1 max-sm:hidden">·</span>{pt('under {title}', { title: r.parentTitle })}</span>}
        </span>
        {snippet && <span className="mt-1 line-clamp-2 text-ui text-muted-foreground">{snippet}</span>}
      </span>
      {(languages.length > 1 || !r.fixed) && (
        <span className="hidden shrink-0 gap-1 md:flex" aria-label={pt('Languages and SEO score')}>
          {r.fixed !== 'contact' && !(r.fixed === 'privacy' && !r.written.length) && languages.map((l) => {
            const s = r.seo[l.code];
            const has = r.written.includes(l.code);
            return (
              <span key={l.code} className={cn('tnum inline-flex items-center gap-1 rounded-sm px-1.5 py-0.5 text-2xs font-semibold', has ? 'bg-muted text-foreground' : 'border border-dashed text-muted-foreground', r.stale.includes(l.code) && 'ring-1 ring-[color:var(--caution)]/60')}
                title={s ? `${l.name} · SEO ${s.score} / 100${s.tip ? pt(' · biggest gap: {tip}', { tip: s.tip }) : ''}${r.stale.includes(l.code) ? pt(' · translation out of date: the source text has changed since') : ''}` : has ? l.name : pt('{name} missing', { name: l.name })}>
                {l.code.toUpperCase()}
                {s && <><span className="size-1.5 rounded-full" style={{ background: SEO_TONE(s.score) }} />{s.score}</>}
              </span>
            );
          })}
        </span>
      )}
      <span className="hidden w-24 shrink-0 items-center justify-end gap-1.5 text-xs font-medium sm:flex" style={{ color: TONE[r.state] }}><span className="size-1.5 rounded-full" style={{ background: TONE[r.state] }} />{LABEL[r.state]}</span>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" data-kendi className="relative z-10 -me-1.5 grid size-8 sm:me-0 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-background hover:text-foreground" aria-label={pt('{title}: actions', { title: r.title })}><Ellipsis className="size-4" /></button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          {trash ? (
            <>
              <DropdownMenuItem onSelect={() => onAction('restore')}><Undo2 />{pt('Undo')}</DropdownMenuItem>
              <DropdownMenuItem variant="destructive" onSelect={() => onAction('delete')}><Trash2 />{pt('Delete permanently')}</DropdownMenuItem>
            </>
          ) : (
            <>
              <DropdownMenuItem asChild><a href={r.edit}><PenLine />{pt('Edit')}</a></DropdownMenuItem>
              <DropdownMenuItem asChild><a href={r.path} target="_blank" rel="noopener"><ExternalLink />{r.state === 'published' ? pt('View on the site') : pt('Preview ##verb')}</a></DropdownMenuItem>
              <DropdownMenuItem onSelect={onCopy}><Link2 />{pt('Copy the address')}</DropdownMenuItem>
              {!r.fixed && (
                <>
                  <DropdownMenuItem onSelect={() => onCheck(false)}><SquareCheck />{checked ? pt('Clear selection') : pt('Select')}</DropdownMenuItem>
                  <DropdownMenuItem onSelect={onDuplicate}><CopyPlus />{pt('Copy as draft')}</DropdownMenuItem>
                  {!r.parentId && <DropdownMenuItem asChild><a href={adm(`/pages/new?parent=${r.id}`)}><CornerDownRight />{pt('Add a subpage')}</a></DropdownMenuItem>}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => onAction(r.inMenu ? 'removeMenu' : 'addMenu')}><Menu />{r.inMenu ? pt('Remove from the menu') : pt('Add to the menu')}</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => onAction(r.noindex ? 'show' : 'hide')}>{r.noindex ? <Eye /> : <EyeOff />}{r.noindex ? pt('Show in search') : pt('Hide from search')}</DropdownMenuItem>
                  {r.state === 'draft' ? <DropdownMenuItem onSelect={() => onAction('publish')}><Check />{pt('Publish')}</DropdownMenuItem> : <DropdownMenuItem onSelect={() => onAction('draft')}><EyeOff />{pt('Unpublish')}</DropdownMenuItem>}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem variant="destructive" onSelect={() => onAction('trash')}><Trash2 />{pt('Move to the trash')}</DropdownMenuItem>
                </>
              )}
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      </div>
      </SwipeRow>
    </li>
  );
}
