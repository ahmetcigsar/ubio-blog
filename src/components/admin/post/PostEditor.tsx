import { panelTag, pt } from '@/lib/pt';
import { countWords as wordCount } from '@/lib/words';
import { adm } from '../../../lib/admin-path';
import { timeZone } from '../../../lib/time';
import { mergeSaved } from './merge';
import { api } from '@/components/admin/api';
import { aiRequest } from './ai';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, ArrowLeft, Check as CheckIcon, Columns2, ExternalLink, Focus, Languages, Loader2, PanelRight, PenLine, RotateCcw, Trash2, WandSparkles } from 'lucide-react';
import { toast } from 'sonner';
import type { PostSnapshot, ReviewDraft } from '@/lib/server/admin';
import type { ReviewCategoryOption } from '@/lib/server/reviews';
import type { ReviewConfig } from '@/lib/reviews';
import { ReviewSection } from '../reviews/ReviewSection';
import { fromInputDate, slugify, toInputDate } from '@/lib/format';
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
import { ImageDialog, type Uploaded } from './ImageDialog';
import { LibraryDialog, libraryMarkdown } from './LibraryDialog';
import { MarkdownPane, type Draft, type PaneArea } from './MarkdownPane';
import { Preview } from './Preview';
import { Segmented } from '@/components/admin/ui/segmented';
import { Settings, type Cover, type Locale, type SettingsTab } from './Settings';
import { Revisions, type Current } from './Revisions';
import { ScoreBadge } from './SeoPanel';
import { Outline } from './Outline';
import { DraftNotes, NotesBadge, useDraftNotes } from './DraftNotes';
import { useTextJumps } from './useTextJumps';
import { PublishCheck, type Check } from './PublishCheck';
import { Templates } from './Templates';
import { Suggestions, type AiSuggestions } from './Suggestions';
import { emptyAltImages, emptyHeadings, importMarkdown, replaceLinkTarget } from './editing';
import type { LinkIssue } from '@/lib/server/link-check';
import { analyzeSeo, scoreTone } from '@/lib/seo-analysis';
import { defaultLocale } from '@/lib/locale';
import { EditorSettings, EditorSwitch } from '../EditorSettings';
import { LocaleTabs, type AdminLanguage } from '../LocaleTabs';
import type { IndexState, KeywordRank, LinkTarget, SearchQuery, SeoChange } from './SeoPanel';

/** Düzenleyicinin SEO analizi için sunucudan gelen bilgiler. */
export interface SeoContext {
  host: string;
  /** Sitenin adresi (https://example.com): tam adresle verilen iç bağlantılar da adres değişince güncellenir. */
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
  /** Yazı kategorisi; boşsa kategorisiz. */
  categoryId: number | null;
  /** Kelime hedefi; boşsa yok. */
  wordGoal: number | null;
  /** İnceleme bilgisi; Reviews modülü kapalıyken null (alanlar gösterilmez ve gönderilmez). */
  review: ReviewDraft | null;
  announce: boolean;
  syndicate: boolean;
  /** SEO: yazı dizine girmesin. */
  seoNoindex: boolean;
  cover: Cover | null;
  /** Paylaşım kartı için kapaktan farklı görsel. */
  socialImage: Cover | null;
  /** Dil başına metin; sitenin her dili için bir taslak (boş olabilir). */
  drafts: Record<Locale, Draft>;
}
type Mode = 'write' | 'split' | 'translate';

const EMPTY: Draft = { title: '', slug: '', excerpt: '', body: '', tags: '', series: '', seoTitle: '', seoDescription: '', focusKeyword: '', canonicalUrl: '', socialTitle: '', socialDescription: '', summary: '', newsletterNote: '', reviewItem: '', reviewVerdict: '', reviewPros: '', reviewCons: '', reviewUpdates: '[]', slugTouched: false };

function fromSnapshot(s: PostSnapshot, codes: Locale[]): State {
  const drafts: Record<Locale, Draft> = {};
  for (const l of codes) {
    const d = s.drafts[l];
    drafts[l] = d
      ? { title: d.title, slug: d.slug, excerpt: d.excerpt, body: d.body, tags: d.tags, series: d.series, seoTitle: d.seoTitle, seoDescription: d.seoDescription, focusKeyword: d.focusKeyword, canonicalUrl: d.canonicalUrl, socialTitle: d.socialTitle, socialDescription: d.socialDescription, summary: d.summary ?? '', newsletterNote: d.newsletterNote, reviewItem: d.reviewItem ?? '', reviewVerdict: d.reviewVerdict ?? '', reviewPros: d.reviewPros ?? '', reviewCons: d.reviewCons ?? '', reviewUpdates: d.reviewUpdates ?? '[]', slugTouched: s.status === 'published' || (Boolean(d.title) && d.slug !== slugify(d.title)) }
      : EMPTY;
  }
  return { status: s.status, publishedAt: s.publishedAt, commentsOpen: s.commentsOpen, featured: s.featured, categoryId: s.categoryId ?? null, wordGoal: s.wordGoal ?? null, review: s.review ?? null, announce: s.announce, syndicate: s.syndicate, seoNoindex: s.seoNoindex, cover: s.cover, socialImage: s.socialImage, drafts };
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
    ['categoryId', s.categoryId ? String(s.categoryId) : ''],
    ['wordGoal', s.wordGoal ? String(s.wordGoal) : ''],
  ];
  if (s.commentsOpen) out.push(['commentsOpen', 'on']);
  if (s.featured) out.push(['featured', 'on']);
  if (s.announce) out.push(['announce', 'on']);
  if (s.syndicate) out.push(['syndicate', 'on']);
  if (s.seoNoindex) out.push(['seoNoindex', 'on']);
  // İnceleme alanları yalnızca modül açıkken gider: sunucu `review` alanı gelmeyen kayıtta inceleme bilgisine dokunmaz.
  const r = s.review;
  if (r) {
    const scores = Object.fromEntries(Object.entries(r.scores).sort(([a], [b]) => a.localeCompare(b)));
    out.push(['review', r.on ? 'on' : 'off'], ['reviewCategoryId', r.categoryId ? String(r.categoryId) : ''], ['reviewRating', r.rating ? String(r.rating) : ''], ['reviewScores', JSON.stringify(scores)], ['reviewCreator', r.creator], ['reviewUrl', r.url], ['reviewDisclosure', r.disclosure]);
    // Bağlantılardan yazısı ya da adresi boş olanlar gönderilmez (sunucu da atar).
    const links = r.links.filter((l) => l.label.trim() && l.url.trim());
    const facts = Object.fromEntries(Object.entries(r.facts).filter(([, v]) => v.trim()).sort(([a], [b]) => a.localeCompare(b)));
    out.push(['reviewBadge', r.badge === null ? '' : String(r.badge)], ['reviewFacts', JSON.stringify(facts)], ['reviewLinks', JSON.stringify(links)]);
  }
  for (const l of codes) {
    const d = s.drafts[l] ?? EMPTY;
    if (r) out.push([`reviewItem_${l}`, d.reviewItem ?? ''], [`reviewVerdict_${l}`, d.reviewVerdict ?? ''], [`reviewPros_${l}`, d.reviewPros ?? ''], [`reviewCons_${l}`, d.reviewCons ?? ''], [`reviewUpdates_${l}`, JSON.stringify(cleanUpdates(d.reviewUpdates))]);
    out.push([`title_${l}`, d.title], [`body_${l}`, d.body], [`excerpt_${l}`, d.excerpt], [`tags_${l}`, d.tags], [`series_${l}`, d.series ?? ''], [`slug_${l}`, d.slugTouched ? d.slug : ''], [`seoTitle_${l}`, d.seoTitle], [`seoDescription_${l}`, d.seoDescription], [`focusKeyword_${l}`, d.focusKeyword], [`canonicalUrl_${l}`, d.canonicalUrl], [`socialTitle_${l}`, d.socialTitle], [`socialDescription_${l}`, d.socialDescription], [`summary_${l}`, d.summary ?? ''], [`newsletterNote_${l}`, d.newsletterNote ?? '']);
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
  return languages.some((l) => hasText(s.drafts[l.code])) ? null : pt('Write something to save');
}
/** Yayımlamayı ya da yayındaki yazıyı güncellemeyi engelleyen durum: metni olan her dilde başlık gerekir,
 *  yüklenmekte olan görsel de beklenir. */
function publishProblem(s: State, languages: AdminLanguage[]) {
  if (problem(s, languages)) return pt('Write a title and text to publish');
  for (const l of languages) {
    const d = s.drafts[l.code];
    if (hasText(d) && !d!.title.trim()) return pt('The {name} text has no title', { name: l.name });
  }
  if (languages.some((l) => UPLOADING.test(s.drafts[l.code]?.body ?? ''))) return pt('An image is uploading; wait for it to finish');
  return null;
}

/** Bugünse yalnızca saat, değilse gün ve saat. */
const clock = (d: Date) =>
  new Intl.DateTimeFormat(panelTag(), {
    ...(d.toDateString() === new Date().toDateString() ? {} : { day: 'numeric', month: 'short' }),
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
const longDate = (v: string) => {
  const d = fromInputDate(v);
  return d ? new Intl.DateTimeFormat(panelTag(), { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: timeZone() }).format(d) : '';
};
/** "20 Ara 14:00" (üst çubuk için kısa). */
const shortDate = (v: string) => {
  const d = fromInputDate(v);
  return d ? new Intl.DateTimeFormat(panelTag(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: timeZone() }).format(d) : '';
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

/** Güncelleme notlarından boş olanlar gönderilmez; sıra tarihe göredir (yeni önce). */
function cleanUpdates(raw: string | undefined) {
  try {
    const v = JSON.parse(raw || '[]') as { date?: unknown; text?: unknown }[];
    return Array.isArray(v) ? v.filter((u) => typeof u.text === 'string' && u.text.trim() && typeof u.date === 'string').sort((a, b) => String(b.date).localeCompare(String(a.date))) : [];
  } catch {
    return [];
  }
}

export default function PostEditor({ initial, categories = [], reviewCategories = [], reviewConfig = { scale: 'stars', half: true, overall: 'both', badges: [], levels: [] }, tagPool, seriesPool, subscribers, newsletter = true, digest = null, networks = [], seo, languages, paths, handoff = null, ai = false, trashDays = 30 }: {
  initial: PostSnapshot;
  /** Yazı kategorileri (Yazılar → Kategoriler), panel sırasıyla. */
  categories?: { id: number; title: string }[];
  /** İnceleme kategorileri ve puanın gösterimi (Reviews modülü açıkken; `initial.review` kapalıyken null gelir). */
  reviewCategories?: ReviewCategoryOption[];
  reviewConfig?: ReviewConfig;
  /** Çöp kutusundaki yazı bu kadar gün sonra kalıcı silinir (TRASH_DAYS). */
  trashDays?: number;
  /** Yapay zekâ yardımı açık mı (en az bir sağlayıcının anahtarı tanımlı ve modül açık). */
  ai?: boolean;
  tagPool: Record<Locale, string[]>;
  seriesPool: Record<Locale, string[]>;
  /** Onaylı abone sayısı (yayımlarken "kaç kişiye gidecek"). */
  subscribers: number;
  /** E-bülten modülü etkin mi: pasifken duyuru anahtarı ve bildirimleri gösterilmez. */
  newsletter?: boolean;
  /** Haftalık özet açıksa günü ve saati ("Pazartesi 09.00"); yazılar tek tek duyuruluyorsa boş. */
  digest?: string | null;
  /** Bağlı sosyal ağların adları; yoksa paylaşım anahtarı gösterilmez. */
  networks?: string[];
  seo: SeoContext;
  /** Sitenin dilleri (adminLanguages): varsayılan dil ilk, kapalı diller de (çeviri önceden hazırlanabilsin). */
  languages: AdminLanguage[];
  /** Dil başına yazıların adresi, sunucuda path(l, 'posts') ile: /yazilar · /en/posts */
  paths: Record<Locale, string>;
  /** Medya kütüphanesinden getirilen görseller: metnin sonuna eklenir ya da ilki kapak olur. */
  handoff?: { as: 'body' | 'cover'; images: Uploaded[] } | null;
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
  const [shares, setShares] = useState(initial.shares);
  const [previewToken, setPreviewToken] = useState(initial.previewToken);
  const trashed = Boolean(initial.deletedAt);
  // Varsayılan dilde metin yoksa ilk yazılmış dille açılır.
  const [locale, setLocale] = useState<Locale>(() => (initial.drafts[defaultLocale()] ? defaultLocale() : codes.find((l) => initial.drafts[l]) ?? codes[0] ?? defaultLocale()));
  // Çeviri görünümünde yanda kaynak olarak gösterilen dil.
  const [source, setSource] = useState<Locale>(defaultLocale());
  const [mode, setMode] = useState<Mode>('write');
  // Yeni yazı yalnızca başlık ve metinle açılır (yazmaya odaklanmak için); panel tek tıkla ya da tarihle gelindiyse açıktır.
  const [showSettings, setShowSettings] = useState(Boolean(initial.id || initial.publishedAt || initial.review?.on));
  // Ayar panelinin açık bölümü; son seçilen hatırlanır (açılışta sunucu çizimiyle aynı başlasın diye sonradan okunur).
  const [settingsTab, setSettingsTabState] = useState<SettingsTab>('yazi');
  useEffect(() => {
    // Yeni yazıda panel hep "Yazı" bölümüyle açılır: boş bir yazının SEO önerileri yazmaya başlamadan anlamsızdır.
    if (!initial.id) return;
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
  const [narrowView, setNarrowView] = useState<'write' | 'preview'>('write');
  // Dar ekranda alttan açılan ayarlar.
  const [settingsOpen, setSettingsOpen] = useState(false);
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
  const [suggest, setSuggest] = useState<{ open: boolean; loading: boolean; error: string; data: AiSuggestions | null; locale: Locale }>({ open: false, loading: false, error: '', data: null, locale: defaultLocale() });
  // Dil ve görünüm değişince yazı alanının geri alma geçmişi burada saklanır.
  const [undoMemory] = useState(() => new Map<string, unknown>());
  const areas = useRef<Record<Locale, PaneArea | null>>({});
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
        const res = await fetch(`/api/admin/post${id ? `?id=${id}` : ''}`, { method: 'POST', body: form });
        const json = await res.json().catch(() => ({}));
        if (res.status === 401) {
          setSignedOut(true);
          // Otomatik kayıt sessizdir; sayfanın altındayken de fark edilsin diye bir kez bildirilir.
          if (!opts.manual) toast.error(json.error || pt('Your session has ended.'));
        }
        if (res.status === 409) setConflict(true);
        if (!res.ok) throw new Error(json.error || pt('The post could not be saved.'));
        const snap = json as PostSnapshot;
        setSignedOut(false);
        setConflict(false);
        baseRef.current = snap.updatedAt;
        setNotified(snap.notified);
        setStale(snap.stale ?? []);
        setAnnounceAfter(snap.announceAfter);
        setShares(snap.shares);
        setPendingAt(null);
        if (!id) {
          history.replaceState(null, '', adm(`/posts/${snap.id}`));
          localStorage.removeItem(backupKey(null));
        }
        setId(snap.id);
        setSavedStatus(snap.status);
        setSavedPublishedAt(snap.publishedAt);
        setSavedSlugs(slugsOf(snap));
        setSavedAt(new Date());
        setError('');
        document.title = pt('{v1} — Admin', { v1: codes.map((l) => snap.drafts[l]?.title).find(Boolean) || pt('Post') });
        // Kayıt sürerken yazmaya devam edildiyse sunucunun döndürdüğü değerlerle üzerine yazmayız.
        const now = opts.patch ? { ...stateRef.current, ...opts.patch } : stateRef.current;
        if (keyOfState(now) === requestKey) {
          const merged: State = mergeSaved(now, fromSnapshot(snap, codes), snap.status === 'published', codes, EMPTY);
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
          toast.success(later ? pt('Post scheduled') : wentLive ? pt('Post published') : unscheduled ? pt('Schedule removed; the post is a draft') : wentDraft ? pt('Post unpublished') : pt('Saved'));
        }
        return true;
      } catch (e) {
        const msg = (e as Error).message || pt('The post could not be saved.');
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
        const res = await fetch(`/api/admin/post?id=${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'autosave', data: { state: stateRef.current } }) });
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
    const base = fromSnapshot(initial, codes);
    const savedState = keyOf(base, codes);
    // İnceleme alanı eklenmeden önce ya da modül kapalıyken alınmış yedekte `review` yoktur: kayıtlı değer geçerli sayılır.
    const whole = <B extends { state: State }>(b: B): B => ({ ...b, state: { ...b.state, review: base.review ? (b.state.review ?? base.review) : null } });
    let server: { state: State; at: number } | null = null;
    try {
      if (initial.autosave) {
        const raw = JSON.parse(initial.autosave.data) as { state: State };
        const b = raw.state?.drafts ? whole(raw) : raw;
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
        return b?.state?.drafts && typeof b.at === 'number' ? whole(b) : null;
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
    else applyHandoff();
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
  /** Kütüphaneden getirilen görselleri yazıya ekler (bkz. `handoff`). Geri yüklenebilecek bir sürüm önerilmişse
   *  yanıt beklenir: otomatik kayıt o sürümün üzerine yazmasın. */
  const waiting = useRef(handoff);
  const applyHandoff = () => {
    const h = waiting.current;
    waiting.current = null;
    if (!h?.images.length || trashed) return;
    // Sayfa yenilenince yeniden eklenmesin.
    const url = new URL(location.href);
    url.searchParams.delete('image');
    url.searchParams.delete('as');
    history.replaceState(history.state, '', url);
    const img = h.images[0]!;
    if (h.as === 'cover') setPost({ cover: { id: img.id, url: img.preview, alt: img.alt } });
    else setState((s) => {
      const d = s.drafts[locale] ?? EMPTY;
      return { ...s, drafts: { ...s.drafts, [locale]: { ...d, body: [d.body.trimEnd(), libraryMarkdown(h.images)].filter(Boolean).join('\n\n') } } };
    });
    toast.success(h.as === 'cover' ? pt('Cover image added') : pt('Added to the end of the text'));
  };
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
      const r = el.dom.getBoundingClientRect();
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
    else library.insert?.(libraryMarkdown([img]));
    setLibrary(null);
  };
  /** Birlikte seçilen görseller aynı paragrafa yazılır: sitede galeri olur. */
  const onPickedMany = (imgs: Uploaded[]) => {
    library?.insert?.(libraryMarkdown(imgs));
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
      toast.success(pt('“{name}” imported', { name: file.name }));
    } catch {
      toast.error(pt('The file could not be read.'));
    }
  };

  const trash = async () => {
    if (!id) return;
    const res = await fetch(`/api/admin/post?id=${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'trash' }) });
    if (!res.ok) return toast.error(pt('The post could not be moved to the trash.'));
    localStorage.removeItem(backupKey(id));
    setSavedKey(key);
    // Liste bildirimi "Geri al" ile gösterir; yayındaki yazı geri alınınca yeniden yayına döner.
    sessionStorage.setItem('yazilar-bildirim', JSON.stringify({ text: pt('Post moved to the trash'), undo: { ids: [id], restore: savedStatus === 'published' ? [id] : [] } }));
    location.href = adm('/posts');
  };
  const untrash = async () => {
    const res = await fetch(`/api/admin/post?id=${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'restore' }) });
    if (!res.ok) return toast.error(pt('Could not be undone.'));
    location.reload();
  };
  const purge = async () => {
    const res = await fetch(`/api/admin/post?id=${id}`, { method: 'DELETE' });
    if (!res.ok) return toast.error(pt('The post could not be deleted.'));
    location.href = adm('/posts?status=trash');
  };

  /** Kayıt dışı işlemler (önizleme bağlantısı, çoğaltma). */
  const act = async (body: object) => {
    const json = await api(`/api/admin/post?id=${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, pt('The action could not be completed.'));
    return json;
  };
  const togglePreview = async (on: boolean) => {
    try {
      setPreviewToken((await act({ action: 'preview', on })).previewToken ?? null);
      toast(on ? pt('Preview link created') : pt('Preview link turned off'));
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  const testAnnouncement = async (l: Locale) => {
    try {
      const json = await api('/api/admin/announce', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, locale: l }) }, pt('The test email could not be sent.'));
      toast.success(json.message || pt('Test email sent'));
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  const duplicate = async () => {
    try {
      const json = await act({ action: 'duplicate' });
      location.href = adm(`/posts/${json.id}`);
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
      toast.success(pt('Announcement cancelled; subscribers will not get an email.'));
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const aiCall = (body: object) => aiRequest<any>(body);
  const draftForAi = (d: Draft) => ({ title: d.title, body: d.body, excerpt: d.excerpt, tags: d.tags, series: d.series, seoTitle: d.seoTitle, seoDescription: d.seoDescription, socialTitle: d.socialTitle, socialDescription: d.socialDescription, summary: d.summary ?? '' });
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
      toast.success(pt('The {name} translation is ready. Remember to read and correct it.', { name }), { action: { label: pt('Undo'), onClick: () => setDraft(to, previous) }, duration: 10_000 });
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
        title={pt('Translate the {name} text with AI', { name: languages.find((l) => l.code === from)?.name })}
      >
        {translating === to ? <Loader2 className="size-3.5 animate-spin" /> : <WandSparkles className="size-3.5" />}
        {translating === to ? pt('Translating…') : pt('Translate {from} → {to}', { from: from.toUpperCase(), to: to.toUpperCase() })}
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
        summary: d.summary ?? '',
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
  const notes = useDraftNotes('post', id, Boolean(previewToken));
  const openNotes = () => {
    setZen(false);
    setShowSettings(true);
    setSettingsOpen(true);
    setSettingsTab('yayin');
  };
  const openSeo = () => {
    setZen(false);
    setShowSettings(true);
    setSettingsOpen(true);
    setSettingsTab('seo');
    setTimeout(() => document.getElementById('seo-analizi')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  };
  // Kaydedilmiş yazının sitede üretilen paylaşım kartı (taslakta yalnızca yöneticiye görünür).
  const cardUrl = id && savedSlugs[locale] ? `/og${postUrl(locale, savedSlugs[locale])}.png?v=${encodeURIComponent(baseRef.current ?? '')}` : null;

  const scheduled = savedStatus === 'published' && isFuture(savedPublishedAt);
  const badge = trashed
    ? { label: pt('In the trash'), tone: 'var(--destructive)' }
    : savedStatus === 'draft'
      ? { label: id ? pt('Draft') : pt('New'), tone: 'var(--muted-foreground)' }
      : scheduled
        ? { label: pt('Scheduled · {savedPublishedAt}', { savedPublishedAt: shortDate(savedPublishedAt) }), tone: 'var(--info)' }
        : { label: pt('Published'), tone: 'var(--success)' };
  const indicator = trashed
    ? pt('Restore it to edit')
    : saving
      ? pt('Saving…')
      : error
        ? pt('Not saved')
        : dirty
          ? issue ?? (savedStatus === 'published' && pubIssue ? pubIssue : null) ?? (savedStatus === 'published' ? (pendingAt ? pt('Unpublished changes · kept {pendingAt}', { pendingAt: clock(pendingAt) }) : pt('Unpublished changes')) : state.status !== 'draft' ? pt('Unsaved changes') : pt('Editing…'))
          : savedAt
            ? pt('Saved · {savedAt}', { savedAt: clock(savedAt) })
            : pt('Not saved yet');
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
  const areaSetters = useMemo(() => Object.fromEntries(codes.map((l) => [l, (el: PaneArea | null) => void (areas.current[l] = el)])), [codes]);
  /** Yazı alanı dil ya da görünüm değişince yeniden kurulur: hazır olana kadar kısa süre beklenir. */
  const withArea = (l: Locale, fn: (el: PaneArea) => void, tries = 40) => {
    const el = areas.current[l];
    if (el) fn(el);
    else if (tries) setTimeout(() => withArea(l, fn, tries - 1), 50);
  };
  const jump = (offset: number, end = offset) => {
    // Dar ekranda ayarlar metnin üstünü örter ve kapanırken odağı geri alır: önce kapanması beklenir.
    const wait = settingsOpen ? 250 : 0;
    setSettingsOpen(false);
    setNarrowView('write');
    setTimeout(() => withArea(locale, (el) => {
      el.focus();
      el.setSelectionRange(offset, end);
      el.reveal(offset, true);
    }), wait);
  };
  const { onShowCheck, onMove, onRestorePart } = useTextJumps({ locale, body: cur.body, keyword: cur.focusKeyword, ownTitle: !cur.seoTitle.trim(), areas, jump, setBody: (body) => setDraft(locale, { body }) });
  /** Bir dildeki metinde bir yere gider (dil değişirse alan çizildikten sonra); görselse ayar penceresini de açar. */
  const jumpTo = (l: Locale, offset: number, openImage = false) => {
    setZen(false);
    setSettingsOpen(false);
    setNarrowView('write');
    if (mode === 'translate' && l !== locale && l !== source) changeMode('write');
    if (mode !== 'translate') setLocale(l);
    setTimeout(() => withArea(l, (el) => {
      el.focus();
      el.setSelectionRange(offset);
      el.reveal(offset, true);
      if (openImage) el.openImage(offset + 2);
    }), 60);
  };
  /** Eskimiş çeviri uyarısı: kaynak dil sonradan değişti. Yan yana açılır, yeniden çevrilir ya da güncel sayılır. */
  const staleNote = (l: Locale) => {
    if (!stale.includes(l) || l === defaultLocale() || !filled(defaultLocale())) return null;
    const src = languages.find((x) => x.code === defaultLocale())?.name ?? defaultLocale();
    const markFresh = async () => {
      try {
        const json = await act({ action: 'translation-fresh', locale: l });
        setStale(json.stale ?? []);
        toast.success(pt('Translation marked as up to date'));
      } catch (e) {
        toast.error((e as Error).message);
      }
    };
    return (
      <div className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border ton-caution kutu-ton px-3 py-2 text-sm" role="status">
        <span className="min-w-0 flex-1">{pt('The {src} text changed after this translation; review the translation.', { src })}</span>
        {mode !== 'translate' && (
          <Button size="sm" variant="ghost" onClick={() => { setSource(defaultLocale()); setLocale(l); changeMode('translate'); }}>{pt('Open side by side')}</Button>
        )}
        {translateButton(defaultLocale(), l)}
        <Button size="sm" variant="outline" onClick={markFresh} title={pt('The translation matches its source; remove the warning')}>{pt('Mark as up to date')}</Button>
      </div>
    );
  };
  const linkCheck = useMemo(() => ({ id, origin: seo.origin }), [id, seo.origin]);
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
      linkCheck={linkCheck}
      keep={undoMemory}
      notes={notes.notes}
      goal={state.wordGoal}
      typewriter={zen}
      ai={ai}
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
    fetch('/api/admin/link-check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, bodies }), signal: ctrl.signal })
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
    toast.success(pt('Link replaced with the new address'), { action: { label: pt('Undo'), onClick: () => setState((s) => ({ ...s, drafts: before })) }, duration: 10_000 });
  };
  const checks = useMemo<Check[]>(() => {
    if (!checking) return [];
    const out: Check[] = [];
    out.push(willSchedule ? { tone: 'info', label: pt('Will be published on {publishedAt}', { publishedAt: longDate(state.publishedAt) }), hint: pt('Not shown on the site until then.') } : { tone: 'good', label: state.publishedAt ? pt('Publish date: {publishedAt}', { publishedAt: longDate(state.publishedAt) }) : pt('Will be published right away') });
    if (!newsletter) {
      /* E-bülten pasif: duyuru satırı yok. */
    } else if (state.announce && !notified)
      out.push(subscribers > 0 ? { tone: 'info', label: pt('{v1} {v1|subscriber|subscribers} will get an email', { v1: subscribers.toLocaleString(panelTag()) }), hint: digest ? pt('With the digest ({digest}). You can cancel from the editor until the digest is sent.', { digest }) : pt('About 10–15 minutes after publishing. Until then you can cancel from the editor.') } : { tone: 'info', label: pt('No subscribers yet; no email will be sent.') });
    else out.push({ tone: 'info', label: notified ? pt('This post was already announced to subscribers.') : pt('Will not be announced to subscribers.') });
    const toShare = networks.filter((n) => !shares.some((x) => x.network === n && x.state === 'done'));
    if (state.syndicate && toShare.length) out.push({ tone: 'info', label: pt('Will be shared on {networks}', { networks: toShare.join(', ') }), hint: pt('About 10 minutes after publishing. Until then you can switch it off in the post settings.') });
    for (const l of languages) {
      const d = state.drafts[l.code] ?? EMPTY;
      if (!d.title.trim()) {
        if (l.enabled) out.push({ tone: 'warn', label: pt('No {name} translation', { name: l.name }), hint: pt('The post is not published in that language; you can add it later.') });
        continue;
      }
      const r = seoFor(l.code, d);
      const tone = scoreTone(r.score);
      out.push({ tone: tone === 'good' ? 'good' : 'warn', label: pt('{name}: SEO score {score} / 100', { name: l.name, score: r.score }), hint: tone === 'good' ? undefined : pt('See the SEO analysis in the settings panel for details.') });
      if (!d.focusKeyword.trim()) out.push({ tone: 'info', label: pt('{name}: no focus keyword', { name: l.name }) });
      if (wordCount(d.body) < 150) out.push({ tone: 'warn', label: pt('{name}: the text is very short ({body} words)', { name: l.name, body: wordCount(d.body) }) });
      const noAlt = emptyAltImages(d.body);
      if (noAlt.length) out.push({ tone: 'warn', label: pt('{name}: {noAlt} {noAlt|image has|images have} no alt text', { name: l.name, noAlt: noAlt.length }), hint: pt('Write a short description for people who cannot see the image and for search engines.'), action: { label: pt('Show ##verb'), run: () => jumpTo(l.code, noAlt[0]!, true) } });
      const blank = emptyHeadings(d.body);
      if (blank.length) out.push({ tone: 'warn', label: pt('{name}: {blank} empty {blank|heading|headings}', { name: l.name, blank: blank.length }), hint: pt('The site would show an empty heading and an empty line in the contents.'), action: { label: pt('Show ##verb'), run: () => jumpTo(l.code, blank[0]!) } });
    }
    const many = languages.filter((l) => state.drafts[l.code]?.title.trim()).length > 1;
    const lang = (code: string) => (many ? `${languages.find((l) => l.code === code)?.name ?? code}: ` : '');
    if (links.loading) out.push({ tone: 'info', label: pt('Checking links within the site…'), pending: true });
    for (const x of links.issues) {
      const name = x.title ? `“${x.title}”` : x.path;
      if (x.state === 'draft') out.push({ tone: 'warn', label: pt('{locale}Link to a draft post: {name}', { locale: lang(x.locale), name }), hint: pt('Readers see a “not found” page until that post is published.') });
      else if (x.state === 'scheduled') out.push({ tone: 'info', label: pt('{locale}Link to a scheduled post: {name}', { locale: lang(x.locale), name }), hint: pt('The link does not open until that post is published.') });
      else if (x.state === 'trash') out.push({ tone: 'warn', label: pt('{locale}Link to a post in the trash: {name}', { locale: lang(x.locale), name }), hint: pt('Remove the link or restore the post.') });
      else if (x.state === 'missing') out.push({ tone: 'warn', label: pt('{locale}Broken link: {path}', { locale: lang(x.locale), path: x.path }), hint: pt('This address is not found on the site (404).') });
      else if (x.state === 'redirect') out.push({ tone: 'info', label: pt('{locale}Redirected link: {path}{v3}', { locale: lang(x.locale), path: x.path, v3: x.to ? ` → ${x.to}` : '' }), hint: pt('Using the new address saves readers from waiting for a redirect.'), ...(x.to?.startsWith('/') ? { action: { label: pt('Fix'), run: () => fixLink(x.path, x.to!) } } : {}) });
    }
    if (state.review?.on) {
      // İnceleme: puansız inceleme listelerde ve arama sonuçlarında yıldızsız görünür.
      if (!state.review.rating) out.push({ tone: 'warn', label: pt('The review has no rating'), hint: pt('Without a rating the stars are not shown, and search engines get no review data.'), action: { label: pt('Show ##verb'), run: () => { setShowSettings(true); setSettingsTab('yazi'); setSettingsOpen(true); } } });
      if (!state.review.categoryId) out.push({ tone: 'info', label: pt('The review has no review category'), hint: pt('It is listed on the Reviews page, but under no category.') });
      // Kısa hüküm kartlarda ve kutunun başında görünür; yoksa kartta yazının özeti çıkar.
      for (const l of languages) {
        const d = state.drafts[l.code];
        if (d?.title.trim() && !d.reviewVerdict?.trim()) out.push({ tone: 'warn', label: pt('{name}: the review has no short verdict', { name: l.name }), hint: pt('Readers see it first, in the review box and on the review cards.'), action: { label: pt('Show ##verb'), run: () => { setShowSettings(true); setSettingsTab('yazi'); setSettingsOpen(true); } } });
      }
      const cat = reviewCategories.find((c) => c.id === state.review!.categoryId);
      const unscored = cat ? cat.criteria.filter((c) => !state.review!.scores[c.id]).length : 0;
      if (unscored) out.push({ tone: 'info', label: pt('{n} {n|criterion has|criteria have} no score', { n: unscored }), hint: pt('Criteria without a score are left out of the review box.') });
    }
    if (!state.cover) out.push({ tone: 'warn', label: pt('No cover image'), hint: pt('The share card is generated from the title.') });
    else if (!state.cover.alt.trim()) out.push({ tone: 'warn', label: pt('The cover image has no alt text') });
    if (state.seoNoindex) out.push({ tone: 'warn', label: pt('Will not be shown in search engines (noindex is on)') });
    if (!state.commentsOpen) out.push({ tone: 'info', label: pt('Comments are closed') });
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
    date: state.publishedAt ? longDate(state.publishedAt) : savedStatus === 'published' ? '' : pt('Draft'),
    tags: cur.tags.split(',').map((t) => t.trim().toLocaleLowerCase(locale)).filter(Boolean),
  };

  return (
    <>
      {/* Üst çubuk */}
      <div className={cn('sticky top-0 z-20 -mx-4 mb-6 flex h-14 items-center gap-2 border-b bg-background/90 px-4 backdrop-blur-md transition-opacity sm:-mx-6 sm:px-6 lg:top-0 lg:-mx-10 lg:px-10', zen && 'border-transparent opacity-40 hover:opacity-100 focus-within:opacity-100')}>
        <a href={adm('/posts')} className="-ms-1.5 grid size-10 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground sm:ms-0 sm:size-8" aria-label={pt('Back to posts')} title={pt('Posts')}>
          <ArrowLeft className="size-4" />
        </a>
        {/* Dar telefonda durumun yalnızca rengi görünür (adı ipucunda ve ekran okuyucuda): düğmelere yer kalsın. */}
        <span className="flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium max-[419px]:size-6 max-[419px]:justify-center max-[419px]:p-0" style={{ color: badge.tone }} title={badge.label}>
          <span className="size-1.5 rounded-full max-[419px]:size-2" style={{ background: badge.tone }} />
          <span className="max-[419px]:sr-only">{badge.label}</span>
        </span>
        <span className={cn('flex min-w-0 items-center text-xs', error ? 'text-destructive' : 'text-muted-foreground')} role="status" aria-live="polite" title={indicator}>
          {/* Telefonda yer dar: durum yalnızca simgeyle (metni ekran okuyucuya ve dokununca ipucu olarak). */}
          <span className="grid size-6 place-items-center sm:hidden" aria-hidden="true">
            {saving ? <Loader2 className="size-3.5 animate-spin" /> : error ? <AlertCircle className="size-4" /> : dirty ? <span className="size-2 rounded-full bg-caution" /> : savedAt ? <CheckIcon className="size-3.5" /> : null}
          </span>
          <span className="sr-only sm:not-sr-only sm:truncate">
            {saving && <Loader2 className="me-1 inline size-3 animate-spin" />}
            {indicator}
          </span>
        </span>

        <div className="ms-auto flex shrink-0 items-center gap-1.5">
          {/* Boş yazıda puan anlamsız (ve yanıltıcı) olurdu. */}
          {!zen && <NotesBadge state={notes} onOpen={openNotes} className="hidden sm:flex" />}
          {!zen && (cur.title.trim() || cur.body.trim()) && <span className="contents max-[359px]:hidden"><ScoreBadge score={report.score} onClick={openSeo} /></span>}
          {!zen && (
            <div className="me-1 hidden lg:block">
              <Segmented
                label={pt('View')}
                value={mode}
                onChange={changeMode}
                options={[
                  { value: 'write', label: <><PenLine className="size-3.5" /><span className="lg:max-xl:sr-only">{pt('Write')}</span></> },
                  { value: 'split', label: <><Columns2 className="size-3.5" /><span className="lg:max-xl:sr-only">{pt('Preview')}</span></> },
                  ...(codes.length > 1 ? [{ value: 'translate' as const, label: <><Languages className="size-3.5" /><span className="lg:max-xl:sr-only">{pt('Translation')}</span></> }] : []),
                ]}
              />
            </div>
          )}
          <Button variant="ghost" size="icon-sm" className={cn('hidden lg:inline-flex', zen && 'bg-accent')} onClick={() => setZen((z) => !z)} aria-pressed={zen} aria-label={pt('Focus mode')} title={pt('Focus mode (⌘⇧F)')}>
            <Focus />
          </Button>
          {!zen && (
            <Button variant="ghost" size="icon-sm" className={cn('hidden lg:inline-flex', showSettings && 'bg-accent')} onClick={() => setShowSettings((v) => !v)} aria-pressed={showSettings} aria-label={pt('Settings panel')} title={pt('Settings panel')}>
              <PanelRight />
            </Button>
          )}
          {id && siteLocale && !trashed && (
            <Button variant="ghost" size="sm" asChild className="hidden sm:inline-flex">
              {/* Dar masaüstünde (görünüm seçici de çubuktayken) yalnızca simge: çubuk taşmasın. */}
              <a href={postUrl(siteLocale, savedSlugs[siteLocale]!)} target="_blank" rel="noopener" title={savedStatus === 'published' && !scheduled ? pt('View on the site') : pt('Preview ##verb')}>
                <ExternalLink /><span className="lg:max-xl:sr-only">{savedStatus === 'published' && !scheduled ? pt('View on the site') : pt('Preview ##verb')}</span>
              </a>
            </Button>
          )}
          {trashed ? null : savedStatus === 'draft' ? (
            <>
              {state.status === 'draft' && <Button variant="outline" size="sm" onClick={() => save({ manual: true })} disabled={saving} title="⌘S">{pt('Save')}</Button>}
              {/* Eksik varken de tıklanabilir: tıklayınca neyin eksik olduğu söylenir (pasif düğme nedenini yalnızca
                  üstüne gelince gösterirdi; dokunmatik ekranda hiç göstermezdi). */}
              <Button size="sm" onClick={publish} disabled={saving} aria-disabled={Boolean(pubIssue)} className={cn(pubIssue && 'opacity-60')} title={pubIssue ?? '⌘⇧↵'}>
                {willSchedule ? pt('Schedule…') : pt('Publish…')}
              </Button>
            </>
          ) : (
            <Button size="sm" onClick={() => save({ manual: true })} disabled={saving || !dirty} title="⌘S">{pt('Update')}</Button>
          )}
        </div>
      </div>

      {trashed && (
        <div className="mb-5 flex flex-wrap items-center gap-3 rounded-lg border ton-destructive kutu-ton px-4 py-3 text-sm" role="alert">
          <Trash2 className="size-4 shrink-0 text-destructive" />
          <span className="flex-1">{pt('This post is in the trash and is not shown on the site. {v1}', { v1: initial.deletedAt && pt('It will be permanently deleted on {v1}.', { v1: new Intl.DateTimeFormat(panelTag(), { day: 'numeric', month: 'long' }).format(new Date(new Date(initial.deletedAt).getTime() + trashDays * 86_400_000)) }) })}</span>
          <Button size="sm" variant="outline" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => setConfirmPurge(true)}>{pt('Delete permanently')}</Button>
          <Button size="sm" onClick={untrash}><RotateCcw />{pt('Undo')}</Button>
        </div>
      )}
      {signedOut && (
        <div className="mb-5 flex flex-wrap items-center gap-3 rounded-lg border ton-destructive kutu-ton px-4 py-3 text-sm" role="alert">
          <span className="flex-1">{pt('Your session has ended. What you wrote is kept in this browser; sign in from a new tab, then save here.')}</span>
          <Button size="sm" variant="outline" asChild><a href={adm('/login')} target="_blank" rel="noopener">{pt('Sign in')}</a></Button>
          <Button size="sm" onClick={() => save({ manual: true })} disabled={saving}>{pt('Try again')}</Button>
        </div>
      )}
      {conflict && (
        <div className="mb-5 flex flex-wrap items-center gap-3 rounded-lg border ton-destructive kutu-ton px-4 py-3 text-sm" role="alert">
          <span className="flex-1">{pt('This post was changed in another tab or on another device. Refresh the page to see that version (the text here is backed up in the browser), or overwrite it with the one here.')}</span>
          <Button size="sm" variant="outline" onClick={() => location.reload()}>{pt('Refresh the page')}</Button>
          <Button size="sm" onClick={() => save({ manual: true, force: true })} disabled={saving}>{pt('Overwrite')}</Button>
        </div>
      )}
      {restore && !trashed && (
        <div className="mb-5 flex flex-wrap items-center gap-3 rounded-lg border ton-info kutu-ton px-4 py-3 text-sm">
          <span className="flex-1">
            {restore.where === 'server'
              ? pt('There are unpublished changes kept on {v1}.', { v1: clock(new Date(restore.at)) })
              : pt('This browser has an unsaved version from {v1}.', { v1: clock(new Date(restore.at)) })}
          </span>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              if (restore.key) localStorage.removeItem(restore.key);
              if (restore.where === 'server' && id) void act({ action: 'drop-autosave' }).catch(() => {});
              setRestore(null);
              applyHandoff();
            }}
          >
            {pt('Ignore')}
          </Button>
          <Button
            size="sm"
            onClick={() => {
              // Yarıda kalmış görsel yüklemelerinin yer tutucuları geri gelmez.
              setState({ ...restore.state, drafts: Object.fromEntries(codes.map((l) => { const d = { ...EMPTY, ...(restore.state.drafts[l] ?? {}) }; return [l, { ...d, body: d.body.replace(UPLOADING_ALL, '') }]; })) });
              // Başka bir sekmenin yedeğiyse bundan sonra bu sekmenin anahtarına yazılır.
              if (restore.key && restore.key !== backupKey(id)) localStorage.removeItem(restore.key);
              setRestore(null);
              applyHandoff();
            }}
          >
            {pt('Restore')}
          </Button>
        </div>
      )}
      {newsletter && announceAfter && savedStatus === 'published' && state.announce && !notified && !trashed && (
        <div className="mb-5 flex flex-wrap items-center gap-3 rounded-lg border px-4 py-3 text-sm">
          <span className="flex-1">
            {pt('{v1} goes out {v2}{v3}.{v4}', { v1: digest ? pt('The post, with the digest') : pt('Announcement to subscribers'), v2: new Date(announceAfter).getTime() > Date.now() ? pt('after {v1}', { v1: clock(new Date(announceAfter)) }) : pt('within a few minutes'), v3: subscribers > 0 ? pt(' ({n} {n|subscriber|subscribers})', { n: subscribers.toLocaleString(panelTag()) }) : '', v4: digest ? pt(' The digest is prepared with the text as it is that day.') : pt(' Updating the post restarts the waiting time.') })}
          </span>
          <Button size="sm" variant="outline" onClick={cancelAnnounce}>{pt('Cancel the announcement')}</Button>
        </div>
      )}

      <div className={cn('grid gap-8', showSettings && !zen && 'lg:grid-cols-[minmax(0,1fr)_19rem]')}>
        <div className="min-w-0">
          {!zen && (
            // Diller ile (dar ekranda) önizleme ve ayar düğmeleri tek satırdadır.
            <div className={cn('mb-4 flex items-center gap-2 sm:mb-5 sm:gap-3', mode === 'translate' && 'lg:hidden')}>
              {mode !== 'translate' && <div className="min-w-0 overflow-x-auto [scrollbar-width:none]"><LocaleTabs languages={languages} value={locale} onChange={setLocale} filled={filled} stale={(c) => stale.includes(c)} /></div>}
              {mode !== 'translate' && !trashed && !filled(locale) && codes.some(filled) && (
                <button
                  type="button"
                  onClick={() => {
                    // Kaynak olarak yazılmış bir dil seçilir: önce varsayılan dil.
                    setSource(codes.find((l) => l !== locale && filled(l)) ?? defaultLocale());
                    changeMode('translate');
                  }}
                  className="hidden text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline lg:block"
                >
                  {pt('Translate side by side with another language')}
                </button>
              )}
              {mode !== 'translate' && !trashed && !filled(locale) && <div className="max-lg:hidden">{translateButton(codes.find((l) => l !== locale && filled(l)) ?? defaultLocale(), locale)}</div>}
              <NotesBadge state={notes} onOpen={openNotes} className="ms-auto flex sm:hidden [&+div]:ms-0" />
              <EditorSwitch preview={narrowView === 'preview'} onPreview={() => { setNarrowView((v) => (v === 'preview' ? 'write' : 'preview')); window.scrollTo({ top: 0 }); }} onSettings={() => setSettingsOpen(true)} disabled={trashed} />
            </div>
          )}
          {narrowView === 'preview' && (
            <div className="lg:hidden"><Preview title={cur.title} body={cur.body} lang={locale} dir={dirOf(locale)} {...previewProps} /></div>
          )}
          <div className={cn(narrowView === 'preview' && 'hidden lg:block', trashed && 'pointer-events-none opacity-60')} inert={trashed || undefined}>
          {mode !== 'translate' && !zen && !filled(locale) && <div className="mb-4 empty:hidden lg:hidden">{translateButton(codes.find((l) => l !== locale && filled(l)) ?? defaultLocale(), locale)}</div>}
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
                <div className="mb-4"><LocaleTabs label={pt('Source language')} languages={languages} value={source} onChange={pickSource} filled={filled} stale={(c) => stale.includes(c)} /></div>
                {pane(source)}
              </div>
              <div className="lg:border-s lg:ps-10">
                <div className="mb-4 flex flex-wrap items-center gap-2"><LocaleTabs label={pt('Translation language')} languages={languages} value={target} onChange={pickTarget} filled={filled} stale={(c) => stale.includes(c)} />{translateButton(source, target)}</div>
                {staleNote(target)}
                {pane(target)}
              </div>
            </div>
          )}
          </div>
        </div>

        {!zen && (
          <EditorSettings title={pt('Post settings')} open={settingsOpen} onClose={() => setSettingsOpen(false)} docked={showSettings} inert={trashed}>
              <Settings
                tab={settingsTab}
                onTab={setSettingsTab}
                status={state.status}
                onUnpublish={savedStatus === 'published' ? () => setConfirmUnpublish(scheduled ? 'scheduled' : 'live') : undefined}
                scheduledFor={scheduled ? longDate(savedPublishedAt) : undefined}
                publishedAt={state.publishedAt}
                commentsOpen={state.commentsOpen}
                featured={state.featured}
                categoryId={state.categoryId}
                categories={categories}
                review={state.review && (
                  <ReviewSection
                    value={state.review}
                    onChange={(patch) => setState((s) => (s.review ? { ...s, review: { ...s.review, ...patch } } : s))}
                    categories={reviewCategories}
                    texts={cur}
                    onTexts={(patch) => setDraft(locale, patch)}
                    lang={languages.length > 1 ? locale.toUpperCase() : undefined}
                    itemPlaceholder={(locale !== defaultLocale() && state.drafts[defaultLocale()]?.reviewItem?.trim()) || cur.title.trim() || pt('The post’s title')}
                    config={reviewConfig}
                    hasCover={Boolean(state.cover)}
                    onCover={(img) => setPost({ cover: img })}
                  />
                )}
                announce={state.announce}
                newsletter={newsletter}
                digest={digest}
                networks={networks}
                syndicate={state.syndicate}
                shares={shares}
                seoNoindex={state.seoNoindex}
                notified={notified}
                cover={state.cover}
                tagPool={tagPool}
                seriesPool={seriesPool}
                outline={<Outline body={cur.body} onJump={jump} onMove={onMove} goal={state.wordGoal} onGoal={(wordGoal) => setPost({ wordGoal })} />}
                onShowCheck={onShowCheck}
                onSuggest={ai ? () => loadSuggestions(locale) : undefined}
                seo={{ report, siteName: seo.names[locale] ?? '', host: seo.host, cardUrl, stale: dirty, titleTemplate: seo.titleTemplate, separator: seo.separator, linkPool: seo.linkPool, postId: id, queries: seo.queries[locale] ?? [], rank: seo.rank[locale] ?? null, indexed: seo.indexed[locale] ?? null, changes: seo.changes[locale] ?? [] }}
                preview={id ? { origin: seo.origin, token: previewToken, slugs: savedSlugs, live: savedStatus === 'published' && !scheduled, onToggle: togglePreview } : undefined}
                onDuplicate={id ? duplicate : undefined}
                announcement={id ? { previewUrl: (l) => `/api/admin/announce?id=${id}&dil=${l}`, onTest: testAnnouncement } : undefined}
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
                notes={notes.notes.length || previewToken ? <DraftNotes state={notes} locale={locale} locales={codes.length} body={cur.body} onJump={jump} onLocale={setLocale} /> : undefined}
              />
          </EditorSettings>
        )}
      </div>

      {id && (
        <Revisions
          postId={id}
          open={showRevisions}
          onOpenChange={setShowRevisions}
          current={currentTexts}
          locale={locale}
          onRestorePart={(l, old, index) => {
            if (l !== locale) return void toast.error(pt('Open the text in the language of this version first.'));
            if (onRestorePart(old, index) !== null) toast.success(pt('Section restored. You can undo it in the text.'));
          }}
          onRestore={async (l, r) => {
            // Önce sunucudaki o anki metin sürüm olarak saklanır; düzenleyicideki kaydedilmemiş metin de
            // "Geri al" ile döndürülebilir. Böylece geri yükleme hiçbir metni sessizce silmez.
            const was = stateRef.current.drafts[l] ?? EMPTY;
            const previous: Partial<Draft> = { title: was.title, body: was.body, excerpt: was.excerpt, tags: was.tags, series: was.series, seoTitle: was.seoTitle, seoDescription: was.seoDescription, focusKeyword: was.focusKeyword, summary: was.summary ?? '' };
            try {
              await act({ action: 'snapshot', locale: l });
            } catch {
              toast.error(pt('The current text could not be kept as a version, so nothing was restored.'));
              return;
            }
            const m = r.meta;
            setDraft(l, {
              title: r.title,
              body: r.body,
              ...(m
                ? { excerpt: m.excerpt ?? '', tags: (m.tags ?? []).join(', '), series: m.series ?? '', seoTitle: m.seoTitle ?? '', seoDescription: m.seoDescription ?? '', focusKeyword: m.focusKeyword ?? '', summary: m.summary ?? '' }
                : {}),
            });
            setLocale(l);
            setShowRevisions(false);
            toast.success(savedStatus === 'draft' ? pt('Version restored. The previous text is in the version history.') : pt('Version loaded into the editor. Press Update to publish it.'), {
              action: { label: pt('Undo'), onClick: () => setDraft(l, previous) },
              duration: 10_000,
            });
          }}
        />
      )}

      <LibraryDialog open={Boolean(library)} purpose={library?.purpose ?? 'body'} onPick={onPicked} onPickMany={onPickedMany} onCancel={() => setLibrary(null)} />
      <ImageDialog file={upload?.file ?? null} purpose={upload?.purpose ?? 'body'} onDone={onUploaded} onCancel={() => setUpload(null)} ai={ai ? { locale, context: (state.drafts[locale] ?? EMPTY).title } : undefined} />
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
            <AlertDialogTitle>{pt('Overwrite the existing translation?')}</AlertDialogTitle>
            <AlertDialogDescription>{pt('This language already has text. The AI translation replaces the title, text, excerpt, tags and search fields; you can go back right afterwards with “Undo”.')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{pt('Cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={() => { if (confirmTranslate) void translate(confirmTranslate.from, confirmTranslate.to, true); setConfirmTranslate(null); }}>{pt('Translate')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <PublishCheck
        open={checking}
        onOpenChange={setChecking}
        title={willSchedule ? pt('Ready to schedule?') : pt('Ready to publish?')}
        description={pt('One last look. Warnings do not stop you from publishing.')}
        checks={checks}
        confirm={willSchedule ? pt('Schedule') : pt('Publish')}
        onConfirm={() => save({ manual: true, patch: { status: 'published' } })}
      />

      <AlertDialog open={Boolean(confirmUnpublish)} onOpenChange={(v) => !v && setConfirmUnpublish(false)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirmUnpublish === 'scheduled' ? pt('Remove the schedule?') : pt('Unpublish this post?')}</AlertDialogTitle>
            <AlertDialogDescription>
              {confirmUnpublish === 'scheduled'
                ? pt('The post will not be published on {savedPublishedAt}; it becomes a draft and keeps its date. Unsaved changes in the editor are saved to the draft.', { savedPublishedAt: longDate(savedPublishedAt) })
                : pt('The post becomes a draft and disappears from the site. Unsaved changes in the editor are saved to the draft. You can publish it again at any time.')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{pt('Cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={() => save({ manual: true, patch: { status: 'draft' } })}>{confirmUnpublish === 'scheduled' ? pt('Remove schedule') : pt('Unpublish')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmTrash} onOpenChange={setConfirmTrash}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{pt('Move this post to the trash?')}</AlertDialogTitle>
            <AlertDialogDescription>
              {pt('The post disappears from the site{v1}. You can restore it from the trash within {trashDays} days; after that it is permanently deleted with its comments.', { v1: savedStatus === 'published' ? pt(' and becomes a draft') : '', trashDays })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{pt('Cancel')}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={trash}>{pt('Move to the trash')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmPurge} onOpenChange={setConfirmPurge}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{pt('Delete this post permanently?')}</AlertDialogTitle>
            <AlertDialogDescription>{pt('The post is deleted with its text in every language, its versions and its comments. This cannot be undone.')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{pt('Cancel')}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={purge}>{pt('Delete permanently')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

    </>
  );
}
