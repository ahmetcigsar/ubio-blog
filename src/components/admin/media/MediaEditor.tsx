import { panelLocale, panelTag, pt } from '@/lib/pt';
import { adm } from '../../../lib/admin-path';
import { api } from '@/components/admin/api';
import { aiRequest } from '../post/ai';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, ExternalLink, Eye, Heart, ImageOff, ImagePlus, Images, Link2, Loader2, PenLine, Plus, Repeat, RotateCcw, Search, Trash2, TriangleAlert, WandSparkles, X } from 'lucide-react';
import { Rich } from '@/components/admin/Rich';
import { toast } from 'sonner';
import type { MediaSnapshot } from '@/lib/server/admin';
import { Button } from '@/components/admin/ui/button';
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
import { cn } from '@/lib/utils';
import { defaultLocale, displayName } from '@/lib/locale';
import { Segmented } from '@/components/admin/ui/segmented';
import { LocaleTabs, type AdminLanguage } from '@/components/admin/LocaleTabs';
import { DRAFT_KEY, FLASH_KEY, SEARCH_PLACEHOLDER, SOURCE_LABEL, defaultKind, sourcesOf, type Cat, type Kind, type Source } from './kinds';
import { LIST_URL_KEY, ORDER_KEY } from './MediaLibrary';
import { Rating } from './Rating';
import { EntryLists, type EntryList } from './EntryLists';
import { SeoFields } from '@/components/admin/SeoFields';
import { LibraryDialog } from '@/components/admin/post/LibraryDialog';
import { slugify, toInputDate } from '@/lib/format';
import { statusMovesDate } from '@/lib/modules';

interface Result { source: Source; sourceId: string; kind: Kind; title: string; creator: string | null; year: number | null; imageUrl: string | null; externalUrl: string | null; existingId?: number | null }
/** `labels`: etiketin diğer dillerdeki adı, { en: 'Platform' } */
type Extra = { label: string; labels: Record<string, string>; value: string };
type Form = Omit<MediaSnapshot, 'id' | 'image' | 'slug' | 'extras' | 'details'> & { imageUrl: string; extras: Extra[] };
interface Similar { id: number; title: string; year: number | null; category: string }

const field = 'h-9 w-full rounded-md border border-input bg-card px-3 text-[0.9375rem] shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/25';
const label = 'text-[0.8125rem] font-medium text-muted-foreground';

const toForm = (s: MediaSnapshot): Form => ({
  categoryId: s.categoryId, kind: s.kind, source: s.source, sourceId: s.sourceId, title: s.title, status: s.status, times: s.times, creator: s.creator, year: s.year, rating: s.rating,
  favorite: s.favorite, note: s.note, i18n: structuredClone(s.i18n), extras: s.extras.map((x) => ({ label: x.label, labels: { ...x.labels }, value: x.value })), consumedAt: s.consumedAt, startedAt: s.startedAt, plays: [...s.plays],
  externalUrl: s.externalUrl, imageUrl: '', seo: structuredClone(s.seo),
});

/** Kayıt ekleme ve düzenleme. Kaynağı olan kategoride önce arama: bir sonuç seçmek başlık, kişi, yıl ve kapağı doldurur.
 *  Review modülü kapalı kategoride puan, durum ve kişi alanları gösterilmez. */
/** Arama sonucu önizlemesi için: kayıt başlığı şablonu, ayraç, dile göre site adı ve kategori adresleri. */
export interface RecordSeoPreview { host: string; template: string; separator: string; siteNames: Record<string, string>; catPaths: Record<number, Record<string, string>> }

export default function MediaEditor({ initial, categories, languages, lists = [], presetQuery = '', presetSource, seoPreview, ai = false, stats = null }: { initial: MediaSnapshot; categories: Cat[]; languages: AdminLanguage[]; lists?: EntryList[]; presetQuery?: string; presetSource?: string | null; seoPreview?: RecordSeoPreview; ai?: boolean; /** Sitedeki görüntülenme ve tepkiler; yeni kayıtta yok. */ stats?: { views30: number; views: number; likes: number | null } | null }) {
  const [translating, setTranslating] = useState(false);
  const isNew = initial.id === null;
  const others = languages.filter((l) => l.code !== defaultLocale());
  const [form, setForm] = useState<Form>(() => toForm(initial));
  const g = categories.find((c) => c.id === form.categoryId) ?? categories[0]!;
  const sources = sourcesOf(g);
  const [source, setSource] = useState<Source>(() => {
    const p = presetSource as Source | null;
    if (p && sources.includes(p)) return p;
    return initial.source !== 'manual' && sources.includes(initial.source) ? initial.source : sources[0] ?? 'manual';
  });
  const [query, setQuery] = useState(presetQuery);
  const [results, setResults] = useState<Result[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [searchOpen, setSearchOpen] = useState(isNew);
  const canSearch = sources.length > 0;
  const [cover, setCover] = useState<string | null>(initial.image);
  const [file, setFile] = useState<File | null>(null);
  // Kapağın diğer kaynakları: kaldırma, Görseller'den seçme, yapıştırılan adres ve TMDB'deki diğer afişler.
  const [coverRemoved, setCoverRemoved] = useState(false);
  const [libraryId, setLibraryId] = useState('');
  const [fromSite, setFromSite] = useState(false);
  const [coverMenu, setCoverMenu] = useState<null | 'link' | 'posters'>(null);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [coverLink, setCoverLink] = useState('');
  const [posters, setPosters] = useState<string[] | null>(null);
  // Yeni kayıtta seçilen listeler: kayıtla birlikte eklenir.
  const [pendingLists, setPendingLists] = useState<number[]>([]);
  const [similar, setSimilar] = useState<Similar[]>([]);
  const [backup, setBackup] = useState<{ form: Form; at: number } | null>(null);
  const [neighbours, setNeighbours] = useState<{ prev: number | null; next: number | null; at: number; total: number } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  // Sık değişmeyen alanlar kapalı durur. Elle doldurulan bölümlerde (Projeler, Yer imleri) yeni kaydın asıl bilgisi
  // onlardadır: açık başlar.
  const [details, setDetails] = useState<boolean | null>(null);
  const detailsOpen = details ?? (isNew && !sources.length);
  // Not her dilde yazılabilir; başlık ve ek bilgi etiketlerinin çevirisi için seçili diğer dil.
  const [noteLang, setNoteLang] = useState<string>(defaultLocale());
  const [otherLang, setOtherLang] = useState(others[0]?.code ?? '');
  const other = others.find((l) => l.code === otherLang) ?? others[0];
  const noteLanguage = languages.find((l) => l.code === noteLang) ?? languages[0];
  const pickNoteLang = (code: string) => {
    setNoteLang(code);
    if (code !== defaultLocale()) setOtherLang(code);
  };
  const pickOtherLang = (code: string) => {
    setOtherLang(code);
    if (noteLang !== defaultLocale()) setNoteLang(code);
  };
  const picker = useRef<HTMLInputElement>(null);
  const savedKey = useRef(JSON.stringify(toForm(initial)));
  // Listeye dönüş: aynı kategorinin son açılan hâli (arama ve süzgeçleriyle), yoksa düz liste.
  const [back, setBack] = useState(adm(`/entries?category=${g.id}`));
  useEffect(() => {
    const last = sessionStorage.getItem(LIST_URL_KEY);
    setBack(last && new URLSearchParams(last.split('?')[1] ?? '').get('category') === String(g.id) ? last : adm(`/entries?category=${g.id}`));
  }, [g.id]);
  // Başlığın üstündeki "← Kayıtlar" bağlantısı da (sunucuda çizilir) aynı listeye döner.
  useEffect(() => document.querySelector('a[data-geri]')?.setAttribute('href', back), [back]);

  const dirty = useMemo(() => Boolean(file) || coverRemoved || Boolean(libraryId) || pendingLists.length > 0 || JSON.stringify(form) !== savedKey.current, [form, file, coverRemoved, libraryId, pendingLists]);
  /** Kaydedilmemiş değişikliklerin yerel yedeği: sekme kapanır ya da bağlantı koparsa geri yüklenebilir. */
  const backupKey = `yonetim-kayit-yedek-${initial.id ?? `yeni-${initial.categoryId}`}`;
  const leaveGuard = useCallback((e: BeforeUnloadEvent) => e.preventDefault(), []);
  const set = (patch: Partial<Form>) => setForm((f) => ({ ...f, ...patch }));
  // Tarih elle seçildiyse durum değişikliği ona dokunmaz.
  const dateTouched = useRef(false);
  const setDate = (consumedAt: string) => {
    dateTouched.current = true;
    set({ consumedAt });
  };
  /** Durum "Şu sıralar"a ya da "Bitti"ye geçince tarih bugüne çekilir; kayıtlı duruma dönünce kayıtlı tarih geri gelir. */
  const setStatus = (status: Form['status']) => {
    if (dateTouched.current) return set({ status });
    const saved = JSON.parse(savedKey.current) as Form;
    const consumedAt = statusMovesDate(saved.status, status) ? toInputDate(new Date()) : saved.consumedAt;
    // Süren kayıt bitince başlama tarihi kaybolmasın: o ana kadarki tarih başlama tarihi olur.
    const startedAt = saved.status === 'current' && status === 'done' && !form.startedAt ? saved.consumedAt : saved.startedAt;
    set({ status, consumedAt, startedAt: status === 'done' ? startedAt : form.startedAt });
  };

  const search = useCallback(
    async (term: string, src: Source, autoPick = false) => {
      if (term.trim().length < 2) return;
      setSearching(true);
      setSearchError('');
      try {
        const json = await api(`/api/admin/search?kaynak=${src}&q=${encodeURIComponent(term.trim())}`, {});
        const list = json.results as Result[];
        if (autoPick && list.length === 1) pick(list[0]!);
        else setResults(list);
      } catch (e) {
        setSearchError((e as Error).message || pt('The search failed.'));
        setResults(null);
      } finally {
        setSearching(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // Ekleme kutusundan "Ayrıntılar" ile gelindiyse orada doldurulanlar yerinde durur.
  useEffect(() => {
    const raw = isNew && new URLSearchParams(location.search).has('draft') ? sessionStorage.getItem(DRAFT_KEY) : null;
    if (!raw) return;
    sessionStorage.removeItem(DRAFT_KEY);
    const { lists: draftLists, ...draft } = JSON.parse(raw) as Partial<Form> & { lists?: number[] };
    set(draft);
    if (draftLists?.length) setPendingLists(draftLists);
    if (draft.imageUrl) setCover(draft.imageUrl);
    setSearchOpen(false);
    setDetails(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Paylaşımdan ya da bağlantıyla gelindiyse arama kendiliğinden yapılır; bağlantıdan tek sonuç çıkarsa seçilir.
  useEffect(() => {
    if (presetQuery.trim()) search(presetQuery, source, /^(https?:|movie\/|tv\/|tt\d)/.test(presetQuery.trim()));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Yazdıkça arama: yazmayı bıraktıktan kısa süre sonra. İlk değer (paylaşımdan gelen) yukarıda aranır.
  const typed = useRef(false);
  useEffect(() => {
    if (!typed.current || !searchOpen || !canSearch || query.trim().length < 2) return;
    const t = setTimeout(() => search(query, source), 450);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  // Elle yazılan başlık arşivde varsa uyarı (yeni kayıtta; kaynaktan seçilende sonuçta zaten yazar).
  useEffect(() => {
    const t = form.title.trim();
    if (!isNew || form.source !== 'manual' || t.length < 3) return setSimilar([]);
    const ctl = new AbortController();
    const timer = setTimeout(() => {
      api<{ entries: Similar[] }>(`/api/admin/entry?similar=${encodeURIComponent(t)}`, { signal: ctl.signal }).then((r) => setSimilar(r.entries)).catch(() => {});
    }, 500);
    return () => (clearTimeout(timer), ctl.abort());
  }, [form.title, form.source, isNew]);

  // Önceki ve sonraki kayıt: Kayıtlar'da en son görülen sırayla (süzgeç ve aramayla).
  useEffect(() => {
    if (isNew) return;
    try {
      const order = JSON.parse(sessionStorage.getItem(ORDER_KEY) ?? '[]') as number[];
      const at = order.indexOf(initial.id!);
      if (at >= 0) setNeighbours({ prev: order[at - 1] ?? null, next: order[at + 1] ?? null, at, total: order.length });
    } catch {}
  }, [isNew, initial.id]);

  // Yerel yedek: açılışta kayıtlı olandan farklı bir yedek varsa sorulur; değişiklikler kısa aralıkla yazılır.
  useEffect(() => {
    try {
      const raw = localStorage.getItem(backupKey);
      const saved = raw ? (JSON.parse(raw) as { form: Form; at: number }) : null;
      if (saved && JSON.stringify(saved.form) !== savedKey.current && Date.now() - saved.at < 14 * 86_400_000) setBackup(saved);
      else if (raw) localStorage.removeItem(backupKey);
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (backup) return;
    const t = setTimeout(() => {
      try {
        if (JSON.stringify(form) !== savedKey.current && (form.title.trim() || form.note.trim())) localStorage.setItem(backupKey, JSON.stringify({ form, at: Date.now() }));
        else localStorage.removeItem(backupKey);
      } catch {}
    }, 800);
    return () => clearTimeout(t);
  }, [form, backup, backupKey]);

  function pick(r: Result) {
    setForm((f) => ({
      ...f,
      kind: r.kind,
      source: r.source,
      sourceId: r.sourceId,
      title: r.title,
      creator: r.creator ?? '',
      year: r.year ? String(r.year) : '',
      externalUrl: r.externalUrl ?? '',
      imageUrl: r.imageUrl ?? '',
    }));
    if (r.imageUrl) {
      setCover(r.imageUrl);
      setFile(null);
      setCoverRemoved(false);
      setLibraryId('');
      setFromSite(false);
    }
    setPosters(null);
    setResults(null);
    setSearchOpen(false);
  }

  const switchCategory = (id: number) => {
    const next = categories.find((c) => c.id === id);
    if (!next || next.id === g.id) return;
    setSource(sourcesOf(next)[0] ?? 'manual');
    setResults(null);
    // Kaynaktan gelmiş kayıt biçimini korur; elle girilen kayıt yeni kategorinin biçimini alır.
    set({ categoryId: next.id, ...(form.source === 'manual' ? { kind: defaultKind(next) } : {}) });
    if (isNew) history.replaceState(null, '', adm(`/entries/new?category=${next.id}`));
  };
  const setExtra = (i: number, patch: Partial<Extra>) => set({ extras: form.extras.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
  const setI18n = (code: string, patch: { title?: string; note?: string }) => set({ i18n: { ...form.i18n, [code]: { ...form.i18n[code], ...patch } } });
  const noteOf = (code: string) => (code === defaultLocale() ? form.note : form.i18n[code]?.note ?? '');
  /** Türkçe notu (ve başlığı, boşsa) seçili dile çevirir; önceki çeviri "Geri al" ile döner. */
  const translateNote = async () => {
    const code = noteLanguage!.code;
    const before = { ...form.i18n[code] };
    setTranslating(true);
    try {
      const { result } = await aiRequest<{ result: { title: string; note: string } }>({ action: 'translate-note', from: defaultLocale(), to: code, title: form.title, note: form.note });
      setI18n(code, { note: result.note, ...(!before.title?.trim() && result.title && result.title !== form.title ? { title: result.title } : {}) });
      toast.success(pt('Note translated. Remember to read and correct it.'), { action: { label: pt('Undo'), onClick: () => set({ i18n: { ...form.i18n, [code]: before } }) } });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setTranslating(false);
    }
  };

  /** Başlığı diğer dile çevirir (yapay zekâ): yayımlanmış adı varsa o gelir. */
  const translateTitle = async (code: string) => {
    const before = { ...form.i18n[code] };
    setTranslating(true);
    try {
      const { result } = await aiRequest<{ result: { title: string; note: string } }>({ action: 'translate-note', from: defaultLocale(), to: code, title: form.title, note: '' });
      if (result.title) setI18n(code, { title: result.title });
      toast.success(pt('Title translated. Remember to check it.'), { action: { label: pt('Undo'), onClick: () => set({ i18n: { ...form.i18n, [code]: before } }) } });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setTranslating(false);
    }
  };
  /** Kapak seçenekleri: her biri ötekileri geçersiz kılar; sunucu hangisi doluysa onu uygular. */
  const useCoverUrl = (url: string, site: boolean) => {
    set({ imageUrl: url });
    setCover(url);
    setFile(null);
    setLibraryId('');
    setCoverRemoved(false);
    setFromSite(site);
    setCoverMenu(null);
  };
  const removeCover = () => {
    set({ imageUrl: '' });
    setCover(null);
    setFile(null);
    setLibraryId('');
    setFromSite(false);
    setCoverRemoved(Boolean(initial.image));
  };
  const showPosters = async () => {
    setCoverMenu(coverMenu === 'posters' ? null : 'posters');
    if (posters) return;
    try {
      const r = await api<{ posters: string[] }>(`/api/admin/search?posters=${encodeURIComponent(form.sourceId)}`, {});
      setPosters(r.posters);
    } catch (e) {
      setPosters([]);
      toast.error((e as Error).message);
    }
  };
  /** "Bir kez daha": bugünkü bitirme eklenir; önceki tarih günlüğe geçer. */
  const again = () => {
    const today = toInputDate(new Date());
    if (form.consumedAt === today) return;
    set({ plays: [...form.plays, form.consumedAt].sort(), consumedAt: today, times: Math.min(form.times + 1, 99), status: 'done', startedAt: '' });
    dateTouched.current = true;
    setDetails(true);
  };
  const setPlays = (plays: string[]) => set({ plays: [...new Set(plays.filter(Boolean))].sort(), times: Math.min(Math.max(form.times, plays.filter(Boolean).length + 1), 99) });

  // Kayıt sürerken ikinci bir ⌘S aynı kaydı bir kez daha oluşturmasın.
  const inflight = useRef(false);
  const save = useCallback(
    async (after: 'back' | 'new' | 'stay' = 'back') => {
      if (inflight.current) return;
      if (!form.title.trim()) {
        setError(pt('Type a title or choose a search result.'));
        return;
      }
      inflight.current = true;
      setSaving(true);
      setError('');
      const body = new FormData();
      const entries: [string, string][] = [
        ['categoryId', String(form.categoryId)], ['kind', form.kind], ['source', form.source], ['sourceId', form.sourceId], ['title', form.title], ['creator', form.creator],
        ['year', form.year], ['rating', form.rating ? String(form.rating) : ''], ['consumedAt', form.consumedAt],
        ['note', form.note], ['i18n', JSON.stringify(form.i18n)], ['externalUrl', form.externalUrl], ['imageUrl', file ? '' : form.imageUrl],
        ['status', form.status], ['times', String(form.times)], ['extras', JSON.stringify(form.extras)], ['seo', JSON.stringify(form.seo)],
        ['startedAt', form.status === 'done' ? form.startedAt : ''], ['plays', JSON.stringify(form.plays)], ['lists', JSON.stringify(isNew ? pendingLists : [])],
      ];
      for (const [k, v] of entries) body.append(k, v);
      if (form.favorite) body.append('favorite', 'on');
      if (file) body.append('image', file);
      else if (libraryId) body.append('imageId', libraryId);
      else if (coverRemoved && !form.imageUrl) body.append('removeImage', 'on');
      if (fromSite && form.imageUrl) body.append('imageFromSite', 'on');
      try {
        const json = await api<{ id: number; skipped?: string[] }>(`/api/admin/entry${initial.id ? `?id=${initial.id}` : ''}`, { method: 'POST', body }, pt('The entry could not be saved.'));
        localStorage.removeItem(backupKey);
        if (json.skipped?.length) toast.warning(json.skipped.join(' '));
        if (after === 'stay' && !isNew) {
          // Yerinde kayıt: sayfa değişmez; yüklenen kapak bir daha gönderilmesin.
          const next = { ...form, imageUrl: '' };
          savedKey.current = JSON.stringify(next);
          setForm(next);
          setFile(null);
          setLibraryId('');
          setCoverRemoved(false);
          setFromSite(false);
          dateTouched.current = false;
          toast.success(`${pt('Saved')}: ${form.title}`);
          setSaving(false);
          inflight.current = false;
          return;
        }
        sessionStorage.setItem(FLASH_KEY, `${isNew ? pt('Added') : pt('Saved')}: ${form.title}`);
        window.removeEventListener('beforeunload', leaveGuard);
        location.href = after === 'new' ? adm(`/entries/new?category=${g.id}`) : after === 'stay' ? adm(`/entries/${json.id}`) : back;
      } catch (e) {
        const msg = (e as Error).message || pt('The entry could not be saved.');
        setError(msg);
        toast.error(msg);
        setSaving(false);
        inflight.current = false;
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [form, file, g.id, back, libraryId, coverRemoved, fromSite, pendingLists, backupKey],
  );

  useEffect(() => {
    if (dirty && !saving) window.addEventListener('beforeunload', leaveGuard);
    else window.removeEventListener('beforeunload', leaveGuard);
    return () => window.removeEventListener('beforeunload', leaveGuard);
  }, [dirty, saving, leaveGuard]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // ⌘S kaydeder ve sayfada kalır; düğmedeki "Kaydet" listeye döner.
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        save('stay');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [save]);

  useEffect(() => {
    if (!file) return;
    const u = URL.createObjectURL(file);
    setCover(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);

  const remove = async () => {
    const res = await fetch(`/api/admin/entry?id=${initial.id}`, { method: 'DELETE' }).catch(() => null);
    if (!res?.ok) return toast.error(pt('The entry could not be deleted.'));
    localStorage.removeItem(backupKey);
    sessionStorage.setItem(FLASH_KEY, JSON.stringify({ text: pt('Moved to the trash: {title}', { title: initial.title }), restore: [initial.id] }));
    window.removeEventListener('beforeunload', leaveGuard);
    location.href = back;
  };

  // Kapalıyken içindekilerin özeti: kişi, yıl, tarih ve dolu olan diğerleri.
  const when = new Date(`${form.consumedAt}T12:00:00Z`);
  const summary = [
    g.review ? form.creator : '', g.review ? form.year : '',
    Number.isNaN(when.getTime()) ? '' : new Intl.DateTimeFormat(panelTag(), { dateStyle: 'medium', timeZone: 'UTC' }).format(when),
    g.review && form.times > 1 ? `×${form.times}` : '',
    form.externalUrl.replace(/^https?:\/\/(www\.)?/, '').split('/')[0],
    ...form.extras.map((x) => x.value),
  ].filter(Boolean).join(' · ');

  return (
    <div style={{ ['--c' as string]: `var(--${g.tone})` }} className="grid gap-5 pb-20 lg:pb-0">
      {backup && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[color:var(--c)]/40 bg-[color:var(--c)]/8 p-3 text-sm" role="status">
          <span className="min-w-0 flex-1">{pt('There are unsaved changes from {when}.', { when: new Intl.DateTimeFormat(panelTag(), { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(backup.at)) })}</span>
          <Button size="sm" onClick={() => { setForm(backup.form); setBackup(null); }}>{pt('Restore')}</Button>
          <Button size="sm" variant="ghost" onClick={() => { localStorage.removeItem(backupKey); setBackup(null); }}>{pt('Discard')}</Button>
        </div>
      )}
      {categories.length > 1 && (
        <div className="-mx-1 overflow-x-auto px-1">
          <Segmented label={pt('Section ##entries')} value={String(g.id)} onChange={(v) => switchCategory(Number(v))}
            options={categories.map((c) => ({ value: String(c.id), label: <><span className="size-1.5 rounded-full" style={{ background: `var(--${c.tone})` }} />{c.title}</> }))} />
        </div>
      )}
      {/* Arama: yalnızca otomatik kaynağı olan kategorilerde */}
      {!canSearch ? null : searchOpen ? (
        <section className="rounded-2xl border bg-card p-4 shadow-tile sm:p-5">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            {sources.length > 1 && (
              <Segmented label={pt('Source')} value={source} onChange={(s) => { setSource(s); setResults(null); if (query.trim()) search(query, s); }}
                options={sources.map((s) => ({ value: s, label: SOURCE_LABEL[s] }))} />
            )}
            {!isNew && <button type="button" onClick={() => setSearchOpen(false)} className="ms-auto text-sm text-muted-foreground hover:text-foreground">{pt('Close')}</button>}
          </div>
          <form onSubmit={(e) => { e.preventDefault(); search(query, source); }} className="flex gap-2">
            <label className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 start-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <input
                autoFocus={isNew && !presetQuery}
                type="search"
                value={query}
                onChange={(e) => { typed.current = true; setQuery(e.target.value); }}
                placeholder={g.source ? SEARCH_PLACEHOLDER[g.source] : ''}
                enterKeyHint="search"
                aria-label={pt('Search ##verb')}
                className={cn(field, 'h-11 ps-10 text-base')}
              />
            </label>
            <Button type="submit" variant="secondary" className="h-11 px-5" disabled={searching}>
              {searching ? <Loader2 className="animate-spin" /> : pt('Search ##verb')}
            </Button>
          </form>
          <p className="mt-2 text-xs text-muted-foreground">{pt('Searches {v1} as you type. If you paste a link, it is found directly.', { v1: SOURCE_LABEL[source] })}</p>
          {searchError && <p className="mt-3 text-sm text-destructive" role="alert">{pt('{searchError} You can also fill in the details below by hand.', { searchError })}</p>}
          {searching && (
            <ul className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(7rem,1fr))] gap-3" aria-hidden="true">
              {Array.from({ length: 6 }, (_, i) => <li key={i} className={cn('animate-pulse rounded-lg bg-muted', g.square ? 'aspect-square' : 'aspect-[2/3]')} />)}
            </ul>
          )}
          {!searching && results && (results.length === 0 ? (
            <p className="mt-4 text-sm text-muted-foreground">{pt('No results found. You can fill in the details below by hand.')}</p>
          ) : (
            <ul className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(7rem,1fr))] gap-x-3 gap-y-4">
              {results.map((r) => (
                <li key={`${r.source}-${r.sourceId}`}>
                  <button type="button" onClick={() => pick(r)} className="group w-full text-start">
                    <span className={cn('block overflow-hidden rounded-lg border bg-muted transition group-hover:ring-2 group-hover:ring-[color:var(--c)] group-focus-visible:ring-2 group-focus-visible:ring-ring', g.square ? 'aspect-square' : 'aspect-[2/3]')}>
                      {r.imageUrl ? <img src={r.imageUrl} alt="" loading="lazy" className="size-full object-cover" /> : <span className="grid size-full place-items-center p-2 text-center text-xs text-muted-foreground">{r.title}</span>}
                    </span>
                    <span className="mt-1.5 line-clamp-2 text-[0.8125rem] leading-snug font-medium">{r.title}</span>
                    <span className="block truncate text-xs text-muted-foreground">{[r.kind === 'series' ? pt('Series ##tv') : null, r.creator, r.year].filter(Boolean).join(' · ')}</span>
                  </button>
                  {r.existingId && r.existingId !== initial.id && (
                    <a href={adm(`/entries/${r.existingId}`)} className="mt-1 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[0.7rem] font-medium text-foreground no-underline hover:bg-accent" title={pt('This entry is already in the archive; if you watched or read it again, open it and raise the repeat count.')}>
                      {pt('Already in the archive · open')}
                    </a>
                  )}
                </li>
              ))}
            </ul>
          ))}
        </section>
      ) : (
        <button type="button" onClick={() => setSearchOpen(true)} className="flex items-center gap-2 justify-self-start text-sm text-muted-foreground hover:text-foreground">
          <RotateCcw className="size-4" /> {isNew ? pt('Choose another result') : pt('Fetch the details from {v1} again', { v1: SOURCE_LABEL[source] })}
        </button>
      )}

      {coverMenu === 'posters' && (
        <section className="rounded-2xl border bg-card p-4 shadow-tile" aria-label={pt('Other posters')}>
          <div className="mb-3 flex items-center gap-2"><h2 className="text-sm font-semibold">{pt('Other posters')}</h2><button type="button" onClick={() => setCoverMenu(null)} className="ms-auto text-sm text-muted-foreground hover:text-foreground">{pt('Close')}</button></div>
          {posters === null ? (
            <Loader2 className="size-4 animate-spin text-muted-foreground" />
          ) : posters.length === 0 ? (
            <p className="text-sm text-muted-foreground">{pt('No other posters were found.')}</p>
          ) : (
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(5.5rem,1fr))] gap-2">
              {posters.map((url) => (
                <li key={url}><button type="button" onClick={() => useCoverUrl(url, false)} className={cn('block aspect-[2/3] w-full overflow-hidden rounded-lg border bg-muted hover:ring-2 hover:ring-[color:var(--c)]', cover === url && 'ring-2 ring-[color:var(--c)]')}><img src={url.replace('/w780/', '/w185/')} alt="" loading="lazy" className="size-full object-cover" /></button></li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* Form */}
      <section className="grid gap-6 rounded-2xl border bg-card p-4 shadow-tile sm:p-6 md:grid-cols-[13rem_minmax(0,1fr)]">
        <div className="grid content-start gap-2.5">
          <button
            type="button"
            onClick={() => picker.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const f = [...e.dataTransfer.files].find((x) => x.type.startsWith('image/'));
              if (f) setFile(f);
            }}
            className={cn('group relative mx-auto block w-40 overflow-hidden rounded-xl border bg-muted shadow-tile md:w-full', g.square ? 'aspect-square' : 'aspect-[2/3]')}
            aria-label={pt('Change cover image')}
          >
            {cover ? <img src={cover} alt="" className="size-full object-cover" /> : <span className="grid size-full place-items-center text-sm text-muted-foreground"><span className="grid justify-items-center gap-1.5"><ImagePlus className="size-5" />{pt('Cover')}</span></span>}
            <span className="absolute inset-x-0 bottom-0 bg-black/55 py-1.5 text-center text-xs text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">{pt('Upload an image')}</span>
          </button>
          <input ref={picker} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) { setFile(f); setCoverRemoved(false); setLibraryId(''); } e.target.value = ''; }} />
          <p className="text-center text-xs text-muted-foreground">
            {file ? pt('The image you uploaded will be used.') : coverRemoved ? pt('The cover is removed when you save.') : form.source !== 'manual' ? pt('Source: {v1}', { v1: SOURCE_LABEL[form.source] }) : pt('You can drag and drop an image.')}
          </p>
          <div className="flex flex-wrap justify-center gap-1">
            <Button type="button" variant="ghost" size="icon-sm" title={pt('Choose from Images')} aria-label={pt('Choose from Images')} onClick={() => setLibraryOpen(true)}><Images /></Button>
            <Button type="button" variant="ghost" size="icon-sm" title={pt('Use an image address')} aria-label={pt('Use an image address')} aria-expanded={coverMenu === 'link'} onClick={() => setCoverMenu(coverMenu === 'link' ? null : 'link')}><Link2 /></Button>
            {form.source === 'tmdb' && form.sourceId && <Button type="button" variant="ghost" size="icon-sm" title={pt('Other posters')} aria-label={pt('Other posters')} aria-expanded={coverMenu === 'posters'} onClick={() => void showPosters()}><RotateCcw /></Button>}
            {cover && <Button type="button" variant="ghost" size="icon-sm" className="text-destructive hover:bg-destructive/10 hover:text-destructive" title={pt('Remove the cover')} aria-label={pt('Remove the cover')} onClick={removeCover}><ImageOff /></Button>}
          </div>
          {coverMenu === 'link' && (
            <form className="grid gap-1.5" onSubmit={(e) => { e.preventDefault(); if (/^https?:\/\//.test(coverLink.trim())) { useCoverUrl(coverLink.trim(), true); setCoverLink(''); } }}>
              <input type="url" value={coverLink} onChange={(e) => setCoverLink(e.target.value)} placeholder="https://…" aria-label={pt('Image address')} autoFocus className={cn(field, 'text-sm')} />
              <Button type="submit" size="sm" variant="secondary" disabled={!/^https?:\/\//.test(coverLink.trim())}>{pt('Use this image')}</Button>
            </form>
          )}
        </div>

        <div className="grid content-start gap-4">
          {g.review && (
            <div className="grid gap-1.5">
              <span className={label}>{pt('Status')}</span>
              <div>
                <Segmented label={pt('Status')} value={form.status} onChange={setStatus}
                  options={[{ value: 'done', label: pt('Done') }, { value: 'current', label: pt('In progress') }, { value: 'planned', label: pt('On my list') }]} />
              </div>
              {form.status !== 'done' && <span className="text-xs text-muted-foreground">{form.status === 'current' ? pt('Not shown in the archive; it appears on the “Now” page.') : pt('Not shown in the archive; it appears on the “Now” page under “Up next”.')}</span>}
              {!isNew && form.status === 'done' && JSON.parse(savedKey.current).status === 'done' && form.consumedAt !== toInputDate(new Date()) && (
                <button type="button" onClick={again} className="inline-flex items-center gap-1.5 justify-self-start text-xs text-muted-foreground hover:text-foreground"><Repeat className="size-3.5" />{pt('Finished it again today')}</button>
              )}
            </div>
          )}
          <label className="grid gap-1.5">
            <span className={label}>{pt('Title')}</span>
            <input value={form.title} onChange={(e) => set({ title: e.target.value })} maxLength={300} required className={cn(field, 'h-10 text-base font-medium')} />
          </label>
          {similar.length > 0 && (
            <div className="grid gap-1 rounded-lg border border-caution/40 bg-caution/8 p-2.5 text-sm" role="status">
              <span className="flex items-center gap-1.5 font-medium"><TriangleAlert className="size-4 text-caution" />{pt('Similar entries are already in the archive:')}</span>
              {similar.map((x) => (
                <a key={x.id} href={adm(`/entries/${x.id}`)} target="_blank" rel="noopener" className="truncate ps-5.5 text-muted-foreground hover:text-foreground">{[x.title, x.year, x.category].filter(Boolean).join(' · ')}</a>
              ))}
            </div>
          )}
          {other && (
            <div className="grid gap-1.5">
              <span className="flex flex-wrap items-center justify-between gap-2">
                <span className={label}>{pt('Title ({name})', { name: other.name })}</span>
                <span className="flex items-center gap-2">
                  {ai && form.title.trim() && (
                    <button type="button" onClick={() => void translateTitle(other.code)} disabled={translating} className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground disabled:opacity-50">
                      {translating ? <Loader2 className="size-3.5 animate-spin" /> : <WandSparkles className="size-3.5" />}{pt('Translate ##verb')}
                    </button>
                  )}
                  {others.length > 1 && <LocaleTabs languages={others} value={other.code} onChange={pickOtherLang} filled={(code) => Boolean(form.i18n[code]?.title?.trim())} />}
                </span>
              </span>
              <input
                key={other.code}
                value={form.i18n[other.code]?.title ?? ''}
                onChange={(e) => setI18n(other.code, { title: e.target.value })}
                maxLength={300}
                lang={other.code}
                dir={other.dir}
                aria-label={pt('Title ({name})', { name: other.name })}
                placeholder={pt('If empty, the same title is shown in this language')}
                className={field}
              />
            </div>
          )}

          {g.review && <div className="flex flex-wrap gap-x-8 gap-y-4 rounded-xl bg-muted/60 p-4">
            <div className="grid gap-1.5">
              <span className={label}>{pt('Rating')}</span>
              <div className="flex items-center gap-3">
                <Rating value={form.rating} onChange={(v) => set({ rating: v })} size="lg" />
                <span className="tnum text-sm whitespace-nowrap text-muted-foreground">{form.rating ? `${(form.rating / 2).toLocaleString(panelTag())} / 5` : pt('None')}</span>
              </div>
            </div>
            <div className="grid gap-1.5">
              <span className={label}>{pt('Favourite')}</span>
              <button type="button" onClick={() => set({ favorite: !form.favorite })} aria-pressed={form.favorite}
                className={cn('flex h-9 items-center gap-2 justify-self-start rounded-md border px-3 text-sm', form.favorite ? 'border-[color:var(--c)] text-[color:var(--c)]' : 'border-input bg-card text-muted-foreground hover:text-foreground')}>
                <Heart className="size-4" style={form.favorite ? { fill: 'currentColor' } : undefined} />
                {form.favorite ? pt('In my favourites') : pt('Add to favourites')}
              </button>
            </div>
          </div>}

          <div className="grid gap-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className={label}>{pt('Short note')}</span>
              <span className="flex items-center gap-2">
                {ai && noteLanguage!.code !== defaultLocale() && form.note.trim() && (
                  <button type="button" onClick={translateNote} disabled={translating} className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground disabled:opacity-50" title={pt('Translate the {defaultLocale} note into this language (AI)', { defaultLocale: displayName(defaultLocale(), panelLocale()) })}>
                    {translating ? <Loader2 className="size-3.5 animate-spin" /> : <WandSparkles className="size-3.5" />}{pt('Translate from the {defaultLocale} note', { defaultLocale: displayName(defaultLocale(), panelLocale()) })}
                  </button>
                )}
                <LocaleTabs label={pt('Note language')} languages={languages} value={noteLanguage!.code} onChange={pickNoteLang} filled={(code) => Boolean(noteOf(code).trim())} />
              </span>
            </div>
            <textarea
              key={noteLanguage!.code}
              lang={noteLanguage!.code}
              dir={noteLanguage!.dir}
              value={noteOf(noteLanguage!.code)}
              onChange={(e) => (noteLanguage!.code === defaultLocale() ? set({ note: e.target.value }) : setI18n(noteLanguage!.code, { note: e.target.value }))}
              maxLength={1000}
              aria-label={pt('Short note ({name})', { name: noteLanguage!.name })}
              placeholder={noteLanguage!.code === defaultLocale() ? pt('A sentence that stayed with you…') : pt('Optional note ({name})…', { name: noteLanguage!.name })}
              className={cn(field, 'h-auto min-h-24 py-2 leading-relaxed [field-sizing:content]')}
            />
            <span className="tnum text-end text-xs text-muted-foreground">{noteOf(noteLanguage!.code).length} / 1000</span>
          </div>

          {stats && (
            <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground" aria-label={pt('On the site')}>
              <span className="inline-flex items-center gap-1" title={pt('Last 30 days')}><Eye className="size-3.5" /><Rich text={pt('<0>{views}</0> {views|view|views} in the last 30 days', { views: stats.views30 })} tags={[<b className="tnum font-semibold text-foreground" />]} /></span>
              <span><Rich text={pt('<0>{views}</0> in total', { views: stats.views })} tags={[<b className="tnum font-semibold text-foreground" />]} /></span>
              {stats.likes !== null && stats.likes > 0 && <span className="inline-flex items-center gap-1" title={pt('Reactions in lists')}><Heart className="size-3.5" /><b className="tnum font-semibold text-foreground">{stats.likes}</b><span className="sr-only">{pt('Reactions in lists')}</span></span>}
            </p>
          )}
          {lists.length > 0 && <EntryLists entryId={initial.id} initial={lists.map((l) => (pendingLists.includes(l.id) ? { ...l, has: true, count: l.count + 1 } : l))} labelClass={label} onPending={setPendingLists} />}

          <div className="rounded-xl border">
            <button type="button" onClick={() => setDetails(!detailsOpen)} aria-expanded={detailsOpen} className="flex w-full items-center gap-3 px-4 py-3 text-start">
              <span className="text-sm font-medium">{pt('More details')}</span>
              {!detailsOpen && <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{summary}</span>}
              <ChevronDown className={cn('ms-auto size-4 shrink-0 text-muted-foreground transition-transform', detailsOpen && 'rotate-180')} />
            </button>
            {detailsOpen && (
              <div className="grid gap-4 border-t p-4">
                {g.source === 'tmdb' && (form.kind === 'film' || form.kind === 'series') && (
                  <Segmented label={pt('Type')} value={form.kind} onChange={(k) => set({ kind: k })} options={[{ value: 'film', label: pt('Film') }, { value: 'series', label: pt('Series ##tv') }]} />
                )}
                {g.review && (
                  <div className={cn('grid gap-4', g.creator && 'sm:grid-cols-[minmax(0,1fr)_7rem]')}>
                    {g.creator && <label className="grid gap-1.5"><span className={label}>{g.creator}</span><input value={form.creator} onChange={(e) => set({ creator: e.target.value })} maxLength={300} className={field} /></label>}
                    <label className="grid gap-1.5"><span className={label}>{pt('Year')}</span><input value={form.year} onChange={(e) => set({ year: e.target.value.replace(/\D/g, '').slice(0, 4) })} inputMode="numeric" className={cn(field, 'tnum', !g.creator && 'w-28')} /></label>
                  </div>
                )}
                {!g.review && (
                  <label className="grid gap-1.5">
                    <span className={label}>{pt('Date')}</span>
                    <input type="date" value={form.consumedAt} onChange={(e) => set({ consumedAt: e.target.value })} className={cn(field, 'sm:w-52')} />
                    <span className="text-xs text-muted-foreground">{pt('Entries are sorted by this date.')}</span>
                  </label>
                )}
                {g.review && (
                  <div className="grid gap-4 sm:grid-cols-[repeat(3,auto)] sm:justify-start">
                    {form.status === 'done' && (
                      <label className="grid gap-1.5">
                        <span className={label}>{pt('Date started')}</span>
                        <input type="date" value={form.startedAt} max={form.consumedAt} onChange={(e) => set({ startedAt: e.target.value })} aria-describedby="baslama-ipucu" className={cn(field, 'sm:w-44')} />
                        <span id="baslama-ipucu" className="text-xs text-muted-foreground">{pt('Optional')}</span>
                      </label>
                    )}
                    <label className="grid content-start gap-1.5">
                      <span className={label}>{form.status === 'current' ? pt('Date started') : form.status === 'planned' ? pt('Date added') : pt('Date finished')}</span>
                      <input type="date" value={form.consumedAt} onChange={(e) => setDate(e.target.value)} className={cn(field, 'sm:w-44')} />
                    </label>
                    <label className="grid content-start gap-1.5">
                      <span className={label}>{pt('Times completed')}</span>
                      <input type="number" min={Math.max(1, form.plays.length + 1)} max={99} value={form.times} onChange={(e) => set({ times: Math.min(Math.max(Number(e.target.value) || 1, form.plays.length + 1, 1), 99) })} inputMode="numeric" className={cn(field, 'tnum w-24')} />
                    </label>
                  </div>
                )}
                {g.review && form.status === 'done' && (
                  <div className="grid gap-2">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className={label}>{pt('Earlier completions')}</span>
                      <span className="text-xs text-muted-foreground">{pt('Dates of the times before the last one')}</span>
                    </div>
                    {form.plays.map((d, i) => (
                      <div key={`${d}-${i}`} className="flex items-center gap-2">
                        <input type="date" value={d} max={form.consumedAt} onChange={(e) => setPlays(form.plays.map((x, j) => (j === i ? e.target.value : x)))} aria-label={pt('Completion {n}', { n: i + 1 })} className={cn(field, 'w-44')} />
                        <button type="button" onClick={() => setPlays(form.plays.filter((_, j) => j !== i))} aria-label={pt('Remove row')} className="grid size-9 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"><X className="size-4" /></button>
                      </div>
                    ))}
                    <button type="button" onClick={() => setPlays([...form.plays, form.plays.at(-1) ?? form.consumedAt])} className="flex h-9 items-center gap-1.5 justify-self-start rounded-md border border-dashed border-input px-3 text-sm text-muted-foreground hover:text-foreground">
                      <Plus className="size-4" />{pt('Add a date')}
                    </button>
                  </div>
                )}
                {(initial.details.genres.length > 0 || initial.details.runtime || initial.details.overview) && (
                  <div className="grid gap-1.5 rounded-lg bg-muted/60 p-3 text-sm">
                    <span className={label}>{pt('From {v1}', { v1: SOURCE_LABEL[form.source] })}</span>
                    {(initial.details.genres.length > 0 || initial.details.runtime) && (
                      <span>{[initial.details.genres.join(', '), initial.details.runtime ? pt('{n} min', { n: initial.details.runtime }) : ''].filter(Boolean).join(' · ')}</span>
                    )}
                    {initial.details.overview && <p className="line-clamp-4 text-muted-foreground">{initial.details.overview}</p>}
                    <span className="text-xs text-muted-foreground">{pt('Filled in from the source and refreshed when the source changes.')}</span>
                  </div>
                )}
                <label className="grid gap-1.5">
                  <span className={label}>{pt('Link')}</span>
                  <input type="url" value={form.externalUrl} onChange={(e) => set({ externalUrl: e.target.value })} maxLength={500} placeholder="https://" className={field} />
                </label>

                <div className="grid gap-2">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className={label}>{pt('Extra details')}</span>
                    <span className="text-xs text-muted-foreground">{pt('Free rows such as platform, guest or translator')}</span>
                  </div>
                  {form.extras.map((x, i) => (
                    <div key={i} className={cn('grid gap-2 rounded-lg border bg-muted/40 p-2', other ? 'grid-cols-[minmax(0,1fr)_minmax(0,1fr)_2.25rem]' : 'grid-cols-[minmax(0,1fr)_2.25rem]')}>
                      <input value={x.label} onChange={(e) => setExtra(i, { label: e.target.value })} maxLength={60} placeholder={pt('Label')} aria-label={pt('Label')} className={field} />
                      {other && (
                        <input
                          value={x.labels[other.code] ?? ''}
                          onChange={(e) => setExtra(i, { labels: { ...x.labels, [other.code]: e.target.value } })}
                          maxLength={60}
                          lang={other.code}
                          dir={other.dir}
                          placeholder={pt('Label ({code})', { code: other.code.toUpperCase() })}
                          aria-label={pt('Label ({name})', { name: other.name })}
                          title={pt('The language is changed with the selector next to the title')}
                          className={field}
                        />
                      )}
                      <button type="button" onClick={() => set({ extras: form.extras.filter((_, j) => j !== i) })} aria-label={pt('Remove row')} className="grid size-9 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground">
                        <X className="size-4" />
                      </button>
                      <input value={x.value} onChange={(e) => setExtra(i, { value: e.target.value })} maxLength={300} placeholder={pt('Value')} aria-label={pt('Value')} className={cn(field, other ? 'col-span-2' : 'col-span-1')} />
                    </div>
                  ))}
                  {form.extras.length < 20 && (
                    <button type="button" onClick={() => set({ extras: [...form.extras, { label: '', labels: {}, value: '' }] })} className="flex h-9 items-center gap-1.5 justify-self-start rounded-md border border-dashed border-input px-3 text-sm text-muted-foreground hover:text-foreground">
                      <Plus className="size-4" />{pt('Add row')}
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      <SeoFields
        value={form.seo}
        onChange={(seo) => set({ seo })}
        languages={languages}
        titleOf={(code) => (code === defaultLocale() ? form.title : form.i18n[code]?.title?.trim() || form.title)}
        descriptionOf={(code) => noteOf(code).trim().slice(0, 160) || [`${g.title}: ${form.title}`, form.creator].filter(Boolean).join(' — ')}
        noindexHint={pt('The entry page becomes noindex and leaves the sitemap. Entries without a note may already be kept out of the index by the rule under SEO → Indexing.')}
        content={{ kind: 'record', text: noteOf, image: Boolean(cover || file || form.imageUrl) }}
        preview={seoPreview && {
          ...seoPreview,
          // Yeni kaydın adresi kayıtta başlık ve yıldan üretilir: önizleme yaklaşık gösterir.
          url: (code) => `${seoPreview.catPaths[form.categoryId]?.[code] ?? ''}/${initial.slug ?? slugify([form.title, form.year].filter(Boolean).join(' '))}`,
          vars: { category: g.title, creator: g.review ? form.creator : null, year: g.review ? form.year : null },
        }}
      />

      {error && <p className="text-sm text-destructive" role="alert">{error}</p>}

      <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-10 -mx-1 flex items-center gap-2 rounded-xl border bg-background/90 p-2 backdrop-blur-md lg:bottom-3">
        <Button onClick={() => save()} disabled={saving}>{saving && <Loader2 className="animate-spin" />}{isNew ? pt('Add') : pt('Save')}</Button>
        {isNew && <Button variant="outline" onClick={() => save('new')} disabled={saving}><span className="sm:hidden">{pt('Add, then another')}</span><span className="hidden sm:inline">{pt('Add and open a new one')}</span></Button>}
        {!isNew && <Button variant="outline" className="hidden sm:inline-flex" onClick={() => save('stay')} disabled={saving || !dirty} title="⌘S">{pt('Save and stay')}</Button>}
        <Button variant="ghost" asChild><a href={back}>{pt('Cancel')}</a></Button>
        <span className="ms-auto flex items-center gap-1">
          {neighbours && (
            <span className="flex items-center" role="group" aria-label={pt('Other entries')}>
              {neighbours.prev ? <Button variant="ghost" size="icon-sm" asChild><a href={adm(`/entries/${neighbours.prev}`)} aria-label={pt('Previous entry')} title={pt('Previous entry')}><ChevronLeft className="rtl:rotate-180" /></a></Button> : <Button variant="ghost" size="icon-sm" disabled aria-label={pt('Previous entry')}><ChevronLeft className="rtl:rotate-180" /></Button>}
              <span className="tnum hidden px-1 text-xs text-muted-foreground sm:inline">{neighbours.at + 1} / {neighbours.total}</span>
              {neighbours.next ? <Button variant="ghost" size="icon-sm" asChild><a href={adm(`/entries/${neighbours.next}`)} aria-label={pt('Next entry')} title={pt('Next entry')}><ChevronRight className="rtl:rotate-180" /></a></Button> : <Button variant="ghost" size="icon-sm" disabled aria-label={pt('Next entry')}><ChevronRight className="rtl:rotate-180" /></Button>}
            </span>
          )}
          {!isNew && initial.slug && (
            <Button variant="ghost" size="sm" asChild title={pt('Start a new post with this entry’s card, name and image')}><a href={adm(`/posts/new?entry=${initial.id}`)} aria-label={pt('Write about this entry')}><PenLine /><span className="hidden sm:inline">{pt('Write about it')}</span></a></Button>
          )}
          {!isNew && initial.slug && (
            <Button variant="ghost" size="sm" asChild><a href={`${g.path}/${initial.slug}`} target="_blank" rel="noopener" aria-label={pt('View on the site')}><ExternalLink /><span className="hidden sm:inline">{pt('View on the site')}</span></a></Button>
          )}
          {!isNew && (
            <Button variant="ghost" size="sm" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => setConfirmDelete(true)} aria-label={pt('Delete entry')}><Trash2 /><span className="hidden sm:inline">{pt('Delete')}</span></Button>
          )}
        </span>
      </div>

      <LibraryDialog
        open={libraryOpen}
        purpose="cover"
        onCancel={() => setLibraryOpen(false)}
        onPick={(img) => {
          setLibraryOpen(false);
          set({ imageUrl: '' });
          setFile(null);
          setFromSite(false);
          setCoverRemoved(false);
          setLibraryId(img.id);
          setCover(img.preview || img.url);
        }}
      />

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{pt('Delete this entry?')}</AlertDialogTitle>
            <AlertDialogDescription>{pt('“{title}” moves to the trash and disappears from the site. You can restore it within 30 days; after that it is permanently deleted with its cover.', { title: initial.title })}</AlertDialogDescription>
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
