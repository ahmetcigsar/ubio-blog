import { panelLocale, panelTag, pt } from '@/lib/pt';
import { countWords } from '@/lib/words';
import { aiRequest } from './ai';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bold, ChevronDown, Clapperboard, Code, CodeXml, Download, Ellipsis, FileUp, GripVertical, Heading2, Heading3, Image as ImageIcon, ImagePlus, Images, Info, Keyboard, LayoutTemplate, Lightbulb, Link2, List, ListChecks, ListCollapse,
  ListOrdered, Minus, Plus, Quote, RectangleHorizontal, Redo2, Search, Strikethrough, Superscript, Table, TriangleAlert, Undo2,
} from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { uploadImage } from './ImageDialog';
import { displayName, type Locale } from '@/lib/locale';
import { applyEdit, applyFormat, type Format, formatsAt, insertBlock, readingMinutes, wordCount } from './markdown';
import { hasItalic, htmlToMarkdown, imageAt, imageMarkdown, indentList, isRichHtml, linkOnPaste, paragraphAt, smartEnter } from './editing';
import { blockAt, IMAGE, splitBlocks } from './blocks';
import type { Editor } from './cm/editor';
import type { EditorHandle } from './cm/handle';
import type { WidgetStore } from './cm/widget-store';
import { LiveArea } from './LiveArea';
import { BlockHandle, BlockMenuItems, runBlockAction } from './BlockTools';
import { type BubbleAt, SelectionBubble } from './SelectionBubble';
import { ImageSettings } from './ImageSettings';
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuShortcut, DropdownMenuTrigger } from '@/components/admin/ui/dropdown-menu';
import { AiMenu, type AiMode, type AiState, type AiTask, Rewrite } from './Rewrite';
import { FindBar } from './FindBar';
import { useFindings, WritingCheck } from './WritingCheck';
import { useNoteMarks } from './DraftNotes';
import type { DraftNoteItem } from '@/lib/server/draft-notes';
import { LinkSearch, type LinkPick } from './LinkSearch';
import { Shortcuts } from './Shortcuts';
import { filterSlash, SlashMenu, type SlashItem } from './SlashMenu';
import type { LinkTarget } from './SeoPanel';
import { useKeyboardDock } from './useKeyboardDock';

/** Üst bileşene verilen yazı alanı: metin işlemlerine ek olarak bir görselin ayarlarını açar. */
export interface PaneArea extends EditorHandle { openImage(pos: number): void }

export interface Draft { title: string; slug: string; slugTouched: boolean; excerpt: string; body: string; tags: string; series: string; seoTitle: string; seoDescription: string; focusKeyword: string; canonicalUrl: string; socialTitle: string; socialDescription: string; /** Yapay zekâ (GEO) için kısa yanıt; eski taslaklarda olmayabilir. */ summary?: string; /** E-bülten: duyuru e-postasının başındaki kişisel not. */ newsletterNote?: string; /** İnceleme metinleri (Reviews modülü): incelenen şeyin adı, kısa hüküm, satır satır artılar ve eksiler. */ reviewItem?: string; reviewVerdict?: string; reviewPros?: string; reviewCons?: string; /** Güncelleme notları, JSON: [{ date, text }]. */ reviewUpdates?: string }

const TOOLS: { format: Format; label: string; icon: typeof Bold }[] = [
  { format: 'h2', get label() { return pt('Heading (⌘⌥2)'); }, icon: Heading2 },
  { format: 'h3', get label() { return pt('Subheading (⌘⌥3)'); }, icon: Heading3 },
  { format: 'bold', get label() { return pt('Bold (⌘B)'); }, icon: Bold },
  { format: 'strike', get label() { return pt('Strikethrough (⌘⇧X)'); }, icon: Strikethrough },
  { format: 'quote', get label() { return pt('Quote (⌘⇧9)'); }, icon: Quote },
  { format: 'ul', get label() { return pt('Bulleted list (⌘⇧8)'); }, icon: List },
  { format: 'ol', get label() { return pt('Numbered list (⌘⇧7)'); }, icon: ListOrdered },
  { format: 'code', get label() { return pt('Code (⌘E)'); }, icon: Code },
];

/** Klavye kısayolları: e.code fiziksel tuştur, Türkçe Q klavyede de aynı yerde çalışır. */
const KEYS: { format: Format; test: (e: KeyboardEvent) => boolean }[] = [
  { format: 'bold', test: (e) => !e.shiftKey && !e.altKey && e.code === 'KeyB' },
  { format: 'strike', test: (e) => e.shiftKey && e.code === 'KeyX' },
  { format: 'code', test: (e) => !e.shiftKey && !e.altKey && e.code === 'KeyE' },
  { format: 'h2', test: (e) => e.altKey && e.code === 'Digit2' },
  { format: 'h3', test: (e) => e.altKey && e.code === 'Digit3' },
  { format: 'ol', test: (e) => e.shiftKey && e.code === 'Digit7' },
  { format: 'ul', test: (e) => e.shiftKey && e.code === 'Digit8' },
  { format: 'quote', test: (e) => e.shiftKey && e.code === 'Digit9' },
];

const SLASH: (SlashItem & { action: Format | 'image' | 'library' | 'video' | 'link' | 'download' | 'template' | 'import' })[] = [
  { id: 'h2', action: 'h2', get label() { return pt('Heading'); }, hint: '##', icon: Heading2, get keywords() { return pt('title heading h2'); } },
  { id: 'h3', action: 'h3', get label() { return pt('Subheading'); }, hint: '###', icon: Heading3, get keywords() { return pt('title heading h3'); } },
  { id: 'ul', action: 'ul', get label() { return pt('Bulleted list'); }, hint: '-', icon: List, get keywords() { return pt('list bullet item'); } },
  { id: 'ol', action: 'ol', get label() { return pt('Numbered list'); }, hint: '1.', icon: ListOrdered, get keywords() { return pt('list ordered number'); } },
  { id: 'task', action: 'task', get label() { return pt('Task list'); }, hint: '- [ ]', icon: ListChecks, get keywords() { return pt('task todo checkbox list'); } },
  { id: 'quote', action: 'quote', get label() { return pt('Quote'); }, hint: '>', icon: Quote, get keywords() { return pt('quote blockquote'); } },
  { id: 'note', action: 'note', get label() { return pt('Note box'); }, icon: Info, get keywords() { return pt('callout note info'); } },
  { id: 'tip', action: 'tip', get label() { return pt('Tip box'); }, icon: Lightbulb, get keywords() { return pt('callout tip hint'); } },
  { id: 'warning', action: 'warning', get label() { return pt('Warning box'); }, icon: TriangleAlert, get keywords() { return pt('callout warning caution'); } },
  { id: 'details', action: 'details', get label() { return pt('Collapsible section'); }, icon: ListCollapse, get keywords() { return pt('details collapse accordion toggle faq'); } },
  { id: 'button', action: 'button', get label() { return pt('Button'); }, icon: RectangleHorizontal, get keywords() { return pt('button link call to action'); } },
  { id: 'image', action: 'image', get label() { return pt('Upload an image'); }, icon: ImagePlus, get keywords() { return pt('image picture photo'); } },
  { id: 'library', action: 'library', get label() { return pt('Image from the library'); }, icon: Images, get keywords() { return pt('image picture photo library'); } },
  { id: 'video', action: 'video', get label() { return pt('Embed a video or music'); }, hint: 'YouTube, Vimeo, Spotify', icon: Clapperboard, get keywords() { return pt('video youtube vimeo spotify music embed'); } },
  { id: 'link', action: 'link', get label() { return pt('Internal link'); }, hint: '⌘K', icon: Link2, get keywords() { return pt('link internal post'); } },
  { id: 'download', action: 'download', get label() { return pt('File to download'); }, icon: Download, get keywords() { return pt('download file attachment zip pdf'); } },
  { id: 'code', action: 'code', get label() { return pt('Code block'); }, hint: '```', icon: Code, get keywords() { return pt('code'); } },
  { id: 'table', action: 'table', get label() { return pt('Table'); }, icon: Table, get keywords() { return pt('table'); } },
  { id: 'hr', action: 'hr', get label() { return pt('Divider'); }, hint: '---', icon: Minus, get keywords() { return pt('divider line hr rule'); } },
  { id: 'footnote', action: 'footnote', get label() { return pt('Footnote'); }, hint: '[^1]', icon: Superscript, get keywords() { return pt('footnote source reference'); } },
  { id: 'template', action: 'template', get label() { return pt('Insert a template'); }, icon: LayoutTemplate, get keywords() { return pt('template pattern'); } },
  { id: 'import', action: 'import', get label() { return pt('Import a Markdown file'); }, hint: '.md', icon: FileUp, get keywords() { return pt('import file md'); } },
];

// Yer tutucular metnin dilindedir; çevirisi olmayan dilde İngilizcesi gösterilir.
const HINTS: Record<string, { title: string; body: string }> = {
  tr: { title: 'Başlık', body: 'Yazmaya başlayın… Blok eklemek için / yazın.' },
  en: { title: 'Title', body: 'Start writing… Type / to add a block.' },
};

const imageOf = (files: FileList | null | undefined) => [...(files ?? [])].find((f) => f.type.startsWith('image/')) ?? null;
const imagesOf = (files: FileList | null | undefined) => [...(files ?? [])].filter((f) => f.type.startsWith('image/'));
const markdownOf = (files: FileList | null | undefined) => [...(files ?? [])].find((f) => /\.(md|markdown|txt)$/i.test(f.name) || f.type === 'text/markdown') ?? null;
const isMod = (e: KeyboardEvent) => e.metaKey || e.ctrlKey;
const NONE = new Set<Format>();
const VIEW_KEY = 'yazi-gorunum';

/** Fareyle kullanılan dar çubukta yer açar: bu işlemler seçim balonunda, "…" menüsünde ve kısayollarda da vardır. */
const NARROW = 'pointer-fine:@max-[38rem]:hidden';
const NO_NOTES: DraftNoteItem[] = [];

/** Bir dilin başlık + Markdown gövdesi. Metin yazılırken sitedekine benzer görünür; bloklar "/" menüsüyle, görseller
 *  sürükleyerek ya da yapıştırarak eklenir. Kaydedilen her zaman düz Markdown'dır. */
export function MarkdownPane({
  locale, draft, onChange, onImage, onLibrary, onImportFile, onTemplate, onArea, linkPool, linkCheck, typewriter, autoFocus, label, dir, starter, ai, noTitle, goal, keep, notes = NO_NOTES,
}: {
  locale: Locale;
  /** Sağdan sola yazılan dillerde 'rtl'. */
  dir?: 'ltr' | 'rtl';
  draft: Draft;
  onChange: (patch: Partial<Draft>) => void;
  /** Görsel seçildi: yükleme bitince verilen işlevle imlecin olduğu yere yazılır. */
  onImage: (file: File, insert: (markdown: string) => void) => void;
  /** Kütüphaneden görsel seçilecek: seçilince verilen işlevle imlecin olduğu yere yazılır. */
  onLibrary: (insert: (markdown: string) => void) => void;
  /** .md dosyası bırakıldı ya da seçildi: alanlara dağıtılır. */
  onImportFile?: (file: File) => void;
  /** Şablon seçtirir; seçilen metin verilen işlevle imlecin yerine yazılır. */
  onTemplate?: (insert: (markdown: string) => void) => void;
  /** Yazı alanı hazır olunca verilir (anahattan başlığa gitmek, düğmeyle blok eklemek için), kapanınca null. */
  onArea?: (el: PaneArea | null) => void;
  /** İç bağlantı araması için yayındaki yazılar. */
  linkPool: LinkTarget[];
  /** Kırık bağlantıları yazarken denetlemek için: yazının kimliği (sayfada eksi) ve sitenin adresi. */
  linkCheck?: { id: number | null; origin: string };
  /** Odak modunda imleç satırı ekranın ortasında tutulur. */
  typewriter?: boolean;
  /** Metin boşken başlangıç seçenekleri (şablon, içe aktar) gösterilsin. */
  starter?: boolean;
  /** Yapay zekâ yardımı açık. */
  ai?: boolean;
  autoFocus?: boolean;
  label?: string;
  /** Başlık alanı gösterilmez (sayfa ve bülten metni gibi yalnızca gövdesi olan alanlar). */
  noTitle?: boolean;
  /** Yazının kelime hedefi: araç çubuğunda ilerlemesi görünür. */
  goal?: number | null;
  /** Dil ya da görünüm değişip alan yeniden açılınca geri alma geçmişinin sürmesi için. */
  keep?: Map<string, unknown>;
  /** Önizleme bağlantısından bırakılan notlar: alıntıları metinde işaretlenir. */
  notes?: DraftNoteItem[];
}) {
  const hint = HINTS[locale] ?? HINTS.en!;
  const langName = displayName(locale, panelLocale());
  const area = useRef<EditorHandle | null>(null);
  const editor = useRef<{ ed: Editor; store: WidgetStore } | null>(null);
  const [ready, setReady] = useState<EditorHandle | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLTextAreaElement>(null);
  // autoFocus, sunucuda çizilip tarayıcıda canlandırılan (hydrate) bileşende uygulanmaz.
  useEffect(() => {
    if (autoFocus) titleRef.current?.focus();
  }, [autoFocus]);
  // Canlı görünüm ya da düz Markdown; seçim bütün yazılarda hatırlanır.
  const [live, setLiveState] = useState(true);
  useEffect(() => setLiveState(localStorage.getItem(VIEW_KEY) !== 'markdown'), []);
  const setLive = (v: boolean) => {
    localStorage.setItem(VIEW_KEY, v ? 'canli' : 'markdown');
    setLiveState(v);
    area.current?.focus();
  };
  const picker = useRef<HTMLInputElement>(null);
  const mdPicker = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [finding, setFinding] = useState(false);
  const [help, setHelp] = useState(false);
  // Eğik yazının düz metne indiği oturum başına bir kez söylenir.
  const italicTold = useRef(false);
  const [slash, setSlash] = useState<{ start: number; query: string; index: number; at: { top: number; left: number } } | null>(null);
  const [linking, setLinking] = useState<{ start: number; end: number; label: string } | null>(null);
  const words = wordCount(draft.body);
  const check = useFindings(ready, draft.body, locale, linkCheck);
  useNoteMarks(ready, draft.body, notes, locale);
  const blocks = SLASH.filter((s) => (s.action !== 'template' || onTemplate) && (s.action !== 'import' || onImportFile));
  const slashItems = filterSlash(blocks, slash?.query ?? '') as typeof SLASH;
  // Araç çubuğu dar ekranda yatay kayar; kaydırılabilen kenar solarak gösterilir.
  const bar = useRef<HTMLDivElement>(null);
  /** Çubuk panelin dilindedir: yazının dili sağdan sola olsa da sırası değişmez. */
  const barDir = panelTag().startsWith('ar') ? 'rtl' : 'ltr';
  const dock = useKeyboardDock(ready?.dom ?? null);
  const docked = dock !== null;
  const [edges, setEdges] = useState({ start: false, end: false });
  useEffect(() => {
    const el = bar.current;
    if (!el) return;
    const update = () => {
      const x = Math.abs(el.scrollLeft);
      const max = el.scrollWidth - el.clientWidth;
      setEdges((e) => (e.start === x > 2 && e.end === x < max - 2 ? e : { start: x > 2, end: x < max - 2 }));
    };
    update();
    el.addEventListener('scroll', update, { passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => {
      el.removeEventListener('scroll', update);
      ro.disconnect();
    };
  }, []);

  // İmlecin yerindeki biçimler ve seçim balonu.
  const [active, setActive] = useState<Set<Format>>(NONE);
  const [atImage, setAtImage] = useState(false);
  const [bubble, setBubble] = useState<BubbleAt | null>(null);
  const pressed = useRef(false);
  const placeBubble = () => {
    const el = area.current;
    if (!el || pressed.current || el.selectionStart === el.selectionEnd || document.activeElement !== el.dom || matchMedia('(pointer: coarse)').matches) return setBubble(null);
    const [a, b] = [el.coords(el.selectionStart), el.coords(el.selectionEnd)];
    if (!a || !b) return setBubble(null);
    const box = el.dom.getBoundingClientRect();
    setBubble({ top: a.top, bottom: b.bottom, left: Math.abs(a.top - b.top) < 4 ? (a.left + b.left) / 2 : box.left + box.width / 2 });
  };
  const place = useRef(placeBubble);
  place.current = placeBubble;
  useEffect(() => {
    const down = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) return;
      pressed.current = true;
      setBubble(null);
    };
    const up = () => {
      if (!pressed.current) return;
      pressed.current = false;
      setTimeout(() => place.current(), 0);
    };
    const scroll = () => place.current();
    window.addEventListener('pointerdown', down);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    window.addEventListener('scroll', scroll, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', down);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      window.removeEventListener('scroll', scroll);
    };
  }, []);
  const onSelect = () => {
    const el = area.current;
    if (!el) return;
    const { value, selectionStart: s, selectionEnd: e } = el;
    const next = formatsAt(value, s, e);
    setActive((old) => (old.size === next.size && [...next].every((f) => old.has(f)) ? old : next));
    setAtImage(s === e && Boolean(imageAt(value, s)));
    placeBubble();
  };

  // Görsel ayarları (alt metin, altyazı): canlı görünümde görselin altında, düz görünümde küçük bir pencerede. Yayın
  // öncesi denetimden, yükleme bildiriminden ve araç çubuğundan açılır.
  const [imgEdit, setImgEdit] = useState<{ start: number; end: number; alt: string; url: string; caption: string } | null>(null);
  const openImage = (pos: number) => {
    const el = area.current;
    const img = el ? imageAt(el.value, pos) : null;
    if (!el || !img) return;
    const list = splitBlocks(el.value);
    const block = list[blockAt(list, img.start)];
    el.reveal(img.start, true);
    // Görselin parçası, kaydırılıp ekrana gelince çizilir.
    setTimeout(() => {
      const item = block?.kind === 'image' ? editor.current?.store.snapshot().find((x) => x.at() === block.start) : undefined;
      if (!item || !block) return setImgEdit(img);
      const index = [...el.value.slice(block.start, block.end).matchAll(IMAGE)].findIndex((m) => block.start + m.index === img.start);
      item.dom.dispatchEvent(new CustomEvent('alt-metin', { detail: index }));
    }, 120);
  };
  const applyImage = (v: { alt: string; caption: string }) => {
    const el = area.current;
    const img = imgEdit;
    setImgEdit(null);
    if (!el || !img) return;
    // Bu arada metin değiştiyse görsel adresinden yeniden bulunur.
    const same = imageAt(el.value, img.start + 2);
    const i = el.value.indexOf(`](${img.url}`);
    const at = same?.url === img.url ? same : i < 0 ? null : imageAt(el.value, i);
    if (!at) return;
    const md = imageMarkdown(v.alt, at.url, v.caption);
    el.replace(at.start, at.end, md);
    refocus();
  };
  const openRef = useRef(openImage);
  openRef.current = openImage;

  const onReady = (ed: Editor | null, store: WidgetStore) => {
    editor.current = ed && { ed, store };
    area.current = ed?.handle ?? null;
    setReady(ed?.handle ?? null);
    onArea?.(ed ? (Object.create(ed.handle, { openImage: { value: (pos: number) => openRef.current(pos) } }) as PaneArea) : null);
  };
  /** Pencere kapandıktan sonra yazı alanına döner: açık pencere odağı bırakmaz. */
  const refocus = () => void setTimeout(() => area.current?.focus(), 60);

  /** İmlecin şimdiki yerine, sonradan verilen Markdown'ı yazan işlev. */
  const inserter = (history = true) => {
    const el = area.current;
    const at = { s: el?.selectionStart ?? 0, e: el?.selectionEnd ?? 0 };
    return (md: string) => {
      const el = area.current;
      if (!el) return onChange({ body: [bodyRef.current.trimEnd(), md].filter(Boolean).join('\n\n') });
      const before = el.value.slice(0, at.s);
      const pad = before && !before.endsWith('\n\n') ? (before.endsWith('\n') ? '\n' : '\n\n') : '';
      const text = `${pad}${md}\n\n`;
      el.replace(at.s, at.e, text, { history, select: [text.length, text.length] });
      refocus();
    };
  };
  const askImage = (file: File) => onImage(file, inserter());

  const bodyRef = useRef(draft.body);
  bodyRef.current = draft.body;
  /** Yer tutucuyu görselle değiştirir. Yer tutucu geri alma geçmişine girmez: ⌘Z eklenen görseli kaldırır, yarım kalmış bir
   *  yüklemeyi geri getirmez. */
  const settleUpload = (placeholder: string, md: string) => {
    const el = area.current;
    if (!el) {
      // Bu dilin yazı alanı kapandıysa (görünüm değişti) metin doğrudan güncellenir.
      if (bodyRef.current.includes(placeholder)) onChange({ body: bodyRef.current.replace(placeholder, md) });
      return;
    }
    const i = el.value.indexOf(placeholder);
    if (i < 0) return;
    const caret = [el.selectionStart, el.selectionEnd] as const;
    const gap = md ? 0 : (el.value.slice(i + placeholder.length).match(/^\n{0,2}/)?.[0].length ?? 0);
    el.replace(i, i + placeholder.length + gap, '', { history: false });
    if (!md) return;
    // Yazar yazmayı sürdürüyor olabilir: imleç olduğu yerde kalır.
    const shift = (n: number) => (n > i ? Math.max(i, n - placeholder.length) + md.length : n) - i;
    el.replace(i, i, md, { select: [shift(caret[0]), shift(caret[1])], still: true });
  };
  /** Sürüklenen ya da yapıştırılan görseller yazmayı durdurmadan yüklenir: imlecin yerine bir yer tutucu yazılır,
   *  yükleme bitince görselle değiştirilir. Alt metin sonradan, bildirimdeki düğmeyle yazılır. */
  const uploadInBackground = (files: File[]) => {
    for (const file of files) {
      const token = `yukleniyor-${Math.random().toString(36).slice(2, 8)}`;
      const name = file.name.replace(/[[\]()]/g, '').slice(0, 40) || pt('image');
      const placeholder = pt('![Uploading: {name}…]({token})', { name, token });
      inserter(false)(placeholder);
      uploadImage(file, '')
        .then((img) => {
          const md = `![](${img.url})`;
          settleUpload(placeholder, md);
          toast.success(files.length > 1 ? pt('“{name}” added', { name }) : pt('Image added'), {
            description: pt('Alt text is for people who cannot see the image and for search engines.'),
            action: {
              label: pt('Write alt text'),
              onClick: () => {
                const at = area.current?.value.indexOf(md) ?? -1;
                if (at >= 0) openRef.current(at + 2);
              },
            },
            duration: 8000,
          });
        })
        .catch((err: Error) => {
          settleUpload(placeholder, '');
          toast.error(pt('“{name}” could not be uploaded: {message}', { name, message: err.message }));
        });
    }
  };

  const openLink = (range?: { start: number; end: number }) => {
    const el = area.current;
    if (!el) return;
    setBubble(null);
    const start = range?.start ?? el.selectionStart;
    const end = range?.end ?? el.selectionEnd;
    setLinking({ start, end, label: range ? '' : el.value.slice(start, end) });
  };
  const pickLink = (p: LinkPick) => {
    const l = linking;
    setLinking(null);
    if (!l) return;
    const text = l.label || p.title || p.path;
    area.current?.replace(l.start, l.end, `[${text.replace(/[[\]]/g, '')}](${p.path})`);
    refocus();
  };

  // "Dosya ekle": seçilen dosyanın tam adresi kendi satırına yazılır, sayfada indirme kartı olarak görünür.
  const [filing, setFiling] = useState<{ insert: (markdown: string) => void } | null>(null);
  const pickFile = (p: LinkPick) => {
    const f = filing;
    setFiling(null);
    f?.insert(p.url ?? p.path);
  };

  // Yapay zekâ: seçili metin (seçim yoksa imlecin paragrafı) üzerinde çalışır; öneri önce gösterilir.
  const [task, setTask] = useState<AiState | null>(null);
  const request = useRef<AbortController | null>(null);
  const runAi = (t: AiTask) => {
    request.current?.abort();
    const ctrl = (request.current = new AbortController());
    setTask({ ...t, result: null, loading: true, error: '' });
    const el = area.current;
    const body =
      t.mode === 'titles' ? { action: 'titles', locale, draft: { title: draft.title, body: bodyRef.current } }
      : t.mode === 'continue' ? { action: 'continue', locale, title: draft.title, before: el?.value.slice(0, t.start) ?? '', after: el?.value.slice(t.end) ?? '' }
      : { action: 'rewrite', locale, mode: t.mode, text: t.original, title: draft.title, instruction: t.instruction };
    aiRequest<{ text?: string; titles?: string[] }>(body, ctrl.signal)
      .then((json) => !ctrl.signal.aborted && setTask({ ...t, result: json.text ?? null, titles: json.titles, loading: false, error: '' }))
      .catch((e: Error) => e.name !== 'AbortError' && setTask({ ...t, result: null, loading: false, error: e.message }));
  };
  const askAi = (mode: AiMode) => {
    const el = area.current;
    if (!el) return;
    setBubble(null);
    if (mode === 'titles' || mode === 'continue') {
      if (countWords(el.value) < 20) return void toast.error(pt('Write a little more first (at least 20 words).'));
      // Devam, imlecin paragrafından sonra gelir.
      const end = mode === 'continue' ? paragraphAt(el.value, el.selectionEnd)[1] : 0;
      return runAi({ mode, start: end, end, original: '' });
    }
    const [start, end] = el.selectionStart !== el.selectionEnd ? [el.selectionStart, el.selectionEnd] : paragraphAt(el.value, el.selectionStart);
    const t: AiTask = { mode, start, end, original: el.value.slice(start, end) };
    if (countWords(t.original) < 3) return void toast.error(pt('Select a paragraph or a few sentences to edit.'));
    if (mode === 'custom') setTask({ ...t, result: null, loading: false, error: '' });
    else runAi(t);
  };
  const applyAi = (text: string) => {
    const el = area.current;
    const t = task;
    if (!el || !t) return;
    if (t.mode === 'continue') {
      setTask(null);
      el.setSelectionRange(Math.min(t.start, el.value.length));
      insertBlock(el, text.trim());
      return refocus();
    }
    // Bu arada metin değiştiyse özgün parça yeniden aranır.
    const start = el.value.slice(t.start, t.end) === t.original ? t.start : el.value.indexOf(t.original);
    if (start < 0) return void toast.error(pt('The selected text has changed in the meantime; select it again and retry.'));
    setTask(null);
    el.replace(start, start + t.original.length, text, { select: [0, text.length] });
    refocus();
  };
  const applyTitle = (title: string) => {
    const old = draft.title;
    setTask(null);
    onChange({ title });
    toast.success(pt('Title changed'), { action: { label: pt('Undo'), onClick: () => onChange({ title: old }) } });
  };

  const runSlash = (item: (typeof SLASH)[number]) => {
    const el = area.current;
    const s = slash;
    setSlash(null);
    if (!el || !s) return;
    // "/sorgu" silinir, ardından blok imlecin yerine eklenir.
    el.replace(s.start, el.selectionStart, '');
    runBlock(el, item, s.start);
  };
  /** Araç çubuğundaki "Blok ekle" menüsü: "/" menüsünün aynısı, imlecin olduğu yere ekler. */
  const pickBlock = (item: (typeof SLASH)[number]) => {
    const el = area.current;
    if (!el) return;
    runBlock(el, item, el.selectionStart);
  };
  const runBlock = (el: EditorHandle, item: (typeof SLASH)[number], at: number) => {
    const a = item.action;
    if (a === 'image') return picker.current?.click();
    if (a === 'library') return onLibrary(inserter());
    if (a === 'template') return onTemplate?.(inserter());
    if (a === 'import') return mdPicker.current?.click();
    if (a === 'link') return openLink({ start: at, end: at });
    if (a === 'download') return setFiling({ insert: inserter() });
    if (a === 'video') {
      const ph = 'https://www.youtube.com/watch?v=';
      insertBlock(el, ph, [0, ph.length]);
    } else applyFormat(el, a);
    refocus();
  };
  const format = (f: Format) => {
    if (!area.current) return;
    // İmleç bir tablo hücresindeyse (ya da görselin altyazısındaysa) yalnızca satır içi biçimler, o hücreye uygulanır.
    const cell = document.activeElement;
    if (cell !== area.current.dom && wrap.current?.contains(cell)) {
      const mark = { bold: '**', strike: '~~', code: '`' }[f as string];
      if (mark && cell instanceof HTMLTextAreaElement && cell.selectionStart !== cell.selectionEnd) document.execCommand('insertText', false, `${mark}${cell.value.slice(cell.selectionStart, cell.selectionEnd)}${mark}`);
      return;
    }
    applyFormat(area.current, f);
    area.current.focus();
  };

  /** Yazarken "/" (boş satırın başında) ve "[[" menüleri. */
  const onType = (grew: boolean) => {
    const el = area.current;
    if (!el) return;
    const pos = el.selectionStart;
    const v = el.value;
    if (slash) {
      const q = v.slice(slash.start + 1, pos);
      if (pos <= slash.start || v[slash.start] !== '/' || /\s/.test(q) || q.length > 24) setSlash(null);
      else setSlash({ ...slash, query: q, index: 0 });
      return;
    }
    if (!grew || el.selectionStart !== el.selectionEnd) return;
    if (v[pos - 1] === '/' && !v.slice(v.lastIndexOf('\n', pos - 2) + 1, pos - 1).trim()) {
      // Satırın yeri, yazılan harf ekrana çizilince okunur.
      requestAnimationFrame(() => {
        const r = el.coords(pos - 1);
        if (r && el.value[pos - 1] === '/') setSlash({ start: pos - 1, query: '', index: 0, at: { top: r.top + window.scrollY, left: Math.min(r.left, window.innerWidth - 270) } });
      });
    } else if (v.slice(pos - 2, pos) === '[[') openLink({ start: pos - 2, end: pos });
  };

  /** true: tuş işlendi, yazı alanı başka bir şey yapmaz. */
  const onKey = (e: KeyboardEvent): boolean => {
    const el = area.current;
    if (!el) return false;
    const done = (fn?: () => void) => {
      e.preventDefault();
      fn?.();
      return true;
    };
    if (slash) {
      const n = slashItems.length || 1;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') return done(() => setSlash({ ...slash, index: (slash.index + (e.key === 'ArrowDown' ? 1 : -1) + n) % n }));
      if ((e.key === 'Enter' || e.key === 'Tab') && slashItems.length) return done(() => runSlash(slashItems[Math.min(slash.index, slashItems.length - 1)]!));
      if (e.key === 'Escape') return done(() => setSlash(null));
    }
    if (isMod(e)) {
      if (e.code === 'KeyF') return e.shiftKey ? false : done(() => setFinding(true)); // ⇧ ile odak modu: üst bileşende
      if (e.code === 'KeyK') {
        // Komut paleti de ⌘K dinler; yazı alanındayken bağlantı araması açılır.
        e.stopPropagation();
        return done(() => openLink());
      }
      if (e.code === 'Slash') return done(() => setHelp(true));
      if (e.code === 'KeyD' && e.shiftKey) return done(() => runBlockAction(el, el.selectionStart, { do: 'duplicate' }));
      if (e.code === 'KeyM' && e.altKey) return done(() => setLive(!live));
      const k = KEYS.find((x) => x.test(e));
      return k ? done(() => format(k.format)) : false;
    }
    if (e.isComposing) return false;
    if (e.altKey) {
      if (e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) return done(() => runBlockAction(el, el.selectionStart, { do: e.key === 'ArrowUp' ? 'up' : 'down' }));
      return false;
    }
    const edit = e.key === 'Enter' && !e.shiftKey ? smartEnter(el.value, el.selectionStart, el.selectionEnd) : e.key === 'Tab' ? indentList(el.value, el.selectionStart, el.selectionEnd, e.shiftKey) : null;
    return edit ? done(() => applyEdit(el, edit)) : false;
  };

  const onPaste = (e: ClipboardEvent): boolean => {
    const el = area.current;
    if (!el || !e.clipboardData) return false;
    const imgs = imagesOf(e.clipboardData.files);
    if (imgs.length) {
      e.preventDefault();
      uploadInBackground(imgs);
      return true;
    }
    const text = e.clipboardData.getData('text/plain');
    const link = linkOnPaste(el.value, el.selectionStart, el.selectionEnd, text);
    if (link) {
      e.preventDefault();
      applyEdit(el, link);
      return true;
    }
    // Google Docs, Notion ya da bir web sayfasından gelen biçimli metin Markdown'a çevrilir.
    const html = e.clipboardData.getData('text/html');
    if (html && hasItalic(html) && !italicTold.current) {
      italicTold.current = true;
      toast.info(pt('Italic text was pasted as plain text: the site’s design does not use italics. Use bold for emphasis.'));
    }
    const md = html && isRichHtml(html) ? htmlToMarkdown(html) : '';
    if (!md || md === text.trim()) return false;
    e.preventDefault();
    el.replace(el.selectionStart, el.selectionEnd, md);
    return true;
  };
  const onDrop = (e: DragEvent, pos: number | null): boolean => {
    const imgs = imagesOf(e.dataTransfer?.files);
    const md = markdownOf(e.dataTransfer?.files);
    if (!imgs.length && !(md && onImportFile)) return false;
    e.preventDefault();
    if (!imgs.length) onImportFile!(md!);
    else {
      // Bırakılan yere yazılır.
      if (pos !== null) area.current?.setSelectionRange(pos);
      uploadInBackground(imgs);
    }
    return true;
  };

  const widgetActions = useMemo(() => {
    /** İmleç bloğun ardındaki satıra geçer; ardında satır yoksa açılır. */
    const leave = (at: number) => {
      const el = area.current;
      if (!el) return;
      const list = splitBlocks(el.value);
      const end = list[blockAt(list, at)]?.end ?? at;
      if (!el.value.slice(end).startsWith('\n\n')) el.replace(end, end, el.value[end] === '\n' ? '\n' : '\n\n');
      el.setSelectionRange(end + 2);
      el.focus();
    };
    return {
      leave,
      remove: (at: number) => {
        if (!area.current) return;
        runBlockAction(area.current, at, { do: 'remove' });
        area.current.focus();
      },
      source: (at: number) => editor.current?.ed.showSource(at),
      undo: (redo: boolean) => (redo ? area.current?.redo() : area.current?.undo()),
    };
  }, []);

  const caretKind = () => {
    const el = area.current;
    if (!el) return null;
    const list = splitBlocks(el.value);
    return list[blockAt(list, el.selectionStart)]?.kind ?? null;
  };
  const [blockMenu, setBlockMenu] = useState<ReturnType<typeof caretKind>>(null);

  const toolBtn = 'grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground aria-pressed:bg-accent aria-pressed:text-foreground';
  const count = goal ? pt('{words} / {goal} words', { words, goal }) : pt('{words} {words|word|words}{v2}', { words, v2: words > 0 && pt(' · {n} min', { n: readingMinutes(words) }) });

  return (
    <div className="min-w-0" lang={locale} dir={dir}>
      {label && <div className="mb-2 text-xs font-medium text-muted-foreground">{label}</div>}
      {!noTitle && <textarea
        ref={titleRef}
        value={draft.title}
        onChange={(e) => onChange({ title: e.target.value.replace(/\n/g, ' ') })}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
            e.preventDefault();
            area.current?.focus();
          }
        }}
        rows={1}
        maxLength={200}
        placeholder={hint.title}
        aria-label={pt('Title ({langName})', { langName })}
        data-yazi-baslik
        className="w-full resize-none overflow-hidden bg-transparent text-3xl leading-tight font-bold tracking-tight outline-none [field-sizing:content] [font-stretch:92%] placeholder:text-muted-foreground sm:text-4xl"
      />}

      {/* Telefonda yazarken çubuk klavyenin üstüne yapışır (yeri boş kalır, metin kaymaz); öteki zamanlarda sayfanın üstünde durur.
          Kap sorgusu yalnızca çubuk yerindeyken vardır: kap, sabit konumlu çocuğunu kendi içine hapseder. */}
      <div className={cn('sticky top-[4.25rem] z-10 -mx-1', docked ? 'min-h-[3.125rem]' : '@container', !noTitle && 'mt-3')} dir={barDir} lang={panelTag()} data-arac-cubugu>
        <div
          ref={bar}
          data-klavye={docked || undefined}
          className={cn(docked && 'fixed inset-x-0 z-40 !rounded-none !border-x-0 !border-b-0 !bg-card', 'flex items-center gap-0.5 overflow-x-auto [&>*]:shrink-0 rounded-lg border bg-card/90 p-1 [scrollbar-width:none] backdrop-blur')}
          style={{
            ...(docked && { bottom: dock }),
            ...(!docked && (edges.start || edges.end) && { maskImage: `linear-gradient(to ${barDir === 'rtl' ? 'left' : 'right'}, ${edges.start ? 'transparent' : '#000'}, #000 1.5rem, #000 calc(100% - 1.5rem), ${edges.end ? 'transparent' : '#000'})` }),
          }}
          role="toolbar"
          aria-label={pt('Format')}
        >
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" title={pt('Add a block (or type / on an empty line)')} aria-label={pt('Add a block')} onMouseDown={(e) => e.preventDefault()} className={toolBtn}>
                <Plus className="size-4" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="max-h-80 w-60 overflow-y-auto" onCloseAutoFocus={(e) => e.preventDefault()}>
              {blocks.map((b) => (
                <DropdownMenuItem key={b.id} onSelect={() => pickBlock(b)}>
                  <b.icon className="size-4 text-muted-foreground" />
                  <span className="flex-1">{b.label}</span>
                  {b.hint && <span className="text-xs text-muted-foreground">{b.hint}</span>}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <DropdownMenu onOpenChange={(v) => v && setBlockMenu(caretKind())}>
            <DropdownMenuTrigger asChild>
              <button type="button" title={pt('Move, duplicate or change the block at the cursor')} aria-label={pt('Block menu')} onMouseDown={(e) => e.preventDefault()} className={toolBtn}>
                <GripVertical className="size-4" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-56" onCloseAutoFocus={(e) => e.preventDefault()}>
              {blockMenu ? <BlockMenuItems kind={blockMenu} onAction={(a) => { if (area.current) runBlockAction(area.current, area.current.selectionStart, a); refocus(); }} /> : <p className="px-2 py-1.5 text-sm text-muted-foreground">{pt('Put the cursor in a block first.')}</p>}
            </DropdownMenuContent>
          </DropdownMenu>
          <span className="mx-0.5 h-5 w-px bg-border" />
          {TOOLS.map((t) => (
            <button key={t.format} type="button" title={t.label} aria-label={t.label} aria-pressed={active.has(t.format)} onMouseDown={(e) => e.preventDefault()} onClick={() => format(t.format)} className={cn(toolBtn, (t.format === 'strike' || t.format === 'code') && NARROW)}>
              <t.icon className="size-4" />
            </button>
          ))}
          <button type="button" title={pt('Search and add a link (⌘K)')} aria-label={pt('Link')} aria-pressed={active.has('link')} onMouseDown={(e) => e.preventDefault()} onClick={() => openLink()} className={toolBtn}>
            <Link2 className="size-4" />
          </button>
          {ai && <AiMenu onPick={askAi} titles={!noTitle} className={toolBtn} />}
          <span className="mx-1 h-5 w-px bg-border" />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" title={pt('Add an image (you can also drag and drop or paste)')} aria-label={pt('Image')} onMouseDown={(e) => e.preventDefault()} className="flex h-8 items-center gap-1.5 rounded-md px-2 text-sm text-muted-foreground hover:bg-accent hover:text-foreground">
                <ImagePlus className="size-4" /><span className="hidden @min-[50rem]:inline">{pt('Image')}</span><ChevronDown className="size-3" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-60" onCloseAutoFocus={(e) => e.preventDefault()}>
              <DropdownMenuItem onSelect={() => picker.current?.click()}><ImagePlus />{pt('Upload an image')}</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onLibrary(inserter())}><Images />{pt('Image from the library')}</DropdownMenuItem>
              {atImage && <DropdownMenuItem onSelect={() => area.current && openImage(area.current.selectionStart)}><ImageIcon />{pt('Alt text and caption of the image at the cursor')}</DropdownMenuItem>}
            </DropdownMenuContent>
          </DropdownMenu>
          <span className="tnum ms-auto hidden px-2 text-xs whitespace-nowrap text-muted-foreground @min-[44rem]:inline" title={goal ? pt('Word goal: {percent}%', { percent: Math.min(100, Math.round((words / goal) * 100)) }) : undefined}>{count}</span>
          <WritingCheck state={check} links={Boolean(linkCheck)} onGo={(f) => { area.current?.setSelectionRange(f.from, f.to); area.current?.reveal(f.from, true); }} className={cn(toolBtn, 'ms-auto flex w-auto min-w-8 items-center justify-center gap-1 px-2 @min-[44rem]:ms-0')} />
          <button type="button" title={live ? pt('Show plain Markdown (⌘⌥M)') : pt('Show the text as on the site (⌘⌥M)')} aria-label={pt('Plain Markdown')} aria-pressed={!live} onMouseDown={(e) => e.preventDefault()} onClick={() => setLive(!live)} className={cn(toolBtn, NARROW)}>
            <CodeXml className="size-4" />
          </button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" title={pt('More')} aria-label={pt('More')} onMouseDown={(e) => e.preventDefault()} className={toolBtn}><Ellipsis className="size-4" /></button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60" onCloseAutoFocus={(e) => e.preventDefault()}>
              <DropdownMenuItem onSelect={() => area.current?.undo()}><Undo2 />{pt('Undo')}<DropdownMenuShortcut>⌘Z</DropdownMenuShortcut></DropdownMenuItem>
              <DropdownMenuItem onSelect={() => area.current?.redo()}><Redo2 />{pt('Redo')}<DropdownMenuShortcut>⌘⇧Z</DropdownMenuShortcut></DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => setFinding(true)}><Search />{pt('Find and replace')}<DropdownMenuShortcut>⌘F</DropdownMenuShortcut></DropdownMenuItem>
              <DropdownMenuCheckboxItem checked={!live} onCheckedChange={(v) => setLive(!v)}>{pt('Plain Markdown')}<DropdownMenuShortcut>⌘⌥M</DropdownMenuShortcut></DropdownMenuCheckboxItem>
              <DropdownMenuItem onSelect={() => setHelp(true)}><Keyboard />{pt('Keyboard shortcuts')}<DropdownMenuShortcut>⌘/</DropdownMenuShortcut></DropdownMenuItem>
              <DropdownMenuSeparator />
              <p className="tnum px-2 py-1.5 text-xs text-muted-foreground">{count}</p>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        {finding && <FindBar area={area} value={draft.body} onClose={() => setFinding(false)} />}
      </div>
      <input
        ref={picker}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const f = imageOf(e.target.files);
          if (f) askImage(f);
          e.target.value = '';
        }}
      />
      <input
        ref={mdPicker}
        type="file"
        accept=".md,.markdown,.txt,text/markdown,text/plain"
        hidden
        onChange={(e) => {
          const f = markdownOf(e.target.files);
          if (f) onImportFile?.(f);
          e.target.value = '';
        }}
      />

      <div ref={wrap} className="relative mt-4">
        <LiveArea
          value={draft.body}
          onChange={(body) => onChange({ body })}
          onReady={onReady}
          live={live}
          keep={keep && { map: keep, key: locale }}
          actions={widgetActions}
          label={pt('Post ({langName})', { langName })}
          lang={locale}
          dir={dir}
          placeholder={hint.body}
          on={{
            type: onType,
            select: onSelect,
            focus: (on) => !on && (setSlash(null), setBubble(null)),
            key: onKey,
            paste: onPaste,
            drop: onDrop,
            dragging: setDragging,
            typewriter: () => Boolean(typewriter),
          }}
          className={cn('rounded-lg', dragging && 'ring-2 ring-ring/60 ring-offset-4 ring-offset-background')}
        />
        {!noTitle && live && <BlockHandle area={area} box={wrap} />}
        {/* Boş yazıda başlangıç seçenekleri: yer tutucunun altında, yazı alanının üstünde durur (yazmaya başlayınca kaybolur,
            yerleşim kaymaz). */}
        {starter && !draft.body && (
          <div className="absolute top-[3.25rem] start-0 flex flex-wrap gap-2" role="group" aria-label={pt('Ways to start')}>
            {onTemplate && (
              <button type="button" onClick={() => onTemplate(inserter())} className="flex h-8 items-center gap-1.5 rounded-full border bg-card px-3 text-ui text-muted-foreground hover:text-foreground">
                <LayoutTemplate className="size-3.5" />{pt('Start from a template')}
              </button>
            )}
            {onImportFile && (
              <button type="button" onClick={() => mdPicker.current?.click()} className="flex h-8 items-center gap-1.5 rounded-full border bg-card px-3 text-ui text-muted-foreground hover:text-foreground">
                <FileUp className="size-3.5" />{pt('Import Markdown')}
              </button>
            )}
          </div>
        )}
      </div>

      {bubble && !task && !linking && (
        <SelectionBubble at={bubble} active={active} onFormat={format} onLink={() => openLink()}>
          {ai && <AiMenu selection onPick={askAi} className={toolBtn} />}
        </SelectionBubble>
      )}
      {slash && <SlashMenu items={slashItems} index={Math.min(slash.index, Math.max(0, slashItems.length - 1))} at={slash.at} onPick={(i) => runSlash(i as (typeof SLASH)[number])} onHover={(index) => setSlash({ ...slash, index })} />}
      <LinkSearch open={Boolean(linking)} locale={locale} pool={linkPool} initial={linking?.label ?? ''} onPick={pickLink} onClose={() => { setLinking(null); refocus(); }} />
      <LinkSearch open={Boolean(filing)} only="downloads" locale={locale} pool={linkPool} initial="" onPick={pickFile} onClose={() => { setFiling(null); refocus(); }} />
      <Shortcuts open={help} onOpenChange={setHelp} />
      <ImageSettings image={imgEdit} onApply={applyImage} onClose={() => { setImgEdit(null); refocus(); }} />
      <Rewrite
        state={task}
        onRun={(instruction) => task && runAi({ mode: task.mode, start: task.start, end: task.end, original: task.original, instruction })}
        onApply={applyAi}
        onTitle={applyTitle}
        onClose={() => {
          request.current?.abort();
          setTask(null);
          refocus();
        }}
      />
    </div>
  );
}
