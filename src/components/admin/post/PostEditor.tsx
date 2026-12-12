import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Columns2, ExternalLink, Eye, Languages, Loader2, PanelRight, PenLine, SlidersHorizontal } from 'lucide-react';
import { toast } from 'sonner';
import type { PostSnapshot } from '@/lib/server/admin';
import { slugify } from '@/lib/format';
import { Button } from '@/components/admin/ui/button';
import { Toaster } from '@/components/admin/ui/sonner';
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
import { ImageDialog, type Uploaded } from './ImageDialog';
import { LibraryDialog } from './LibraryDialog';
import { MarkdownPane, type Draft } from './MarkdownPane';
import { Preview } from './Preview';
import { Segmented } from '@/components/admin/ui/segmented';
import { Settings, type Cover, type Locale } from './Settings';
import { Revisions } from './Revisions';
import { ScoreBadge } from './SeoPanel';
import { analyzeSeo, type SeoInput } from '@/lib/seo-analysis';
import { DEFAULT_LOCALE } from '@/lib/locale';
import { LocaleTabs, type AdminLanguage } from '../LocaleTabs';
import type { IndexState, KeywordRank, LinkTarget, SearchQuery, SeoChange } from './SeoPanel';

/** Düzenleyicinin SEO analizi için sunucudan gelen bilgiler. */
export interface SeoContext {
  host: string;
  /** Dil başına site adı (arama başlığının sonuna eklenir). */
  names: Record<Locale, string>;
  /** Başka yazılarda kullanılan odak kelimeler. */
  focusPool: { postId: number; locale: Locale; keyword: string; title: string }[];
  /** İç bağlantı önerileri için yayındaki yazılar. */
  linkPool: LinkTarget[];
  /** Search Console: dil başına yazıyı getiren sorgular (son 90 gün). */
  queries: Record<Locale, SearchQuery[]>;
  /** Kayıtlı odak kelimenin günlük sırası (Search Console). */
  rank: Record<Locale, KeywordRank | null>;
  /** Google'ın URL denetimi sonucu. */
  indexed: Record<Locale, IndexState | null>;
  /** Arama başlığı ve açıklaması değişikliklerinin etkisi. */
  changes: Record<Locale, SeoChange[]>;
  /** SEO → Başlıklar'daki yazı başlığı şablonu ve ayraç. */
  titleTemplate: string;
  separator: string;
}

interface State {
  status: 'draft' | 'published';
  publishedAt: string;
  commentsOpen: boolean;
  featured: boolean;
  announce: boolean;
  /** SEO: yazı dizine girmesin. */
  seoNoindex: boolean;
  cover: Cover | null;
  /** Paylaşım kartı için kapaktan farklı görsel. */
  socialImage: Cover | null;
  /** Dil başına metin; sitenin her dili için bir taslak (boş olabilir). */
  drafts: Record<Locale, Draft>;
}
type Mode = 'write' | 'split' | 'translate';

const EMPTY: Draft = { title: '', slug: '', excerpt: '', body: '', tags: '', seoTitle: '', seoDescription: '', focusKeyword: '', canonicalUrl: '', socialTitle: '', socialDescription: '', slugTouched: false };

function fromSnapshot(s: PostSnapshot, codes: Locale[]): State {
  const drafts: Record<Locale, Draft> = {};
  for (const l of codes) {
    const d = s.drafts[l];
    drafts[l] = d
      ? { title: d.title, slug: d.slug, excerpt: d.excerpt, body: d.body, tags: d.tags, seoTitle: d.seoTitle, seoDescription: d.seoDescription, focusKeyword: d.focusKeyword, canonicalUrl: d.canonicalUrl, socialTitle: d.socialTitle, socialDescription: d.socialDescription, slugTouched: s.status === 'published' || d.slug !== slugify(d.title) }
      : EMPTY;
  }
  return { status: s.status, publishedAt: s.publishedAt, commentsOpen: s.commentsOpen, featured: s.featured, announce: s.announce, seoNoindex: s.seoNoindex, cover: s.cover, socialImage: s.socialImage, drafts };
}
const slugsOf = (s: PostSnapshot) => Object.fromEntries(Object.entries(s.drafts).map(([l, d]) => [l, d.slug])) as Record<Locale, string>;

/** Sunucuya gidecek alanlar; değişiklik takibi de bu anahtarla yapılır. */
function fields(s: State, codes: Locale[]): [string, string][] {
  const out: [string, string][] = [
    ['status', s.status],
    ['publishedAt', s.publishedAt],
    ['coverId', s.cover?.id ?? ''],
    ['coverAlt', s.cover?.alt ?? ''],
    ['socialImageId', s.socialImage?.id ?? ''],
  ];
  if (s.commentsOpen) out.push(['commentsOpen', 'on']);
  if (s.featured) out.push(['featured', 'on']);
  if (s.announce) out.push(['announce', 'on']);
  if (s.seoNoindex) out.push(['seoNoindex', 'on']);
  for (const l of codes) {
    const d = s.drafts[l] ?? EMPTY;
    out.push([`title_${l}`, d.title], [`body_${l}`, d.body], [`excerpt_${l}`, d.excerpt], [`tags_${l}`, d.tags], [`slug_${l}`, d.slugTouched ? d.slug : ''], [`seoTitle_${l}`, d.seoTitle], [`seoDescription_${l}`, d.seoDescription], [`focusKeyword_${l}`, d.focusKeyword], [`canonicalUrl_${l}`, d.canonicalUrl], [`socialTitle_${l}`, d.socialTitle], [`socialDescription_${l}`, d.socialDescription]);
  }
  return out;
}
const keyOf = (s: State, codes: Locale[]) => JSON.stringify(fields(s, codes));

/** Başlıksız bir dilde metin varsa kayıt o dili silerdi; bu yüzden kaydetmeyiz. */
function problem(s: State, languages: AdminLanguage[]) {
  const drafts = languages.map((l) => ({ name: l.name, d: s.drafts[l.code] ?? EMPTY }));
  if (!drafts.some(({ d }) => d.title.trim())) return 'Kaydetmek için başlık yazın';
  for (const { name, d } of drafts) if (!d.title.trim() && (d.body.trim() || d.excerpt.trim())) return `${name} metnin başlığı yok`;
  return null;
}

/** Bugünse yalnızca saat, değilse gün ve saat. */
const clock = (d: Date) =>
  new Intl.DateTimeFormat('tr-TR', {
    ...(d.toDateString() === new Date().toDateString() ? {} : { day: 'numeric', month: 'short' }),
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
const backupKey = (id: number | null) => `yazi-yedek:${id ?? 'yeni'}`;

export default function PostEditor({ initial, tagPool, seo, languages, paths }: {
  initial: PostSnapshot;
  tagPool: Record<Locale, string[]>;
  seo: SeoContext;
  /** Sitenin dilleri (adminLanguages): varsayılan dil ilk, kapalı diller de (çeviri önceden hazırlanabilsin). */
  languages: AdminLanguage[];
  /** Dil başına yazıların adresi, sunucuda path(l, 'posts') ile: /yazilar · /en/posts */
  paths: Record<Locale, string>;
}) {
  const codes = useMemo(() => languages.map((l) => l.code), [languages]);
  const keyOfState = useCallback((s: State) => keyOf(s, codes), [codes]);
  const [state, setState] = useState<State>(() => fromSnapshot(initial, codes));
  const [id, setId] = useState(initial.id);
  const [savedStatus, setSavedStatus] = useState(initial.status);
  const [savedPublishedAt, setSavedPublishedAt] = useState(initial.publishedAt);
  const [savedSlugs, setSavedSlugs] = useState<Record<Locale, string>>(() => slugsOf(initial));
  const [savedKey, setSavedKey] = useState(() => keyOf(fromSnapshot(initial, codes), codes));
  const [savedAt, setSavedAt] = useState<Date | null>(initial.updatedAt ? new Date(initial.updatedAt) : null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  // Oturum süresi dolduysa otomatik kayıt durur; metin tarayıcı yedeğinde kalır.
  const [signedOut, setSignedOut] = useState(false);
  // Yazı başka bir sekmede ya da cihazda kaydedilmişse üzerine sessizce yazılmaz.
  const [conflict, setConflict] = useState(false);
  const baseRef = useRef(initial.updatedAt);
  const [notified, setNotified] = useState(initial.notified);
  const [previewToken, setPreviewToken] = useState(initial.previewToken);
  // Varsayılan dilde metin yoksa ilk yazılmış dille açılır.
  const [locale, setLocale] = useState<Locale>(() => (initial.drafts[DEFAULT_LOCALE] ? DEFAULT_LOCALE : codes.find((l) => initial.drafts[l]) ?? codes[0] ?? DEFAULT_LOCALE));
  // Çeviri görünümünde yanda kaynak olarak gösterilen dil.
  const [source, setSource] = useState<Locale>(DEFAULT_LOCALE);
  const [mode, setMode] = useState<Mode>('write');
  const [showSettings, setShowSettings] = useState(true);
  // Dar ekranda tek sütun vardır: yazı, önizleme ve ayarlar arasında bu sekmeyle geçilir (geniş ekranda etkisizdir).
  const [narrowView, setNarrowView] = useState<'write' | 'preview' | 'settings'>('write');
  const [upload, setUpload] = useState<{ file: File; purpose: 'body' | 'cover'; insert?: (md: string) => void } | null>(null);
  const [library, setLibrary] = useState<{ purpose: 'body' | 'cover' | 'social'; insert?: (md: string) => void } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmUnpublish, setConfirmUnpublish] = useState(false);
  const [restore, setRestore] = useState<{ state: State; at: number } | null>(null);
  const [showRevisions, setShowRevisions] = useState(false);

  // Google başlık yazı tipinde piksel ölçümü (tarayıcıda; sunucu çiziminde ölçüm yoktur).
  const [measure, setMeasure] = useState<((s: string) => number) | undefined>(undefined);
  useEffect(() => {
    const ctx = document.createElement('canvas').getContext('2d');
    if (!ctx) return;
    ctx.font = '20px Arial, sans-serif';
    setMeasure(() => (s: string) => ctx.measureText(s).width);
  }, []);

  const key = useMemo(() => keyOfState(state), [state, keyOfState]);
  const dirty = key !== savedKey;
  const issue = problem(state, languages);
  const stateRef = useRef(state);
  stateRef.current = state;
  const inflight = useRef(false);

  const save = useCallback(
    async (opts: { patch?: Partial<State>; manual?: boolean; force?: boolean } = {}) => {
      if (inflight.current) return false;
      // Yama (örn. "Yayımla") kayıt başarılı olana dek duruma işlenmez: istek başarısız olursa yazı
      // tarayıcıda "yayında" kalıp bir sonraki Kaydet'te habersizce yayımlanmasın.
      const next = opts.patch ? { ...stateRef.current, ...opts.patch } : stateRef.current;
      const why = problem(next, languages);
      if (why) {
        if (opts.manual) toast.error(why);
        return false;
      }
      inflight.current = true;
      setSaving(true);
      const requestKey = keyOfState(next);
      const form = new FormData();
      for (const [k, v] of fields(next, codes)) form.append(k, v);
      if (id && baseRef.current && !opts.force) form.append('base', baseRef.current);
      try {
        const res = await fetch(`/api/yonetim/yazi${id ? `?id=${id}` : ''}`, { method: 'POST', body: form });
        const json = await res.json().catch(() => ({}));
        if (res.status === 401) {
          setSignedOut(true);
          // Otomatik kayıt sessizdir; sayfanın altındayken de fark edilsin diye bir kez bildirilir.
          if (!opts.manual) toast.error(json.error || 'Oturumunuz sona erdi.');
        }
        if (res.status === 409) setConflict(true);
        if (!res.ok) throw new Error(json.error || 'Yazı kaydedilemedi.');
        const snap = json as PostSnapshot;
        setSignedOut(false);
        setConflict(false);
        baseRef.current = snap.updatedAt;
        setNotified(snap.notified);
        if (!id) {
          history.replaceState(null, '', `/yonetim/yazilar/${snap.id}`);
          localStorage.removeItem(backupKey(null));
        }
        setId(snap.id);
        setSavedStatus(snap.status);
        setSavedPublishedAt(snap.publishedAt);
        setSavedSlugs(slugsOf(snap));
        setSavedAt(new Date());
        setError('');
        document.title = `${codes.map((l) => snap.drafts[l]?.title).find(Boolean) || 'Yazı'} — Yönetim`;
        // Kayıt sürerken yazmaya devam edildiyse sunucunun döndürdüğü değerlerle üzerine yazmayız.
        const now = opts.patch ? { ...stateRef.current, ...opts.patch } : stateRef.current;
        if (keyOfState(now) === requestKey) {
          const fresh = fromSnapshot(snap, codes);
          const drafts: Record<Locale, Draft> = {};
          for (const l of codes) {
            const n = now.drafts[l] ?? EMPTY;
            const f = fresh.drafts[l] ?? EMPTY;
            drafts[l] = { ...n, slug: f.slug || n.slug, slugTouched: snap.status === 'published' ? Boolean(f.slug) : n.slugTouched };
          }
          const merged: State = {
            ...now,
            publishedAt: fresh.publishedAt,
            cover: fresh.cover ? { ...fresh.cover, alt: now.cover?.alt ?? fresh.cover.alt } : null,
            socialImage: fresh.socialImage,
            drafts,
          };
          setState(merged);
          setSavedKey(keyOfState(merged));
          localStorage.removeItem(backupKey(snap.id));
        } else {
          if (opts.patch) setState(now);
          setSavedKey(requestKey);
        }
        // Bildirim, istenen değil sunucunun kaydettiği duruma göre yazılır.
        if (opts.manual) {
          const wentLive = snap.status === 'published' && savedStatus === 'draft';
          const wentDraft = snap.status === 'draft' && savedStatus === 'published';
          const later = wentLive && snap.publishedAt && new Date(`${snap.publishedAt}:00+03:00`).getTime() > Date.now();
          toast.success(later ? 'Yazı zamanlandı' : wentLive ? 'Yazı yayımlandı' : wentDraft ? 'Yazı yayından kaldırıldı' : 'Kaydedildi');
        }
        return true;
      } catch (e) {
        const msg = (e as Error).message || 'Yazı kaydedilemedi.';
        setError(msg);
        if (opts.manual) toast.error(msg);
        return false;
      } finally {
        inflight.current = false;
        setSaving(false);
      }
    },
    [id, savedStatus, codes, keyOfState, languages],
  );

  // Taslaklar yazmayı bıraktıktan kısa süre sonra kendiliğinden kaydedilir. Yayındaki yazıda
  // değişiklik siteye hemen yansıyacağı için otomatik kayıt yok; yalnızca tarayıcıda yedeklenir.
  useEffect(() => {
    if (!dirty || savedStatus !== 'draft' || state.status !== 'draft' || issue || saving || signedOut || conflict) return;
    // Kayıt başarısız olduysa (ağ, sunucu) hemen değil, aralıklı yeniden denenir.
    const t = setTimeout(() => save(), error ? 20_000 : 1500);
    return () => clearTimeout(t);
  }, [key, dirty, savedStatus, state.status, issue, saving, save, error, signedOut, conflict]);

  // Tarayıcı yedeği: sekme kapanır ya da bağlantı koparsa kaybolmasın.
  useEffect(() => {
    if (!dirty) return;
    const t = setTimeout(() => localStorage.setItem(backupKey(id), JSON.stringify({ state, at: Date.now() })), 400);
    return () => clearTimeout(t);
  }, [key, dirty, id, state]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(backupKey(initial.id));
      if (!raw) return;
      const b = JSON.parse(raw) as { state: State; at: number };
      // Eski biçimdeki (dil başına ayrı alanlı) yedek okunmaz.
      if (!b.state?.drafts) throw new Error('eski yedek');
      const newer = !initial.updatedAt || b.at > new Date(initial.updatedAt).getTime();
      if (newer && keyOf(b.state, codes) !== keyOf(fromSnapshot(initial, codes), codes)) setRestore(b);
      else localStorage.removeItem(backupKey(initial.id));
    } catch {
      localStorage.removeItem(backupKey(initial.id));
    }
    // Yalnızca açılışta.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        save({ manual: true });
      }
    };
    const onLeave = (e: BeforeUnloadEvent) => {
      if (dirty || saving) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('beforeunload', onLeave);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('beforeunload', onLeave);
    };
  }, [dirty, saving, save]);

  const setDraft = (l: Locale, patch: Partial<Draft>) => setState((s) => ({ ...s, drafts: { ...s.drafts, [l]: { ...(s.drafts[l] ?? EMPTY), ...patch } } }));
  const setPost = (patch: Partial<State>) => setState((s) => ({ ...s, ...patch }));
  const changeMode = (m: Mode) => {
    setMode(m);
    setShowSettings(m === 'write');
  };

  const onUploaded = (img: Uploaded) => {
    if (!upload) return;
    if (upload.purpose === 'cover') setPost({ cover: { id: img.id, url: img.preview, alt: img.alt } });
    else upload.insert?.(`![${img.alt}](${img.url})`);
    setUpload(null);
  };

  const onPicked = (img: Uploaded) => {
    if (!library) return;
    if (library.purpose === 'cover') setPost({ cover: { id: img.id, url: img.preview, alt: img.alt } });
    else if (library.purpose === 'social') setPost({ socialImage: { id: img.id, url: img.preview, alt: img.alt } });
    else library.insert?.(`![${img.alt.replace(/[[\]]/g, '')}](${img.url})`);
    setLibrary(null);
  };

  const remove = async () => {
    if (!id) return;
    const res = await fetch(`/api/yonetim/yazi?id=${id}`, { method: 'DELETE' });
    if (!res.ok) return toast.error('Yazı silinemedi.');
    localStorage.removeItem(backupKey(id));
    setSavedKey(key);
    location.href = '/yonetim/yazilar';
  };

  /** Kayıt dışı işlemler (önizleme bağlantısı, çoğaltma). */
  const act = async (body: object) => {
    const res = await fetch(`/api/yonetim/yazi?id=${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || 'İşlem yapılamadı.');
    return json;
  };
  const togglePreview = async (on: boolean) => {
    try {
      setPreviewToken((await act({ action: 'preview', on })).previewToken ?? null);
      toast(on ? 'Önizleme bağlantısı oluşturuldu' : 'Önizleme bağlantısı kapatıldı');
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  const testAnnouncement = async (l: Locale) => {
    try {
      const res = await fetch('/api/yonetim/duyuru', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, locale: l }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Deneme e-postası gönderilemedi.');
      toast.success(json.message || 'Deneme e-postası gönderildi');
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  const duplicate = async () => {
    try {
      const json = await act({ action: 'duplicate' });
      location.href = `/yonetim/yazilar/${json.id}`;
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const cur = state.drafts[locale] ?? EMPTY;
  const postUrl = (l: Locale, slug: string) => `${paths[l]}/${slug}`;
  const slugShown = cur.slugTouched ? cur.slug : slugify(cur.title) || cur.slug;
  const report = useMemo(() => {
    const primary = cur.focusKeyword.split(',')[0]?.trim().toLocaleLowerCase(locale) ?? '';
    return analyzeSeo({
      // Analiz yalnızca Türkçe küçük harf kurallarını ayırır; diğer diller İngilizce gibi işlenir.
      locale,
      siteName: seo.names[locale] ?? '',
      host: seo.host,
      keyword: cur.focusKeyword,
      title: cur.title,
      seoTitle: cur.seoTitle,
      seoDescription: cur.seoDescription,
      excerpt: cur.excerpt,
      slug: slugShown,
      path: postUrl(locale, slugShown),
      body: cur.body,
      tags: cur.tags.split(',').map((t) => t.trim()).filter(Boolean),
      cover: state.cover ? { alt: state.cover.alt } : null,
      titleTemplate: seo.titleTemplate,
      separator: seo.separator,
      usedElsewhere: primary ? seo.focusPool.filter((k) => k.postId !== id && k.locale === locale && k.keyword.toLocaleLowerCase(locale) === primary).map((k) => k.title) : [],
      measureTitle: measure,
    });
  }, [cur, locale, slugShown, state.cover, seo, id, measure, paths]);
  const openSeo = () => {
    setShowSettings(true);
    setNarrowView('settings');
    setTimeout(() => document.getElementById('seo-analizi')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  };
  // Kaydedilmiş yazının sitede üretilen paylaşım kartı (taslakta yalnızca yöneticiye görünür).
  const cardUrl = id && savedSlugs[locale] ? `/og${postUrl(locale, savedSlugs[locale])}.png?v=${encodeURIComponent(baseRef.current ?? '')}` : null;

  const scheduled = savedStatus === 'published' && savedPublishedAt && new Date(`${savedPublishedAt}:00+03:00`).getTime() > Date.now();
  const badge = savedStatus === 'draft' ? { label: id ? 'Taslak' : 'Yeni', tone: 'var(--muted-foreground)' } : scheduled ? { label: 'Zamanlandı', tone: 'var(--signal)' } : { label: 'Yayında', tone: 'var(--read)' };
  const indicator = saving
    ? 'Kaydediliyor…'
    : error
      ? 'Kaydedilemedi'
      : dirty
        ? issue ?? (savedStatus === 'published' || state.status !== 'draft' ? 'Kaydedilmemiş değişiklikler' : 'Düzenleniyor…')
        : savedAt
          ? `Kaydedildi · ${clock(savedAt)}`
          : 'Henüz kaydedilmedi';
  // Bu dilde kaydedilmiş adres yoksa "Sitede gör" ilk kaydedilmiş dildeki adrese gider.
  const siteLocale = [locale, ...codes].find((l) => savedSlugs[l]);
  const filled = (l: Locale) => Boolean(state.drafts[l]?.title.trim());
  const dirOf = (l: Locale) => languages.find((x) => x.code === l)?.dir;
  // Çeviri görünümü: solda kaynak dil, sağda düzenlenen dil (ikisi aynıysa kaynağın dışındaki ilk dil).
  const target = locale !== source ? locale : (codes.find((l) => l !== source) ?? locale);
  const pickSource = (l: Locale) => {
    if (l === target) setLocale(source);
    setSource(l);
  };
  const pickTarget = (l: Locale) => {
    if (l === source) setSource(target);
    setLocale(l);
  };
  const pane = (l: Locale, extra?: { label?: string; autoFocus?: boolean }) => (
    <MarkdownPane
      key={l}
      locale={l}
      dir={dirOf(l)}
      draft={state.drafts[l] ?? EMPTY}
      onChange={(p) => setDraft(l, p)}
      onImage={(file, insert) => setUpload({ file, purpose: 'body', insert })}
      onLibrary={(insert) => setLibrary({ purpose: 'body', insert })}
      {...extra}
    />
  );

  return (
    <>
      {/* Üst çubuk */}
      <div className="sticky top-0 z-20 -mx-4 mb-6 flex h-14 items-center gap-2 border-b bg-background/85 px-4 backdrop-blur-md sm:-mx-6 sm:px-6 lg:top-0 lg:-mx-10 lg:px-10">
        <a href="/yonetim/yazilar" className="grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground" aria-label="Yazılara dön" title="Yazılar">
          <ArrowLeft className="size-4" />
        </a>
        <span className="flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium" style={{ color: badge.tone }}>
          <span className="size-1.5 rounded-full" style={{ background: badge.tone }} />
          {badge.label}
        </span>
        <span className={cn('min-w-0 truncate text-xs', error ? 'text-destructive' : 'text-muted-foreground')} role="status" aria-live="polite">
          {saving && <Loader2 className="mr-1 inline size-3 animate-spin" />}
          {indicator}
        </span>

        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          <ScoreBadge score={report.score} onClick={openSeo} />
          <div className="mr-1 hidden lg:block">
            <Segmented
              label="Görünüm"
              value={mode}
              onChange={changeMode}
              options={[
                { value: 'write', label: <><PenLine className="size-3.5" />Yaz</> },
                { value: 'split', label: <><Columns2 className="size-3.5" />Önizleme</> },
                ...(codes.length > 1 ? [{ value: 'translate' as const, label: <><Languages className="size-3.5" />Çeviri</> }] : []),
              ]}
            />
          </div>
          <Button variant="ghost" size="icon-sm" className={cn('hidden lg:inline-flex', showSettings && 'bg-accent')} onClick={() => setShowSettings((v) => !v)} aria-pressed={showSettings} aria-label="Ayarlar paneli" title="Ayarlar paneli">
            <PanelRight />
          </Button>
          {id && siteLocale && (
            <Button variant="ghost" size="sm" asChild className="hidden sm:inline-flex">
              <a href={postUrl(siteLocale, savedSlugs[siteLocale]!)} target="_blank" rel="noopener">
                <ExternalLink />{savedStatus === 'published' && !scheduled ? 'Sitede gör' : 'Önizle'}
              </a>
            </Button>
          )}
          {savedStatus === 'draft' ? (
            <>
              {state.status === 'draft' && <Button variant="outline" size="sm" onClick={() => save({ manual: true })} disabled={saving} title="⌘S">Kaydet</Button>}
              <Button size="sm" onClick={() => save({ manual: true, patch: { status: 'published' } })} disabled={saving}>
                {state.publishedAt && new Date(`${state.publishedAt}:00+03:00`).getTime() > Date.now() ? 'Zamanla' : 'Yayımla'}
              </Button>
            </>
          ) : (
            <Button size="sm" onClick={() => save({ manual: true })} disabled={saving || !dirty} title="⌘S">Güncelle</Button>
          )}
        </div>
      </div>

      {signedOut && (
        <div className="mb-5 flex flex-wrap items-center gap-3 rounded-xl border border-destructive/40 bg-destructive/8 px-4 py-3 text-sm" role="alert">
          <span className="flex-1">Oturumunuz sona erdi. Yazdıklarınız bu tarayıcıda saklanıyor; yeni sekmede giriş yapıp buradan kaydedin.</span>
          <Button size="sm" variant="outline" asChild><a href="/yonetim/giris" target="_blank" rel="noopener">Giriş yap</a></Button>
          <Button size="sm" onClick={() => save({ manual: true })} disabled={saving}>Yeniden dene</Button>
        </div>
      )}
      {conflict && (
        <div className="mb-5 flex flex-wrap items-center gap-3 rounded-xl border border-destructive/40 bg-destructive/8 px-4 py-3 text-sm" role="alert">
          <span className="flex-1">Bu yazı başka bir sekmede ya da cihazda değiştirilmiş. Oradaki hâlini görmek için sayfayı yenileyin (buradaki metin tarayıcıda yedeklenir) ya da buradakini üzerine yazın.</span>
          <Button size="sm" variant="outline" onClick={() => location.reload()}>Sayfayı yenile</Button>
          <Button size="sm" onClick={() => save({ manual: true, force: true })} disabled={saving}>Üzerine yaz</Button>
        </div>
      )}
      {restore && (
        <div className="mb-5 flex flex-wrap items-center gap-3 rounded-xl border border-signal/40 bg-signal/8 px-4 py-3 text-sm">
          <span className="flex-1">Bu tarayıcıda {clock(new Date(restore.at))} tarihli kaydedilmemiş bir sürüm var.</span>
          <Button size="sm" variant="outline" onClick={() => { localStorage.removeItem(backupKey(initial.id)); setRestore(null); }}>Yok say</Button>
          <Button size="sm" onClick={() => { setState(restore.state); setRestore(null); }}>Geri yükle</Button>
        </div>
      )}

      <div className="mb-5 lg:hidden">
        <Segmented
          label="Görünüm"
          value={narrowView}
          onChange={(v) => {
            setNarrowView(v);
            window.scrollTo({ top: 0 });
          }}
          options={[
            { value: 'write', label: <><PenLine className="size-3.5" />Yaz</> },
            { value: 'preview', label: <><Eye className="size-3.5" />Önizleme</> },
            { value: 'settings', label: <><SlidersHorizontal className="size-3.5" />Ayarlar</> },
          ]}
        />
      </div>

      {narrowView === 'preview' && (
        <div className="lg:hidden"><Preview title={cur.title} body={cur.body} lang={locale} dir={dirOf(locale)} /></div>
      )}

      <div className={cn('grid gap-8', showSettings && 'lg:grid-cols-[minmax(0,1fr)_19rem]')}>
        <div className={cn('min-w-0', narrowView !== 'write' && 'hidden lg:block')}>
          {mode !== 'translate' && (
            <div className="mb-5 flex items-center gap-3">
              <LocaleTabs languages={languages} value={locale} onChange={setLocale} filled={filled} />
              {!filled(locale) && codes.some(filled) && (
                <button
                  type="button"
                  onClick={() => {
                    // Kaynak olarak yazılmış bir dil seçilir: önce varsayılan dil.
                    setSource(codes.find((l) => l !== locale && filled(l)) ?? DEFAULT_LOCALE);
                    changeMode('translate');
                  }}
                  className="hidden text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline lg:block"
                >
                  Diğer dille yan yana çevir
                </button>
              )}
            </div>
          )}

          {mode === 'write' && <div className="mx-auto max-w-[46rem]">{pane(locale, { autoFocus: !initial.id })}</div>}
          {mode === 'split' && (
            <div className="grid gap-8 lg:grid-cols-2">
              {pane(locale)}
              <div className="hidden lg:block"><div className="sticky top-[4.75rem]"><Preview title={cur.title} body={cur.body} lang={locale} dir={dirOf(locale)} /></div></div>
            </div>
          )}
          {mode === 'translate' && (
            <div className="grid gap-8 lg:grid-cols-2 lg:gap-10">
              <div>
                <div className="mb-4"><LocaleTabs label="Kaynak dil" languages={languages} value={source} onChange={pickSource} filled={filled} /></div>
                {pane(source)}
              </div>
              <div className="lg:border-l lg:pl-10">
                <div className="mb-4"><LocaleTabs label="Çeviri dili" languages={languages} value={target} onChange={pickTarget} filled={filled} /></div>
                {pane(target)}
              </div>
            </div>
          )}
        </div>

        <aside className={cn(narrowView === 'settings' ? 'block' : 'hidden', showSettings ? 'lg:block' : 'lg:hidden')} aria-label="Yazı ayarları">
          <div className="lg:sticky lg:top-[4.75rem] lg:max-h-[calc(100dvh-5.5rem)] lg:overflow-y-auto lg:pb-4">
            <Settings
              status={state.status}
              onUnpublish={savedStatus === 'published' ? () => setConfirmUnpublish(true) : undefined}
              publishedAt={state.publishedAt}
              commentsOpen={state.commentsOpen}
              featured={state.featured}
              announce={state.announce}
              seoNoindex={state.seoNoindex}
              notified={notified}
              cover={state.cover}
              tagPool={tagPool}
              seo={{ report, siteName: seo.names[locale] ?? '', host: seo.host, cardUrl, stale: dirty, titleTemplate: seo.titleTemplate, separator: seo.separator, linkPool: seo.linkPool, postId: id, queries: seo.queries[locale] ?? [], rank: seo.rank[locale] ?? null, indexed: seo.indexed[locale] ?? null, changes: seo.changes[locale] ?? [] }}
              preview={id ? { token: previewToken, slugs: savedSlugs, live: savedStatus === 'published' && !scheduled, onToggle: togglePreview } : undefined}
              onDuplicate={id ? duplicate : undefined}
              announcement={id ? { previewUrl: (l) => `/api/yonetim/duyuru?id=${id}&dil=${l}`, onTest: testAnnouncement } : undefined}
              locale={locale}
              languages={languages}
              paths={paths}
              drafts={{ ...state.drafts, [locale]: cur }}
              onLocale={setLocale}
              onPost={setPost}
              onDraft={setDraft}
              onCoverFile={(file) => setUpload({ file, purpose: 'cover' })}
              onCoverLibrary={() => setLibrary({ purpose: 'cover' })}
              socialImage={state.socialImage}
              onSocialLibrary={() => setLibrary({ purpose: 'social' })}
              onDelete={id ? () => setConfirmDelete(true) : undefined}
              onRevisions={id ? () => setShowRevisions(true) : undefined}
            />
          </div>
        </aside>
      </div>

      {id && (
        <Revisions
          postId={id}
          open={showRevisions}
          onOpenChange={setShowRevisions}
          onRestore={async (l, r) => {
            // Önce sunucudaki o anki metin sürüm olarak saklanır; düzenleyicideki kaydedilmemiş metin de
            // "Geri al" ile döndürülebilir. Böylece geri yükleme hiçbir metni sessizce silmez.
            const was = stateRef.current.drafts[l] ?? EMPTY;
            const previous = { title: was.title, body: was.body };
            try {
              await act({ action: 'snapshot', locale: l });
            } catch {
              toast.error('O anki metin sürüm olarak saklanamadı; geri yükleme yapılmadı.');
              return;
            }
            setDraft(l, { title: r.title, body: r.body });
            setLocale(l);
            setShowRevisions(false);
            toast.success(savedStatus === 'draft' ? 'Sürüm geri yüklendi. Önceki metin sürüm geçmişinde.' : 'Sürüm düzenleyiciye yüklendi. Yayına almak için Güncelle\'ye basın.', {
              action: { label: 'Geri al', onClick: () => setDraft(l, previous) },
              duration: 10_000,
            });
          }}
        />
      )}

      <LibraryDialog open={Boolean(library)} purpose={library?.purpose ?? 'body'} onPick={onPicked} onCancel={() => setLibrary(null)} />
      <ImageDialog file={upload?.file ?? null} purpose={upload?.purpose ?? 'body'} onDone={onUploaded} onCancel={() => setUpload(null)} />

      <AlertDialog open={confirmUnpublish} onOpenChange={setConfirmUnpublish}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Yazı yayından kaldırılsın mı?</AlertDialogTitle>
            <AlertDialogDescription>Yazı taslağa döner ve sitede görünmez. Düzenleyicideki kaydedilmemiş değişiklikler de taslağa kaydedilir. İstediğiniz zaman yeniden yayımlayabilirsiniz.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Vazgeç</AlertDialogCancel>
            <AlertDialogAction onClick={() => save({ manual: true, patch: { status: 'draft' } })}>Yayından kaldır</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Yazı silinsin mi?</AlertDialogTitle>
            <AlertDialogDescription>Yazı, bütün dillerdeki metni ve yorumlarıyla birlikte kalıcı olarak silinir. Bu işlem geri alınamaz.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Vazgeç</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={remove}>Kalıcı olarak sil</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Toaster position="bottom-center" />
    </>
  );
}
