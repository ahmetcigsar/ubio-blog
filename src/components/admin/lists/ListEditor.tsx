import { panelTag, pt } from '@/lib/pt';
import { Rich } from '@/components/admin/Rich';
import { adm } from '../../../lib/admin-path';
import { api } from '@/components/admin/api';
import { aiRequest } from '../post/ai';
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import {
  ArrowDownToLine, ArrowUpDown, ArrowUpToLine, Check, ExternalLink, GripVertical, Heading, Heart, Image as ImageIcon, ListOrdered, Loader2, MessageSquareText, MoreHorizontal, Plus, Search, Sparkles, Trash2, WandSparkles, X,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/admin/ui/button';
import { Switch } from '@/components/admin/ui/switch';
import { Segmented } from '@/components/admin/ui/segmented';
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
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/admin/ui/dropdown-menu';
import { LocaleTabs, type AdminLanguage } from '@/components/admin/LocaleTabs';
import { ADD_EVENT, ADDED_EVENT, type AddedEntry } from '@/components/admin/nav';
import { defaultLocale } from '@/lib/locale';
import { cn } from '@/lib/utils';
import { slugify } from '@/lib/format';
import { SeoFields } from '@/components/admin/SeoFields';
import type { ItemSeo } from '@/lib/item-seo';

/** Listeye eklenebilecek kayıt; `category`, `tone` ve `square` kaydın bölümünden gelir (bkz. lib/server/lists → pickItem). */
export interface PickItem {
  id: number;
  categoryId: number;
  category: string;
  tone: string;
  square: boolean;
  title: string;
  creator: string | null;
  year: number | null;
  rating: number | null;
  favorite: boolean;
  status: string;
  consumedAt: string;
  image: string | null;
}
/** Listedeki bir kayıt, listeye özel notu ("neden listede") ve kendinden önceki ara başlık; `i18n`: diğer dillerdekiler. */
export interface ListEntry { id: number; note: string; heading: string; i18n: Record<string, { note?: string; heading?: string }> }
/** Akıllı listenin kuralı (bkz. db/schema → ListRule). */
export interface ListRule { categoryIds?: number[]; status?: 'done' | 'current' | 'planned'; minRating?: number; favorite?: boolean; year?: number; sort: 'date' | 'rating' | 'title' | 'year'; limit: number }
export interface ListSnapshot {
  id: number | null;
  title: string;
  intro: string;
  /** Diğer dillerin başlık ve girişi: { en: { title, intro } } */
  i18n: Record<string, { title?: string; intro?: string; prompt?: string }>;
  /** Ziyaretçi yorumları ve başlıklarındaki soru. */
  commentsOpen: boolean;
  prompt: string;
  slug: string;
  ranked: boolean;
  published: boolean;
  items: ListEntry[];
  /** Sayfaya özel arama başlığı, açıklama ve noindex. */
  seo: ItemSeo;
  /** Akıllı liste kuralı; boşsa elle sıralanan liste. */
  rule: ListRule | null;
  /** Kartta öne çıkan kayıtlar (en çok 4). */
  covers: number[];
}
/** Arama sonucu önizlemesi için: liste başlığı şablonu, ayraç, dile göre site adı ve listeler adresi. */
export interface ListSeoPreview { host: string; template: string; separator: string; siteNames: Record<string, string>; base: Record<string, string> }
interface Section { id: number; title: string; tone: string; square: boolean }

const MAX = 200;
const field = 'h-9 w-full rounded-md border border-input bg-card px-3 text-[0.9375rem] shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25';
const label = 'text-[0.8125rem] font-medium text-muted-foreground';
const meta = (it: PickItem) => [it.category, it.creator, it.year].filter(Boolean).join(' · ');
const DEFAULT_RULE: ListRule = { status: 'done', sort: 'rating', limit: 10 };
type AutoSort = 'rating' | 'newest' | 'oldest' | 'title' | 'year';

/**
 * Liste düzenleyicisi: üstte listenin bilgileri, altında kayıtları. Elle sıralanan listede kayıtlar tutamaçtan
 * sürüklenerek (dokunmatikte de), klavyede ok tuşlarıyla, ⋯ menüsünden ya da "Diz" ile bir kerede sıralanır.
 * Akıllı listede kayıtlar kuraldan gelir. Kayıt ekleme geniş ekranda yan sütunda, telefonda alttan açılan pencerededir.
 */
export default function ListEditor({ initial, library: initialLibrary, pick = [], more = false, categories = [], ai = false, likes = {}, comments = null, languages, base, seoPreview }: {
  initial: ListSnapshot;
  /** Listedeki (ve "Liste yap" ile gelen) kayıtlar. */
  library: PickItem[];
  /** Seçicinin ilk sayfası ve devamı olup olmadığı. */
  pick?: PickItem[];
  more?: boolean;
  categories?: Section[];
  /** Yapay zekâ ile not çevirisi açık mı. */
  ai?: boolean;
  /** Kayıtların "Ben de sevdim" sayıları. */
  likes?: Record<number, number>;
  /** Yayımlanmış yorum sayısı; Yorumlar modülü kapalıysa null (ayar gizlenir). */
  comments?: number | null;
  /** Listelerin sitedeki adresi: /lists · /listeler */
  base: string;
  languages: AdminLanguage[];
  seoPreview?: ListSeoPreview;
}) {
  const isNew = initial.id === null;
  const others = languages.filter((l) => l.code !== defaultLocale());
  const [lang, setLang] = useState(others[0]?.code ?? '');
  const current = others.find((l) => l.code === lang) ?? others[0];
  const [form, setForm] = useState(initial);
  const [slugTouched, setSlugTouched] = useState(!isNew);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [noteOpen, setNoteOpen] = useState<number | null>(null);
  const [moveFor, setMoveFor] = useState<number | null>(null);
  const [autoSaved, setAutoSaved] = useState<Date | null>(null);
  const [translating, setTranslating] = useState<string | null>(null);
  const savedKey = useRef(JSON.stringify(initial));
  // Sitedeki adres ve yayın durumu: yerinde kayıttan sonra sunucunun döndürdüğüyle güncellenir.
  const [live, setLive] = useState({ slug: initial.slug, published: initial.published });
  // Kayıt sürerken ikinci bir ⌘S aynı listeyi bir kez daha oluşturmasın.
  const inflight = useRef(false);
  // Bilinen kayıtlar: sayfayla gelenler, seçicinin ve akıllı önizlemenin getirdikleri.
  const [library, setLibrary] = useState(() => new Map([...initialLibrary, ...pick].map((i) => [i.id, i])));
  const learn = useCallback((items: PickItem[]) => setLibrary((m) => (items.every((i) => m.has(i.id)) ? m : new Map([...m, ...items.map((i) => [i.id, i] as const)]))), []);
  const set = (patch: Partial<ListSnapshot>) => setForm((f) => ({ ...f, ...patch }));
  const setI18n = (code: string, patch: { title?: string; intro?: string; prompt?: string }) => setForm((f) => ({ ...f, i18n: { ...f.i18n, [code]: { ...f.i18n[code], ...patch } } }));
  const setItems = (fn: (items: ListEntry[]) => ListEntry[]) => setForm((f) => ({ ...f, items: fn(f.items) }));
  const dirty = JSON.stringify(form) !== savedKey.current;
  const smart = form.rule !== null;

  // --- Akıllı liste: kuraldan gelen kayıtlar sunucuda hesaplanır (kayıtlı listeyle aynı sorgu). ---
  const [preview, setPreview] = useState<number[] | null>(null);
  const [previewing, setPreviewing] = useState(false);
  useEffect(() => {
    if (!form.rule) return setPreview(null);
    setPreviewing(true);
    const ctl = new AbortController();
    const t = setTimeout(() => {
      api<{ items: PickItem[] }>(`/api/admin/list?rule=${encodeURIComponent(JSON.stringify(form.rule))}`, { signal: ctl.signal })
        .then((r) => {
          learn(r.items);
          setPreview(r.items.map((i) => i.id));
        })
        .catch(() => {})
        .finally(() => setPreviewing(false));
    }, 300);
    return () => (clearTimeout(t), ctl.abort());
  }, [form.rule, learn]);
  /** Ekranda sırasıyla görünen kayıtlar: elle listede form, akıllı listede önizleme (notları formdan). */
  const shownEntries: ListEntry[] = useMemo(() => {
    if (!smart) return form.items;
    const byId = new Map(form.items.map((e) => [e.id, e]));
    return (preview ?? []).map((id) => byId.get(id) ?? { id, note: '', heading: '', i18n: {} });
  }, [smart, form.items, preview]);
  const inList = useMemo(() => new Set(form.items.map((e) => e.id)), [form.items]);

  // Vurgu rengi listedeki en kalabalık bölümden.
  const tone = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of shownEntries) {
      const t = library.get(e.id)?.tone;
      if (t) m.set(t, (m.get(t) ?? 0) + 1);
    }
    return [...m].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'watch';
  }, [shownEntries, library]);

  const move = useCallback((from: number, to: number) => {
    setItems((items) => {
      if (to < 0 || to >= items.length || from === to) return items;
      const next = [...items];
      const [it] = next.splice(from, 1);
      next.splice(to, 0, it!);
      return next;
    });
  }, []);
  const add = (it: PickItem) => {
    learn([it]);
    setItems((items) => (items.some((e) => e.id === it.id) || items.length >= MAX ? items : [...items, { id: it.id, note: '', heading: '', i18n: {} }]));
  };
  const addMany = (list: PickItem[]) => {
    learn(list);
    setItems((items) => {
      const have = new Set(items.map((e) => e.id));
      return [...items, ...list.filter((i) => !have.has(i.id)).map((i) => ({ id: i.id, note: '', heading: '', i18n: {} }))].slice(0, MAX);
    });
  };
  /** Listeden çıkarır; bildirimdeki "Geri al" notuyla birlikte eski yerine koyar. */
  const removeItem = (id: number) => {
    const at = form.items.findIndex((e) => e.id === id);
    const entry = form.items[at];
    if (!entry) return;
    setItems((items) => items.filter((e) => e.id !== id));
    set({ covers: form.covers.filter((x) => x !== id) });
    toast(pt('Removed from the list: {title}', { title: library.get(id)?.title ?? '' }), {
      duration: 8000,
      action: { label: pt('Undo'), onClick: () => setItems((items) => (items.some((e) => e.id === id) ? items : [...items.slice(0, at), entry, ...items.slice(at)])) },
    });
  };
  const patchEntry = (id: number, patch: Partial<ListEntry>) =>
    setItems((items) => (items.some((e) => e.id === id) ? items.map((e) => (e.id === id ? { ...e, ...patch } : e)) : [...items, { id, note: '', heading: '', i18n: {}, ...patch }]));
  const toggleCover = (id: number) => {
    if (form.covers.includes(id)) return set({ covers: form.covers.filter((x) => x !== id) });
    if (form.covers.length >= 4) return toast.info(pt('Up to 4 entries can be shown on the card.'));
    set({ covers: [...form.covers, id] });
  };
  /** Bir kerede sıralar; "Geri al" önceki sırayı geri getirir. */
  const autoSort = (by: AutoSort) => {
    const before = form.items;
    const it = (e: ListEntry) => library.get(e.id);
    const date = (e: ListEntry) => it(e)?.consumedAt ?? '';
    const sorted = [...before].sort((a, b) =>
      by === 'rating' ? (it(b)?.rating ?? 0) - (it(a)?.rating ?? 0) || Number(it(b)?.favorite) - Number(it(a)?.favorite) || date(b).localeCompare(date(a))
      : by === 'newest' ? date(b).localeCompare(date(a))
      : by === 'oldest' ? date(a).localeCompare(date(b))
      : by === 'year' ? (it(b)?.year ?? 0) - (it(a)?.year ?? 0)
      : (it(a)?.title ?? '').localeCompare(it(b)?.title ?? '', panelTag()),
    );
    set({ items: sorted });
    toast.success(pt('The list was reordered'), { action: { label: pt('Undo'), onClick: () => set({ items: before }) } });
  };
  /** Akıllı listeyi elle sıralanan listeye çevirir: o anki kayıtlar, sıraları ve notlarıyla. */
  const toManual = () => {
    set({ rule: null, items: shownEntries.map((e) => ({ ...e })) });
  };
  const toSmart = () => set({ rule: { ...DEFAULT_RULE } });

  // --- Sürükleyerek sıralama (fare ve dokunmatik): tutamaç parmağı izler, satırın ortası geçilince yer değişir. ---
  const rowRefs = useRef(new Map<number, HTMLLIElement>());
  const [dragId, setDragId] = useState<number | null>(null);
  const dragStartY = useRef(0);
  const onHandleDown = (e: ReactPointerEvent<HTMLButtonElement>, id: number) => {
    if (e.button !== 0) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // İşaretçi yakalanamazsa sürükleme yine de çalışır (imleç tutamaçtan çıkmadıkça).
    }
    dragStartY.current = e.clientY;
    setDragId(id);
  };
  const onHandleMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (dragId === null) return;
    const y = e.clientY;
    // Ekranın kenarına yaklaşınca sayfa kayar; uzun listede en alttaki kayıt da başa taşınabilsin.
    // Parmak o yöne en az 24 piksel ilerlemişse: kenara yakın başlayan sürükleme sayfayı hemen kaydırmasın.
    if (y < 90 && y < dragStartY.current - 24) window.scrollBy(0, -12);
    else if (y > window.innerHeight - 140 && y > dragStartY.current + 24) window.scrollBy(0, 12);
    setForm((f) => {
      const from = f.items.findIndex((x) => x.id === dragId);
      let to = from;
      f.items.forEach((x, i) => {
        const r = rowRefs.current.get(x.id)?.getBoundingClientRect();
        if (!r) return;
        if (i < from && y < r.top + r.height / 2) to = Math.min(to, i);
        if (i > from && y > r.top + r.height / 2) to = Math.max(to, i);
      });
      if (to === from) return f;
      const next = [...f.items];
      const [it] = next.splice(from, 1);
      next.splice(to, 0, it!);
      return { ...f, items: next };
    });
  };
  const onHandleUp = () => setDragId(null);
  const onHandleKey = (e: ReactKeyboardEvent, i: number) => {
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      move(i, e.key === 'ArrowUp' ? i - 1 : i + 1);
      // Taşınan satırın tutamacı odakta kalsın.
      requestAnimationFrame(() => (e.target as HTMLElement).focus());
    }
  };

  const slugShown = slugTouched ? form.slug : slugify(form.title);
  const save = useCallback(async (quiet = false) => {
    if (inflight.current) return;
    if (!form.title.trim()) {
      if (!quiet) setError(pt('Give the list a name.'));
      return;
    }
    inflight.current = true;
    if (!quiet) setSaving(true);
    setError('');
    // Akıllı listede yalnızca notu ya da başlığı olan satırlar saklanır (kayıtlar kuraldan gelir).
    const items = form.rule ? form.items.filter((e) => e.note.trim() || e.heading.trim() || Object.values(e.i18n).some((v) => v.note?.trim() || v.heading?.trim())) : form.items;
    try {
      const json = await api(`/api/admin/list${form.id ? `?id=${form.id}` : ''}`, { method: 'POST', json: { ...form, items, slug: slugTouched ? form.slug : '' } }, pt('The list could not be saved.'));
      if (!form.id) {
        // Yeni liste: kalıcı adresine geçilir (sayfa yeniden yüklenir, uyarı gösterilmesin).
        // Kilit bilerek açılmaz: sayfa değişene kadar ikinci bir kayıt başlamasın.
        savedKey.current = JSON.stringify(form);
        location.href = adm(`/lists/${json.id}`);
        return;
      }
      savedKey.current = JSON.stringify(form);
      setForm((f) => ({ ...f }));
      if (typeof json.slug === 'string') setLive({ slug: json.slug, published: json.published === true });
      if (quiet) setAutoSaved(new Date());
      else toast.success(form.published ? pt('List saved and published') : pt('Draft saved'));
    } catch (e) {
      const msg = (e as Error).message || pt('The list could not be saved.');
      setError(msg);
      if (!quiet) toast.error(msg);
    }
    inflight.current = false;
    setSaving(false);
  }, [form, slugTouched]);

  // Otomatik kayıt: kayıtlı listede, düzenleme durduktan kısa süre sonra. Yayın durumu ya da adres değiştiyse
  // beklenir: bunlar sitede hemen görünür, yalnızca "Kaydet" ile uygulanır.
  useEffect(() => {
    if (isNew || !dirty || saving || form.published !== live.published || (slugTouched && form.slug !== live.slug)) return;
    const t = setTimeout(() => void save(true), 2500);
    return () => clearTimeout(t);
  }, [form, dirty, isNew, saving, live, slugTouched, save]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        save();
      }
    };
    const onLeave = (e: BeforeUnloadEvent) => {
      if (JSON.stringify(form) !== savedKey.current) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('beforeunload', onLeave);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('beforeunload', onLeave);
    };
  }, [save, form]);

  // Ekleme kutusundan (seçicideki "Yeni kayıt olarak ekle") eklenen kayıt doğrudan listeye girer.
  useEffect(() => {
    const onAdded = (e: Event) => {
      const d = (e as CustomEvent<AddedEntry>).detail;
      const c = categories.find((x) => x.id === d.categoryId);
      if (smart) return;
      add({ id: d.id, categoryId: d.categoryId, category: c?.title ?? '', tone: c?.tone ?? 'signal', square: c?.square ?? false, title: d.title, creator: d.creator, year: d.year, rating: d.rating, favorite: false, status: d.status, consumedAt: new Date().toISOString(), image: d.image });
      toast.success(pt('Added to the list: {title}', { title: d.title }));
    };
    window.addEventListener(ADDED_EVENT, onAdded);
    return () => window.removeEventListener(ADDED_EVENT, onAdded);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [categories, smart]);

  const remove = async () => {
    const res = await fetch(`/api/admin/list?id=${form.id}`, { method: 'DELETE' });
    if (!res.ok) return toast.error(pt('The list could not be deleted.'));
    savedKey.current = JSON.stringify(form);
    location.href = adm('/lists');
  };

  const noteOf = (code: string) => (e: ListEntry) => (code === defaultLocale() ? e.note : e.i18n[code]?.note ?? '');
  /** Listeye özel notu diğer dile çevirir (yapay zekâ); önceki çeviri "Geri al" ile döner. */
  const translateNote = async (entry: ListEntry, code: string) => {
    const before = entry.i18n[code]?.note ?? '';
    setTranslating(`${entry.id}-${code}`);
    try {
      const { result } = await aiRequest<{ result: { title: string; note: string } }>({ action: 'translate-note', from: defaultLocale(), to: code, title: '', note: entry.note });
      patchEntry(entry.id, { i18n: { ...entry.i18n, [code]: { ...entry.i18n[code], note: result.note } } });
      toast.success(pt('Note translated. Remember to read and correct it.'), { action: { label: pt('Undo'), onClick: () => patchEntry(entry.id, { i18n: { ...entry.i18n, [code]: { ...entry.i18n[code], note: before } } }) } });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setTranslating(null);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-5 pb-20 lg:grid-cols-[minmax(0,1fr)_22rem] lg:pb-0" style={{ ['--c' as string]: `var(--${tone})` }}>
      <div className="grid min-w-0 content-start gap-5">
        <section className="grid gap-4 rounded-2xl border bg-card p-4 shadow-tile sm:p-6">
          <div className="grid gap-4">
            <label className="grid gap-1.5"><span className={label}>{pt('List name')}</span><input value={form.title} onChange={(e) => set({ title: e.target.value })} maxLength={120} autoFocus={isNew} placeholder={pt('My 10 favourite films')} className={cn(field, 'h-10 text-base font-medium')} /></label>
            <label className="grid gap-1.5"><span className={label}>{pt('Short description')}</span><textarea value={form.intro} onChange={(e) => set({ intro: e.target.value })} maxLength={600} className={cn(field, 'h-auto min-h-20 py-2 leading-relaxed [field-sizing:content]')} /></label>
          </div>
          {current && (
            <div className="grid gap-4 rounded-xl border p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-medium">{pt('Other languages')}</span>
                {others.length > 1 ? (
                  <LocaleTabs languages={others} value={current.code} onChange={setLang} filled={(code) => Boolean(form.i18n[code]?.title?.trim())} />
                ) : (
                  <span className="text-sm text-muted-foreground">{current.name}</span>
                )}
              </div>
              <div key={current.code} className="grid gap-4 sm:grid-cols-2" lang={current.code} dir={current.dir}>
                <label className="grid gap-1.5"><span className={label}>{pt('List name ({name})', { name: current.name })}</span><input value={form.i18n[current.code]?.title ?? ''} onChange={(e) => setI18n(current.code, { title: e.target.value })} maxLength={120} placeholder={pt('If empty, the list appears in this language with its name in the fallback language')} className={cn(field, 'h-10 text-base')} /></label>
                <label className="grid gap-1.5"><span className={label}>{pt('Short description ({name})', { name: current.name })}</span><textarea value={form.i18n[current.code]?.intro ?? ''} onChange={(e) => setI18n(current.code, { intro: e.target.value })} maxLength={600} className={cn(field, 'h-auto min-h-20 py-2 leading-relaxed [field-sizing:content]')} /></label>
              </div>
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-end">
            <label className="grid min-w-0 gap-1.5">
              <span className={label}>{pt('Address')}</span>
              <div className="adres flex h-9 items-center overflow-hidden rounded-md border border-input bg-card shadow-xs focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/25">
                <span className="shrink-0 border-e bg-muted px-2.5 text-xs leading-9 text-muted-foreground">{base}/</span>
                <input value={slugShown} onChange={(e) => { setSlugTouched(e.target.value !== ''); set({ slug: e.target.value }); }} placeholder={pt('generated-from-the-name')} className="h-full min-w-0 flex-1 bg-transparent px-2.5 text-sm outline-none" />
              </div>
            </label>
            <label className="flex h-10 items-center justify-between gap-2.5 text-sm sm:h-9 sm:justify-start">{pt('Show numbering')}<Switch checked={form.ranked} onCheckedChange={(v) => set({ ranked: v })} /></label>
            <label className="flex h-10 items-center justify-between gap-2.5 text-sm sm:h-9 sm:justify-start">{pt('Published')}<Switch checked={form.published} onCheckedChange={(v) => set({ published: v })} /></label>
          </div>
        </section>

        {comments !== null && (
          <section className="grid gap-4 rounded-2xl border bg-card p-4 shadow-tile sm:p-6">
            <label className="flex items-center justify-between gap-4">
              <span className="grid gap-0.5">
                <span className="flex items-baseline gap-2 text-sm font-semibold">{pt('Open to comments')}{comments > 0 && <a href={adm('/inbox?status=comments')} className="tnum text-xs font-normal text-muted-foreground underline underline-offset-2">{pt('{n} {n|comment|comments}', { n: comments })}</a>}</span>
                <span className="text-xs text-muted-foreground">{pt('New comments wait for your approval in the Inbox. When closed, published ones stay on the page.')}</span>
              </span>
              <Switch checked={form.commentsOpen} onCheckedChange={(v) => set({ commentsOpen: v })} />
            </label>
            {form.commentsOpen && (
              <div className={cn('grid gap-4', current && 'sm:grid-cols-2')}>
                <label className="grid content-start gap-1.5"><span className={label}>{pt('Question for visitors')}</span><input value={form.prompt} onChange={(e) => set({ prompt: e.target.value })} maxLength={160} placeholder={pt('What would be on your list?')} className={field} /><span className="text-xs text-muted-foreground">{pt('Shown above the comments. If empty, the heading is “Comments”.')}</span></label>
                {current && <label className="grid content-start gap-1.5"><span className={label}>{pt('Question ({name})', { name: current.name })}</span><input key={current.code} lang={current.code} dir={current.dir} value={form.i18n[current.code]?.prompt ?? ''} onChange={(e) => setI18n(current.code, { prompt: e.target.value })} maxLength={160} className={field} />{others.length > 1 && <LocaleTabs languages={others} value={current.code} onChange={setLang} filled={(code) => Boolean(form.i18n[code]?.prompt?.trim())} />}</label>}
              </div>
            )}
          </section>
        )}

        <section className="grid gap-4 rounded-2xl border bg-card p-4 shadow-tile sm:p-6" aria-labelledby="liste-turu">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="grid gap-0.5">
              <span id="liste-turu" className="text-sm font-semibold">{pt('How is the list filled?')}</span>
              <span className="text-xs text-muted-foreground">{smart ? pt('Entries matching the rule appear by themselves and the list stays up to date.') : pt('You pick the entries and put them in order.')}</span>
            </span>
            <Segmented label={pt('How is the list filled?')} value={smart ? 'smart' : 'manual'} onChange={(v) => (v === 'smart' ? toSmart() : toManual())}
              options={[{ value: 'manual', label: pt('By hand') }, { value: 'smart', label: <><Sparkles className="size-3.5" />{pt('By a rule')}</> }]} />
          </div>
          {form.rule && <RuleEditor rule={form.rule} categories={categories} onChange={(rule) => set({ rule })} />}
        </section>

        <section className="min-w-0 rounded-2xl border bg-card p-3 shadow-tile sm:p-5" aria-labelledby="liste-icerik">
          <div className="mb-2 flex items-center gap-2 px-1">
            <h2 id="liste-icerik" className="flex items-baseline gap-2 text-sm font-semibold"><Rich text={pt('In this list<0>{items}</0>', { items: shownEntries.length })} tags={[<span className="tnum text-xs font-normal text-muted-foreground" />]} /></h2>
            {previewing && <Loader2 className="size-3.5 animate-spin text-muted-foreground" />}
            <span className="ms-auto flex items-center gap-1.5">
              {!smart && form.items.length > 1 && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild><Button variant="ghost" size="sm"><ArrowUpDown />{pt('Order by')}</Button></DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => autoSort('rating')}>{pt('Highest rated')}</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => autoSort('newest')}>{pt('Newest')}</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => autoSort('oldest')}>{pt('Oldest')}</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => autoSort('year')}>{pt('Release year')}</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => autoSort('title')}>{pt('By name')}</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
              {!smart && <Button size="sm" className="lg:hidden" onClick={() => setPickerOpen(true)}><Plus />{pt('Add entry')}</Button>}
            </span>
          </div>
          {shownEntries.length === 0 ? (
            <div className="grid justify-items-center gap-3 rounded-xl border border-dashed px-4 py-8 text-center">
              <ListOrdered className="size-7 text-muted-foreground" />
              <p className="max-w-xs text-sm text-muted-foreground">{smart ? pt('No entries match this rule yet.') : pt('Pick from your entries and add them; drag the handle to reorder.')}</p>
              {!smart && <Button className="lg:hidden" onClick={() => setPickerOpen(true)}><Plus />{pt('Add entry')}</Button>}
            </div>
          ) : (
            <ol className="grid grid-cols-1 gap-1.5">
              {shownEntries.map((entry, i) => {
                const it = library.get(entry.id);
                if (!it) return null;
                const hasNote = Boolean(entry.note.trim() || Object.values(entry.i18n).some((v) => v.note?.trim()));
                const open = noteOpen === entry.id;
                const featured = form.covers.includes(entry.id);
                return (
                  <li
                    key={entry.id}
                    ref={(el) => { if (el) rowRefs.current.set(entry.id, el); else rowRefs.current.delete(entry.id); }}
                    className={cn('grid gap-1.5', dragId === entry.id && 'relative z-10')}
                  >
                    {entry.heading.trim() && !smart && (
                      <button type="button" onClick={() => setNoteOpen(entry.id)} className="mt-2 flex items-center gap-2 px-1 text-start text-sm font-semibold first:mt-0">
                        <Heading className="size-3.5 text-muted-foreground" />{entry.heading}
                      </button>
                    )}
                    <div className={cn('rounded-xl border bg-background transition-shadow', dragId === entry.id && 'shadow-lg ring-2 ring-ring/40')}>
                      <div className="flex items-center gap-2 py-1.5 pe-1 ps-0.5 sm:gap-3">
                        {!smart ? (
                          <button
                            type="button"
                            onPointerDown={(e) => onHandleDown(e, entry.id)}
                            onPointerMove={onHandleMove}
                            onPointerUp={onHandleUp}
                            onPointerCancel={onHandleUp}
                            onKeyDown={(e) => onHandleKey(e, i)}
                            aria-label={pt('{title}: drag to move, or use the arrow keys', { title: it.title })}
                            className={cn('grid h-11 w-8 shrink-0 touch-none place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/40 focus-visible:outline-none', dragId === entry.id ? 'cursor-grabbing' : 'cursor-grab')}
                          >
                            <GripVertical className="size-4" />
                          </button>
                        ) : <span className="w-1" />}
                        {form.ranked && <span className="tnum w-6 shrink-0 text-center text-sm font-semibold text-muted-foreground">{i + 1}</span>}
                        <span className={cn('relative w-9 shrink-0 overflow-hidden rounded-md bg-muted', it.square ? 'aspect-square' : 'aspect-[2/3]', featured && 'ring-2 ring-[color:var(--c)]')}>
                          {it.image && <img src={it.image} alt="" loading="lazy" draggable={false} className="size-full object-cover" />}
                        </span>
                        <button type="button" onClick={() => setNoteOpen(open ? null : entry.id)} className="min-w-0 flex-1 text-start" aria-expanded={open}>
                          <span className="block truncate text-sm font-medium">{it.title}</span>
                          <span className="block truncate text-xs text-muted-foreground">
                            {hasNote && !open ? <span className="text-foreground/80">{entry.note || Object.values(entry.i18n).find((v) => v.note)?.note}</span> : meta(it)}
                          </span>
                        </button>
                        {featured && <ImageIcon className="size-4 shrink-0 text-[color:var(--c)]" aria-label={pt('Shown on the card')} />}
                        {likes[entry.id]! > 0 && <span className="inline-flex shrink-0 items-center gap-1 text-xs text-muted-foreground" title={pt('Reactions')}><Heart className="size-3.5" /><span className="tnum">{likes[entry.id]}</span><span className="sr-only">{pt('Reactions')}</span></span>}
                        {hasNote && <MessageSquareText className="size-4 shrink-0 text-muted-foreground" aria-label={pt('Has a note')} />}
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" className="size-10 shrink-0 sm:size-9" aria-label={pt('{title}: options', { title: it.title })}><MoreHorizontal /></Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="min-w-52">
                            <DropdownMenuItem onSelect={() => setNoteOpen(entry.id)}><MessageSquareText />{hasNote ? pt('Edit note') : pt('Add a note')}</DropdownMenuItem>
                            {!smart && <DropdownMenuItem onSelect={() => setNoteOpen(entry.id)}><Heading />{entry.heading.trim() ? pt('Edit the heading above') : pt('Add a heading above')}</DropdownMenuItem>}
                            {it.image && <DropdownMenuItem onSelect={() => toggleCover(entry.id)}><ImageIcon />{featured ? pt('Do not show on the card') : pt('Show on the card')}</DropdownMenuItem>}
                            <DropdownMenuItem asChild><a href={adm(`/entries/${entry.id}`)} target="_blank" rel="noopener"><ExternalLink />{pt('Open the entry')}</a></DropdownMenuItem>
                            {!smart && (
                              <>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem disabled={i === 0} onSelect={() => move(i, 0)}><ArrowUpToLine />{pt('Move to the top')}</DropdownMenuItem>
                                <DropdownMenuItem disabled={i === form.items.length - 1} onSelect={() => move(i, form.items.length - 1)}><ArrowDownToLine />{pt('Move to the end')}</DropdownMenuItem>
                                <DropdownMenuItem disabled={form.items.length < 3} onSelect={() => setMoveFor(entry.id)}><ListOrdered />{pt('Move to position…')}</DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem variant="destructive" onSelect={() => removeItem(entry.id)}><X />{pt('Remove from the list')}</DropdownMenuItem>
                              </>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                      {moveFor === entry.id && (
                        <MoveTo count={form.items.length} at={i} onMove={(to) => { move(i, to); setMoveFor(null); }} onCancel={() => setMoveFor(null)} />
                      )}
                      {open && (
                        <div className="grid gap-3 border-t px-3 py-3">
                          {!smart && (
                            <label className="grid gap-1.5">
                              <span className={label}>{pt('Heading above this entry')}</span>
                              <input value={entry.heading} onChange={(e) => patchEntry(entry.id, { heading: e.target.value })} maxLength={120} placeholder={pt('Optional, e.g. “Honourable mentions”')} className={field} />
                            </label>
                          )}
                          <label className="grid gap-1.5">
                            <span className={label}>{pt('Note for this list')}</span>
                            <textarea autoFocus value={entry.note} onChange={(e) => patchEntry(entry.id, { note: e.target.value })} maxLength={400} rows={2} placeholder={pt('Why is it on the list? Shown under the entry on the site.')} className={cn(field, 'h-auto min-h-16 py-2 leading-relaxed [field-sizing:content]')} />
                          </label>
                          {others.map((l) => (
                            <div key={l.code} className="grid gap-1.5" lang={l.code} dir={l.dir}>
                              <span className="flex items-center justify-between gap-2">
                                <span className={label}>{pt('Note ({name})', { name: l.name })}</span>
                                {ai && entry.note.trim() && (
                                  <button type="button" onClick={() => void translateNote(entry, l.code)} disabled={translating !== null} className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground disabled:opacity-50">
                                    {translating === `${entry.id}-${l.code}` ? <Loader2 className="size-3.5 animate-spin" /> : <WandSparkles className="size-3.5" />}{pt('Translate ##verb')}
                                  </button>
                                )}
                              </span>
                              <textarea value={noteOf(l.code)(entry)} onChange={(e) => patchEntry(entry.id, { i18n: { ...entry.i18n, [l.code]: { ...entry.i18n[l.code], note: e.target.value } } })} maxLength={400} rows={1} aria-label={pt('Note ({name})', { name: l.name })} className={cn(field, 'h-auto min-h-10 py-2 leading-relaxed [field-sizing:content]')} />
                              {!smart && entry.heading.trim() && (
                                <input value={entry.i18n[l.code]?.heading ?? ''} onChange={(e) => patchEntry(entry.id, { i18n: { ...entry.i18n, [l.code]: { ...entry.i18n[l.code], heading: e.target.value } } })} maxLength={120} placeholder={pt('Heading ({name})', { name: l.name })} aria-label={pt('Heading ({name})', { name: l.name })} className={field} />
                              )}
                            </div>
                          ))}
                          <div className="flex justify-end"><Button variant="ghost" size="sm" onClick={() => setNoteOpen(null)}><Check />{pt('OK')}</Button></div>
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </section>

        <SeoFields
          value={form.seo}
          onChange={(seo) => set({ seo })}
          languages={languages}
          titleOf={(code) => (code === defaultLocale() ? form.title : form.i18n[code]?.title?.trim() || form.title)}
          descriptionOf={(code) => (code === defaultLocale() ? form.intro : form.i18n[code]?.intro?.trim() || form.intro).trim().slice(0, 160)}
          content={{ kind: 'list', text: (code) => (code === defaultLocale() ? form.intro : form.i18n[code]?.intro?.trim() || form.intro), image: shownEntries.some((e) => Boolean(library.get(e.id)?.image)), items: shownEntries.length }}
          preview={seoPreview && { ...seoPreview, url: (code) => `${seoPreview.base[code] ?? ''}/${slugShown}` }}
        />

        {error && <p className="text-sm text-destructive" role="alert">{error}</p>}

        <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-10 -mx-1 flex items-center gap-2 rounded-xl border bg-background/90 p-2 backdrop-blur-md lg:bottom-3">
          <Button onClick={() => save()} disabled={saving || (!dirty && !isNew)} title="⌘S">{saving && <Loader2 className="animate-spin" />}{isNew ? pt('Create') : pt('Save')}</Button>
          <Button variant="ghost" asChild><a href={adm('/lists')}>{dirty ? pt('Cancel') : pt('Close')}</a></Button>
          {!isNew && (
            <span className="hidden text-xs text-muted-foreground sm:inline" role="status">
              {dirty && (form.published !== live.published || (slugTouched && form.slug !== live.slug))
                ? pt('Publishing and address changes wait for Save')
                : autoSaved && !dirty
                  ? pt('Saved automatically · {time}', { time: new Intl.DateTimeFormat(panelTag(), { timeStyle: 'short' }).format(autoSaved) })
                  : null}
            </span>
          )}
          <span className="ms-auto flex items-center gap-1">
            {!isNew && <Button variant="ghost" size="sm" asChild><a href={`${base}/${live.slug}`} target="_blank" rel="noopener"><ExternalLink /><span className="hidden sm:inline">{live.published ? pt('View on the site') : pt('Preview ##verb')}</span></a></Button>}
            {!isNew && <Button variant="ghost" size="sm" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => setConfirmDelete(true)}><Trash2 /><span className="hidden sm:inline">{pt('Delete')}</span></Button>}
          </span>
        </div>
      </div>

      {/* Geniş ekranda yan sütun (elle sıralanan listede). */}
      {!smart && (
        <aside className="hidden min-w-0 content-start gap-3 rounded-2xl border bg-card p-4 shadow-tile lg:sticky lg:top-[5rem] lg:grid lg:max-h-[calc(100dvh-6rem)] lg:overflow-hidden" aria-label={pt('Add entry')}>
          <h2 className="text-sm font-semibold">{pt('Add entry')}</h2>
          <Picker first={pick} firstMore={more} categories={categories} inList={inList} full={form.items.length >= MAX} onAdd={add} onAddMany={addMany} listClass="lg:max-h-[calc(100dvh-17rem)]" />
        </aside>
      )}

      {/* Telefonda alttan açılan pencere: art arda birden çok kayıt eklenir, "Bitti" ile kapanır. */}
      {pickerOpen && !smart && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-labelledby="kayit-ekle-baslik">
          <button type="button" className="absolute inset-0 bg-black/45" aria-label={pt('Close')} onClick={() => setPickerOpen(false)} />
          <div className="absolute inset-x-2 bottom-[calc(0.5rem+env(safe-area-inset-bottom))] grid max-h-[85dvh] grid-rows-[auto_minmax(0,1fr)] gap-3 rounded-2xl border bg-popover p-3 pt-2 shadow-2xl">
            <div>
              <div className="mx-auto mb-2 h-1 w-9 rounded-full bg-border" aria-hidden="true" />
              <div className="flex items-center gap-2">
                <h2 id="kayit-ekle-baslik" className="text-sm font-semibold">{pt('Add entry')}</h2>
                <span className="tnum text-xs text-muted-foreground">{pt('{items} {items|entry|entries} in the list', { items: form.items.length })}</span>
                <Button size="sm" className="ms-auto" onClick={() => setPickerOpen(false)}><Check />{pt('Done')}</Button>
              </div>
            </div>
            <Picker first={pick} firstMore={more} categories={categories} inList={inList} full={form.items.length >= MAX} onAdd={add} onAddMany={addMany} listClass="min-h-[40dvh]" />
          </div>
        </div>
      )}

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{pt('Delete this list?')}</AlertDialogTitle>
            <AlertDialogDescription>{pt('“{title}” moves to the trash with its comments and disappears from the site. You can restore it within 30 days; the entries in it are not deleted.', { title: initial.title })}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{pt('Cancel')}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={remove}>{pt('Move to the trash')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** Akıllı listenin kuralı: bölümler, durum, en düşük puan, yalnızca favoriler, yıl, sıralama ve kaç kayıt. */
function RuleEditor({ rule, categories, onChange }: { rule: ListRule; categories: Section[]; onChange: (rule: ListRule) => void }) {
  const set = (patch: Partial<ListRule>) => onChange({ ...rule, ...patch });
  const cats = rule.categoryIds ?? [];
  const thisYear = new Date().getFullYear();
  return (
    <div className="grid gap-4 rounded-xl bg-muted/50 p-4">
      {categories.length > 1 && (
        <div className="grid gap-1.5">
          <span className={label}>{pt('Sections ##entries')}</span>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label={pt('Sections ##entries')}>
            {categories.map((c) => {
              const on = cats.includes(c.id);
              return (
                <button key={c.id} type="button" aria-pressed={on} onClick={() => set({ categoryIds: on ? cats.filter((x) => x !== c.id) : [...cats, c.id] })}
                  className={cn('inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-medium', on ? 'border-ring bg-card text-foreground' : 'text-muted-foreground hover:text-foreground')}>
                  <span className="size-1.5 rounded-full" style={{ background: `var(--${c.tone})` }} />{c.title}
                </button>
              );
            })}
          </div>
          <span className="text-xs text-muted-foreground">{cats.length ? pt('Only the chosen sections.') : pt('Every section.')}</span>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-3">
        <label className="grid gap-1.5">
          <span className={label}>{pt('Status')}</span>
          <select value={rule.status ?? ''} onChange={(e) => set({ status: (e.target.value || undefined) as ListRule['status'] })} className={cn(field, 'pe-8')}>
            <option value="">{pt('All statuses')}</option>
            <option value="done">{pt('Done')}</option>
            <option value="current">{pt('In progress')}</option>
            <option value="planned">{pt('On my list')}</option>
          </select>
        </label>
        <label className="grid gap-1.5">
          <span className={label}>{pt('Rating')}</span>
          <select value={rule.minRating ?? ''} onChange={(e) => set({ minRating: Number(e.target.value) || undefined })} className={cn(field, 'pe-8')}>
            <option value="">{pt('Any rating')}</option>
            {[10, 9, 8, 7, 6, 5].map((r) => <option key={r} value={r}>{pt('{stars} and above', { stars: (r / 2).toLocaleString(panelTag()) })}</option>)}
          </select>
        </label>
        <label className="grid gap-1.5">
          <span className={label}>{pt('Year finished')}</span>
          <select value={rule.year ?? ''} onChange={(e) => set({ year: Number(e.target.value) || undefined })} className={cn(field, 'pe-8')}>
            <option value="">{pt('Every year')}</option>
            {Array.from({ length: 30 }, (_, i) => thisYear - i).map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        </label>
        <label className="grid gap-1.5">
          <span className={label}>{pt('Order')}</span>
          <select value={rule.sort} onChange={(e) => set({ sort: e.target.value as ListRule['sort'] })} className={cn(field, 'pe-8')}>
            <option value="rating">{pt('Highest rated')}</option>
            <option value="date">{pt('Newest')}</option>
            <option value="year">{pt('Release year')}</option>
            <option value="title">{pt('By name')}</option>
          </select>
        </label>
        <label className="grid gap-1.5">
          <span className={label}>{pt('How many entries')}</span>
          <input type="number" min={1} max={MAX} value={rule.limit} onChange={(e) => set({ limit: Math.min(Math.max(Math.round(Number(e.target.value)) || 1, 1), MAX) })} inputMode="numeric" className={cn(field, 'tnum')} />
        </label>
        <label className="flex items-center gap-2.5 self-end text-sm sm:h-9">
          <Switch checked={rule.favorite === true} onCheckedChange={(v) => set({ favorite: v || undefined })} />{pt('Favourites only')}
        </label>
      </div>
    </div>
  );
}

/** "Şu sıraya taşı": sıra numarası yazılıp Enter'a basılır. */
function MoveTo({ count, at, onMove, onCancel }: { count: number; at: number; onMove: (to: number) => void; onCancel: () => void }) {
  const [value, setValue] = useState(String(at + 1));
  const go = () => {
    const n = Math.round(Number(value));
    if (Number.isFinite(n) && n >= 1) onMove(Math.min(count, n) - 1);
  };
  return (
    <form className="flex items-center gap-2 border-t px-3 py-2.5" onSubmit={(e) => { e.preventDefault(); go(); }}>
      <label className="flex flex-1 items-center gap-2 text-sm">
        {pt('Pos.')}
        <input autoFocus type="number" inputMode="numeric" min={1} max={count} value={value} onChange={(e) => setValue(e.target.value)} className={cn(field, 'w-20')} />
        <span className="tnum text-xs text-muted-foreground">/ {count}</span>
      </label>
      <Button type="button" variant="ghost" size="sm" onClick={onCancel}>{pt('Cancel')}</Button>
      <Button type="submit" size="sm">{pt('Move')}</Button>
    </form>
  );
}

/** Kayıt seçici: arama, bölüm, favori ve puan süzgeçleri sunucuda; sayfa sayfa yüklenir. Listede olanlar gösterilmez.
 *  Arşivde yoksa ekleme kutusu açılır, eklenen kayıt doğrudan listeye girer. */
function Picker({ first, firstMore, categories, inList, full, onAdd, onAddMany, listClass }: { first: PickItem[]; firstMore: boolean; categories: Section[]; inList: Set<number>; full: boolean; onAdd: (it: PickItem) => void; onAddMany: (items: PickItem[]) => void; listClass?: string }) {
  const [query, setQuery] = useState('');
  const [cat, setCat] = useState(0);
  const [fav, setFav] = useState(false);
  const [min, setMin] = useState(0);
  const [items, setItems] = useState(first);
  const [more, setMore] = useState(firstMore);
  const [busy, setBusy] = useState(false);
  const pristine = !query.trim() && !cat && !fav && !min;
  const turn = useRef(0);
  const load = useCallback(async (offset: number) => {
    const mine = ++turn.current;
    setBusy(true);
    try {
      const p = new URLSearchParams({ pick: '1', q: query.trim(), offset: String(offset) });
      if (cat) p.set('category', String(cat));
      if (fav) p.set('favorite', '1');
      if (min) p.set('min', String(min));
      const r = await api<{ items: PickItem[]; more: boolean }>(`/api/admin/list?${p}`, {});
      if (mine !== turn.current) return;
      setItems((old) => (offset ? [...old, ...r.items] : r.items));
      setMore(r.more);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      if (mine === turn.current) setBusy(false);
    }
  }, [query, cat, fav, min]);
  const firstRun = useRef(true);
  useEffect(() => {
    if (firstRun.current) return void (firstRun.current = false);
    if (pristine) {
      turn.current++;
      setItems(first);
      setMore(firstMore);
      return;
    }
    const t = setTimeout(() => void load(0), 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, cat, fav, min]);
  const results = items.filter((i) => !inList.has(i.id));
  const newEntry = () => window.dispatchEvent(new CustomEvent(ADD_EVENT, { detail: query.trim() }));

  return (
    <div className="grid min-h-0 grid-rows-[auto_auto_minmax(0,1fr)] gap-2.5">
      <label className="relative">
        {busy ? <Loader2 className="pointer-events-none absolute top-1/2 start-3 size-4 -translate-y-1/2 animate-spin text-muted-foreground" /> : <Search className="pointer-events-none absolute top-1/2 start-3 size-4 -translate-y-1/2 text-muted-foreground" />}
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={pt('Search your entries')} aria-label={pt('Search entries')} className={cn(field, 'h-10 ps-9')} />
      </label>
      <div className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-0.5 [scrollbar-width:none]" role="group" aria-label={pt('Filter')}>
        {categories.length > 1 && [{ id: 0, title: pt('All'), tone: '' }, ...categories].map((c) => (
          <button key={c.id} type="button" aria-pressed={cat === c.id} onClick={() => setCat(c.id)}
            className={cn('inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-medium', cat === c.id ? 'border-ring bg-accent text-foreground' : 'text-muted-foreground hover:text-foreground')}>
            {c.tone && <span className="size-1.5 rounded-full" style={{ background: `var(--${c.tone})` }} />}{c.title}
          </button>
        ))}
        <button type="button" aria-pressed={fav} aria-label={pt('Favourites only')} title={pt('Favourites only')} onClick={() => setFav(!fav)}
          className={cn('inline-flex h-8 shrink-0 items-center rounded-full border px-2.5', fav ? 'border-ring bg-accent text-foreground' : 'text-muted-foreground hover:text-foreground')}>
          <Heart className="size-3.5" style={fav ? { fill: 'currentColor' } : undefined} />
        </button>
        <select value={min} onChange={(e) => setMin(Number(e.target.value))} aria-label={pt('Rating')} className={cn('h-8 shrink-0 rounded-full border bg-card px-2.5 pe-7 text-xs', min ? 'border-ring text-foreground' : 'text-muted-foreground')}>
          <option value={0}>{pt('Any rating')}</option>
          {[10, 9, 8, 7, 6].map((r) => <option key={r} value={r}>{pt('{stars} and above', { stars: (r / 2).toLocaleString(panelTag()) })}</option>)}
        </select>
      </div>
      <div className={cn('min-h-0 overflow-y-auto overscroll-contain', listClass)}>
        {full && <p className="px-1 py-2 text-sm text-caution">{pt('A list can hold at most {max} entries.', { max: MAX })}</p>}
        {results.length === 0 ? (
          <p className="px-1 py-2 text-sm text-muted-foreground">{busy ? pt('Searching…') : !pristine ? pt('No entries match this search.') : items.length ? pt('Every entry is in the list.') : <Rich text={pt('No entries yet. First add films, books or music under <0>Entries</0>.')} tags={[<a href={adm('/entries')} />]} />}</p>
        ) : (
          <>
            {!pristine && results.length > 1 && !full && (
              <button type="button" onClick={() => onAddMany(results)} className="mb-1 flex min-h-10 w-full items-center gap-2 rounded-lg px-2 text-sm font-medium text-[color:var(--c)] hover:bg-accent">
                <Plus className="size-4" />{pt('Add all shown ({n})', { n: results.length })}
              </button>
            )}
            <ul className="grid grid-cols-1 gap-0.5">
              {results.map((it) => (
                <li key={it.id}>
                  <button type="button" disabled={full} onClick={() => onAdd(it)} className="group flex min-h-12 w-full items-center gap-3 rounded-lg px-2 py-1.5 text-start hover:bg-accent disabled:opacity-50">
                    <span className={cn('w-8 shrink-0 overflow-hidden rounded bg-muted', it.square ? 'aspect-square' : 'aspect-[2/3]')}>{it.image && <img src={it.image} alt="" loading="lazy" className="size-full object-cover" />}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{it.title}</span>
                      <span className="flex items-center gap-1.5 truncate text-xs text-muted-foreground"><span className="size-1.5 shrink-0 rounded-full" style={{ background: `var(--${it.tone})` }} />{meta(it)}</span>
                    </span>
                    <span className="grid size-8 shrink-0 place-items-center rounded-full border text-muted-foreground group-hover:border-ring group-hover:text-foreground"><Plus className="size-4" /></span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
        {more && (
          <button type="button" disabled={busy} onClick={() => void load(items.length)} className="mt-1 flex min-h-10 w-full items-center justify-center gap-2 rounded-lg text-sm text-muted-foreground hover:bg-accent hover:text-foreground">
            {busy && <Loader2 className="size-4 animate-spin" />}{pt('Show more')}
          </button>
        )}
        {query.trim() && (
          <button type="button" onClick={newEntry} className="mt-1 flex min-h-11 w-full items-center gap-2 rounded-lg px-2 text-start text-sm text-muted-foreground hover:bg-accent hover:text-foreground">
            <Plus className="size-4" />{pt('Add “{query}” as a new entry', { query: query.trim() })}
          </button>
        )}
      </div>
    </div>
  );
}
