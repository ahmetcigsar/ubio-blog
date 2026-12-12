import { useEffect, useMemo, useState } from 'react';
import {
  CalendarDays, Check, ChevronLeft, ChevronRight, CopyPlus, Ellipsis, ExternalLink, EyeOff, FileText, List as ListIcon, Mail, MessageSquare, PenLine, Plus, RotateCcw, Search, Star, Tags, Trash2, Undo2,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/admin/ui/button';
import { Toaster } from '@/components/admin/ui/sonner';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/admin/ui/alert-dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/admin/ui/dropdown-menu';
import { Segmented } from '@/components/admin/ui/segmented';
import { cn } from '@/lib/utils';
import type { PostListRow, PostState } from '@/lib/server/post-list';

type Filter = 'tumu' | 'taslak' | 'zamanlanmis' | 'yayinda' | 'ceviri' | 'one-cikan' | 'seo-zayif' | 'odaksiz' | 'kapaksiz' | 'noindex' | 'cop';
type Sort = 'duzenleme' | 'yayin' | 'goruntulenme' | 'yorum' | 'seo' | 'kelime' | 'baslik';
type Action = 'publish' | 'draft' | 'feature' | 'unfeature' | 'trash' | 'restore' | 'delete' | 'addTag' | 'removeTag';

const MAIN: { key: Filter; label: string }[] = [
  { key: 'tumu', label: 'Tümü' },
  { key: 'taslak', label: 'Taslak' },
  { key: 'zamanlanmis', label: 'Zamanlandı' },
  { key: 'yayinda', label: 'Yayında' },
  { key: 'ceviri', label: 'Çevirisi eksik' },
];
const MORE: { key: Filter; label: string }[] = [
  { key: 'one-cikan', label: 'Öne çıkan' },
  { key: 'seo-zayif', label: 'SEO puanı düşük' },
  { key: 'odaksiz', label: 'Odak kelimesi yok' },
  { key: 'kapaksiz', label: 'Kapak yok' },
  { key: 'noindex', label: 'Aramada gizli' },
];
const SORTS: { key: Sort; label: string }[] = [
  { key: 'duzenleme', label: 'Son düzenlenen' },
  { key: 'yayin', label: 'Yayın tarihi' },
  { key: 'goruntulenme', label: 'Görüntülenme (30 gün)' },
  { key: 'yorum', label: 'Yorum sayısı' },
  { key: 'seo', label: 'SEO puanı (düşükten)' },
  { key: 'kelime', label: 'Kelime sayısı' },
  { key: 'baslik', label: 'Başlık (A–Z)' },
];
const LABEL: Record<PostState, string> = { draft: 'Taslak', scheduled: 'Zamanlandı', published: 'Yayında', trash: 'Çöpte' };
const TONE: Record<PostState, string> = { draft: 'var(--muted-foreground)', scheduled: 'var(--signal)', published: 'var(--read)', trash: 'var(--destructive)' };
const SEO_TONE = (s: number) => (s >= 80 ? 'var(--read)' : s >= 50 ? 'var(--caution)' : 'var(--destructive)');

const fold = (s: string) => s.toLocaleLowerCase('tr').replace(/[çğıöşüâîû]/g, (c) => ({ ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u' })[c] ?? c).normalize('NFKD').replace(/[̀-ͯ]/g, '');
const minScore = (r: PostListRow) => Math.min(...Object.values(r.seo).map((s) => s.score), 100);
const dayFmt = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/Istanbul' });
const isoDay = (d: Date) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const rel = new Intl.RelativeTimeFormat('tr', { numeric: 'auto' });
/** "3 gün sonra", "yarın", "2 saat sonra" */
function relative(iso: string) {
  const diff = new Date(iso).getTime() - Date.now();
  const h = Math.round(diff / 3_600_000);
  return Math.abs(h) < 24 ? rel.format(h, 'hour') : rel.format(Math.round(diff / 86_400_000), 'day');
}

const MATCH: Record<Filter, (r: PostListRow) => boolean> = {
  tumu: (r) => r.state !== 'trash',
  taslak: (r) => r.state === 'draft',
  zamanlanmis: (r) => r.state === 'scheduled',
  yayinda: (r) => r.state === 'published',
  ceviri: (r) => r.state !== 'trash' && r.missing.length > 0,
  'one-cikan': (r) => r.state !== 'trash' && r.featured,
  'seo-zayif': (r) => r.state !== 'trash' && minScore(r) < 50,
  odaksiz: (r) => r.state !== 'trash' && Object.values(r.seo).some((s) => !s.keyword),
  kapaksiz: (r) => r.state !== 'trash' && !r.cover,
  noindex: (r) => r.state !== 'trash' && r.noindex,
  cop: (r) => r.state === 'trash',
};

const SORTERS: Record<Sort, (a: PostListRow, b: PostListRow) => number> = {
  duzenleme: (a, b) => b.updatedAt.localeCompare(a.updatedAt),
  yayin: (a, b) => (b.publishedAt ?? '').localeCompare(a.publishedAt ?? '') || b.updatedAt.localeCompare(a.updatedAt),
  goruntulenme: (a, b) => b.views - a.views,
  yorum: (a, b) => b.comments - a.comments,
  seo: (a, b) => minScore(a) - minScore(b),
  kelime: (a, b) => b.words - a.words,
  baslik: (a, b) => a.title.localeCompare(b.title, 'tr'),
};

/** Panelin yazılar listesi: durum ve nitelik süzgeçleri, sıralama, arama (başlık ve etiket anında, metin sunucuda),
 *  satır menüsü, toplu işlemler, çöp kutusu ve takvim görünümü. Süzgeçler adreste tutulur (paylaşılabilir, geri tuşu çalışır). */
export default function PostList({ rows, languages, enabled, query, trashDays }: {
  rows: PostListRow[];
  languages: { code: string; name: string }[];
  enabled: string[];
  query: Record<string, string>;
  trashDays: number;
}) {
  const [filter, setFilter] = useState<Filter>((query.durum as Filter) in MATCH ? (query.durum as Filter) : 'tumu');
  const [sort, setSort] = useState<Sort>((query.sirala as Sort) in SORTERS ? (query.sirala as Sort) : 'duzenleme');
  const [tag, setTag] = useState(query.etiket ?? '');
  const [view, setView] = useState<'liste' | 'takvim'>(query.gorunum === 'takvim' ? 'takvim' : 'liste');
  const [month, setMonth] = useState(() => (/^\d{4}-\d{2}$/.test(query.ay ?? '') ? query.ay! : isoDay(new Date()).slice(0, 7)));
  const [q, setQ] = useState(query.q ?? '');
  const [bodyHits, setBodyHits] = useState<Set<number>>(new Set());
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [bulkTag, setBulkTag] = useState('');
  const [confirm, setConfirm] = useState<{ title: string; text: string; action: Action | 'empty-trash'; ids: number[]; destructive?: boolean; cta: string } | null>(null);

  // Süzgeçler adrese yazılır.
  useEffect(() => {
    const p = new URLSearchParams();
    if (filter !== 'tumu') p.set('durum', filter);
    if (sort !== 'duzenleme') p.set('sirala', sort);
    if (tag) p.set('etiket', tag);
    if (view === 'takvim') (p.set('gorunum', 'takvim'), p.set('ay', month));
    if (q.trim()) p.set('q', q.trim());
    const next = `${location.pathname}${p.size ? `?${p}` : ''}`;
    if (next !== location.pathname + location.search) history.replaceState(null, '', next);
  }, [filter, sort, tag, view, month, q]);

  // Gövdede arama: yazmayı bırakınca sunucuya sorulur; başlık ve etiketle birleştirilir.
  useEffect(() => {
    if (q.trim().length < 2) return setBodyHits(new Set());
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      fetch(`/api/yonetim/yazi-ara?q=${encodeURIComponent(q)}`, { signal: ctrl.signal })
        .then((r) => (r.ok ? r.json() : { ids: [] }))
        .then((j: { ids: number[] }) => setBodyHits(new Set(j.ids)))
        .catch(() => {});
    }, 250);
    return () => (clearTimeout(t), ctrl.abort());
  }, [q]);

  // Seçim süzgeç değişince sıfırlanır: görünmeyen yazıya habersizce işlem yapılmasın.
  useEffect(() => setSelected(new Set()), [filter, tag, q, view]);

  const counts = useMemo(() => Object.fromEntries((Object.keys(MATCH) as Filter[]).map((k) => [k, rows.filter(MATCH[k]).length])) as Record<Filter, number>, [rows]);
  const allTags = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of rows) if (r.state !== 'trash') for (const g of r.tags) m.set(g, (m.get(g) ?? 0) + 1);
    return [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'tr'));
  }, [rows]);
  const terms = fold(q).split(/\s+/).filter(Boolean);
  const list = useMemo(
    () => rows
      .filter(MATCH[filter])
      .filter((r) => !tag || r.tags.includes(tag))
      .filter((r) => !terms.length || terms.every((t) => r.search.includes(t)) || bodyHits.has(r.id))
      .sort(SORTERS[sort]),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows, filter, tag, q, bodyHits, sort],
  );
  const inTrash = filter === 'cop';
  const allChecked = list.length > 0 && list.every((r) => selected.has(r.id));
  const toggle = (id: number) => setSelected((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    return n;
  });

  const run = async (action: Action | 'empty-trash', ids: number[], extra: { tag?: string } = {}) => {
    setBusy(true);
    try {
      const res = await fetch('/api/yonetim/yazilar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, ids, ...extra }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'İşlem yapılamadı.');
      sessionStorage.setItem('yazilar-bildirim', `${json.changed} yazı güncellendi`);
      location.reload();
    } catch (e) {
      toast.error((e as Error).message);
      setBusy(false);
    }
  };
  useEffect(() => {
    const note = sessionStorage.getItem('yazilar-bildirim');
    if (note) (sessionStorage.removeItem('yazilar-bildirim'), toast.success(note));
  }, []);
  const duplicate = async (id: number) => {
    const res = await fetch(`/api/yonetim/yazi?id=${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'duplicate' }) });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return toast.error(json.error || 'Kopyalanamadı.');
    location.href = `/yonetim/yazilar/${json.id}`;
  };
  const ask = (action: Action | 'empty-trash', ids: number[]) => {
    const n = ids.length;
    if (action === 'publish') setConfirm({ action, ids, title: `${n} yazı yayımlansın mı?`, text: 'Tarihi olmayanlar şimdi yayımlanır, ileri tarihliler zamanlanır. "Abonelere duyur" açık olanlar için e-posta gider.', cta: 'Yayımla' });
    else if (action === 'draft') setConfirm({ action, ids, title: `${n} yazı yayından kaldırılsın mı?`, text: 'Yazılar taslağa döner ve sitede görünmez; adresleri korunur.', cta: 'Yayından kaldır' });
    else if (action === 'trash') setConfirm({ action, ids, title: `${n} yazı çöp kutusuna taşınsın mı?`, text: `Sitede görünmezler. ${trashDays} gün içinde geri alınabilir, sonra kalıcı olarak silinirler.`, cta: 'Çöp kutusuna taşı', destructive: true });
    else if (action === 'delete') setConfirm({ action, ids, title: `${n} yazı kalıcı olarak silinsin mi?`, text: 'Metinleri, sürümleri ve yorumlarıyla birlikte silinir. Bu işlem geri alınamaz.', cta: 'Kalıcı olarak sil', destructive: true });
    else if (action === 'empty-trash') setConfirm({ action, ids: [], title: 'Çöp kutusu boşaltılsın mı?', text: `${counts.cop} yazı yorumlarıyla birlikte kalıcı olarak silinir. Bu işlem geri alınamaz.`, cta: 'Boşalt', destructive: true });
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
      {f.label}<span className="tnum ml-1.5 text-xs text-muted-foreground">{counts[f.key]}</span>
    </button>
  );
  const select = 'h-8 rounded-md border border-input bg-card px-2 text-[0.8125rem] shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25';
  const activeMore = MORE.find((m) => m.key === filter);

  if (!rows.length) {
    return (
      <div className="grid place-items-center rounded-2xl border border-dashed px-6 py-16 text-center">
        <FileText className="size-8 text-muted-foreground" />
        <p className="mt-3 font-medium">Henüz yazı yok</p>
        <p className="mt-1 text-sm text-muted-foreground">İlk yazınız taslak olarak kendiliğinden kaydedilir.</p>
        <a className="btn mt-5" href="/yonetim/yazilar/yeni">Yazmaya başla</a>
      </div>
    );
  }

  return (
    <div className="pb-20">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="inline-flex flex-wrap gap-1 rounded-lg bg-muted p-1" role="group" aria-label="Durum">
          {MAIN.filter((f) => counts[f.key] > 0 || f.key === 'tumu' || f.key === filter).map(filterBtn)}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" className={cn('inline-flex h-8 items-center gap-1 rounded-md px-3 text-sm font-medium', activeMore ? 'bg-card text-foreground shadow-sm dark:bg-white/12' : 'text-muted-foreground hover:text-foreground')}>
                {activeMore ? <>{activeMore.label}<span className="tnum ml-1 text-xs text-muted-foreground">{counts[activeMore.key]}</span></> : 'Diğer'}
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {MORE.map((m) => (
                <DropdownMenuItem key={m.key} onSelect={() => setFilter(m.key)} disabled={!counts[m.key]}>
                  <span className="flex-1">{m.label}</span><span className="tnum text-xs text-muted-foreground">{counts[m.key]}</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          {counts.cop > 0 && (
            <button type="button" aria-pressed={inTrash} onClick={() => setFilter('cop')} className={cn('inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-sm font-medium', inTrash ? 'bg-card text-foreground shadow-sm dark:bg-white/12' : 'text-muted-foreground hover:text-foreground')}>
              <Trash2 className="size-3.5" />Çöp<span className="tnum text-xs text-muted-foreground">{counts.cop}</span>
            </button>
          )}
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Segmented label="Görünüm" value={view} onChange={setView} options={[{ value: 'liste', label: <><ListIcon className="size-3.5" />Liste</> }, { value: 'takvim', label: <><CalendarDays className="size-3.5" />Takvim</> }]} />
        </div>
      </div>

      {view === 'liste' && (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <label className="relative min-w-56 flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Başlık, etiket ya da metinde ara" aria-label="Yazılarda ara" autoComplete="off" className="h-9 w-full rounded-md border border-input bg-card pr-3 pl-8 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25" />
          </label>
          {allTags.length > 0 && (
            <select value={tag} onChange={(e) => setTag(e.target.value)} aria-label="Etikete göre süz" className={cn(select, 'h-9')}>
              <option value="">Bütün etiketler</option>
              {allTags.map(([g, n]) => <option key={g} value={g}>{g} ({n})</option>)}
            </select>
          )}
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sırala" className={cn(select, 'h-9')}>
            {SORTS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
          </select>
          <a href="/yonetim/yazilar/etiketler" className="inline-flex h-9 items-center gap-1.5 rounded-md px-2.5 text-sm text-muted-foreground hover:bg-accent hover:text-foreground"><Tags className="size-4" />Etiketler</a>
        </div>
      )}

      {inTrash && view === 'liste' && (
        <div className="mb-3 flex flex-wrap items-center gap-3 rounded-xl border px-4 py-3 text-sm">
          <span className="flex-1 text-muted-foreground">Çöp kutusundaki yazılar {trashDays} gün sonra kendiliğinden kalıcı olarak silinir. Geri alınan yazı taslak olarak döner.</span>
          <Button size="sm" variant="outline" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => ask('empty-trash', [])}>Çöp kutusunu boşalt</Button>
        </div>
      )}

      {view === 'takvim' ? (
        <Calendar rows={rows.filter((r) => r.state !== 'trash')} month={month} onMonth={setMonth} />
      ) : list.length === 0 ? (
        <p className="rounded-2xl border border-dashed px-6 py-10 text-center text-sm text-muted-foreground" role="status">{q ? 'Aramaya uyan yazı yok.' : 'Bu süzgece uyan yazı yok.'}</p>
      ) : (
        <ul className="overflow-hidden rounded-2xl border bg-card shadow-tile">
          <li className="flex items-center gap-3 border-b bg-muted/40 px-4 py-2 text-xs text-muted-foreground sm:px-5">
            <input type="checkbox" checked={allChecked} onChange={() => setSelected(allChecked ? new Set() : new Set(list.map((r) => r.id)))} aria-label="Görünen bütün yazıları seç" className="size-4 accent-[color:var(--write)]" />
            <span className="tnum">{selected.size ? `${selected.size} seçili` : `${list.length} yazı`}</span>
          </li>
          {list.map((r) => (
            <Row key={r.id} r={r} checked={selected.has(r.id)} onCheck={() => toggle(r.id)} languages={languages} enabled={enabled} onAction={(a) => ask(a, [r.id])} onDuplicate={() => duplicate(r.id)} trashDays={trashDays} />
          ))}
        </ul>
      )}

      {selected.size > 0 && view === 'liste' && (
        <div className="fixed inset-x-3 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-30 mx-auto flex max-w-4xl flex-wrap items-center gap-1.5 rounded-2xl border bg-popover p-2 shadow-2xl lg:bottom-6" role="toolbar" aria-label="Toplu işlemler">
          <span className="tnum px-2 text-sm font-medium">{selected.size} seçili</span>
          <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>Temizle</Button>
          <span className="mx-1 h-5 w-px bg-border" />
          {inTrash ? (
            <>
              <Button variant="outline" size="sm" disabled={busy} onClick={() => ask('restore', [...selected])}><RotateCcw />Geri al</Button>
              <Button variant="outline" size="sm" disabled={busy} className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => ask('delete', [...selected])}><Trash2 />Kalıcı sil</Button>
            </>
          ) : (
            <>
              <Button variant="outline" size="sm" disabled={busy} onClick={() => ask('publish', [...selected])}>Yayımla</Button>
              <Button variant="outline" size="sm" disabled={busy} onClick={() => ask('draft', [...selected])}>Taslağa al</Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild><Button variant="outline" size="sm" disabled={busy}><Star />Öne çıkar</Button></DropdownMenuTrigger>
                <DropdownMenuContent>
                  <DropdownMenuItem onSelect={() => ask('feature', [...selected])}>Öne çıkar</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => ask('unfeature', [...selected])}>Öne çıkarmayı kaldır</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              <span className="flex items-center gap-1">
                <input value={bulkTag} onChange={(e) => setBulkTag(e.target.value)} list="toplu-etiketler" placeholder="etiket" aria-label="Eklenecek ya da kaldırılacak etiket" className={cn(select, 'w-28')} />
                <datalist id="toplu-etiketler">{allTags.map(([g]) => <option key={g} value={g} />)}</datalist>
                <Button variant="outline" size="sm" disabled={busy || !bulkTag.trim()} onClick={() => run('addTag', [...selected], { tag: bulkTag })}>Ekle</Button>
                <Button variant="ghost" size="sm" disabled={busy || !bulkTag.trim()} onClick={() => run('removeTag', [...selected], { tag: bulkTag })}>Kaldır</Button>
              </span>
              <Button variant="outline" size="sm" disabled={busy} className="ml-auto text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => ask('trash', [...selected])}><Trash2 />Çöpe taşı</Button>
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
            <AlertDialogCancel>Vazgeç</AlertDialogCancel>
            <AlertDialogAction variant={confirm?.destructive ? 'destructive' : 'default'} disabled={busy} onClick={(e) => { e.preventDefault(); if (confirm) void run(confirm.action, confirm.ids); }}>{confirm?.cta}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <Toaster position="bottom-center" />
    </div>
  );
}

function Row({ r, checked, onCheck, languages, enabled, onAction, onDuplicate, trashDays }: {
  r: PostListRow;
  checked: boolean;
  onCheck: () => void;
  languages: { code: string; name: string }[];
  enabled: string[];
  onAction: (a: Action) => void;
  onDuplicate: () => void;
  trashDays: number;
}) {
  const edit = `/yonetim/yazilar/${r.id}`;
  const date =
    r.state === 'trash' && r.deletedAt
      ? `Çöpe taşındı ${dayFmt.format(new Date(r.deletedAt))} · ${Math.max(0, trashDays - Math.floor((Date.now() - new Date(r.deletedAt).getTime()) / 86_400_000))} gün sonra silinecek`
      : r.state === 'draft'
        ? `Düzenlendi ${dayFmt.format(new Date(r.updatedAt))}`
        : r.state === 'scheduled' && r.publishedAt
          ? `${dayFmt.format(new Date(r.publishedAt))} · ${relative(r.publishedAt)}`
          : r.publishedAt
            ? dayFmt.format(new Date(r.publishedAt))
            : '';
  return (
    <li className={cn('group relative flex items-center gap-3 border-b px-4 py-3 last:border-b-0 hover:bg-accent/50 sm:gap-4 sm:px-5', checked && 'bg-accent/60')}>
      <input type="checkbox" checked={checked} onChange={onCheck} aria-label={`${r.title} seç`} className="relative z-10 size-4 shrink-0 accent-[color:var(--write)]" />
      <span className="hidden aspect-[1.91/1] w-20 shrink-0 overflow-hidden rounded-md border bg-muted sm:block">
        {r.cover ? <img src={r.cover} alt="" loading="lazy" className="size-full object-cover" /> : <span className="block size-full" style={{ background: 'radial-gradient(120% 120% at 0% 0%, color-mix(in srgb, var(--write) 30%, transparent), transparent 65%)' }} />}
      </span>
      <span className="min-w-0 flex-1">
        <a href={edit} className="block truncate font-medium no-underline after:absolute after:inset-0 group-hover:underline group-hover:underline-offset-4">
          {r.featured && <Star className="mr-1 mb-0.5 inline size-3.5 fill-current text-[color:var(--caution)]" aria-label="Öne çıkan" />}
          {r.title}
        </a>
        <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[0.8125rem] text-muted-foreground">
          <span>{date}</span>
          <span aria-hidden="true">·</span>
          <span className="tnum">{r.words} kelime</span>
          {r.views > 0 && <><span aria-hidden="true">·</span><span className="tnum" title="Son 30 günde görüntüleme">{r.views.toLocaleString('tr-TR')} görüntüleme</span></>}
          {r.comments > 0 && <><span aria-hidden="true">·</span><span className="tnum inline-flex items-center gap-1"><MessageSquare className="size-3" />{r.comments}</span></>}
          {r.series && <><span aria-hidden="true">·</span><span>Seri: {r.series}</span></>}
          {r.noindex && <span className="inline-flex items-center gap-1" title="Arama motorlarında gösterilmiyor (noindex)"><EyeOff className="size-3" />gizli</span>}
          {r.notified && <span className="inline-flex items-center gap-1" title="Abonelere duyuruldu"><Mail className="size-3" />duyuruldu</span>}
        </span>
      </span>
      <span className="hidden shrink-0 gap-1 md:flex" aria-label="Diller ve SEO puanı">
        {languages.filter((l) => enabled.includes(l.code) || r.titles[l.code]).map((l) => {
          const s = r.seo[l.code];
          return (
            <span
              key={l.code}
              className={cn('tnum inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[0.7rem] font-semibold', r.titles[l.code] ? 'bg-muted text-foreground' : 'border border-dashed text-muted-foreground')}
              title={s ? `${l.name} · SEO ${s.score} / 100${s.keyword ? '' : ' · odak anahtar kelime yok'}` : `${l.name} eksik`}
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
          <button type="button" className="relative z-10 grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-background hover:text-foreground" aria-label={`${r.title}: işlemler`}>
            <Ellipsis className="size-4" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52">
          {r.state === 'trash' ? (
            <>
              <DropdownMenuItem onSelect={() => onAction('restore')}><Undo2 />Geri al</DropdownMenuItem>
              <DropdownMenuItem variant="destructive" onSelect={() => onAction('delete')}><Trash2 />Kalıcı olarak sil</DropdownMenuItem>
            </>
          ) : (
            <>
              <DropdownMenuItem asChild><a href={edit}><PenLine />Düzenle</a></DropdownMenuItem>
              {r.href && <DropdownMenuItem asChild><a href={r.href} target="_blank" rel="noopener"><ExternalLink />{r.state === 'published' ? 'Sitede gör' : 'Önizle'}</a></DropdownMenuItem>}
              <DropdownMenuItem onSelect={onDuplicate}><CopyPlus />Taslak kopyası</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => onAction(r.featured ? 'unfeature' : 'feature')}><Star />{r.featured ? 'Öne çıkarmayı kaldır' : 'Öne çıkar'}</DropdownMenuItem>
              {r.state === 'draft' ? (
                <DropdownMenuItem onSelect={() => onAction('publish')}><Check />Yayımla</DropdownMenuItem>
              ) : (
                <DropdownMenuItem onSelect={() => onAction('draft')}><EyeOff />Yayından kaldır</DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={() => onAction('trash')}><Trash2 />Çöp kutusuna taşı</DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  );
}

const WEEKDAYS = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];

/** Ay takvimi: yayımlanmış ve zamanlanmış yazılar yayın gününde, tarihli taslaklar planlanan gününde. */
function Calendar({ rows, month, onMonth }: { rows: PostListRow[]; month: string; onMonth: (m: string) => void }) {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const first = new Date(Date.UTC(y, m - 1, 1));
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lead = (first.getUTCDay() + 6) % 7;
  const byDay = new Map<string, PostListRow[]>();
  for (const r of rows) {
    if (!r.publishedAt) continue;
    const k = isoDay(new Date(r.publishedAt));
    byDay.set(k, [...(byDay.get(k) ?? []), r]);
  }
  const undated = rows.filter((r) => r.state === 'draft' && !r.publishedAt);
  const shift = (n: number) => {
    const d = new Date(Date.UTC(y, m - 1 + n, 1));
    onMonth(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
  };
  const today = isoDay(new Date());
  const title = new Intl.DateTimeFormat('tr-TR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(first);
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_16rem]">
      <section className="rounded-2xl border bg-card p-3 shadow-tile sm:p-4" aria-label={`${title} takvimi`}>
        <div className="mb-3 flex items-center gap-2">
          <h2 className="flex-1 text-base font-semibold capitalize">{title}</h2>
          <Button variant="ghost" size="sm" onClick={() => onMonth(today.slice(0, 7))}>Bugün</Button>
          <Button variant="ghost" size="icon-sm" onClick={() => shift(-1)} aria-label="Önceki ay"><ChevronLeft /></Button>
          <Button variant="ghost" size="icon-sm" onClick={() => shift(1)} aria-label="Sonraki ay"><ChevronRight /></Button>
        </div>
        <div className="grid grid-cols-7 gap-1 text-center text-xs text-muted-foreground">{WEEKDAYS.map((d) => <div key={d} className="py-1">{d}</div>)}</div>
        <div className="grid grid-cols-7 gap-1">
          {Array.from({ length: lead }, (_, i) => <div key={`b${i}`} />)}
          {Array.from({ length: days }, (_, i) => {
            const k = `${month}-${String(i + 1).padStart(2, '0')}`;
            const items = byDay.get(k) ?? [];
            return (
              <div key={k} className={cn('min-h-24 min-w-0 overflow-hidden rounded-lg border p-1.5 text-left', k === today && 'border-ring', !items.length && 'bg-muted/30')}>
                <div className={cn('tnum mb-1 text-xs', k === today ? 'font-bold text-foreground' : 'text-muted-foreground')}>{i + 1}</div>
                <ul className="grid gap-1">
                  {items.map((r) => (
                    <li key={r.id}>
                      <a href={`/yonetim/yazilar/${r.id}`} className="block truncate rounded px-1.5 py-0.5 text-[0.75rem] font-medium no-underline hover:underline" style={{ background: `color-mix(in srgb, ${TONE[r.state]} 14%, transparent)`, color: 'var(--foreground)' }} title={`${r.title} · ${LABEL[r.state]}`}>
                        <span className="mr-1 inline-block size-1.5 rounded-full align-middle" style={{ background: TONE[r.state] }} />{r.title}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
        <p className="mt-3 flex flex-wrap gap-4 text-xs text-muted-foreground">
          {(['published', 'scheduled', 'draft'] as const).map((s) => <span key={s} className="flex items-center gap-1.5"><span className="size-2 rounded-full" style={{ background: TONE[s] }} />{s === 'draft' ? 'Tarihli taslak' : LABEL[s]}</span>)}
        </p>
      </section>
      <aside className="rounded-2xl border bg-card p-4 shadow-tile" aria-label="Tarihsiz taslaklar">
        <h2 className="mb-2 text-sm font-semibold">Tarihsiz taslaklar</h2>
        {undated.length === 0 ? (
          <p className="text-sm text-muted-foreground">Yok. Bir taslağa yayın tarihi verirseniz takvimde görünür.</p>
        ) : (
          <ul className="grid gap-1">
            {undated.map((r) => (
              <li key={r.id}><a href={`/yonetim/yazilar/${r.id}`} className="block truncate rounded-md px-2 py-1 text-sm no-underline hover:bg-accent">{r.title}</a></li>
            ))}
          </ul>
        )}
        <a href="/yonetim/yazilar/yeni" className="mt-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground no-underline hover:text-foreground"><Plus className="size-4" />Yeni yazı</a>
      </aside>
    </div>
  );
}
