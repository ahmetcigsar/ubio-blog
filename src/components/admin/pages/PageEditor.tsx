import { panelTag, pt } from '@/lib/pt';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, ArrowLeft, Check as CheckIcon, Columns2, ExternalLink, Languages, Loader2, PanelRight, PenLine, RotateCcw, Trash2, WandSparkles } from 'lucide-react';
import { toast } from 'sonner';
import type { PageSnapshot } from '@/lib/server/page-admin';
import type { LinkIssue } from '@/lib/server/link-check';
import { api, ApiError } from '@/components/admin/api';
import { Button } from '@/components/admin/ui/button';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/admin/ui/alert-dialog';
import { Segmented } from '@/components/admin/ui/segmented';
import { fromInputDate, slugify } from '@/lib/format';
import { defaultLocale, type Locale } from '@/lib/locale';
import { PAGE_TEMPLATES, pageTemplateText, type PageTemplate } from '@/lib/page-templates';
import { analyzeSeo, scoreTone } from '@/lib/seo-analysis';
import { cn } from '@/lib/utils';
import { adm } from '../../../lib/admin-path';
import { timeZone } from '../../../lib/time';
import { EditorSettings, EditorSwitch } from '../EditorSettings';
import { LocaleTabs, type AdminLanguage } from '../LocaleTabs';
import { aiRequest } from '../post/ai';
import { emptyAltImages, emptyHeadings, importMarkdown, replaceLinkTarget } from '../post/editing';
import { ImageDialog, type Uploaded } from '../post/ImageDialog';
import { LibraryDialog, libraryMarkdown } from '../post/LibraryDialog';
import { MarkdownPane, type Draft, type PaneArea } from '../post/MarkdownPane';
import { Outline } from '../post/Outline';
import { DraftNotes, NotesBadge, useDraftNotes } from '../post/DraftNotes';
import { useTextJumps } from '../post/useTextJumps';
import { Preview } from '../post/Preview';
import { PublishCheck, type Check } from '../post/PublishCheck';
import { Revisions, type Current } from '../post/Revisions';
import { ScoreBadge, type IndexState, type KeywordRank, type LinkTarget, type SearchQuery } from '../post/SeoPanel';
import { Suggestions, type AiSuggestions } from '../post/Suggestions';
import { Templates } from '../post/Templates';
import { PageSettings, type PageOptions, type PageTab, type ParentOption } from './PageSettings';
import { PageTemplates } from './PageTemplates';

/** Düzenleyicinin SEO analizi için sunucudan gelen bilgiler. */
export interface PageSeoContext {
  host: string;
  origin: string;
  names: Record<Locale, string>;
  focusPool: { postId: number; locale: Locale; keyword: string; title: string }[];
  linkPool: LinkTarget[];
  queries: Record<Locale, SearchQuery[]>;
  rank: Record<Locale, KeywordRank | null>;
  indexed: Record<Locale, IndexState | null>;
  titleTemplate: string;
  separator: string;
}

interface State extends PageOptions { drafts: Record<Locale, Draft> }
type Mode = 'write' | 'split' | 'translate';

// Metin alanı yazı düzenleyicisiyle ortaktır; sayfada karşılığı olmayan alanlar boş durur ve gönderilmez.
const EMPTY: Draft = { title: '', slug: '', excerpt: '', body: '', tags: '', series: '', seoTitle: '', seoDescription: '', focusKeyword: '', canonicalUrl: '', socialTitle: '', socialDescription: '', slugTouched: false };

function fromSnapshot(s: PageSnapshot, codes: Locale[]): State {
  const drafts = Object.fromEntries(codes.map((l) => {
    const d = s.drafts[l];
    return [l, d ? { ...EMPTY, ...d, slugTouched: s.status === 'published' || (Boolean(d.title) && d.slug !== slugify(d.title)) } : EMPTY];
  }));
  return { publishedAt: s.publishedAt, parentId: s.parentId, kind: s.kind, layout: s.layout, toc: s.toc, showDate: s.showDate, showChildren: s.showChildren, seoNoindex: s.seoNoindex, cover: s.cover, protect: s.hasPassword, password: '', drafts };
}

/** Sunucuya giden gövde; değişiklik takibi de bununla yapılır. */
const payload = (s: State, codes: Locale[]) => ({
  publishedAt: s.publishedAt, parentId: s.parentId, kind: s.kind, layout: s.layout, toc: s.toc, showDate: s.showDate, showChildren: s.showChildren, seoNoindex: s.seoNoindex,
  coverId: s.cover?.id ?? null, coverAlt: s.cover?.alt ?? '', protect: s.protect, password: s.password,
  texts: Object.fromEntries(codes.map((l) => {
    const d = s.drafts[l] ?? EMPTY;
    return [l, { title: d.title, slug: d.slugTouched ? d.slug : '', excerpt: d.excerpt, body: d.body, seoTitle: d.seoTitle, seoDescription: d.seoDescription, focusKeyword: d.focusKeyword }];
  })),
});
const keyOf = (s: State, codes: Locale[]) => JSON.stringify(payload(s, codes));
/** Yedekte ve otomatik kayıtta parola saklanmaz. */
const backup = (s: State): State => ({ ...s, password: '' });

const UPLOADING = /!\[[^\]\n]*\]\(yukleniyor-[a-z0-9]+\)/;
const UPLOADING_ALL = /!\[[^\]\n]*\]\(yukleniyor-[a-z0-9]+\)[ \t]*\n{0,2}/g;
const hasText = (d: Partial<Draft> | undefined) => Boolean(d && ((d.title ?? '').trim() || (d.body ?? '').replace(UPLOADING_ALL, '').trim() || (d.excerpt ?? '').trim()));

const clock = (d: Date) => new Intl.DateTimeFormat(panelTag(), { ...(d.toDateString() === new Date().toDateString() ? {} : { day: 'numeric', month: 'short' }), hour: '2-digit', minute: '2-digit' }).format(d);
const dateText = (v: string, long: boolean) => {
  const d = fromInputDate(v);
  return d ? new Intl.DateTimeFormat(panelTag(), { day: 'numeric', month: long ? 'long' : 'short', ...(long ? { year: 'numeric' as const } : {}), hour: '2-digit', minute: '2-digit', timeZone: timeZone() }).format(d) : '';
};
const isFuture = (v: string) => (fromInputDate(v)?.getTime() ?? 0) > Date.now();
const NEW_BACKUP = 'sayfa-yedek:yeni';

/** Sayfa düzenleyicisi: solda metin, sağda ayarlar; taslak kendiliğinden kaydedilir, yayındaki sayfanın değişiklikleri "Güncelle" ile
 *  siteye geçer (yazı düzenleyicisiyle aynı davranış). */
export default function PageEditor({ initial, parents, languages, roots, seo, ai = false, trashDays = 30, start }: {
  initial: PageSnapshot;
  parents: ParentOption[];
  languages: AdminLanguage[];
  /** Dil başına sitenin kökü: "/" · "/en/" */
  roots: Record<Locale, string>;
  seo: PageSeoContext;
  ai?: boolean;
  trashDays?: number;
  /** Yeni sayfa: adresle seçilen şablon ve üst sayfa (?template=faq, ?parent=12). */
  start?: { template?: string; parentId?: number };
}) {
  const codes = useMemo(() => languages.map((l) => l.code), [languages]);
  const [state, setState] = useState<State>(() => ({ ...fromSnapshot(initial, codes), ...(!initial.id && start?.parentId ? { parentId: start.parentId } : {}) }));
  const [saved, setSaved] = useState(initial);
  const [savedKey, setSavedKey] = useState(() => keyOf(state, codes));
  const [savedAt, setSavedAt] = useState<Date | null>(initial.updatedAt ? new Date(initial.updatedAt) : null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [signedOut, setSignedOut] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [pendingAt, setPendingAt] = useState<Date | null>(null);
  const [restore, setRestore] = useState<{ state: State; at: number; server: boolean } | null>(null);
  const id = saved.id;
  const published = saved.status === 'published';
  const trashed = Boolean(initial.deletedAt);
  const scheduled = published && isFuture(saved.publishedAt);

  const [locale, setLocale] = useState<Locale>(() => (initial.drafts[defaultLocale()] ? defaultLocale() : codes.find((l) => initial.drafts[l]) ?? codes[0] ?? defaultLocale()));
  const [source, setSource] = useState<Locale>(defaultLocale());
  const [mode, setMode] = useState<Mode>('write');
  const [showSettings, setShowSettings] = useState(true);
  const [tab, setTab] = useState<PageTab>('sayfa');
  const [narrowView, setNarrowView] = useState<'write' | 'preview'>('write');
  // Dar ekranda alttan açılan ayarlar.
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [upload, setUpload] = useState<{ file: File; purpose: 'body' | 'cover'; insert?: (md: string) => void } | null>(null);
  const [library, setLibrary] = useState<{ purpose: 'body' | 'cover'; insert?: (md: string) => void } | null>(null);
  const [blocks, setBlocks] = useState<{ insert: (md: string) => void } | null>(null);
  const [ask, setAsk] = useState<'trash' | 'purge' | 'unpublish' | null>(null);
  const [checking, setChecking] = useState(false);
  const [showRevisions, setShowRevisions] = useState(false);
  const [translating, setTranslating] = useState<Locale | null>(null);
  const [confirmTranslate, setConfirmTranslate] = useState<{ from: Locale; to: Locale } | null>(null);
  const [suggest, setSuggest] = useState<{ open: boolean; loading: boolean; error: string; data: AiSuggestions | null; locale: Locale }>({ open: false, loading: false, error: '', data: null, locale: defaultLocale() });
  // Dil ve görünüm değişince yazı alanının geri alma geçmişi burada saklanır.
  const [undoMemory] = useState(() => new Map<string, unknown>());
  const areas = useRef<Record<Locale, PaneArea | null>>({});
  const previewBox = useRef<HTMLDivElement>(null);

  const key = useMemo(() => keyOf(state, codes), [state, codes]);
  const dirty = key !== savedKey;
  const stateRef = useRef(state);
  stateRef.current = state;
  const savedRef = useRef(saved);
  savedRef.current = saved;
  const inflight = useRef(false);
  const cur = state.drafts[locale] ?? EMPTY;
  const filled = (l: Locale) => Boolean(state.drafts[l]?.title.trim());
  const nameOf = (l: Locale) => languages.find((x) => x.code === l)?.name ?? l;
  const dirOf = (l: Locale) => languages.find((x) => x.code === l)?.dir;
  const uploading = codes.some((l) => UPLOADING.test(state.drafts[l]?.body ?? ''));

  /** Kaydı engelleyen eksik. Yayındaki sayfada metni olan her dilin başlığı da gerekir. */
  const problem = useCallback((s: State, live: boolean) => {
    if (!codes.some((l) => hasText(s.drafts[l]))) return pt('Write a title or text to save');
    if (s.protect && !savedRef.current.hasPassword && !s.password.trim()) return pt('Type the password for the page');
    if (s.password.trim() && s.password.trim().length < 4) return pt('The password must be at least 4 characters.');
    if (!live) return null;
    const untitled = codes.find((l) => hasText(s.drafts[l]) && !s.drafts[l]!.title.trim());
    if (untitled) return pt('The {name} text has no title', { name: nameOf(untitled) });
    if (codes.some((l) => UPLOADING.test(s.drafts[l]?.body ?? ''))) return pt('An image is uploading; wait for it to finish');
    return null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [codes]);
  const issue = problem(state, published);
  const pubIssue = problem(state, true);

  const save = useCallback(async (opts: { status?: 'draft' | 'published'; manual?: boolean; force?: boolean } = {}) => {
    if (inflight.current || trashed) return false;
    const now = stateRef.current;
    const pid = savedRef.current.id;
    const status = opts.status ?? savedRef.current.status;
    const why = problem(now, status === 'published');
    if (why) {
      if (opts.manual) toast.error(why);
      return false;
    }
    inflight.current = true;
    setSaving(true);
    const requestKey = keyOf(now, codes);
    const { protect, password, ...body } = payload(now, codes);
    try {
      const json = await api<PageSnapshot & { warnings: string[] }>(`/api/admin/page${pid ? `?id=${pid}` : ''}`, {
        method: 'POST',
        json: { ...body, status, password: protect ? password.trim() || undefined : null, base: pid && !opts.force ? savedRef.current.updatedAt : undefined },
      }, pt('The page could not be saved.'));
      setSignedOut(false);
      setConflict(false);
      setPendingAt(null);
      setError('');
      setSaved(json);
      setSavedAt(new Date());
      setWarnings(json.warnings);
      localStorage.removeItem(pid ? `sayfa-yedek:${pid}` : NEW_BACKUP);
      if (!pid) history.replaceState(null, '', adm(`/pages/${json.id}`));
      document.title = pt('{v1} — Admin', { v1: codes.map((l) => json.drafts[l]?.title).find(Boolean) || pt('Page') });
      const fresh = fromSnapshot(json, codes);
      if (keyOf(stateRef.current, codes) === requestKey) {
        // Sunucunun belirlediği değerler (adres, tarih) alınır; yazılan metin ekrandaki hâliyle kalır.
        const merged: State = { ...now, publishedAt: fresh.publishedAt, cover: now.cover, password: '', drafts: Object.fromEntries(codes.map((l) => {
          const mine = now.drafts[l] ?? EMPTY;
          const theirs = fresh.drafts[l] ?? EMPTY;
          return [l, { ...mine, slug: theirs.slug || mine.slug, slugTouched: json.status === 'published' ? Boolean(theirs.slug) : mine.slugTouched }];
        })) };
        setState(merged);
        setSavedKey(keyOf(merged, codes));
      } else {
        // Kayıt sürerken yazmaya devam edildi: yalnızca gönderilen hâl kayıtlı sayılır.
        setSavedKey(requestKey);
      }
      if (opts.status === 'published') toast.success(isFuture(json.publishedAt) ? pt('Page scheduled') : pt('Page published'), { action: { label: pt('View on the site'), onClick: () => window.open(json.paths[defaultLocale()], '_blank', 'noopener') } });
      else if (opts.status === 'draft') toast.success(pt('Moved to drafts'));
      else if (opts.manual && json.status === 'published') toast.success(pt('Page updated'));
      return true;
    } catch (e) {
      const err = e as ApiError;
      if (err.status === 401) {
        setSignedOut(true);
        if (!opts.manual) toast.error(err.message);
      }
      if (err.status === 409) setConflict(true);
      setError(err.message);
      if (opts.manual) toast.error(err.message);
      return false;
    } finally {
      inflight.current = false;
      setSaving(false);
    }
  }, [codes, problem, trashed]);

  // Taslak, yazmayı bıraktıktan kısa süre sonra kendiliğinden kaydedilir; hata olduysa aralıklı yeniden denenir.
  useEffect(() => {
    if (trashed || !dirty || published || issue || saving || signedOut || conflict) return;
    const t = setTimeout(() => save(), error ? 20_000 : 1500);
    return () => clearTimeout(t);
  }, [key, dirty, published, issue, saving, save, error, signedOut, conflict, trashed]);

  // Yayındaki sayfanın bekleyen değişiklikleri sunucuda ayrıca saklanır; "Güncelle"ye kadar site değişmez.
  useEffect(() => {
    if (trashed || !id || !dirty || !published || signedOut || conflict) return;
    const t = setTimeout(() => {
      api(`/api/admin/page?id=${id}`, { method: 'PATCH', json: { action: 'autosave', data: { state: backup(stateRef.current) } } })
        .then((j) => setPendingAt(new Date(j.at)))
        .catch(() => {});
    }, 4000);
    return () => clearTimeout(t);
  }, [key, dirty, id, published, signedOut, conflict, trashed]);

  // Tarayıcı yedeği: sekme kapanır ya da bağlantı koparsa kaybolmasın.
  useEffect(() => {
    if (!dirty || trashed || !codes.some((l) => hasText(state.drafts[l]))) return;
    const t = setTimeout(() => localStorage.setItem(id ? `sayfa-yedek:${id}` : NEW_BACKUP, JSON.stringify({ state: backup(state), at: Date.now() })), 400);
    return () => clearTimeout(t);
  }, [key, dirty, id, state, trashed, codes]);

  useEffect(() => {
    const base = keyOf(fromSnapshot(initial, codes), codes);
    const read = (raw: string | null | undefined, at?: number) => {
      try {
        const b = JSON.parse(raw ?? 'null') as { state: State; at?: number } | null;
        return b?.state?.drafts && keyOf(b.state, codes) !== base ? { state: b.state, at: at ?? b.at ?? 0 } : null;
      } catch {
        return null;
      }
    };
    const server = initial.autosave ? read(initial.autosave.data, new Date(initial.autosave.at).getTime()) : null;
    const k = initial.id ? `sayfa-yedek:${initial.id}` : NEW_BACKUP;
    let browser = read(localStorage.getItem(k));
    if (!browser || (initial.updatedAt && browser.at <= new Date(initial.updatedAt).getTime())) {
      localStorage.removeItem(k);
      browser = null;
    }
    if (server && (!browser || server.at >= browser.at)) setRestore({ ...server, server: true });
    else if (browser) setRestore({ ...browser, server: false });
    const t = !initial.id && PAGE_TEMPLATES.find((x) => x.key === start?.template);
    if (t) applyTemplate(t);
    // Yalnızca açılışta.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const publish = useCallback(() => {
    const why = problem(stateRef.current, true);
    if (why) toast.error(why);
    else setChecking(true);
  }, [problem]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      if (e.key.toLowerCase() === 's') {
        e.preventDefault();
        void save({ manual: true });
      } else if (e.shiftKey && e.key === 'Enter' && !trashed) {
        e.preventDefault();
        if (!published) publish();
        else if (dirty) void save({ manual: true });
      }
    };
    const onLeave = (e: BeforeUnloadEvent) => {
      if (!trashed && (dirty || saving || uploading)) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('beforeunload', onLeave);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('beforeunload', onLeave);
    };
  }, [dirty, saving, uploading, save, publish, published, trashed]);

  const setOptions = (patch: Partial<PageOptions>) => setState((s) => ({ ...s, ...patch }));
  const setDraft = (l: Locale, patch: Partial<Draft>) => setState((s) => ({ ...s, drafts: { ...s.drafts, [l]: { ...(s.drafts[l] ?? EMPTY), ...patch } } }));
  const changeMode = (m: Mode) => (setMode(m), setShowSettings(m === 'write'));
  const applyTemplate = (t: PageTemplate) => {
    setDraft(locale, { ...pageTemplateText(t.key, locale) });
    // Sayfanın ayarları yalnızca ilk metinle birlikte gelir; ikinci dilde şablon seçmek onları değiştirmez.
    if (!codes.some((l) => hasText(stateRef.current.drafts[l]))) setOptions({ kind: t.kind, layout: t.layout, toc: t.toc, showDate: t.showDate });
  };

  // Bölünmüş görünümde önizleme metinle birlikte kayar.
  useEffect(() => {
    if (mode !== 'split') return;
    const onScroll = () => {
      const el = areas.current[locale];
      const box = previewBox.current;
      if (!el || !box) return;
      const r = el.dom.getBoundingClientRect();
      const span = r.height - window.innerHeight * 0.6;
      box.scrollTop = (span > 0 ? Math.min(1, Math.max(0, -r.top / span)) : 0) * (box.scrollHeight - box.clientHeight);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [mode, locale]);

  const patch = (body: object) => api(`/api/admin/page?id=${id}`, { method: 'PATCH', json: body });
  const attempt = async (fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  const trash = () => attempt(async () => {
    await patch({ action: 'trash' });
    localStorage.removeItem(`sayfa-yedek:${id}`);
    setSavedKey(key);
    sessionStorage.setItem('sayfalar-bildirim', JSON.stringify({ text: pt('Page moved to the trash'), undo: { ids: [id], restore: published ? [id] : [] } }));
    location.href = adm('/pages');
  });
  const purge = () => attempt(async () => {
    await api(`/api/admin/page?id=${id}`, { method: 'DELETE' });
    location.href = adm('/pages?status=trash');
  });
  const untrash = () => attempt(async () => void (await patch({ action: 'restore' }), location.reload()));
  const duplicate = () => attempt(async () => void (location.href = adm(`/pages/${(await patch({ action: 'duplicate' })).id}`)));
  const togglePreview = (on: boolean) => attempt(async () => {
    const { previewToken } = await patch({ action: 'preview', on });
    setSaved((s) => ({ ...s, previewToken }));
    toast(on ? pt('Preview link created') : pt('Preview link turned off'));
  });
  const toggleMenu = (on: boolean) => attempt(async () => {
    const { inMenu } = await patch({ action: 'menu', on });
    setSaved((s) => ({ ...s, inMenu }));
    toast.success(on ? pt('Added to the menu') : pt('Removed from the menu'));
  });

  // --- Yapay zekâ ---
  const forAi = (l: Locale) => {
    const d = stateRef.current.drafts[l] ?? EMPTY;
    return { title: d.title, body: d.body, excerpt: d.excerpt, tags: '', series: '', seoTitle: d.seoTitle, seoDescription: d.seoDescription, socialTitle: '', socialDescription: '', summary: '' };
  };
  const translate = async (from: Locale, to: Locale, confirmed = false) => {
    const previous = stateRef.current.drafts[to] ?? EMPTY;
    if (!confirmed && hasText(previous)) return setConfirmTranslate({ from, to });
    setTranslating(to);
    await attempt(async () => {
      const { draft: x } = await aiRequest<{ draft: Partial<Draft> }>({ action: 'translate', from, to, draft: forAi(from) });
      setDraft(to, { title: x.title ?? '', body: x.body ?? '', excerpt: (x.excerpt ?? '').slice(0, 300), seoTitle: x.seoTitle ?? '', seoDescription: x.seoDescription ?? '' });
      toast.success(pt('The {name} translation is ready. Remember to read and correct it.', { name: nameOf(to) }), { action: { label: pt('Undo'), onClick: () => setDraft(to, previous) }, duration: 10_000 });
    });
    setTranslating(null);
  };
  const loadSuggestions = async (l: Locale) => {
    setSuggest({ open: true, loading: true, error: '', data: null, locale: l });
    try {
      const { suggestions } = await aiRequest<{ suggestions: AiSuggestions }>({ action: 'suggest', locale: l, draft: forAi(l) });
      setSuggest((s) => ({ ...s, loading: false, data: suggestions }));
    } catch (e) {
      setSuggest((s) => ({ ...s, loading: false, error: (e as Error).message }));
    }
  };
  const translateButton = (from: Locale, to: Locale) =>
    ai && filled(from) && from !== to ? (
      <button type="button" onClick={() => translate(from, to)} disabled={Boolean(translating)} title={pt('Translate the {name} text with AI', { name: nameOf(from) })} className="flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-60">
        {translating === to ? <Loader2 className="size-3.5 animate-spin" /> : <WandSparkles className="size-3.5" />}
        {translating === to ? pt('Translating…') : pt('Translate {from} → {to}', { from: from.toUpperCase(), to: to.toUpperCase() })}
      </button>
    ) : null;

  // --- Adres ve SEO ---
  const parent = parents.find((p) => p.id === state.parentId);
  const baseOf = useCallback((l: Locale) => `${roots[l] ?? '/'}${parent ? `${parent.slugs[l] ?? parent.slugs[defaultLocale()]}/` : ''}`, [roots, parent]);
  const [measure, setMeasure] = useState<((s: string) => number) | undefined>(undefined);
  useEffect(() => {
    const ctx = document.createElement('canvas').getContext('2d');
    if (!ctx) return;
    ctx.font = '20px Arial, sans-serif';
    setMeasure(() => (s: string) => ctx.measureText(s).width);
  }, []);
  const seoFor = useCallback((l: Locale, d: Draft) => {
    const slug = d.slugTouched ? d.slug : slugify(d.title) || d.slug;
    const primary = d.focusKeyword.split(',')[0]?.trim().toLocaleLowerCase(l) ?? '';
    return analyzeSeo({
      page: true, locale: l, siteName: seo.names[l] ?? '', host: seo.host, keyword: d.focusKeyword, title: d.title, seoTitle: d.seoTitle, seoDescription: d.seoDescription, excerpt: d.excerpt, slug, path: `${baseOf(l)}${slug}`, body: d.body, tags: [],
      cover: state.cover ? { alt: state.cover.alt } : null, titleTemplate: seo.titleTemplate, separator: seo.separator, measureTitle: measure,
      usedElsewhere: primary ? seo.focusPool.filter((k) => k.postId !== (id ? -id : null) && k.locale === l && k.keyword.toLocaleLowerCase(l) === primary).map((k) => k.title) : [],
    });
  }, [seo, baseOf, state.cover, id, measure]);
  const report = useMemo(() => seoFor(locale, cur), [seoFor, locale, cur]);
  const savedPath = saved.paths[locale] ?? saved.paths[defaultLocale()];

  // --- Yayımlamadan önce son bakış ---
  const willSchedule = isFuture(state.publishedAt);
  const [links, setLinks] = useState<{ loading: boolean; issues: LinkIssue[] }>({ loading: false, issues: [] });
  useEffect(() => {
    if (!checking) return;
    const bodies = codes.map((l) => ({ locale: l, body: stateRef.current.drafts[l]?.body ?? '' })).filter((b) => /\]\(|https?:\/\/|href=/.test(b.body));
    if (!bodies.length) return setLinks({ loading: false, issues: [] });
    const ctrl = new AbortController();
    setLinks({ loading: true, issues: [] });
    api<{ issues?: LinkIssue[] }>('/api/admin/link-check', { method: 'POST', json: { id: id ? -id : null, bodies }, signal: ctrl.signal })
      .then((j) => setLinks({ loading: false, issues: j.issues ?? [] }))
      .catch((e: Error) => e.name !== 'AbortError' && setLinks({ loading: false, issues: [] }));
    return () => ctrl.abort();
  }, [checking, codes, id]);
  const jumpTo = (l: Locale, offset: number, openImage = false, end = offset) => {
    // Dar ekranda ayarlar metnin üstünü örter ve kapanırken odağı geri alır: önce kapanması beklenir.
    const wait = settingsOpen ? 250 : 60;
    setSettingsOpen(false);
    setNarrowView('write');
    if (mode === 'translate') changeMode('write');
    setLocale(l);
    const go = (tries: number) => {
      const el = areas.current[l];
      // Yazı alanı dil değişince yeniden kurulur: hazır olana kadar kısa süre beklenir.
      if (!el) return void (tries && setTimeout(() => go(tries - 1), 50));
      el.focus();
      el.setSelectionRange(offset, end);
      el.reveal(offset, true);
      if (openImage) el.openImage(offset + 2);
    };
    setTimeout(() => go(40), wait);
  };
  const notes = useDraftNotes('page', id, Boolean(saved.previewToken));
  const { onShowCheck, onMove, onRestorePart } = useTextJumps({ locale, body: cur.body, keyword: cur.focusKeyword, ownTitle: !cur.seoTitle.trim(), areas, jump: (from, to) => jumpTo(locale, from, false, to), setBody: (body) => setDraft(locale, { body }) });
  const fixLink = (from: string, to: string) => setState((s) => ({ ...s, drafts: Object.fromEntries(codes.map((l) => { const d = s.drafts[l] ?? EMPTY; return [l, { ...d, body: replaceLinkTarget(d.body, from, to, seo.origin) }]; })) }));
  const checks = useMemo<Check[]>(() => {
    if (!checking) return [];
    const out: Check[] = [willSchedule
      ? { tone: 'info', label: pt('Will be published on {publishedAt}', { publishedAt: dateText(state.publishedAt, true) }), hint: pt('Not shown on the site until then.') }
      : { tone: 'good', label: pt('Will be published right away') }];
    for (const l of languages) {
      const d = state.drafts[l.code] ?? EMPTY;
      if (!d.title.trim()) {
        if (l.enabled) out.push({ tone: 'info', label: pt('No {name} translation', { name: l.name }), hint: pt('The text of another language is shown in that language.') });
        continue;
      }
      const { score } = seoFor(l.code, d);
      const good = scoreTone(score) === 'good';
      out.push({ tone: good ? 'good' : 'warn', label: pt('{name}: SEO score {score} / 100', { name: l.name, score }), hint: good ? undefined : pt('See the SEO analysis in the settings panel for details.') });
      if (!d.body.trim() && !saved.children.length) out.push({ tone: 'warn', label: pt('{name}: the page has no text', { name: l.name }) });
      const noAlt = emptyAltImages(d.body);
      if (noAlt.length) out.push({ tone: 'warn', label: pt('{name}: {noAlt} {noAlt|image has|images have} no alt text', { name: l.name, noAlt: noAlt.length }), hint: pt('Write a short description for people who cannot see the image and for search engines.'), action: { label: pt('Show ##verb'), run: () => jumpTo(l.code, noAlt[0]!, true) } });
      const blank = emptyHeadings(d.body);
      if (blank.length) out.push({ tone: 'warn', label: pt('{name}: {blank} empty {blank|heading|headings}', { name: l.name, blank: blank.length }), hint: pt('The site would show an empty heading and an empty line in the contents.'), action: { label: pt('Show ##verb'), run: () => jumpTo(l.code, blank[0]!) } });
      // Şablonun örnek bağlantısı ya da metni yayına çıkmasın.
      const sample = d.body.indexOf('](https://example.com)');
      if (sample >= 0) out.push({ tone: 'warn', label: pt('{name}: the template’s sample link is still in the text', { name: l.name }), action: { label: pt('Show ##verb'), run: () => jumpTo(l.code, sample) } });
    }
    if (links.loading) out.push({ tone: 'info', label: pt('Checking links within the site…'), pending: true });
    for (const x of links.issues) {
      const name = x.title ? `“${x.title}”` : x.path;
      if (x.state === 'redirect') out.push({ tone: 'info', label: pt('Redirected link: {path}', { path: x.to ? `${x.path} → ${x.to}` : x.path }), ...(x.to?.startsWith('/') ? { action: { label: pt('Fix'), run: () => fixLink(x.path, x.to!) } } : {}) });
      else if (x.state !== 'error') out.push({ tone: 'warn', label: x.state === 'missing' ? pt('Broken link: {name}', { name }) : pt('Link to something that is not on the site yet: {name}', { name }) });
    }
    if (state.cover && !state.cover.alt.trim()) out.push({ tone: 'warn', label: pt('The cover image has no alt text') });
    if (state.protect) out.push({ tone: 'info', label: pt('Visitors will be asked for a password') });
    else if (state.seoNoindex) out.push({ tone: 'warn', label: pt('Will not be shown in search engines (noindex is on)') });
    if (!saved.inMenu && !state.parentId) out.push({ tone: 'info', label: pt('Not in the site menu'), hint: pt('Visitors find it only through links. You can add it under Publishing.') });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checking, willSchedule, state, languages, seoFor, links, saved]);

  // --- Çizim ---
  const badge = trashed
    ? { label: pt('In the trash'), tone: 'var(--destructive)' }
    : !published
      ? { label: id ? pt('Draft') : pt('New'), tone: 'var(--muted-foreground)' }
      : scheduled
        ? { label: pt('Scheduled · {savedPublishedAt}', { savedPublishedAt: dateText(saved.publishedAt, false) }), tone: 'var(--info)' }
        : { label: pt('Published'), tone: 'var(--success)' };
  const indicator = trashed ? pt('Restore it to edit')
    : saving ? pt('Saving…')
      : error ? pt('Not saved')
        : dirty ? issue ?? (published ? (pendingAt ? pt('Unpublished changes · kept {pendingAt}', { pendingAt: clock(pendingAt) }) : pt('Unpublished changes')) : pt('Editing…'))
          : savedAt ? pt('Saved · {savedAt}', { savedAt: clock(savedAt) }) : pt('Not saved yet');
  const target = locale !== source ? locale : (codes.find((l) => l !== source) ?? locale);
  const stale = (l: Locale) => saved.stale.includes(l);
  const staleNote = (l: Locale) => stale(l) && l !== defaultLocale() && (
    <div className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border ton-caution kutu-ton px-3 py-2 text-sm" role="status">
      <span className="min-w-0 flex-1">{pt('The {src} text changed after this translation; review the translation.', { src: nameOf(defaultLocale()) })}</span>
      {mode !== 'translate' && <Button size="sm" variant="ghost" onClick={() => { setSource(defaultLocale()); setLocale(l); changeMode('translate'); }}>{pt('Open side by side')}</Button>}
      {translateButton(defaultLocale(), l)}
      <Button size="sm" variant="outline" onClick={() => attempt(async () => { const j = await patch({ action: 'translation-fresh', locale: l }); setSaved((s) => ({ ...s, stale: j.stale })); })} title={pt('The translation matches its source; remove the warning')}>{pt('Mark as up to date')}</Button>
    </div>
  );
  const linkCheck = useMemo(() => ({ id: id ? -id : null, origin: seo.origin }), [id, seo.origin]);
  const setArea = useMemo(() => Object.fromEntries(codes.map((l) => [l, (el: PaneArea | null) => void (areas.current[l] = el)])), [codes]);
  const importFile = (l: Locale) => async (file: File) => {
    try {
      const m = importMarkdown(await file.text());
      const d = stateRef.current.drafts[l] ?? EMPTY;
      setDraft(l, { title: d.title || m.title, body: d.body.trim() ? `${d.body.trimEnd()}\n\n${m.body}` : m.body, excerpt: d.excerpt || m.excerpt.slice(0, 300) });
      toast.success(pt('“{name}” imported', { name: file.name }));
    } catch {
      toast.error(pt('The file could not be read.'));
    }
  };
  const pane = (l: Locale, extra?: { autoFocus?: boolean }) => (
    <MarkdownPane
      key={l} locale={l} dir={dirOf(l)} draft={state.drafts[l] ?? EMPTY} onChange={(p) => setDraft(l, p)}
      onImage={(file, insert) => setUpload({ file, purpose: 'body', insert })}
      onLibrary={(insert) => setLibrary({ purpose: 'body', insert })}
      onImportFile={importFile(l)} onTemplate={(insert) => setBlocks({ insert })} onArea={setArea[l]} linkPool={seo.linkPool} linkCheck={linkCheck} keep={undoMemory} notes={notes.notes} typewriter={false} ai={ai} {...extra}
    />
  );
  const preview = (scrolls: boolean) => <Preview title={cur.title} body={cur.body} lang={locale} dir={dirOf(locale)} cover={state.cover?.url ?? null} intro={cur.excerpt} scrolls={scrolls} scrollRef={scrolls ? previewBox : undefined} />;
  const views = (wide: boolean) => [
    { value: 'write' as const, label: <><PenLine className="size-3.5" /><span className={cn(wide && 'lg:max-xl:sr-only')}>{pt('Write')}</span></> },
    { value: 'split' as const, label: <><Columns2 className="size-3.5" /><span className={cn(wide && 'lg:max-xl:sr-only')}>{pt('Preview')}</span></> },
    ...(codes.length > 1 ? [{ value: 'translate' as const, label: <><Languages className="size-3.5" /><span className={cn(wide && 'lg:max-xl:sr-only')}>{pt('Translation')}</span></> }] : []),
  ];
  const notice = 'mb-5 flex flex-wrap items-center gap-3 rounded-lg border px-4 py-3 text-sm';
  const texts = useMemo(() => Object.fromEntries(codes.map((l) => {
    const d = state.drafts[l] ?? EMPTY;
    return [l, { title: d.title, body: d.body, excerpt: d.excerpt, tags: '', series: '', seoTitle: d.seoTitle, seoDescription: d.seoDescription, focusKeyword: d.focusKeyword } satisfies Current];
  })) as Record<Locale, Current>, [codes, state.drafts]);

  const openNotes = () => { setShowSettings(true); setTab('yayin'); setSettingsOpen(true); };
  return (
    <>
      <div className="sticky top-0 z-20 -mx-4 mb-6 flex h-14 items-center gap-2 border-b bg-background/90 px-4 backdrop-blur-md sm:-mx-6 sm:px-6 lg:top-0 lg:-mx-10 lg:px-10">
        <a href={adm('/pages')} className="-ms-1.5 grid size-10 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground sm:ms-0 sm:size-8" aria-label={pt('Back to pages')} title={pt('Pages')}><ArrowLeft className="size-4" /></a>
        <span className="flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium max-[419px]:size-6 max-[419px]:justify-center max-[419px]:p-0" style={{ color: badge.tone }} title={badge.label}>
          <span className="size-1.5 rounded-full max-[419px]:size-2" style={{ background: badge.tone }} />
          <span className="max-[419px]:sr-only">{badge.label}</span>
        </span>
        <span className={cn('flex min-w-0 items-center text-xs', error ? 'text-destructive' : 'text-muted-foreground')} role="status" aria-live="polite" title={error || indicator}>
          <span className="grid size-6 place-items-center sm:hidden" aria-hidden="true">
            {saving ? <Loader2 className="size-3.5 animate-spin" /> : error ? <AlertCircle className="size-4" /> : dirty ? <span className="size-2 rounded-full bg-caution" /> : savedAt ? <CheckIcon className="size-3.5" /> : null}
          </span>
          <span className="sr-only sm:not-sr-only sm:truncate">{saving && <Loader2 className="me-1 inline size-3 animate-spin" />}{indicator}</span>
        </span>
        <div className="ms-auto flex shrink-0 items-center gap-1.5">
          <NotesBadge state={notes} onOpen={openNotes} className="hidden sm:flex" />
          {hasText(cur) && <span className="contents max-[359px]:hidden"><ScoreBadge score={report.score} onClick={() => { setShowSettings(true); setTab('seo'); setSettingsOpen(true); }} /></span>}
          <div className="me-1 hidden lg:block"><Segmented label={pt('View')} value={mode} onChange={changeMode} options={views(true)} /></div>
          <Button variant="ghost" size="icon-sm" className={cn('hidden lg:inline-flex', showSettings && 'bg-accent')} onClick={() => setShowSettings((v) => !v)} aria-pressed={showSettings} aria-label={pt('Settings panel')} title={pt('Settings panel')}><PanelRight /></Button>
          {id && !trashed && savedPath && (
            <Button variant="ghost" size="sm" asChild className="hidden sm:inline-flex">
              <a href={savedPath} target="_blank" rel="noopener" title={published && !scheduled ? pt('View on the site') : pt('Preview ##verb')}><ExternalLink /><span className="lg:max-xl:sr-only">{published && !scheduled ? pt('View on the site') : pt('Preview ##verb')}</span></a>
            </Button>
          )}
          {trashed ? null : published ? (
            <Button size="sm" onClick={() => save({ manual: true })} disabled={saving || !dirty} title="⌘S">{pt('Update')}</Button>
          ) : (
            <>
              <Button variant="outline" size="sm" onClick={() => save({ manual: true })} disabled={saving} title="⌘S">{pt('Save')}</Button>
              <Button size="sm" onClick={publish} disabled={saving} aria-disabled={Boolean(pubIssue)} className={cn(pubIssue && 'opacity-60')} title={pubIssue ?? '⌘⇧↵'}>{willSchedule ? pt('Schedule…') : pt('Publish…')}</Button>
            </>
          )}
        </div>
      </div>

      {trashed && (
        <div className={cn(notice, 'ton-destructive kutu-ton')} role="alert">
          <Trash2 className="size-4 shrink-0 text-destructive" />
          <span className="flex-1">{pt('This page is in the trash and is not shown on the site. It will be permanently deleted on {date}.', { date: new Intl.DateTimeFormat(panelTag(), { day: 'numeric', month: 'long' }).format(new Date(new Date(initial.deletedAt!).getTime() + trashDays * 86_400_000)) })}</span>
          <Button size="sm" variant="outline" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => setAsk('purge')}>{pt('Delete permanently')}</Button>
          <Button size="sm" onClick={untrash}><RotateCcw />{pt('Undo')}</Button>
        </div>
      )}
      {signedOut && (
        <div className={cn(notice, 'ton-destructive kutu-ton')} role="alert">
          <span className="flex-1">{pt('Your session has ended. What you wrote is kept in this browser; sign in from a new tab, then save here.')}</span>
          <Button size="sm" variant="outline" asChild><a href={adm('/login')} target="_blank" rel="noopener">{pt('Sign in')}</a></Button>
          <Button size="sm" onClick={() => save({ manual: true })} disabled={saving}>{pt('Try again')}</Button>
        </div>
      )}
      {conflict && (
        <div className={cn(notice, 'ton-destructive kutu-ton')} role="alert">
          <span className="flex-1">{pt('This page was changed in another tab or on another device. Refresh to see that version (the text here is backed up in the browser), or overwrite it with the one here.')}</span>
          <Button size="sm" variant="outline" onClick={() => location.reload()}>{pt('Refresh the page')}</Button>
          <Button size="sm" onClick={() => save({ manual: true, force: true })} disabled={saving}>{pt('Overwrite')}</Button>
        </div>
      )}
      {error && !conflict && !signedOut && <div className={cn(notice, 'ton-destructive kutu-ton')} role="alert">{error}</div>}
      {warnings.map((w) => <div key={w} className={cn(notice, 'ton-caution kutu-ton')} role="status">{w}</div>)}
      {restore && !trashed && (
        <div className={cn(notice, 'ton-info kutu-ton')}>
          <span className="flex-1">{restore.server ? pt('There are unpublished changes kept on {v1}.', { v1: clock(new Date(restore.at)) }) : pt('This browser has an unsaved version from {v1}.', { v1: clock(new Date(restore.at)) })}</span>
          <Button size="sm" variant="outline" onClick={() => {
            if (restore.server && id) void patch({ action: 'drop-autosave' }).catch(() => {});
            else localStorage.removeItem(id ? `sayfa-yedek:${id}` : NEW_BACKUP);
            setRestore(null);
          }}>{pt('Ignore')}</Button>
          <Button size="sm" onClick={() => {
            setState((s) => ({ ...s, ...restore.state, drafts: Object.fromEntries(codes.map((l) => { const d = { ...EMPTY, ...(restore.state.drafts[l] ?? {}) }; return [l, { ...d, body: d.body.replace(UPLOADING_ALL, '') }]; })) }));
            setRestore(null);
          }}>{pt('Restore')}</Button>
        </div>
      )}

      <div className={cn('grid gap-8', showSettings && 'lg:grid-cols-[minmax(0,1fr)_19rem]')}>
        <div className="min-w-0">
          {/* Diller ile (dar ekranda) önizleme ve ayar düğmeleri tek satırdadır. */}
          <div className={cn('mb-4 flex items-center gap-2 sm:mb-5 sm:gap-3', mode === 'translate' && 'lg:hidden')}>
            {mode !== 'translate' && <div className="min-w-0 overflow-x-auto [scrollbar-width:none]"><LocaleTabs languages={languages} value={locale} onChange={setLocale} filled={filled} stale={stale} /></div>}
            {mode !== 'translate' && !trashed && !filled(locale) && <div className="max-lg:hidden">{translateButton(codes.find((l) => l !== locale && filled(l)) ?? defaultLocale(), locale)}</div>}
            <NotesBadge state={notes} onOpen={openNotes} className="ms-auto flex sm:hidden [&+div]:ms-0" />
            <EditorSwitch preview={narrowView === 'preview'} onPreview={() => { setNarrowView((v) => (v === 'preview' ? 'write' : 'preview')); window.scrollTo({ top: 0 }); }} onSettings={() => setSettingsOpen(true)} disabled={trashed} />
          </div>
          {narrowView === 'preview' && <div className="lg:hidden">{preview(false)}</div>}
          <div className={cn(narrowView === 'preview' && 'hidden lg:block', trashed && 'pointer-events-none opacity-60')} inert={trashed || undefined}>
          {mode !== 'translate' && (
            <>
              {!filled(locale) && <div className="mb-4 empty:hidden lg:hidden">{translateButton(codes.find((l) => l !== locale && filled(l)) ?? defaultLocale(), locale)}</div>}
              {staleNote(locale)}
              {!hasText(cur) && !trashed && <PageTemplates onPick={applyTemplate} />}
            </>
          )}
          {mode === 'write' && <div className="mx-auto max-w-[46rem]">{pane(locale, { autoFocus: !initial.id })}</div>}
          {mode === 'split' && (
            <div className="grid gap-8 lg:grid-cols-2">
              {pane(locale)}
              <div className="hidden lg:block"><div className="sticky top-[4.75rem]">{preview(true)}</div></div>
            </div>
          )}
          {mode === 'translate' && (
            <div className="grid gap-8 lg:grid-cols-2 lg:gap-10">
              <div>
                <div className="mb-4"><LocaleTabs label={pt('Source language')} languages={languages} value={source} onChange={(l) => { if (l === target) setLocale(source); setSource(l); }} filled={filled} stale={stale} /></div>
                {pane(source)}
              </div>
              <div className="lg:border-s lg:ps-10">
                <div className="mb-4 flex flex-wrap items-center gap-2"><LocaleTabs label={pt('Translation language')} languages={languages} value={target} onChange={(l) => { if (l === source) setSource(target); setLocale(l); }} filled={filled} stale={stale} />{translateButton(source, target)}</div>
                {staleNote(target)}
                {pane(target)}
              </div>
            </div>
          )}
          </div>
        </div>

        <EditorSettings title={pt('Page settings')} open={settingsOpen} onClose={() => setSettingsOpen(false)} docked={showSettings} inert={trashed}>
            <PageSettings
              tab={tab} onTab={setTab} options={state} onOptions={setOptions} published={published} scheduledFor={scheduled ? dateText(saved.publishedAt, true) : undefined}
              onUnpublish={published ? () => setAsk('unpublish') : undefined}
              locale={locale} languages={languages} onLocale={setLocale} draft={cur} onDraft={(p) => setDraft(locale, p)} base={baseOf(locale)} parents={parents} childPages={saved.children} hasPassword={saved.hasPassword}
              onCoverFile={(file) => setUpload({ file, purpose: 'cover' })} onCoverLibrary={() => setLibrary({ purpose: 'cover' })}
              outline={cur.body.trim() ? <Outline body={cur.body} onJump={(offset) => jumpTo(locale, offset)} onMove={onMove} /> : undefined}
              onShowCheck={onShowCheck}
              menu={{ on: saved.inMenu, disabled: !id, onToggle: toggleMenu }}
              preview={id && (!published || scheduled) ? { url: saved.previewToken && savedPath ? `${seo.origin}${savedPath}?onizleme=${saved.previewToken}` : '', onToggle: togglePreview } : undefined}
              notes={notes.notes.length || saved.previewToken ? <DraftNotes state={notes} locale={locale} locales={codes.length} body={cur.body} onJump={(from, to) => jumpTo(locale, from, false, to)} onLocale={setLocale} /> : undefined}
              onRevisions={id ? () => setShowRevisions(true) : undefined} onDuplicate={id ? duplicate : undefined} onDelete={id ? () => setAsk('trash') : undefined}
              onSuggest={ai ? () => loadSuggestions(locale) : undefined}
              seo={{ report, siteName: seo.names[locale] ?? '', host: seo.host, cardUrl: id && saved.paths[locale] ? `/og${saved.paths[locale]}.png?v=${encodeURIComponent(saved.updatedAt ?? '')}` : null, stale: dirty, titleTemplate: seo.titleTemplate, separator: seo.separator, linkPool: seo.linkPool, pageId: id, queries: seo.queries[locale] ?? [], rank: seo.rank[locale] ?? null, indexed: seo.indexed[locale] ?? null }}
            />
        </EditorSettings>
      </div>

      {id && (
        <Revisions page postId={id} open={showRevisions} onOpenChange={setShowRevisions} current={texts} locale={locale} onRestorePart={(l, old, index) => {
          if (l !== locale) return void toast.error(pt('Open the text in the language of this version first.'));
          if (onRestorePart(old, index) !== null) toast.success(pt('Section restored. You can undo it in the text.'));
        }} onRestore={async (l, r) => {
          const was = stateRef.current.drafts[l] ?? EMPTY;
          try {
            await patch({ action: 'snapshot', locale: l });
          } catch {
            toast.error(pt('The current text could not be kept as a version, so nothing was restored.'));
            return;
          }
          setDraft(l, { title: r.title, body: r.body, ...(r.meta ? { excerpt: r.meta.excerpt ?? '', seoTitle: r.meta.seoTitle ?? '', seoDescription: r.meta.seoDescription ?? '', focusKeyword: r.meta.focusKeyword ?? '' } : {}) });
          setLocale(l);
          setShowRevisions(false);
          toast.success(published ? pt('Version loaded into the editor. Press Update to publish it.') : pt('Version restored. The previous text is in the version history.'), { action: { label: pt('Undo'), onClick: () => setDraft(l, was) }, duration: 10_000 });
        }} />
      )}
      <LibraryDialog open={Boolean(library)} purpose={library?.purpose ?? 'body'} onCancel={() => setLibrary(null)}
        onPick={(img) => { if (library?.purpose === 'cover') setOptions({ cover: { id: img.id, url: img.preview, alt: img.alt } }); else library?.insert?.(libraryMarkdown([img])); setLibrary(null); }}
        onPickMany={(imgs) => { library?.insert?.(libraryMarkdown(imgs)); setLibrary(null); }} />
      <ImageDialog file={upload?.file ?? null} purpose={upload?.purpose ?? 'body'} onCancel={() => setUpload(null)} ai={ai ? { locale, context: cur.title } : undefined}
        onDone={(img: Uploaded) => {
          if (upload?.purpose === 'cover') setOptions({ cover: { id: img.id, url: img.preview, alt: img.alt } });
          else upload?.insert?.(`![${img.alt}](${img.url}${img.caption ? ` "${img.caption.replace(/"/g, "'")}"` : ''})`);
          setUpload(null);
        }} />
      <Templates open={Boolean(blocks)} onOpenChange={(v) => !v && setBlocks(null)} body={cur.body} onPick={(t) => { blocks?.insert(t.body); setBlocks(null); }} />
      <Suggestions page open={suggest.open} onOpenChange={(v) => setSuggest((s) => ({ ...s, open: v }))} loading={suggest.loading} error={suggest.error} suggestions={suggest.data} draft={state.drafts[suggest.locale] ?? EMPTY}
        onApply={(p) => setDraft(suggest.locale, { ...p, ...(p.excerpt ? { excerpt: p.excerpt.slice(0, 300) } : {}) })} onRetry={() => loadSuggestions(suggest.locale)} />
      <PublishCheck open={checking} onOpenChange={setChecking} title={willSchedule ? pt('Ready to schedule?') : pt('Ready to publish?')} description={pt('One last look. Warnings do not stop you from publishing.')} checks={checks} confirm={willSchedule ? pt('Schedule') : pt('Publish')} onConfirm={() => save({ manual: true, status: 'published' })} />

      <Confirm open={Boolean(confirmTranslate)} onClose={() => setConfirmTranslate(null)} title={pt('Overwrite the existing translation?')} text={pt('This language already has text. The AI translation replaces the title, text, introduction and search fields; you can go back right afterwards with “Undo”.')} cta={pt('Translate')} onConfirm={() => confirmTranslate && void translate(confirmTranslate.from, confirmTranslate.to, true)} />
      <Confirm open={ask === 'unpublish'} onClose={() => setAsk(null)} title={scheduled ? pt('Remove the schedule?') : pt('Unpublish this page?')} text={pt('The page becomes a draft and visitors cannot open it. Unsaved changes in the editor are saved to the draft. You can publish it again at any time.')} cta={scheduled ? pt('Remove schedule') : pt('Unpublish')} onConfirm={() => void save({ manual: true, status: 'draft' })} />
      <Confirm open={ask === 'trash'} onClose={() => setAsk(null)} title={pt('Move this page to the trash?')} text={pt('The page disappears from the site. You can restore it from the trash within {trashDays} days; after that it is permanently deleted.', { trashDays })} cta={pt('Move to the trash')} destructive onConfirm={trash} />
      <Confirm open={ask === 'purge'} onClose={() => setAsk(null)} title={pt('Delete this page permanently?')} text={pt('The page is deleted with its text in every language and its versions. This cannot be undone.')} cta={pt('Delete permanently')} destructive onConfirm={purge} />
    </>
  );
}

function Confirm({ open, onClose, title, text, cta, destructive, onConfirm }: { open: boolean; onClose: () => void; title: string; text: string; cta: string; destructive?: boolean; onConfirm: () => void }) {
  return (
    <AlertDialog open={open} onOpenChange={(v) => !v && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{text}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{pt('Cancel')}</AlertDialogCancel>
          <AlertDialogAction variant={destructive ? 'destructive' : 'default'} onClick={onConfirm}>{cta}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
