import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarDays, Check, ChevronLeft, ChevronRight, CopyPlus, Download, Ellipsis, ExternalLink, EyeOff, FileText, Lightbulb, TrendingDown, TrendingUp, List as ListIcon, Mail, MessageSquare, PenLine, Plus, RotateCcw, Search, Star, Tags, Trash2, Undo2,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/admin/ui/button';
import { Toaster } from '@/components/admin/ui/sonner';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/admin/ui/alert-dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/admin/ui/dropdown-menu';
import { Segmented } from '@/components/admin/ui/segmented';
import { cn } from '@/lib/utils';
import type { PostListRow, PostState } from '@/lib/server/post-list';

type Filter = 'tumu' | 'taslak' | 'zamanlanmis' | 'yayinda' | 'ceviri' | 'eski-ceviri' | 'guncelleme' | 'one-cikan' | 'seo-zayif' | 'odaksiz' | 'kapaksiz' | 'noindex' | 'bos' | 'cop';
type Sort = 'duzenleme' | 'yayin' | 'goruntulenme' | 'yorum' | 'seo' | 'kelime' | 'baslik';
type Action = 'publish' | 'draft' | 'feature' | 'unfeature' | 'trash' | 'restore' | 'undoTrash' | 'delete' | 'addTag' | 'removeTag' | 'reschedule';

const MAIN: { key: Filter; label: string }[] = [
  { key: 'tumu', label: 'Tümü' },
  { key: 'taslak', label: 'Taslak' },
  // Fikir: yalnızca başlığı olan (metni boş) taslak; listeden hızlıca eklenir.
  { key: 'bos', label: 'Fikirler' },
  { key: 'zamanlanmis', label: 'Zamanlandı' },
  { key: 'yayinda', label: 'Yayında' },
  { key: 'ceviri', label: 'Çevirisi eksik' },
];
const MORE: { key: Filter; label: string }[] = [
  { key: 'guncelleme', label: 'Güncelleme bekleyen' },
  { key: 'eski-ceviri', label: 'Çevirisi eski' },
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
/** Takvimde yeni gün + eski saat (İstanbul, UTC+3; 2016'dan beri yaz saati yok). Tarihsiz taslak 09.00'a konur. */
const onDay = (day: string, prev: string | null) => {
  const time = prev ? new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Istanbul', hour: '2-digit', minute: '2-digit' }).format(new Date(prev)) : '09:00';
  return new Date(`${day}T${time}:00+03:00`).toISOString();
};

/** Yayındaki yazının neden güncellenmesi gerektiği: bir yıldır metni değişmedi ya da görüntülenmesi önceki 30 güne göre
 *  yarıdan fazla düştü (en az 20 görüntülemeden). Gerekmiyorsa null. */
function updateReason(r: PostListRow): string | null {
  if (r.state !== 'published') return null;
  const at = new Date(r.contentUpdatedAt ?? r.publishedAt ?? r.updatedAt).getTime();
  const months = Math.floor((Date.now() - at) / (30.44 * 86_400_000));
  if (months >= 12) return months >= 24 ? `${Math.floor(months / 12)} yıldır güncellenmedi` : `${months} aydır güncellenmedi`;
  if (r.viewsPrev >= 20 && r.views <= r.viewsPrev * 0.5) return `Görüntülenme %${Math.round((1 - r.views / r.viewsPrev) * 100)} düştü`;
  return null;
}
/** Önceki 30 güne göre görüntülenme değişimi (%); az veride ya da küçük oynamada gösterilmez. */
function trend(r: PostListRow): number | null {
  if (r.viewsPrev < 10) return null;
  const t = Math.round(((r.views - r.viewsPrev) / r.viewsPrev) * 100);
  return Math.abs(t) >= 10 ? t : null;
}

const MATCH: Record<Filter, (r: PostListRow) => boolean> = {
  tumu: (r) => r.state !== 'trash',
  taslak: (r) => r.state === 'draft',
  zamanlanmis: (r) => r.state === 'scheduled',
  yayinda: (r) => r.state === 'published',
  ceviri: (r) => r.state !== 'trash' && r.missing.length > 0,
  'eski-ceviri': (r) => r.state !== 'trash' && r.stale.length > 0,
  guncelleme: (r) => updateReason(r) !== null,
  'one-cikan': (r) => r.state !== 'trash' && r.featured,
  'seo-zayif': (r) => r.state !== 'trash' && minScore(r) < 50,
  odaksiz: (r) => r.state !== 'trash' && Object.values(r.seo).some((s) => !s.keyword),
  kapaksiz: (r) => r.state !== 'trash' && !r.cover,
  noindex: (r) => r.state !== 'trash' && r.noindex,
  bos: (r) => r.state === 'draft' && r.words === 0,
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
  // Liste işlemlerden sonra sunucunun döndürdüğü yeni hâlle güncellenir; sayfa yenilenmez.
  const [items, setItems] = useState(rows);
  const [filter, setFilter] = useState<Filter>((query.durum as Filter) in MATCH ? (query.durum as Filter) : 'tumu');
  const [sort, setSort] = useState<Sort>((query.sirala as Sort) in SORTERS ? (query.sirala as Sort) : 'duzenleme');
  const [tag, setTag] = useState(query.etiket ?? '');
  const [view, setView] = useState<'liste' | 'takvim'>(query.gorunum === 'takvim' ? 'takvim' : 'liste');
  const [month, setMonth] = useState(() => (/^\d{4}-\d{2}$/.test(query.ay ?? '') ? query.ay! : isoDay(new Date()).slice(0, 7)));
  const [q, setQ] = useState(query.q ?? '');
  const [bodyHits, setBodyHits] = useState<Map<number, string>>(new Map());
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<{ title: string; text: string; action: Action | 'empty-trash'; ids: number[]; destructive?: boolean; cta: string } | null>(null);
  // Shift ile aralık seçimi için son tıklanan satır.
  const anchor = useRef<number | null>(null);
  // Klavyeyle gezinmede imlecin bulunduğu satır (listedeki sırası); -1: yok.
  const [cursor, setCursor] = useState(-1);
  const searchRef = useRef<HTMLInputElement>(null);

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
    if (q.trim().length < 2) return setBodyHits(new Map());
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      fetch(`/api/yonetim/yazi-ara?q=${encodeURIComponent(q)}`, { signal: ctrl.signal })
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
  }, [filter, tag, q, view]);

  const counts = useMemo(() => Object.fromEntries((Object.keys(MATCH) as Filter[]).map((k) => [k, items.filter(MATCH[k]).length])) as Record<Filter, number>, [items]);
  const allTags = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of items) if (r.state !== 'trash') for (const g of r.tags) m.set(g, (m.get(g) ?? 0) + 1);
    return [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'tr'));
  }, [items]);
  const terms = useMemo(() => fold(q).split(/\s+/).filter(Boolean), [q]);
  const list = useMemo(
    () => items
      .filter(MATCH[filter])
      .filter((r) => !tag || r.tags.includes(tag))
      .filter((r) => !terms.length || terms.every((t) => r.search.includes(t)) || bodyHits.has(r.id))
      .sort(SORTERS[sort]),
    [items, filter, tag, terms, bodyHits, sort],
  );
  const inTrash = filter === 'cop';
  const allChecked = list.length > 0 && list.every((r) => selected.has(r.id));
  const filtered = filter !== 'tumu' || Boolean(tag) || Boolean(q.trim());
  const clearFilters = () => (setFilter('tumu'), setTag(''), setQ(''));

  // Klavye (Gelen kutusundaki gibi): j/k satırda gezinir, x seçer (Shift ile aralık), ↵ ya da o açar,
  // / aramaya, n yeni fikre gider, Esc seçimi temizler.
  useEffect(() => {
    if (view !== 'liste') return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.metaKey || e.ctrlKey || e.altKey || confirm) return;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) {
        if (e.key === 'Escape' && t.tagName !== 'SELECT') t.blur();
        return;
      }
      // Açık bir menü ya da pencere varsa tuşlar onundur.
      if (document.querySelector('[role="menu"],[role="dialog"],[role="alertdialog"]')) return;
      const k = e.key;
      if (k === 'j' || k === 'k') {
        e.preventDefault();
        setCursor((c) => (list.length ? Math.min(list.length - 1, Math.max(0, c < 0 ? (k === 'j' ? 0 : list.length - 1) : c + (k === 'j' ? 1 : -1))) : -1));
      } else if (k === '/') {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (k === 'n') {
        const idea = document.getElementById('yeni-fikir');
        if (idea) (e.preventDefault(), idea.focus());
      } else if (k === 'Escape') {
        setSelected(new Set());
        setCursor(-1);
      } else if (cursor >= 0 && list[cursor]) {
        const r = list[cursor]!;
        if (k === 'x') {
          e.preventDefault();
          toggle(r.id, e.shiftKey);
        } else if (k === 'Enter' || k === 'o') {
          e.preventDefault();
          location.href = `/yonetim/yazilar/${r.id}`;
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // toggle her çizimde yenilenir; en güncel hâli kullanılsın.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, list, cursor, confirm, selected]);
  useEffect(() => {
    if (cursor >= 0 && list[cursor]) document.querySelector(`[data-satir="${list[cursor]!.id}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [cursor, list]);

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
    publish: (n) => `${n} yazı yayımlandı`,
    draft: (n) => `${n} yazı yayından kaldırıldı`,
    feature: (n) => `${n} yazı öne çıkarıldı`,
    unfeature: (n) => `${n} yazı öne çıkanlardan çıkarıldı`,
    restore: (n) => `${n} yazı geri alındı; taslak olarak döndü`,
    undoTrash: (n) => `${n} yazı geri alındı`,
    delete: (n) => `${n} yazı kalıcı olarak silindi`,
    'empty-trash': (n) => `Çöp kutusu boşaltıldı (${n} yazı)`,
    reschedule: () => 'Yayın tarihi değişti',
  };
  const run = async (action: Action | 'empty-trash', ids: number[], extra: { tag?: string; date?: string; restore?: number[] } = {}) => {
    setBusy(true);
    try {
      const res = await fetch('/api/yonetim/yazilar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, ids, ...extra }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'İşlem yapılamadı.');
      setItems(json.rows as PostListRow[]);
      setConfirm(null);
      // Ortadan kalkan ya da süzgeçten çıkan yazılar seçimde kalmasın.
      if (action !== 'addTag' && action !== 'removeTag' && action !== 'reschedule') setSelected(new Set());
      if (action === 'trash') {
        // Çöpe taşıma onay sormaz; hemen ardından "Geri al" ile önceki hâline (yayındaysa yayına) döner.
        const republish = items.filter((r) => ids.includes(r.id) && (r.state === 'published' || r.state === 'scheduled')).map((r) => r.id);
        toast.success(`${json.changed} yazı çöp kutusuna taşındı`, { action: { label: 'Geri al', onClick: () => void run('undoTrash', ids, { restore: republish }) }, duration: 10_000 });
      } else if (action === 'addTag' || action === 'removeTag') {
        toast.success(`“${extra.tag}” ${action === 'addTag' ? 'eklendi' : 'kaldırıldı'} · ${json.changed} yazı`);
      } else {
        toast.success(DONE[action]?.(json.changed) ?? `${json.changed} yazı güncellendi`);
      }
      return true;
    } catch (e) {
      toast.error((e as Error).message);
      return false;
    } finally {
      setBusy(false);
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
    toast.success(note.text, undo ? { action: { label: 'Geri al', onClick: () => void run('undoTrash', undo.ids, { restore: undo.restore }) }, duration: 10_000 } : undefined);
    // Yalnızca açılışta.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /** Hızlı fikir: başlığı yazılan yeni bir taslak; liste sayfadan çıkmadan güncellenir. */
  const addIdea = async (title: string) => {
    try {
      const res = await fetch('/api/yonetim/yazilar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'idea', title }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Fikir kaydedilemedi.');
      setItems(json.rows as PostListRow[]);
      toast.success('Fikir taslaklara eklendi', { action: { label: 'Yazmaya başla', onClick: () => (location.href = `/yonetim/yazilar/${json.id}`) } });
      return true;
    } catch (e) {
      toast.error((e as Error).message);
      return false;
    }
  };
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

  if (!items.length) {
    return (
      <div className="grid place-items-center rounded-2xl border border-dashed px-6 py-16 text-center">
        <FileText className="size-8 text-muted-foreground" />
        <p className="mt-3 font-medium">Henüz yazı yok</p>
        <p className="mt-1 text-sm text-muted-foreground">İlk yazınız taslak olarak kendiliğinden kaydedilir.</p>
        <a className="btn mt-5" href="/yonetim/yazilar/yeni">Yazmaya başla</a>
        <Toaster position="bottom-center" />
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
            <input ref={searchRef} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Başlık, etiket ya da metinde ara (/)" aria-label="Yazılarda ara" autoComplete="off" className="h-9 w-full rounded-md border border-input bg-card pr-3 pl-8 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25" />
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
        <Calendar rows={items.filter((r) => r.state !== 'trash')} month={month} onMonth={setMonth} onMove={(id, date) => run('reschedule', [id], { date })} />
      ) : list.length === 0 ? (
        <div className="grid justify-items-center gap-3 rounded-2xl border border-dashed px-6 py-10 text-center text-sm text-muted-foreground" role="status">
          <p>{q ? 'Aramaya uyan yazı yok.' : 'Bu süzgece uyan yazı yok.'}</p>
          {filtered && <Button variant="outline" size="sm" onClick={clearFilters}>Süzgeci temizle</Button>}
        </div>
      ) : (
        <ul className="overflow-hidden rounded-2xl border bg-card shadow-tile">
          <li className="flex items-center gap-3 border-b bg-muted/40 px-4 py-2 text-xs text-muted-foreground sm:px-5">
            <input type="checkbox" checked={allChecked} onChange={() => setSelected(allChecked ? new Set() : new Set(list.map((r) => r.id)))} aria-label="Görünen bütün yazıları seç" className="size-4 accent-[color:var(--write)]" />
            <span className="tnum">{selected.size ? `${selected.size} seçili` : `${list.length} yazı`}</span>
            {!selected.size && list.length > 2 && <span className="hidden text-muted-foreground/70 md:inline">· j/k gezin · x seç · ↵ aç · Shift ile aralık seçin</span>}
          </li>
          {(filter === 'tumu' || filter === 'taslak' || filter === 'bos') && !q.trim() && !tag && <IdeaRow onAdd={addIdea} />}
          {list.map((r, i) => (
            <Row
              key={r.id}
              r={r}
              active={i === cursor}
              reason={filter === 'guncelleme' ? updateReason(r) : null}
              onExport={() => (location.href = `/api/yonetim/yazilar-disa?ids=${r.id}`)}
              checked={selected.has(r.id)}
              onCheck={(range) => toggle(r.id, range)}
              languages={languages}
              enabled={enabled}
              onAction={(a) => ask(a, [r.id])}
              onDuplicate={() => duplicate(r.id)}
              trashDays={trashDays}
              snippet={terms.length && !terms.every((t) => r.search.includes(t)) ? bodyHits.get(r.id) : undefined}
              terms={terms}
            />
          ))}
        </ul>
      )}

      {selected.size > 0 && view === 'liste' && (
        <div className="fixed inset-x-3 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-30 mx-auto flex max-w-3xl flex-wrap items-center gap-1.5 rounded-2xl border bg-popover p-2 shadow-2xl lg:bottom-6" role="toolbar" aria-label="Toplu işlemler">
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
              <TagMenu
                disabled={busy}
                all={allTags.map(([g]) => g)}
                onSelected={[...new Set(items.filter((r) => selected.has(r.id)).flatMap((r) => r.tags))]}
                onRun={(action, t) => run(action, [...selected], { tag: t })}
              />
              <Button variant="outline" size="sm" disabled={busy} onClick={() => (location.href = `/api/yonetim/yazilar-disa?ids=${[...selected].join(',')}`)} title="Seçili yazıları Markdown olarak indir"><Download />Dışa aktar</Button>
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
          placeholder="Yeni fikir: başlığını yazıp Enter'a basın"
          aria-label="Yeni fikir"
          autoComplete="off"
          className="h-8 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
        />
      </form>
      {text.trim() && <span className="hidden shrink-0 text-xs text-muted-foreground sm:inline">↵ taslak olarak kaydet</span>}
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
      <DropdownMenuTrigger asChild><Button variant="outline" size="sm" disabled={disabled}><Tags />Etiket</Button></DropdownMenuTrigger>
      <DropdownMenuContent className="w-64" onCloseAutoFocus={(e) => e.preventDefault()}>
        <div className="p-1">
          <input
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
            // Menü yazılan harfle öğe arar; kutuya yazarken araya girmesin.
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter' && t) (e.preventDefault(), void go('addTag', t));
            }}
            placeholder="Etiket yazın"
            aria-label="Etiket"
            className="h-8 w-full rounded-md border border-input bg-card px-2 text-sm outline-none focus-visible:border-ring"
          />
        </div>
        {t && (
          <>
            <DropdownMenuItem onSelect={() => void go('addTag', t)}><Plus />“{t}” ekle</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void go('removeTag', t)}><Trash2 />“{t}” kaldır</DropdownMenuItem>
          </>
        )}
        {!t && onSelected.length > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="text-xs text-muted-foreground">Seçililerden kaldır</DropdownMenuLabel>
            {onSelected.slice(0, 6).map((g) => <DropdownMenuItem key={`r${g}`} onSelect={() => void go('removeTag', g)}><Trash2 />{g}</DropdownMenuItem>)}
          </>
        )}
        {hints.length > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="text-xs text-muted-foreground">Ekle</DropdownMenuLabel>
            {hints.map((g) => <DropdownMenuItem key={`a${g}`} onSelect={() => void go('addTag', g)}><Plus />{g}</DropdownMenuItem>)}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Row({ r, checked, onCheck, languages, enabled, onAction, onDuplicate, onExport, trashDays, snippet, terms, active, reason }: {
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
    <li data-satir={r.id} className={cn('group relative flex items-center gap-3 border-b px-4 py-3 last:border-b-0 hover:bg-accent/50 sm:gap-4 sm:px-5', checked && 'bg-accent/60', active && 'ring-2 ring-ring/50 ring-inset')}>
      <input type="checkbox" checked={checked} onChange={() => {}} onClick={(e) => onCheck(e.shiftKey)} aria-label={`${r.title} seç`} className="relative z-10 size-4 shrink-0 accent-[color:var(--write)]" />
      <span className="hidden aspect-[1.91/1] w-20 shrink-0 overflow-hidden rounded-md border bg-muted sm:block">
        {r.cover ? <img src={r.cover} alt="" loading="lazy" className="size-full object-cover" /> : <span className="block size-full" style={{ background: 'radial-gradient(120% 120% at 0% 0%, color-mix(in srgb, var(--write) 30%, transparent), transparent 65%)' }} />}
      </span>
      <span className="min-w-0 flex-1">
        <a href={edit} className="block truncate font-medium no-underline after:absolute after:inset-0 group-hover:underline group-hover:underline-offset-4">
          {r.featured && <Star className="mr-1 mb-0.5 inline size-3.5 fill-current text-[color:var(--caution)]" aria-label="Öne çıkan" />}
          {r.title}
        </a>
        <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[0.8125rem] text-muted-foreground">
          {/* Dar ekranda sağdaki durum sütunu yok; durum burada gösterilir. */}
          <span className="inline-flex items-center gap-1 font-medium sm:hidden" style={{ color: TONE[r.state] }}><span className="size-1.5 rounded-full" style={{ background: TONE[r.state] }} />{LABEL[r.state]}</span>
          <span aria-hidden="true" className="sm:hidden">·</span>
          <span>{date}</span>
          <span aria-hidden="true">·</span>
          <span className="tnum">{r.words} kelime</span>
          {(r.views > 0 || trend(r) !== null) && (
            <>
              <span aria-hidden="true">·</span>
              <span className="tnum inline-flex items-center gap-1" title="Son 30 günde görüntüleme">
                {r.views.toLocaleString('tr-TR')} görüntüleme
                {trend(r) !== null && (
                  <span className={cn('inline-flex items-center gap-0.5 text-xs font-medium', trend(r)! > 0 ? 'text-[color:var(--read)]' : 'text-[color:var(--caution)]')} title={`Önceki 30 güne göre (${r.viewsPrev.toLocaleString('tr-TR')} görüntüleme)`}>
                    {trend(r)! > 0 ? <TrendingUp className="size-3" /> : <TrendingDown className="size-3" />}%{Math.abs(trend(r)!)}
                  </span>
                )}
              </span>
            </>
          )}
          {r.comments > 0 && <><span aria-hidden="true">·</span><span className="tnum inline-flex items-center gap-1"><MessageSquare className="size-3" />{r.comments}</span></>}
          {r.series && <><span aria-hidden="true">·</span><span>Seri: {r.series}</span></>}
          {r.noindex && <span className="inline-flex items-center gap-1" title="Arama motorlarında gösterilmiyor (noindex)"><EyeOff className="size-3" />gizli</span>}
          {r.notified && <span className="inline-flex items-center gap-1" title="Abonelere duyuruldu"><Mail className="size-3" />duyuruldu</span>}
          {reason && <span className="font-medium text-[color:var(--caution)]">{reason}</span>}
        </span>
        {snippet && (
          <span className="mt-1 line-clamp-2 text-[0.8125rem] text-muted-foreground">
            {mark(snippet, terms).map((p, i) => (p.hit ? <mark key={i} className="rounded-sm bg-[color:var(--caution)]/25 px-0.5 text-foreground">{p.text}</mark> : p.text))}
          </span>
        )}
      </span>
      <span className="hidden shrink-0 gap-1 md:flex" aria-label="Diller ve SEO puanı">
        {languages.filter((l) => enabled.includes(l.code) || l.code in r.titles).map((l) => {
          const s = r.seo[l.code];
          return (
            <span
              key={l.code}
              className={cn('tnum inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[0.7rem] font-semibold', l.code in r.titles ? 'bg-muted text-foreground' : 'border border-dashed text-muted-foreground', r.stale.includes(l.code) && 'ring-1 ring-[color:var(--caution)]/60')}
              title={s ? `${l.name} · SEO ${s.score} / 100${s.keyword ? '' : ' · odak anahtar kelime yok'}${r.stale.includes(l.code) ? ' · çeviri eski: kaynak metin sonradan değişti' : ''}` : `${l.name} eksik`}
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
              <DropdownMenuItem onSelect={onExport}><Download />Markdown indir</DropdownMenuItem>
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

/** Ay takvimi: yayımlanmış ve zamanlanmış yazılar yayın gününde, tarihli taslaklar planlanan gününde.
 *  Zamanlanmış ve taslak yazılar sürüklenip başka bir güne bırakılabilir (saat korunur); tarihsiz taslak
 *  bir güne bırakılınca o güne 09.00 olarak yerleşir. Boş bir günün "+" düğmesi o tarihle yeni yazı açar. */
function Calendar({ rows, month, onMonth, onMove }: { rows: PostListRow[]; month: string; onMonth: (m: string) => void; onMove: (id: number, iso: string) => Promise<boolean> }) {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const [drag, setDrag] = useState<PostListRow | null>(null);
  const [over, setOver] = useState<string | null>(null);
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
  // Yayındaki yazının tarihi takvimden değişmez; zamanlanmış yazı yalnızca bugüne ve sonrasına taşınır.
  const movable = (r: PostListRow) => r.state === 'draft' || r.state === 'scheduled';
  const accepts = (day: string) => Boolean(drag) && (drag!.state === 'draft' || day >= today) && (!drag!.publishedAt || isoDay(new Date(drag!.publishedAt)) !== day);
  const dragProps = (r: PostListRow) =>
    movable(r)
      ? {
          draggable: true,
          onDragStart: (e: React.DragEvent) => {
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', String(r.id));
            setDrag(r);
          },
          onDragEnd: () => (setDrag(null), setOver(null)),
        }
      : {};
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
            const ok = accepts(k);
            return (
              <div
                key={k}
                onDragOver={(e) => {
                  if (!ok) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  if (over !== k) setOver(k);
                }}
                onDragLeave={() => over === k && setOver(null)}
                onDrop={(e) => {
                  e.preventDefault();
                  const r = drag;
                  setDrag(null);
                  setOver(null);
                  if (r && ok) void onMove(r.id, onDay(k, r.publishedAt));
                }}
                className={cn(
                  'group/day min-h-24 min-w-0 overflow-hidden rounded-lg border p-1.5 text-left transition-colors',
                  k === today && 'border-ring',
                  !items.length && 'bg-muted/30',
                  drag && !ok && 'opacity-50',
                  over === k && 'border-ring bg-accent',
                )}
              >
                <div className="mb-1 flex items-center justify-between">
                  <span className={cn('tnum text-xs', k === today ? 'font-bold text-foreground' : 'text-muted-foreground')}>{i + 1}</span>
                  {k >= today && (
                    <a
                      href={`/yonetim/yazilar/yeni?tarih=${k}`}
                      className="grid size-5 place-items-center rounded text-muted-foreground no-underline opacity-0 group-hover/day:opacity-100 hover:bg-background hover:text-foreground focus-visible:opacity-100"
                      aria-label={`${i + 1} ${title} için yeni yazı`}
                      title="Bu güne yeni yazı"
                    >
                      <Plus className="size-3.5" />
                    </a>
                  )}
                </div>
                <ul className="grid gap-1">
                  {items.map((r) => (
                    <li key={r.id} {...dragProps(r)} className={cn(movable(r) && 'cursor-grab active:cursor-grabbing', drag?.id === r.id && 'opacity-40')}>
                      <a href={`/yonetim/yazilar/${r.id}`} draggable={false} className="block truncate rounded px-1.5 py-0.5 text-[0.75rem] font-medium no-underline hover:underline" style={{ background: `color-mix(in srgb, ${TONE[r.state]} 14%, transparent)`, color: 'var(--foreground)' }} title={`${r.title} · ${LABEL[r.state]}${movable(r) ? ' · başka bir güne sürükleyebilirsiniz' : ''}`}>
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
          <span className="hidden md:inline">Zamanlanmış yazıları ve taslakları sürükleyerek başka güne taşıyabilirsiniz.</span>
        </p>
      </section>
      <aside className="rounded-2xl border bg-card p-4 shadow-tile" aria-label="Tarihsiz taslaklar">
        <h2 className="mb-2 text-sm font-semibold">Tarihsiz taslaklar</h2>
        {undated.length === 0 ? (
          <p className="text-sm text-muted-foreground">Yok. Bir taslağa yayın tarihi verirseniz takvimde görünür.</p>
        ) : (
          <>
            <ul className="grid gap-1">
              {undated.map((r) => (
                <li key={r.id} {...dragProps(r)} className={cn('cursor-grab active:cursor-grabbing', drag?.id === r.id && 'opacity-40')}>
                  <a href={`/yonetim/yazilar/${r.id}`} draggable={false} className="block truncate rounded-md px-2 py-1 text-sm no-underline hover:bg-accent">{r.title}</a>
                </li>
              ))}
            </ul>
            <p className="mt-2 hidden text-xs text-muted-foreground md:block">Takvimde bir güne sürükleyince o güne planlanır (yayımlanmaz).</p>
          </>
        )}
        <a href="/yonetim/yazilar/yeni" className="mt-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground no-underline hover:text-foreground"><Plus className="size-4" />Yeni yazı</a>
      </aside>
    </div>
  );
}
