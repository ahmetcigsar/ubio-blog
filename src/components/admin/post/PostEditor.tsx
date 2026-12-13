import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Columns2, ExternalLink, Eye, Focus, Languages, Loader2, PanelRight, PenLine, RotateCcw, SlidersHorizontal, Trash2, WandSparkles } from 'lucide-react';
import { toast } from 'sonner';
import type { PostSnapshot } from '@/lib/server/admin';
import { fromInputDate, slugify, toInputDate } from '@/lib/format';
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
import { Settings, type Cover, type Locale, type SettingsTab } from './Settings';
import { Revisions, type Current } from './Revisions';
import { ScoreBadge } from './SeoPanel';
import { Outline } from './Outline';
import { PublishCheck, type Check } from './PublishCheck';
import { Templates } from './Templates';
import type { LinkPick } from './LinkSearch';
import { Suggestions, type AiSuggestions } from './Suggestions';
import { emptyAltImages, emptyHeadings, importMarkdown, replaceLinkTarget, revealCaret } from './editing';
import type { LinkIssue } from '@/lib/server/link-check';
import { analyzeSeo, scoreTone } from '@/lib/seo-analysis';
import { DEFAULT_LOCALE } from '@/lib/locale';
import { LocaleTabs, type AdminLanguage } from '../LocaleTabs';
import type { IndexState, KeywordRank, LinkTarget, SearchQuery, SeoChange } from './SeoPanel';

/** Düzenleyicinin SEO analizi için sunucudan gelen bilgiler. */
export interface SeoContext {
  host: string;
  /** Sitenin adresi (https://ahmet.bio): gömülen kayıtlar tam adresle yazılır. */
  origin: string;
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

const EMPTY: Draft = { title: '', slug: '', excerpt: '', body: '', tags: '', series: '', seoTitle: '', seoDescription: '', focusKeyword: '', canonicalUrl: '', socialTitle: '', socialDescription: '', newsletterNote: '', slugTouched: false };

function fromSnapshot(s: PostSnapshot, codes: Locale[]): State {
  const drafts: Record<Locale, Draft> = {};
  for (const l of codes) {
    const d = s.drafts[l];
    drafts[l] = d
      ? { title: d.title, slug: d.slug, excerpt: d.excerpt, body: d.body, tags: d.tags, series: d.series, seoTitle: d.seoTitle, seoDescription: d.seoDescription, focusKeyword: d.focusKeyword, canonicalUrl: d.canonicalUrl, socialTitle: d.socialTitle, socialDescription: d.socialDescription, newsletterNote: d.newsletterNote, slugTouched: s.status === 'published' || (Boolean(d.title) && d.slug !== slugify(d.title)) }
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
    out.push([`title_${l}`, d.title], [`body_${l}`, d.body], [`excerpt_${l}`, d.excerpt], [`tags_${l}`, d.tags], [`series_${l}`, d.series ?? ''], [`slug_${l}`, d.slugTouched ? d.slug : ''], [`seoTitle_${l}`, d.seoTitle], [`seoDescription_${l}`, d.seoDescription], [`focusKeyword_${l}`, d.focusKeyword], [`canonicalUrl_${l}`, d.canonicalUrl], [`socialTitle_${l}`, d.socialTitle], [`socialDescription_${l}`, d.socialDescription], [`newsletterNote_${l}`, d.newsletterNote ?? '']);
  }
  return out;
}
const keyOf = (s: State, codes: Locale[]) => JSON.stringify(fields(s, codes));

/** Arka planda yüklenen görselin yer tutucusu (bkz. MarkdownPane). Sunucu kayıtta bunları atar; yükleme sürerken
 *  yayımlanmaz, sayfadan çıkarken de uyarılır. */
const UPLOADING = /!\[[^\]\n]*\]\(yukleniyor-[a-z0-9]+\)/;
const UPLOADING_ALL = /!\[[^\]\n]*\]\(yukleniyor-[a-z0-9]+\)[ \t]*\n{0,2}/g;
/** Dilde kaydedilecek bir şey var mı (başlık, metin ya da özet). */
const hasText = (d: Partial<Draft> | undefined) => Boolean(d && ((d.title ?? '').trim() || (d.body ?? '').replace(UPLOADING_ALL, '').trim() || (d.excerpt ?? '').trim()));

/** Kaydı engelleyen durum: hiçbir dilde yazı yoksa kaydedecek bir şey yoktur. Taslak başlıksız da kaydedilir. */
function problem(s: State, languages: AdminLanguage[]) {
  return languages.some((l) => hasText(s.drafts[l.code])) ? null : 'Kaydetmek için bir şeyler yazın';
}
/** Yayımlamayı ya da yayındaki yazıyı güncellemeyi engelleyen durum: metni olan her dilde başlık gerekir,
 *  yüklenmekte olan görsel de beklenir. */
function publishProblem(s: State, languages: AdminLanguage[]) {
  if (problem(s, languages)) return 'Yayımlamak için başlık ve metin yazın';
  for (const l of languages) {
    const d = s.drafts[l.code];
    if (hasText(d) && !d!.title.trim()) return `${l.name} metnin başlığı yok`;
  }
  if (languages.some((l) => UPLOADING.test(s.drafts[l.code]?.body ?? ''))) return 'Görsel yükleniyor; bitmesini bekleyin';
  return null;
}

/** Bugünse yalnızca saat, değilse gün ve saat. */
const clock = (d: Date) =>
  new Intl.DateTimeFormat('tr-TR', {
    ...(d.toDateString() === new Date().toDateString() ? {} : { day: 'numeric', month: 'short' }),
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
const longDate = (v: string) => {
  const d = fromInputDate(v);
  return d ? new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Istanbul' }).format(d) : '';
};
/** "20 Ara 14:00" (üst çubuk için kısa). */
const shortDate = (v: string) => {
  const d = fromInputDate(v);
  return d ? new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Istanbul' }).format(d) : '';
};
/** Yayın tarihi ileride mi (İstanbul saatiyle). */
const isFuture = (v: string | null | undefined) => (fromInputDate(v ?? '')?.getTime() ?? 0) > Date.now();
/** Yeni yazının tarayıcı yedeği sekmeye özgü anahtarda tutulur: iki sekmede açılan yeni yazılar birbirinin yedeğini ezmesin. */
const NEW_BACKUP = 'yazi-yedek:yeni';
function tabBackupKey() {
  try {
    let k = sessionStorage.getItem('yazi-yeni-sekme');
    if (!k) sessionStorage.setItem('yazi-yeni-sekme', (k = Math.random().toString(36).slice(2, 10)));
    return `${NEW_BACKUP}:${k}`;
  } catch {
    return NEW_BACKUP;
  }
}

export default function PostEditor({ initial, tagPool, seriesPool, subscribers, newsletter = true, digest = null, seo, languages, paths, ai = false, trashDays = 30 }: {
  initial: PostSnapshot;
  /** Çöp kutusundaki yazı bu kadar gün sonra kalıcı silinir (TRASH_DAYS). */
  trashDays?: number;
  /** Yapay zekâ yardımı açık mı (ANTHROPIC_API_KEY tanımlı). */
  ai?: boolean;
  tagPool: Record<Locale, string[]>;
  seriesPool: Record<Locale, string[]>;
  /** Onaylı abone sayısı (yayımlarken "kaç kişiye gidecek"). */
  subscribers: number;
  /** E-bülten modülü etkin mi: pasifken duyuru anahtarı ve bildirimleri gösterilmez. */
  newsletter?: boolean;
  /** Haftalık özet açıksa günü ve saati ("Pazartesi 09.00"); yazılar tek tek duyuruluyorsa boş. */
  digest?: string | null;
  seo: SeoContext;
  /** Sitenin dilleri (adminLanguages): varsayılan dil ilk, kapalı diller de (çeviri önceden hazırlanabilsin). */
  languages: AdminLanguage[];
  /** Dil başına yazıların adresi, sunucuda path(l, 'posts') ile: /yazilar · /en/posts */
  paths: Record<Locale, string>;
}) {
  const codes = useMemo(() => languages.map((l) => l.code), [languages]);
  const tabKey = useRef<string | null>(null);
  // Yalnızca tarayıcıda çağrılır (etkiler ve olay işleyicileri): sunucu çiziminde sessionStorage yok.
  const backupKey = useCallback((pid: number | null) => (pid ? `yazi-yedek:${pid}` : (tabKey.current ??= tabBackupKey())), []);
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
  // Varsayılan dildeki metin kendisinden sonra değiştiği için gözden geçirilmesi gereken çeviriler.
  const [stale, setStale] = useState<Locale[]>(initial.stale ?? []);
  const [announceAfter, setAnnounceAfter] = useState(initial.announceAfter);
  const [previewToken, setPreviewToken] = useState(initial.previewToken);
  const trashed = Boolean(initial.deletedAt);
  // Varsayılan dilde metin yoksa ilk yazılmış dille açılır.
  const [locale, setLocale] = useState<Locale>(() => (initial.drafts[DEFAULT_LOCALE] ? DEFAULT_LOCALE : codes.find((l) => initial.drafts[l]) ?? codes[0] ?? DEFAULT_LOCALE));
  // Çeviri görünümünde yanda kaynak olarak gösterilen dil.
  const [source, setSource] = useState<Locale>(DEFAULT_LOCALE);
  const [mode, setMode] = useState<Mode>('write');
  // Yeni yazı yalnızca başlık ve metinle açılır (yazmaya odaklanmak için); panel tek tıkla ya da tarihle gelindiyse açıktır.
  const [showSettings, setShowSettings] = useState(Boolean(initial.id || initial.publishedAt));
  // Ayar panelinin açık bölümü; son seçilen hatırlanır (açılışta sunucu çizimiyle aynı başlasın diye sonradan okunur).
  const [settingsTab, setSettingsTabState] = useState<SettingsTab>('yazi');
  useEffect(() => {
    const t = localStorage.getItem('yazi-ayar-bolumu');
    if (t === 'yazi' || t === 'yayin' || t === 'seo') setSettingsTabState(t);
  }, []);
  const setSettingsTab = (t: SettingsTab) => {
    setSettingsTabState(t);
    localStorage.setItem('yazi-ayar-bolumu', t);
  };
  // Odak modu: yan menü, ayarlar ve dil sekmeleri gizlenir; imleç satırı ekranın ortasında kalır.
  const [zen, setZen] = useState(false);
  // Dar ekranda tek sütun vardır: yazı, önizleme ve ayarlar arasında bu sekmeyle geçilir (geniş ekranda etkisizdir).
  const [narrowView, setNarrowView] = useState<'write' | 'preview' | 'settings'>('write');
  const [upload, setUpload] = useState<{ file: File; purpose: 'body' | 'cover'; insert?: (md: string) => void } | null>(null);
  const [library, setLibrary] = useState<{ purpose: 'body' | 'cover' | 'social'; insert?: (md: string) => void } | null>(null);
  const [templates, setTemplates] = useState<{ insert: (md: string) => void } | null>(null);
  const [confirmTrash, setConfirmTrash] = useState(false);
  const [confirmPurge, setConfirmPurge] = useState(false);
  // Pencere açılırken yazının zamanlanmış mı yayında mı olduğu saklanır: kayıttan sonra kapanırken metin değişmesin.
  const [confirmUnpublish, setConfirmUnpublish] = useState<false | 'scheduled' | 'live'>(false);
  const [checking, setChecking] = useState(false);
  const [restore, setRestore] = useState<{ state: State; at: number; where: 'browser' | 'server'; key?: string } | null>(null);
  const [showRevisions, setShowRevisions] = useState(false);
  // Yayındaki yazının sunucuda saklanan (henüz yayına alınmamış) değişiklikleri.
  const [pendingAt, setPendingAt] = useState<Date | null>(null);
  // Yapay zekâ: çevrilen dil ve öneri penceresi.
  const [translating, setTranslating] = useState<Locale | null>(null);
  const [confirmTranslate, setConfirmTranslate] = useState<{ from: Locale; to: Locale } | null>(null);
  const [suggest, setSuggest] = useState<{ open: boolean; loading: boolean; error: string; data: AiSuggestions | null; locale: Locale }>({ open: false, loading: false, error: '', data: null, locale: DEFAULT_LOCALE });
  const areas = useRef<Record<Locale, HTMLTextAreaElement | null>>({});
  const previewBox = useRef<HTMLDivElement>(null);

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
  const pubIssue = publishProblem(state, languages);
  const uploading = codes.some((l) => UPLOADING.test(state.drafts[l]?.body ?? ''));
  const stateRef = useRef(state);
  stateRef.current = state;
  const inflight = useRef(false);

  const save = useCallback(
    async (opts: { patch?: Partial<State>; manual?: boolean; force?: boolean } = {}) => {
      if (inflight.current || trashed) return false;
      // Yama (örn. "Yayımla") kayıt başarılı olana dek duruma işlenmez: istek başarısız olursa yazı
      // tarayıcıda "yayında" kalıp bir sonraki Kaydet'te habersizce yayımlanmasın.
      const next = opts.patch ? { ...stateRef.current, ...opts.patch } : stateRef.current;
      const why = problem(next, languages) ?? (next.status === 'published' ? publishProblem(next, languages) : null);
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
        setStale(snap.stale ?? []);
        setAnnounceAfter(snap.announceAfter);
        setPendingAt(null);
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
          const later = wentLive && isFuture(snap.publishedAt);
          const unscheduled = wentDraft && isFuture(savedPublishedAt);
          toast.success(later ? 'Yazı zamanlandı' : wentLive ? 'Yazı yayımlandı' : unscheduled ? 'Zamanlama kaldırıldı; yazı taslakta' : wentDraft ? 'Yazı yayından kaldırıldı' : 'Kaydedildi');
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
    [id, savedStatus, savedPublishedAt, codes, keyOfState, languages, trashed, backupKey],
  );

  // Taslaklar yazmayı bıraktıktan kısa süre sonra kendiliğinden kaydedilir. Yayındaki yazıda
  // değişiklik siteye hemen yansıyacağı için otomatik kayıt yok; değişiklikler ayrıca saklanır (aşağıda).
  useEffect(() => {
    if (trashed || !dirty || savedStatus !== 'draft' || state.status !== 'draft' || issue || saving || signedOut || conflict) return;
    // Kayıt başarısız olduysa (ağ, sunucu) hemen değil, aralıklı yeniden denenir.
    const t = setTimeout(() => save(), error ? 20_000 : 1500);
    return () => clearTimeout(t);
  }, [key, dirty, savedStatus, state.status, issue, saving, save, error, signedOut, conflict, trashed]);

  // Yayındaki yazının değişiklikleri sunucuda ayrıca saklanır (WordPress'in otomatik kaydı gibi): sitedeki hâli
  // değişmez, ama başka bir cihazdan açınca geri yüklenebilir. "Güncelle" ile silinir.
  useEffect(() => {
    if (trashed || !id || !dirty || savedStatus !== 'published' || signedOut || conflict) return;
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/yonetim/yazi?id=${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'autosave', data: { state: stateRef.current } }) });
        if (res.ok) setPendingAt(new Date((await res.json()).at));
      } catch {
        /* tarayıcı yedeği yeter */
      }
    }, 4000);
    return () => clearTimeout(t);
  }, [key, dirty, id, savedStatus, signedOut, conflict, trashed]);

  // Tarayıcı yedeği: sekme kapanır ya da bağlantı koparsa kaybolmasın.
  useEffect(() => {
    // Henüz yazılmamış yeni yazı yedeklenmez: açılışta boş bir "geri yükle" önerisi çıkmasın.
    if (!dirty || trashed || (!id && !codes.some((l) => hasText(state.drafts[l])))) return;
    const t = setTimeout(() => localStorage.setItem(backupKey(id), JSON.stringify({ state, at: Date.now() })), 400);
    return () => clearTimeout(t);
  }, [key, dirty, id, state, trashed, codes, backupKey]);

  useEffect(() => {
    // Açılışta geri yüklenebilecek iki kaynak: sunucudaki otomatik kayıt (yayındaki yazı) ve tarayıcı yedeği; yenisi önerilir.
    const savedState = keyOf(fromSnapshot(initial, codes), codes);
    let server: { state: State; at: number } | null = null;
    try {
      if (initial.autosave) {
        const b = JSON.parse(initial.autosave.data) as { state: State };
        if (b.state?.drafts && keyOf(b.state, codes) !== savedState) server = { state: b.state, at: new Date(initial.autosave.at).getTime() };
      }
    } catch {
      /* bozuk kayıt yok sayılır */
    }
    let browser: { state: State; at: number; key: string } | null = null;
    // Eski biçimdeki (dil başına ayrı alanlı) ya da bozuk yedek okunmaz.
    const read = (k: string) => {
      try {
        const b = JSON.parse(localStorage.getItem(k) ?? 'null') as { state: State; at: number } | null;
        return b?.state?.drafts && typeof b.at === 'number' ? b : null;
      } catch {
        return null;
      }
    };
    if (initial.id) {
      const k = backupKey(initial.id);
      const b = read(k);
      const newer = b && (!initial.updatedAt || b.at > new Date(initial.updatedAt).getTime());
      if (b && newer && keyOf(b.state, codes) !== savedState) browser = { ...b, key: k };
      else localStorage.removeItem(k);
    } else {
      // Yeni yazı: sekmesi kapanmış ya da kaydedilememiş bir yeni yazının, metni olan en yeni yedeği önerilir.
      // Metni olmayan ve bir aydan eski yedekler temizlenir.
      const old = Date.now() - 30 * 86_400_000;
      for (const k of Object.keys(localStorage)) {
        if (k !== NEW_BACKUP && !k.startsWith(`${NEW_BACKUP}:`)) continue;
        const b = read(k);
        if (!b || b.at < old || !Object.values(b.state.drafts).some(hasText)) {
          localStorage.removeItem(k);
          continue;
        }
        if (!browser || b.at > browser.at) browser = { ...b, key: k };
      }
    }
    const pick = server && (!browser || server.at >= browser.at) ? { ...server, where: 'server' as const } : browser ? { ...browser, where: 'browser' as const } : null;
    if (pick) setRestore(pick);
    // Yalnızca açılışta.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        save({ manual: true });
      }
      // ⌘⇧↵: taslakta yayın öncesi son bakışı açar, yayındaki yazıda değişiklikleri yayına alır.
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key === 'Enter') {
        e.preventDefault();
        if (trashed || saving) return;
        if (savedStatus === 'draft') {
          const why = publishProblem(stateRef.current, languages);
          if (why) toast.error(why);
          else setChecking(true);
        } else if (dirty) save({ manual: true });
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.code === 'KeyF') {
        e.preventDefault();
        setZen((z) => !z);
      }
    };
    const onLeave = (e: BeforeUnloadEvent) => {
      if (dirty || saving || uploading) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('beforeunload', onLeave);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('beforeunload', onLeave);
    };
  }, [dirty, saving, save, savedStatus, trashed, languages, uploading]);

  // Odak modu, yönetim kabuğundaki yan menüyü de gizler (bkz. admin.css .yazi-odak).
  useEffect(() => {
    document.documentElement.classList.toggle('yazi-odak', zen);
    return () => document.documentElement.classList.remove('yazi-odak');
  }, [zen]);

  const setDraft = (l: Locale, patch: Partial<Draft>) => setState((s) => ({ ...s, drafts: { ...s.drafts, [l]: { ...(s.drafts[l] ?? EMPTY), ...patch } } }));
  const setPost = (patch: Partial<State>) => setState((s) => ({ ...s, ...patch }));
  const changeMode = (m: Mode) => {
    setMode(m);
    setShowSettings(m === 'write');
  };

  // Bölünmüş görünümde önizleme, yazı alanındaki konumla birlikte kayar.
  useEffect(() => {
    if (mode !== 'split') return;
    const onScroll = () => {
      const el = areas.current[locale];
      const box = previewBox.current;
      if (!el || !box) return;
      const r = el.getBoundingClientRect();
      const span = r.height - window.innerHeight * 0.6;
      const ratio = span > 0 ? Math.min(1, Math.max(0, -r.top / span)) : 0;
      box.scrollTop = ratio * (box.scrollHeight - box.clientHeight);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [mode, locale]);

  const onUploaded = (img: Uploaded) => {
    if (!upload) return;
    if (upload.purpose === 'cover') setPost({ cover: { id: img.id, url: img.preview, alt: img.alt } });
    else upload.insert?.(`![${img.alt}](${img.url}${img.caption ? ` "${img.caption.replace(/"/g, "'")}"` : ''})`);
    setUpload(null);
  };

  const onPicked = (img: Uploaded) => {
    if (!library) return;
    if (library.purpose === 'cover') setPost({ cover: { id: img.id, url: img.preview, alt: img.alt } });
    else if (library.purpose === 'social') setPost({ socialImage: { id: img.id, url: img.preview, alt: img.alt } });
    else library.insert?.(`![${img.alt.replace(/[[\]]/g, '')}](${img.url})`);
    setLibrary(null);
  };

  /** Markdown dosyasını içe aktarır: boş alanlar dosyadakiyle dolar, gövde varsa sona eklenir. */
  const importFile = (l: Locale) => async (file: File) => {
    try {
      const m = importMarkdown(await file.text());
      const d = stateRef.current.drafts[l] ?? EMPTY;
      setDraft(l, {
        title: d.title || m.title,
        body: d.body.trim() ? `${d.body.trimEnd()}\n\n${m.body}` : m.body,
        excerpt: d.excerpt || m.excerpt,
        tags: d.tags || m.tags,
        series: d.series || m.series,
        ...(!d.slug && m.slug && savedStatus === 'draft' ? { slug: slugify(m.slug), slugTouched: true } : {}),
      });
      const date = m.date ? new Date(m.date) : null;
      // Önbilgideki tarih yalnızca henüz tarihi olmayan taslağa yazılır (eski yazıları taşırken asıl tarih korunsun).
      if (date && !Number.isNaN(date.getTime()) && !stateRef.current.publishedAt && savedStatus === 'draft') setPost({ publishedAt: toInputDate(date, true) });
      toast.success(`“${file.name}” içe aktarıldı`);
    } catch {
      toast.error('Dosya okunamadı.');
    }
  };

  const trash = async () => {
    if (!id) return;
    const res = await fetch(`/api/yonetim/yazi?id=${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'trash' }) });
    if (!res.ok) return toast.error('Yazı çöp kutusuna taşınamadı.');
    localStorage.removeItem(backupKey(id));
    setSavedKey(key);
    // Liste bildirimi "Geri al" ile gösterir; yayındaki yazı geri alınınca yeniden yayına döner.
    sessionStorage.setItem('yazilar-bildirim', JSON.stringify({ text: 'Yazı çöp kutusuna taşındı', undo: { ids: [id], restore: savedStatus === 'published' ? [id] : [] } }));
    location.href = '/yonetim/yazilar';
  };
  const untrash = async () => {
    const res = await fetch(`/api/yonetim/yazi?id=${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'restore' }) });
    if (!res.ok) return toast.error('Geri alınamadı.');
    location.reload();
  };
  const purge = async () => {
    const res = await fetch(`/api/yonetim/yazi?id=${id}`, { method: 'DELETE' });
    if (!res.ok) return toast.error('Yazı silinemedi.');
    location.href = '/yonetim/yazilar?durum=cop';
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
  /** Gönderilmemiş duyuruyu iptal eder; ayar da kapanır (kayıtlı durumla birlikte, yazı kirlenmesin). */
  const cancelAnnounce = async () => {
    try {
      await act({ action: 'cancel-announce' });
      setAnnounceAfter(null);
      setState((s) => ({ ...s, announce: false }));
      setSavedKey((k) => JSON.stringify((JSON.parse(k) as [string, string][]).filter(([f]) => f !== 'announce')));
      toast.success('Duyuru iptal edildi; abonelere e-posta gitmeyecek.');
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const aiCall = async (body: object) => {
    const res = await fetch('/api/yonetim/yz', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || 'Yapay zekâ isteği başarısız oldu.');
    return json;
  };
  const draftForAi = (d: Draft) => ({ title: d.title, body: d.body, excerpt: d.excerpt, tags: d.tags, series: d.series, seoTitle: d.seoTitle, seoDescription: d.seoDescription, socialTitle: d.socialTitle, socialDescription: d.socialDescription });
  /** Kaynak dildeki yazıyı hedef dile çevirir; hedefte metin varsa önce onay sorulur. Önceki metin "Geri al" ile döner. */
  const translate = async (from: Locale, to: Locale, confirmed = false) => {
    const target = stateRef.current.drafts[to] ?? EMPTY;
    if (!confirmed && (target.title.trim() || target.body.trim())) return setConfirmTranslate({ from, to });
    setTranslating(to);
    try {
      const { draft } = await aiCall({ action: 'translate', from, to, draft: draftForAi(stateRef.current.drafts[from] ?? EMPTY) });
      const previous = { ...target };
      setDraft(to, draft);
      const name = languages.find((l) => l.code === to)?.name ?? to;
      toast.success(`${name} çevirisi hazır. Okuyup düzeltmeyi unutmayın.`, { action: { label: 'Geri al', onClick: () => setDraft(to, previous) }, duration: 10_000 });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setTranslating(null);
    }
  };
  const loadSuggestions = async (l: Locale) => {
    setSuggest({ open: true, loading: true, error: '', data: null, locale: l });
    try {
      const { suggestions } = await aiCall({ action: 'suggest', locale: l, draft: draftForAi(stateRef.current.drafts[l] ?? EMPTY) });
      setSuggest((s) => ({ ...s, loading: false, data: suggestions }));
    } catch (e) {
      setSuggest((s) => ({ ...s, loading: false, error: (e as Error).message }));
    }
  };
  const translateButton = (from: Locale, to: Locale) =>
    ai && filled(from) && from !== to ? (
      <button
        type="button"
        onClick={() => translate(from, to)}
        disabled={Boolean(translating)}
        className="flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-60"
        title={`${languages.find((l) => l.code === from)?.name} metni yapay zekâyla çevir`}
      >
        {translating === to ? <Loader2 className="size-3.5 animate-spin" /> : <WandSparkles className="size-3.5" />}
        {translating === to ? 'Çevriliyor…' : `${from.toUpperCase()} → ${to.toUpperCase()} çevir`}
      </button>
    ) : null;

  const cur = state.drafts[locale] ?? EMPTY;
  const postUrl = (l: Locale, slug: string) => `${paths[l]}/${slug}`;
  const seoFor = useCallback(
    (l: Locale, d: Draft) => {
      const slug = d.slugTouched ? d.slug : slugify(d.title) || d.slug;
      const primary = d.focusKeyword.split(',')[0]?.trim().toLocaleLowerCase(l) ?? '';
      return analyzeSeo({
        // Analiz yalnızca Türkçe küçük harf kurallarını ayırır; diğer diller İngilizce gibi işlenir.
        locale: l,
        siteName: seo.names[l] ?? '',
        host: seo.host,
        keyword: d.focusKeyword,
        title: d.title,
        seoTitle: d.seoTitle,
        seoDescription: d.seoDescription,
        excerpt: d.excerpt,
        slug,
        path: `${paths[l]}/${slug}`,
        body: d.body,
        tags: d.tags.split(',').map((t) => t.trim()).filter(Boolean),
        cover: state.cover ? { alt: state.cover.alt } : null,
        titleTemplate: seo.titleTemplate,
        separator: seo.separator,
        usedElsewhere: primary ? seo.focusPool.filter((k) => k.postId !== id && k.locale === l && k.keyword.toLocaleLowerCase(l) === primary).map((k) => k.title) : [],
        measureTitle: measure,
      });
    },
    [seo, paths, state.cover, id, measure],
  );
  const report = useMemo(() => seoFor(locale, cur), [seoFor, locale, cur]);
  const openSeo = () => {
    setZen(false);
    setShowSettings(true);
    setNarrowView('settings');
    setSettingsTab('seo');
    setTimeout(() => document.getElementById('seo-analizi')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  };
  // Kaydedilmiş yazının sitede üretilen paylaşım kartı (taslakta yalnızca yöneticiye görünür).
  const cardUrl = id && savedSlugs[locale] ? `/og${postUrl(locale, savedSlugs[locale])}.png?v=${encodeURIComponent(baseRef.current ?? '')}` : null;

  const scheduled = savedStatus === 'published' && isFuture(savedPublishedAt);
  const badge = trashed
    ? { label: 'Çöp kutusunda', tone: 'var(--destructive)' }
    : savedStatus === 'draft'
      ? { label: id ? 'Taslak' : 'Yeni', tone: 'var(--muted-foreground)' }
      : scheduled
        ? { label: `Zamanlandı · ${shortDate(savedPublishedAt)}`, tone: 'var(--signal)' }
        : { label: 'Yayında', tone: 'var(--read)' };
  const indicator = trashed
    ? 'Düzenlemek için geri alın'
    : saving
      ? 'Kaydediliyor…'
      : error
        ? 'Kaydedilemedi'
        : dirty
          ? issue ?? (savedStatus === 'published' && pubIssue ? pubIssue : null) ?? (savedStatus === 'published' ? (pendingAt ? `Yayına alınmamış değişiklikler · saklandı ${clock(pendingAt)}` : 'Yayına alınmamış değişiklikler') : state.status !== 'draft' ? 'Kaydedilmemiş değişiklikler' : 'Düzenleniyor…')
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
  const areaSetters = useMemo(() => Object.fromEntries(codes.map((l) => [l, (el: HTMLTextAreaElement | null) => void (areas.current[l] = el)])), [codes]);
  const jump = (offset: number) => {
    const el = areas.current[locale];
    if (!el) return;
    el.focus();
    el.setSelectionRange(offset, offset);
    revealCaret(el, offset, true);
  };
  /** Bir dildeki metinde bir yere gider (dil değişirse alan çizildikten sonra); görselse ayar penceresini de açar. */
  const jumpTo = (l: Locale, offset: number, openImage = false) => {
    setZen(false);
    setNarrowView('write');
    if (mode === 'translate' && l !== locale && l !== source) changeMode('write');
    if (mode !== 'translate') setLocale(l);
    setTimeout(() => {
      const el = areas.current[l];
      if (!el) return;
      el.focus();
      el.setSelectionRange(offset, offset);
      revealCaret(el, offset, true);
      if (openImage) el.dispatchEvent(new CustomEvent('gorsel-ayarlari', { detail: { offset } }));
    }, 60);
  };
  /** Eskimiş çeviri uyarısı: kaynak dil sonradan değişti. Yan yana açılır, yeniden çevrilir ya da güncel sayılır. */
  const staleNote = (l: Locale) => {
    if (!stale.includes(l) || l === DEFAULT_LOCALE || !filled(DEFAULT_LOCALE)) return null;
    const src = languages.find((x) => x.code === DEFAULT_LOCALE)?.name ?? DEFAULT_LOCALE;
    const markFresh = async () => {
      try {
        const json = await act({ action: 'translation-fresh', locale: l });
        setStale(json.stale ?? []);
        toast.success('Çeviri güncel sayıldı');
      } catch (e) {
        toast.error((e as Error).message);
      }
    };
    return (
      <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-[color:var(--caution)]/40 bg-[color:var(--caution)]/8 px-3 py-2 text-sm" role="status">
        <span className="min-w-0 flex-1">{src} metin bu çeviriden sonra değişti; çeviriyi gözden geçirin.</span>
        {mode !== 'translate' && (
          <Button size="sm" variant="ghost" onClick={() => { setSource(DEFAULT_LOCALE); setLocale(l); changeMode('translate'); }}>Yan yana aç</Button>
        )}
        {translateButton(DEFAULT_LOCALE, l)}
        <Button size="sm" variant="outline" onClick={markFresh} title="Çeviri kaynağıyla uyumlu; uyarıyı kaldır">Güncel say</Button>
      </div>
    );
  };
  /** "Bir kayıt hakkında yaz": kartı metne yazılır; başlık boşsa kaydın adı, kapak yoksa kaydın görseli gelir. */
  const onRecord = (l: Locale) => (p: LinkPick) => {
    if (!(stateRef.current.drafts[l] ?? EMPTY).title.trim() && p.title) setDraft(l, { title: p.title });
    if (!stateRef.current.cover && p.image) setPost({ cover: { id: p.image.id, url: p.image.url, alt: p.image.alt } });
  };
  const pane = (l: Locale, extra?: { label?: string; autoFocus?: boolean; starter?: boolean }) => (
    <MarkdownPane
      key={l}
      locale={l}
      dir={dirOf(l)}
      draft={state.drafts[l] ?? EMPTY}
      onChange={(p) => setDraft(l, p)}
      onImage={(file, insert) => setUpload({ file, purpose: 'body', insert })}
      onLibrary={(insert) => setLibrary({ purpose: 'body', insert })}
      onImportFile={importFile(l)}
      onTemplate={(insert) => setTemplates({ insert })}
      onArea={areaSetters[l]}
      linkPool={seo.linkPool}
      origin={seo.origin}
      typewriter={zen}
      ai={ai}
      onRecord={onRecord(l)}
      {...extra}
    />
  );

  // --- Yayımlamadan önce son bakış ---
  const willSchedule = isFuture(state.publishedAt);
  // Site içi bağlantılar pencere açılınca sunucuda denetlenir (taslağa, çöpteki ya da olmayan adrese giden bağlantılar).
  const [links, setLinks] = useState<{ loading: boolean; issues: LinkIssue[] }>({ loading: false, issues: [] });
  useEffect(() => {
    if (!checking) return;
    const bodies = codes.map((l) => ({ locale: l, body: stateRef.current.drafts[l]?.body ?? '' })).filter((b) => /\]\(|https?:\/\/|href=/.test(b.body));
    if (!bodies.length) return setLinks({ loading: false, issues: [] });
    const ctrl = new AbortController();
    setLinks({ loading: true, issues: [] });
    fetch('/api/yonetim/baglanti-denetle', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, bodies }), signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : { issues: [] }))
      .then((j: { issues?: LinkIssue[] }) => setLinks({ loading: false, issues: j.issues ?? [] }))
      .catch((e: Error) => e.name !== 'AbortError' && setLinks({ loading: false, issues: [] }));
    return () => ctrl.abort();
    // Yalnızca pencere açılınca.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checking]);
  /** Yönlendirilen bağlantıyı bütün dillerde yeni adresle değiştirir (geri alınabilir). */
  const fixLink = (from: string, to: string) => {
    const before = stateRef.current.drafts;
    setState((s) => ({ ...s, drafts: Object.fromEntries(codes.map((l) => { const d = s.drafts[l] ?? EMPTY; return [l, { ...d, body: replaceLinkTarget(d.body, from, to, seo.origin) }]; })) }));
    toast.success('Bağlantı yeni adresle değiştirildi', { action: { label: 'Geri al', onClick: () => setState((s) => ({ ...s, drafts: before })) }, duration: 10_000 });
  };
  const checks = useMemo<Check[]>(() => {
    if (!checking) return [];
    const out: Check[] = [];
    out.push(willSchedule ? { tone: 'info', label: `${longDate(state.publishedAt)} tarihinde yayımlanacak`, hint: 'O zamana kadar sitede görünmez.' } : { tone: 'good', label: state.publishedAt ? `Yayın tarihi: ${longDate(state.publishedAt)}` : 'Hemen yayımlanacak' });
    if (!newsletter) {
      /* E-bülten pasif: duyuru satırı yok. */
    } else if (state.announce && !notified)
      out.push(subscribers > 0 ? { tone: 'info', label: `${subscribers.toLocaleString('tr-TR')} aboneye e-posta gidecek`, hint: digest ? `Haftalık özetle (${digest}). Özet gidene kadar düzenleyiciden iptal edebilirsiniz.` : 'Yayından yaklaşık 10–15 dakika sonra. O süre içinde düzenleyiciden iptal edebilirsiniz.' } : { tone: 'info', label: 'Henüz abone yok; e-posta gitmeyecek.' });
    else out.push({ tone: 'info', label: notified ? 'Bu yazı abonelere daha önce duyuruldu.' : 'Abonelere duyurulmayacak.' });
    for (const l of languages) {
      const d = state.drafts[l.code] ?? EMPTY;
      if (!d.title.trim()) {
        if (l.enabled) out.push({ tone: 'warn', label: `${l.name} çevirisi yok`, hint: 'Yazı o dilde yayımlanmaz; sonra ekleyebilirsiniz.' });
        continue;
      }
      const r = seoFor(l.code, d);
      const tone = scoreTone(r.score);
      out.push({ tone: tone === 'good' ? 'good' : 'warn', label: `${l.name}: SEO puanı ${r.score} / 100`, hint: tone === 'good' ? undefined : 'Ayrıntılar için ayarlar panelindeki SEO analizine bakın.' });
      if (!d.focusKeyword.trim()) out.push({ tone: 'info', label: `${l.name}: odak anahtar kelime yok` });
      if (d.body.trim().split(/\s+/).length < 150) out.push({ tone: 'warn', label: `${l.name}: metin çok kısa (${d.body.trim() ? d.body.trim().split(/\s+/).length : 0} kelime)` });
      const noAlt = emptyAltImages(d.body);
      if (noAlt.length) out.push({ tone: 'warn', label: `${l.name}: ${noAlt.length} görselin alt metni boş`, hint: 'Görseli göremeyenler ve arama motorları için kısa bir açıklama yazın.', action: { label: 'Göster', run: () => jumpTo(l.code, noAlt[0]!, true) } });
      const blank = emptyHeadings(d.body);
      if (blank.length) out.push({ tone: 'warn', label: `${l.name}: ${blank.length} ara başlık boş`, hint: 'Sitede boş bir başlık ve içindekiler satırı olur.', action: { label: 'Göster', run: () => jumpTo(l.code, blank[0]!) } });
    }
    const many = languages.filter((l) => state.drafts[l.code]?.title.trim()).length > 1;
    const lang = (code: string) => (many ? `${languages.find((l) => l.code === code)?.name ?? code}: ` : '');
    if (links.loading) out.push({ tone: 'info', label: 'Site içi bağlantılar denetleniyor…', pending: true });
    for (const x of links.issues) {
      const name = x.title ? `“${x.title}”` : x.path;
      if (x.state === 'draft') out.push({ tone: 'warn', label: `${lang(x.locale)}Taslaktaki bir yazıya bağlantı: ${name}`, hint: 'O yazı yayımlanana kadar okurlar bulunamadı sayfası görür.' });
      else if (x.state === 'scheduled') out.push({ tone: 'info', label: `${lang(x.locale)}Zamanlanmış bir yazıya bağlantı: ${name}`, hint: 'O yazı yayımlanana kadar bağlantı açılmaz.' });
      else if (x.state === 'trash') out.push({ tone: 'warn', label: `${lang(x.locale)}Çöpteki bir yazıya bağlantı: ${name}`, hint: 'Bağlantıyı kaldırın ya da yazıyı geri alın.' });
      else if (x.state === 'missing') out.push({ tone: 'warn', label: `${lang(x.locale)}Kırık bağlantı: ${x.path}`, hint: 'Bu adres sitede bulunamıyor (404).' });
      else if (x.state === 'redirect') out.push({ tone: 'info', label: `${lang(x.locale)}Yönlendirilen bağlantı: ${x.path}${x.to ? ` → ${x.to}` : ''}`, hint: 'Yeni adresi yazmak okuru bir yönlendirme beklemekten kurtarır.', ...(x.to?.startsWith('/') ? { action: { label: 'Düzelt', run: () => fixLink(x.path, x.to!) } } : {}) });
    }
    if (!state.cover) out.push({ tone: 'warn', label: 'Kapak görseli yok', hint: 'Paylaşım kartı başlıktan üretilir.' });
    else if (!state.cover.alt.trim()) out.push({ tone: 'warn', label: 'Kapak görselinin alt metni boş' });
    if (state.seoNoindex) out.push({ tone: 'warn', label: 'Arama motorlarında gösterilmeyecek (noindex açık)' });
    if (!state.commentsOpen) out.push({ tone: 'info', label: 'Yorumlar kapalı' });
    return out;
    // jumpTo ve fixLink her çizimde yenilenir; denetim listesi yalnızca durum değişince yeniden kurulur.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checking, willSchedule, state, notified, subscribers, newsletter, digest, languages, seoFor, links]);
  const publish = () => {
    const why = publishProblem(stateRef.current, languages);
    if (why) return void toast.error(why);
    setChecking(true);
  };

  const currentTexts = useMemo(
    () => Object.fromEntries(codes.map((l) => {
      const d = state.drafts[l] ?? EMPTY;
      return [l, { title: d.title, body: d.body, excerpt: d.excerpt, tags: d.tags, series: d.series, seoTitle: d.seoTitle, seoDescription: d.seoDescription, focusKeyword: d.focusKeyword } satisfies Current];
    })) as Record<Locale, Current>,
    [codes, state.drafts],
  );
  const previewProps = {
    cover: state.cover?.url ?? null,
    date: state.publishedAt ? longDate(state.publishedAt) : savedStatus === 'published' ? '' : 'Taslak',
    tags: cur.tags.split(',').map((t) => t.trim().toLocaleLowerCase(locale)).filter(Boolean),
  };

  return (
    <>
      {/* Üst çubuk */}
      <div className={cn('sticky top-0 z-20 -mx-4 mb-6 flex h-14 items-center gap-2 border-b bg-background/85 px-4 backdrop-blur-md transition-opacity sm:-mx-6 sm:px-6 lg:top-0 lg:-mx-10 lg:px-10', zen && 'border-transparent opacity-40 hover:opacity-100 focus-within:opacity-100')}>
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
          {/* Boş yazıda puan anlamsız (ve yanıltıcı) olurdu. */}
          {!zen && (cur.title.trim() || cur.body.trim()) && <ScoreBadge score={report.score} onClick={openSeo} />}
          {!zen && (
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
          )}
          <Button variant="ghost" size="icon-sm" className={cn('hidden lg:inline-flex', zen && 'bg-accent')} onClick={() => setZen((z) => !z)} aria-pressed={zen} aria-label="Odak modu" title="Odak modu (⌘⇧F)">
            <Focus />
          </Button>
          {!zen && (
            <Button variant="ghost" size="icon-sm" className={cn('hidden lg:inline-flex', showSettings && 'bg-accent')} onClick={() => setShowSettings((v) => !v)} aria-pressed={showSettings} aria-label="Ayarlar paneli" title="Ayarlar paneli">
              <PanelRight />
            </Button>
          )}
          {id && siteLocale && !trashed && (
            <Button variant="ghost" size="sm" asChild className="hidden sm:inline-flex">
              <a href={postUrl(siteLocale, savedSlugs[siteLocale]!)} target="_blank" rel="noopener">
                <ExternalLink />{savedStatus === 'published' && !scheduled ? 'Sitede gör' : 'Önizle'}
              </a>
            </Button>
          )}
          {trashed ? null : savedStatus === 'draft' ? (
            <>
              {state.status === 'draft' && <Button variant="outline" size="sm" onClick={() => save({ manual: true })} disabled={saving} title="⌘S">Kaydet</Button>}
              <Button size="sm" onClick={publish} disabled={saving || Boolean(issue)} title={pubIssue ?? '⌘⇧↵'}>
                {willSchedule ? 'Zamanla…' : 'Yayımla…'}
              </Button>
            </>
          ) : (
            <Button size="sm" onClick={() => save({ manual: true })} disabled={saving || !dirty} title="⌘S">Güncelle</Button>
          )}
        </div>
      </div>

      {trashed && (
        <div className="mb-5 flex flex-wrap items-center gap-3 rounded-xl border border-destructive/40 bg-destructive/8 px-4 py-3 text-sm" role="alert">
          <Trash2 className="size-4 shrink-0 text-destructive" />
          <span className="flex-1">Bu yazı çöp kutusunda ve sitede görünmüyor. {initial.deletedAt && `${new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long' }).format(new Date(new Date(initial.deletedAt).getTime() + trashDays * 86_400_000))} tarihinde kalıcı olarak silinecek.`}</span>
          <Button size="sm" variant="outline" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => setConfirmPurge(true)}>Kalıcı olarak sil</Button>
          <Button size="sm" onClick={untrash}><RotateCcw />Geri al</Button>
        </div>
      )}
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
      {restore && !trashed && (
        <div className="mb-5 flex flex-wrap items-center gap-3 rounded-xl border border-signal/40 bg-signal/8 px-4 py-3 text-sm">
          <span className="flex-1">
            {restore.where === 'server'
              ? `${clock(new Date(restore.at))} tarihinde saklanmış, yayına alınmamış değişiklikler var.`
              : `Bu tarayıcıda ${clock(new Date(restore.at))} tarihli kaydedilmemiş bir sürüm var.`}
          </span>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              if (restore.key) localStorage.removeItem(restore.key);
              if (restore.where === 'server' && id) void act({ action: 'drop-autosave' }).catch(() => {});
              setRestore(null);
            }}
          >
            Yok say
          </Button>
          <Button
            size="sm"
            onClick={() => {
              // Yarıda kalmış görsel yüklemelerinin yer tutucuları geri gelmez.
              setState({ ...restore.state, drafts: Object.fromEntries(codes.map((l) => { const d = { ...EMPTY, ...(restore.state.drafts[l] ?? {}) }; return [l, { ...d, body: d.body.replace(UPLOADING_ALL, '') }]; })) });
              // Başka bir sekmenin yedeğiyse bundan sonra bu sekmenin anahtarına yazılır.
              if (restore.key && restore.key !== backupKey(id)) localStorage.removeItem(restore.key);
              setRestore(null);
            }}
          >
            Geri yükle
          </Button>
        </div>
      )}
      {newsletter && announceAfter && savedStatus === 'published' && state.announce && !notified && !trashed && (
        <div className="mb-5 flex flex-wrap items-center gap-3 rounded-xl border px-4 py-3 text-sm">
          <span className="flex-1">
            {digest ? 'Yazı haftalık özetle' : 'Abonelere duyuru'} {new Date(announceAfter).getTime() > Date.now() ? `${clock(new Date(announceAfter))} sonrasında` : 'birkaç dakika içinde'} gidecek
            {subscribers > 0 ? ` (${subscribers.toLocaleString('tr-TR')} abone)` : ''}.{digest ? ' Özet o günkü metinle hazırlanır.' : ' Yazıyı güncellemek bekleme süresini yeniden başlatır.'}
          </span>
          <Button size="sm" variant="outline" onClick={cancelAnnounce}>Duyuruyu iptal et</Button>
        </div>
      )}

      {!zen && (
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
      )}

      {narrowView === 'preview' && (
        <div className="lg:hidden"><Preview title={cur.title} body={cur.body} lang={locale} dir={dirOf(locale)} {...previewProps} /></div>
      )}

      <div className={cn('grid gap-8', showSettings && !zen && 'lg:grid-cols-[minmax(0,1fr)_19rem]', trashed && 'pointer-events-none opacity-60')} inert={trashed || undefined}>
        <div className={cn('min-w-0', narrowView !== 'write' && 'hidden lg:block')}>
          {mode !== 'translate' && !zen && (
            <div className="mb-5 flex flex-wrap items-center gap-3">
              <LocaleTabs languages={languages} value={locale} onChange={setLocale} filled={filled} stale={(c) => stale.includes(c)} />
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
              {!filled(locale) && translateButton(codes.find((l) => l !== locale && filled(l)) ?? DEFAULT_LOCALE, locale)}
            </div>
          )}
          {mode !== 'translate' && !zen && staleNote(locale)}
          {mode === 'write' && <div className={cn('mx-auto', zen ? 'max-w-[40rem] pt-[12dvh] pb-[40dvh]' : 'max-w-[46rem]')}>{pane(locale, { autoFocus: !initial.id, starter: true })}</div>}
          {mode === 'split' && (
            <div className="grid gap-8 lg:grid-cols-2">
              {pane(locale, { starter: true })}
              <div className="hidden lg:block"><div className="sticky top-[4.75rem]"><Preview title={cur.title} body={cur.body} lang={locale} dir={dirOf(locale)} {...previewProps} scrolls scrollRef={previewBox} /></div></div>
            </div>
          )}
          {mode === 'translate' && (
            <div className="grid gap-8 lg:grid-cols-2 lg:gap-10">
              <div>
                <div className="mb-4"><LocaleTabs label="Kaynak dil" languages={languages} value={source} onChange={pickSource} filled={filled} stale={(c) => stale.includes(c)} /></div>
                {pane(source)}
              </div>
              <div className="lg:border-l lg:pl-10">
                <div className="mb-4 flex flex-wrap items-center gap-2"><LocaleTabs label="Çeviri dili" languages={languages} value={target} onChange={pickTarget} filled={filled} stale={(c) => stale.includes(c)} />{translateButton(source, target)}</div>
                {staleNote(target)}
                {pane(target)}
              </div>
            </div>
          )}
        </div>

        {!zen && (
          <aside className={cn(narrowView === 'settings' ? 'block' : 'hidden', showSettings ? 'lg:block' : 'lg:hidden')} aria-label="Yazı ayarları">
            <div className="lg:sticky lg:top-[4.75rem] lg:max-h-[calc(100dvh-5.5rem)] lg:overflow-y-auto lg:pb-4">
              <Settings
                tab={settingsTab}
                onTab={setSettingsTab}
                status={state.status}
                onUnpublish={savedStatus === 'published' ? () => setConfirmUnpublish(scheduled ? 'scheduled' : 'live') : undefined}
                scheduledFor={scheduled ? longDate(savedPublishedAt) : undefined}
                publishedAt={state.publishedAt}
                commentsOpen={state.commentsOpen}
                featured={state.featured}
                announce={state.announce}
                newsletter={newsletter}
                digest={digest}
                seoNoindex={state.seoNoindex}
                notified={notified}
                cover={state.cover}
                tagPool={tagPool}
                seriesPool={seriesPool}
                outline={cur.body.trim() ? <Outline body={cur.body} onJump={jump} /> : undefined}
                onSuggest={ai ? () => loadSuggestions(locale) : undefined}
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
                onDelete={id ? () => setConfirmTrash(true) : undefined}
                onRevisions={id ? () => setShowRevisions(true) : undefined}
              />
            </div>
          </aside>
        )}
      </div>

      {id && (
        <Revisions
          postId={id}
          open={showRevisions}
          onOpenChange={setShowRevisions}
          current={currentTexts}
          onRestore={async (l, r) => {
            // Önce sunucudaki o anki metin sürüm olarak saklanır; düzenleyicideki kaydedilmemiş metin de
            // "Geri al" ile döndürülebilir. Böylece geri yükleme hiçbir metni sessizce silmez.
            const was = stateRef.current.drafts[l] ?? EMPTY;
            const previous: Partial<Draft> = { title: was.title, body: was.body, excerpt: was.excerpt, tags: was.tags, series: was.series, seoTitle: was.seoTitle, seoDescription: was.seoDescription, focusKeyword: was.focusKeyword };
            try {
              await act({ action: 'snapshot', locale: l });
            } catch {
              toast.error('O anki metin sürüm olarak saklanamadı; geri yükleme yapılmadı.');
              return;
            }
            const m = r.meta;
            setDraft(l, {
              title: r.title,
              body: r.body,
              ...(m
                ? { excerpt: m.excerpt ?? '', tags: (m.tags ?? []).join(', '), series: m.series ?? '', seoTitle: m.seoTitle ?? '', seoDescription: m.seoDescription ?? '', focusKeyword: m.focusKeyword ?? '' }
                : {}),
            });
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
      <Templates
        open={Boolean(templates)}
        onOpenChange={(v) => !v && setTemplates(null)}
        body={cur.body}
        onPick={(t) => {
          templates?.insert(t.body);
          setTemplates(null);
        }}
      />
      <Suggestions
        open={suggest.open}
        onOpenChange={(v) => setSuggest((s) => ({ ...s, open: v }))}
        loading={suggest.loading}
        error={suggest.error}
        suggestions={suggest.data}
        draft={state.drafts[suggest.locale] ?? EMPTY}
        onApply={(patch) => setDraft(suggest.locale, patch)}
        onRetry={() => loadSuggestions(suggest.locale)}
      />
      <AlertDialog open={Boolean(confirmTranslate)} onOpenChange={(v) => !v && setConfirmTranslate(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Var olan çevirinin üzerine yazılsın mı?</AlertDialogTitle>
            <AlertDialogDescription>Bu dilde zaten metin var. Yapay zekâ çevirisi başlık, metin, özet, etiket ve arama alanlarının yerine geçer; hemen ardından "Geri al" ile eski hâline dönebilirsiniz.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Vazgeç</AlertDialogCancel>
            <AlertDialogAction onClick={() => { if (confirmTranslate) void translate(confirmTranslate.from, confirmTranslate.to, true); setConfirmTranslate(null); }}>Çevir</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <PublishCheck
        open={checking}
        onOpenChange={setChecking}
        title={willSchedule ? 'Zamanlamaya hazır mısınız?' : 'Yayımlamaya hazır mısınız?'}
        description="Son bir bakış. Uyarılar yayımlamayı engellemez."
        checks={checks}
        confirm={willSchedule ? 'Zamanla' : 'Yayımla'}
        onConfirm={() => save({ manual: true, patch: { status: 'published' } })}
      />

      <AlertDialog open={Boolean(confirmUnpublish)} onOpenChange={(v) => !v && setConfirmUnpublish(false)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirmUnpublish === 'scheduled' ? 'Zamanlama kaldırılsın mı?' : 'Yazı yayından kaldırılsın mı?'}</AlertDialogTitle>
            <AlertDialogDescription>
              {confirmUnpublish === 'scheduled'
                ? `Yazı ${longDate(savedPublishedAt)} tarihinde yayımlanmayacak; taslağa döner, tarihi korunur. Düzenleyicideki kaydedilmemiş değişiklikler de taslağa kaydedilir.`
                : 'Yazı taslağa döner ve sitede görünmez. Düzenleyicideki kaydedilmemiş değişiklikler de taslağa kaydedilir. İstediğiniz zaman yeniden yayımlayabilirsiniz.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Vazgeç</AlertDialogCancel>
            <AlertDialogAction onClick={() => save({ manual: true, patch: { status: 'draft' } })}>{confirmUnpublish === 'scheduled' ? 'Zamanlamayı kaldır' : 'Yayından kaldır'}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmTrash} onOpenChange={setConfirmTrash}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Yazı çöp kutusuna taşınsın mı?</AlertDialogTitle>
            <AlertDialogDescription>
              Yazı sitede görünmez{savedStatus === 'published' ? ' ve taslağa döner' : ''}. {trashDays} gün içinde çöp kutusundan geri alabilirsiniz; sonra yorumlarıyla birlikte kalıcı olarak silinir.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Vazgeç</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={trash}>Çöp kutusuna taşı</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmPurge} onOpenChange={setConfirmPurge}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Yazı kalıcı olarak silinsin mi?</AlertDialogTitle>
            <AlertDialogDescription>Yazı, bütün dillerdeki metni, sürümleri ve yorumlarıyla birlikte silinir. Bu işlem geri alınamaz.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Vazgeç</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={purge}>Kalıcı olarak sil</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Toaster position="bottom-center" />
    </>
  );
}
