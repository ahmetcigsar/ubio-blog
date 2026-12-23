import { panelLocale, pt } from '@/lib/pt';
import { countWords } from '@/lib/words';
import { aiRequest } from './ai';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bold, Clapperboard, Download, Code, FileUp, Heading2, Heading3, Highlighter, Image as ImageIcon, ImagePlus, Images, Info, Keyboard, LayoutTemplate, Lightbulb, Link2, List, ListOrdered,
  Minus, Plus, Quote, Search, Strikethrough, Superscript, Table, TriangleAlert, WandSparkles,
} from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { uploadImage } from './ImageDialog';
import { displayName, type Locale } from '@/lib/locale';
import { applyEdit, applyFormat, insertBlock, insertText, readingMinutes, wordCount, type Format } from './markdown';
import { hasItalic, htmlToMarkdown, imageAt, imageMarkdown, indentList, isRichHtml, linkOnPaste, paragraphAt, revealCaret, smartEnter, caretRect } from './editing';
import { ImageSettings } from './ImageSettings';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '@/components/admin/ui/dropdown-menu';
import { Rewrite, REWRITE_LABEL, type RewriteMode } from './Rewrite';
import { FindBar } from './FindBar';
import { highlight, longSentences, type Kind } from './highlight';
import { LONG_SENTENCE } from '@/lib/seo-analysis';
import { LinkSearch, type LinkPick } from './LinkSearch';
import { Shortcuts } from './Shortcuts';
import { filterSlash, SlashMenu, type SlashItem } from './SlashMenu';
import type { LinkTarget } from './SeoPanel';
import { useKeyboardDock } from './useKeyboardDock';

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
const KEYS: { format: Format; test: (e: React.KeyboardEvent) => boolean }[] = [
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
  { id: 'quote', action: 'quote', get label() { return pt('Quote'); }, hint: '>', icon: Quote, get keywords() { return pt('quote blockquote'); } },
  { id: 'note', action: 'note', get label() { return pt('Note box'); }, icon: Info, get keywords() { return pt('callout note info'); } },
  { id: 'tip', action: 'tip', get label() { return pt('Tip box'); }, icon: Lightbulb, get keywords() { return pt('callout tip hint'); } },
  { id: 'warning', action: 'warning', get label() { return pt('Warning box'); }, icon: TriangleAlert, get keywords() { return pt('callout warning caution'); } },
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

// Markdown görünümünde parça türlerinin biçimi. Yalnızca renk, zemin, alt çizgi ve çizgiyle kalınlık izlenimi:
// yazı tipi, boyut ya da boşluk değişirse arka katmandaki satırlar metin alanındakilerden kayar.
const KIND: Record<Kind, string> = {
  mark: 'text-muted-foreground',
  heading: 'text-foreground [-webkit-text-stroke:0.035em_currentColor]',
  strong: '[-webkit-text-stroke:0.03em_currentColor]',
  strike: 'text-muted-foreground line-through',
  quote: 'text-muted-foreground',
  code: 'rounded-sm bg-muted text-foreground',
  codeblock: 'bg-muted/70 text-muted-foreground',
  link: 'text-write underline decoration-write/40 underline-offset-4',
  url: 'text-muted-foreground',
  list: 'text-write',
  // Uzun cümle: yalnızca zemin (satırlar kaymasın).
  long: 'rounded-[2px] bg-caution/20',
};
// field-sizing desteklemeyen tarayıcıda metin alanı kendi içinde kayar; katman o zaman çizilmez (düz metin görünür).
const layered = () => typeof CSS !== 'undefined' && CSS.supports?.('field-sizing', 'content');

const imageOf = (files: FileList | null | undefined) => [...(files ?? [])].find((f) => f.type.startsWith('image/')) ?? null;
const imagesOf = (files: FileList | null | undefined) => [...(files ?? [])].filter((f) => f.type.startsWith('image/'));
const markdownOf = (files: FileList | null | undefined) => [...(files ?? [])].find((f) => /\.(md|markdown|txt)$/i.test(f.name) || f.type === 'text/markdown') ?? null;
const isMod = (e: React.KeyboardEvent) => e.metaKey || e.ctrlKey;

/** Bir dilin başlık + Markdown gövdesi. Görsel sürükle-bırak ya da yapıştırmayla, bloklar "/" menüsüyle eklenir. */
export function MarkdownPane({
  locale,
  draft,
  onChange,
  onImage,
  onLibrary,
  onImportFile,
  onTemplate,
  onArea,
  linkPool,
  typewriter,
  autoFocus,
  label,
  dir,
  starter,
  ai,
  noTitle,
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
  /** Anahattan başlığa gitmek için metin alanı üst bileşene verilir. */
  onArea?: (el: HTMLTextAreaElement | null) => void;
  /** İç bağlantı araması için yayındaki yazılar. */
  linkPool: LinkTarget[];
  /** Odak modunda imleç satırı ekranın ortasında tutulur. */
  typewriter?: boolean;
  /** Metin boşken başlangıç seçenekleri (şablon, içe aktar) gösterilsin. */
  starter?: boolean;
  /** Yapay zekâ yardımı açık (seçili metni kısalt, sadeleştir, imla düzelt). */
  ai?: boolean;
  autoFocus?: boolean;
  label?: string;
  /** Başlık alanı gösterilmez (sayfa ve bülten metni gibi yalnızca gövdesi olan alanlar). */
  noTitle?: boolean;
}) {
  const hint = HINTS[locale] ?? HINTS.en!;
  const langName = displayName(locale, panelLocale());
  const area = useRef<HTMLTextAreaElement>(null);
  const titleRef = useRef<HTMLTextAreaElement>(null);
  // autoFocus, sunucuda çizilip tarayıcıda canlandırılan (hydrate) bileşende uygulanmaz.
  useEffect(() => {
    if (autoFocus) titleRef.current?.focus();
  }, [autoFocus]);
  useEffect(() => {
    onArea?.(area.current);
    return () => onArea?.(null);
  }, [onArea]);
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
  const [styled, setStyled] = useState(false);
  // Uzun cümleleri işaretleme (SEO analizindeki okunabilirlik ölçüsüyle); seçim bütün yazılarda hatırlanır.
  const [longOn, setLongOn] = useState(false);
  useEffect(() => {
    setStyled(layered());
    setLongOn(localStorage.getItem('yazi-uzun-cumle') === '1');
  }, []);
  const toggleLong = () =>
    setLongOn((v) => {
      localStorage.setItem('yazi-uzun-cumle', v ? '0' : '1');
      return !v;
    });
  const tokens = useMemo(() => (styled ? highlight(draft.body, { long: longOn ? LONG_SENTENCE : 0 }) : []), [styled, draft.body, longOn]);
  const longCount = useMemo(() => (styled && longOn ? longSentences(draft.body, LONG_SENTENCE).length : 0), [styled, longOn, draft.body]);
  const blocks = SLASH.filter((s) => (s.action !== 'template' || onTemplate) && (s.action !== 'import' || onImportFile));
  const slashItems = filterSlash(blocks, slash?.query ?? '') as typeof SLASH;
  // Araç çubuğu dar ekranda yatay kayar; kaydırılabilen kenar solarak gösterilir.
  const bar = useRef<HTMLDivElement>(null);
  const dock = useKeyboardDock(area);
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

  // Görsel ayarları (alt metin, altyazı): imleç bir görselin üstündeyken araç çubuğundan, yayın öncesi denetimden
  // ya da yükleme bildiriminden açılır.
  const [atImage, setAtImage] = useState(false);
  const [imgEdit, setImgEdit] = useState<{ start: number; end: number; alt: string; url: string; caption: string } | null>(null);
  const openImage = (pos: number) => {
    const el = area.current;
    const img = el ? imageAt(el.value, pos) : null;
    if (img) setImgEdit(img);
  };
  const applyImage = (v: { alt: string; caption: string }) => {
    const el = area.current;
    const img = imgEdit;
    setImgEdit(null);
    if (!el || !img) return;
    const before = el.value.slice(img.start, img.end);
    // Bu arada metin değiştiyse görsel adresinden yeniden bulunur.
    const at = imageAt(el.value, img.start + 2)?.url === img.url ? imageAt(el.value, img.start + 2)! : (() => { const i = el.value.indexOf(`](${img.url}`); return i < 0 ? null : imageAt(el.value, i); })();
    if (!at || !before) return;
    const md = imageMarkdown(v.alt, at.url, v.caption);
    requestAnimationFrame(() => insertText(el, at.start, at.end, md, [md.length, md.length]));
  };
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    const onAsk = (e: Event) => openImage(((e as CustomEvent<{ offset: number }>).detail?.offset ?? el.selectionStart) + 2);
    el.addEventListener('gorsel-ayarlari', onAsk);
    return () => el.removeEventListener('gorsel-ayarlari', onAsk);
  });

  /** İmlecin şimdiki yerine, sonradan verilen Markdown'ı yazan işlev. */
  const inserter = () => {
    const el = area.current!;
    const at = { s: el.selectionStart, e: el.selectionEnd };
    return (md: string) => {
      // Açık bir pencere (kütüphane, şablon) odağı tutarken metin kutusu odak alamaz; execCommand o zaman
      // pencerenin içindeki kutuya yazardı. Pencere kapanana dek beklenir: metin execCommand ile yazılınca
      // tarayıcının geri alma geçmişine girer (⌘Z ekleneni geri alır). Uzun sürerse doğrudan yazılır.
      let tries = 0;
      const attempt = () => {
        el.focus();
        if (document.activeElement !== el && tries++ < 30) return void requestAnimationFrame(attempt);
        const before = el.value.slice(0, at.s);
        const pad = before && !before.endsWith('\n\n') ? (before.endsWith('\n') ? '\n' : '\n\n') : '';
        const text = `${pad}${md}\n\n`;
        el.setSelectionRange(at.s, at.e);
        if (document.activeElement !== el || !document.execCommand?.('insertText', false, text)) {
          el.setRangeText(text, at.s, at.e, 'end');
          el.dispatchEvent(new Event('input', { bubbles: true }));
        }
      };
      attempt();
    };
  };
  const askImage = (file: File) => onImage(file, inserter());

  // Yüklenen görselin yer tutucusunu yazar değiştirmeden (imleci ve seçimi oynatmadan) gerçek Markdown'la değiştirir.
  const quiet = useRef(false);
  const bodyRef = useRef(draft.body);
  bodyRef.current = draft.body;
  const replaceText = (find: string, md: string) => {
    const el = area.current?.isConnected ? area.current : null;
    if (!el) {
      // Bu dilin metin alanı kapandıysa (görünüm değişti) metin doğrudan güncellenir.
      if (bodyRef.current.includes(find)) onChange({ body: bodyRef.current.replace(find, md) });
      return;
    }
    const i = el.value.indexOf(find);
    if (i < 0) return;
    const end = md ? i + find.length : i + find.length + (el.value.slice(i + find.length).match(/^\n{0,2}/)?.[0].length ?? 0);
    quiet.current = true;
    el.setRangeText(md, i, end, 'preserve');
    el.dispatchEvent(new Event('input', { bubbles: true }));
    quiet.current = false;
  };
  /** Sürüklenen ya da yapıştırılan görseller yazmayı durdurmadan yüklenir: imlecin yerine bir yer tutucu yazılır,
   *  yükleme bitince görselle değiştirilir. Alt metin sonradan, bildirimdeki düğmeyle yazılır. */
  const uploadInBackground = (files: File[]) => {
    for (const file of files) {
      const token = `yukleniyor-${Math.random().toString(36).slice(2, 8)}`;
      const name = file.name.replace(/[[\]()]/g, '').slice(0, 40) || pt('image');
      const placeholder = pt('![Uploading: {name}…]({token})', { name, token });
      inserter()(placeholder);
      uploadImage(file, '')
        .then((img) => {
          const md = `![](${img.url})`;
          replaceText(placeholder, md);
          toast.success(files.length > 1 ? pt('“{name}” added', { name }) : pt('Image added'), {
            description: pt('Alt text is for people who cannot see the image and for search engines.'),
            action: {
              label: pt('Write alt text'),
              onClick: () => {
                const el = area.current;
                const at = el?.value.indexOf(md) ?? -1;
                if (!el || at < 0) return;
                el.focus();
                el.setSelectionRange(at + 2, at + 2);
                revealCaret(el, at, true);
                openImage(at + 2);
              },
            },
            duration: 8000,
          });
        })
        .catch((err: Error) => {
          replaceText(placeholder, '');
          toast.error(pt('“{name}” could not be uploaded: {message}', { name, message: err.message }));
        });
    }
  };

  const openLink = (range?: { start: number; end: number }) => {
    const el = area.current!;
    const start = range?.start ?? el.selectionStart;
    const end = range?.end ?? el.selectionEnd;
    setLinking({ start, end, label: range ? '' : el.value.slice(start, end) });
  };
  const pickLink = (p: LinkPick) => {
    const el = area.current;
    const l = linking;
    setLinking(null);
    if (!el || !l) return;
    // Pencere kapanırken odak geri dönsün diye yazma bir sonraki kareye bırakılır.
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(l.start, l.end);
      const text = l.label || p.title || p.path;
      insertText(el, l.start, l.end, `[${text.replace(/[[\]]/g, '')}](${p.path})`);
    });
  };

  // "Dosya ekle": seçilen dosyanın tam adresi kendi satırına yazılır, sayfada indirme kartı olarak görünür.
  const [filing, setFiling] = useState<{ insert: (markdown: string) => void } | null>(null);
  const pickFile = (p: LinkPick) => {
    const f = filing;
    setFiling(null);
    f?.insert(p.url ?? p.path);
  };

  // Seçili metni (seçim yoksa imlecin paragrafını) yapay zekâyla düzenleme: önce fark gösterilir.
  const [rewrite, setRewrite] = useState<{ mode: RewriteMode; start: number; end: number; original: string; result: string | null; loading: boolean; error: string } | null>(null);
  const rewriteReq = useRef<AbortController | null>(null);
  const askRewrite = (mode: RewriteMode, range?: { start: number; end: number; original: string }) => {
    const el = area.current;
    if (!el) return;
    let r = range;
    if (!r) {
      const [s, e] = el.selectionStart !== el.selectionEnd ? [el.selectionStart, el.selectionEnd] : paragraphAt(el.value, el.selectionStart);
      r = { start: s, end: e, original: el.value.slice(s, e) };
    }
    if (countWords(r.original) < 3) return void toast.error(pt('Select a paragraph or a few sentences to edit.'));
    const rr = r;
    rewriteReq.current?.abort();
    const ctrl = (rewriteReq.current = new AbortController());
    setRewrite({ mode, ...rr, result: null, loading: true, error: '' });
    aiRequest<{ text: string }>({ action: 'rewrite', locale, mode, text: rr.original, title: draft.title }, ctrl.signal)
      .then((json) => {
        setRewrite((x) => (x && x.start === rr.start ? { ...x, loading: false, result: json.text } : x));
      })
      .catch((e: Error) => e.name !== 'AbortError' && setRewrite((x) => (x ? { ...x, loading: false, error: e.message } : x)));
  };
  const applyRewrite = () => {
    const el = area.current;
    const r = rewrite;
    if (!el || !r?.result) return;
    // Bu arada metin değiştiyse özgün parça yeniden aranır.
    const start = el.value.slice(r.start, r.end) === r.original ? r.start : el.value.indexOf(r.original);
    if (start < 0) return void toast.error(pt('The selected text has changed in the meantime; select it again and retry.'));
    setRewrite(null);
    // Pencere kapanıp odak metin alanına dönünce yazılır: execCommand geri alma geçmişine girer (⌘Z).
    requestAnimationFrame(() => insertText(el, start, start + r.original.length, r.result!, [0, r.result!.length]));
  };

  const runSlash = (item: (typeof SLASH)[number]) => {
    const el = area.current;
    const s = slash;
    setSlash(null);
    if (!el || !s) return;
    // "/sorgu" silinir, ardından blok imlecin yerine eklenir.
    insertText(el, s.start, el.selectionStart, '');
    runBlock(el, item, s.start);
  };

  /** Araç çubuğundaki "Blok ekle" menüsü: "/" menüsünün aynısı, imlecin olduğu yere ekler. */
  const pickBlock = (item: (typeof SLASH)[number]) => {
    const el = area.current;
    if (!el) return;
    // Menü kapanıp odak metin alanına dönünce eklenir (execCommand odak ister, geri alma geçmişine girer).
    requestAnimationFrame(() => {
      el.focus();
      runBlock(el, item, el.selectionStart);
    });
  };

  const runBlock = (el: HTMLTextAreaElement, item: (typeof SLASH)[number], at: number) => {
    const a = item.action;
    if (a === 'image') return picker.current?.click();
    if (a === 'library') return onLibrary(inserter());
    if (a === 'template') return onTemplate?.(inserter());
    if (a === 'import') return mdPicker.current?.click();
    if (a === 'link') return openLink({ start: at, end: at });
    if (a === 'download') return setFiling({ insert: inserter() });
    if (a === 'video') {
      const ph = 'https://www.youtube.com/watch?v=';
      return insertBlock(el, ph, [0, ph.length]);
    }
    applyFormat(el, a);
  };

  /** Yazarken "/" (boş satırın başında) ve "[[" menüleri. */
  const watchTriggers = (el: HTMLTextAreaElement, grew: boolean) => {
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
      const r = caretRect(el, pos - 1);
      setSlash({ start: pos - 1, query: '', index: 0, at: { top: r.top, left: Math.min(r.left, window.innerWidth - 270) } });
    } else if (v.slice(pos - 2, pos) === '[[') {
      openLink({ start: pos - 2, end: pos });
    }
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const el = e.currentTarget;
    if (slash) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const n = slashItems.length || 1;
        setSlash({ ...slash, index: (slash.index + (e.key === 'ArrowDown' ? 1 : -1) + n) % n });
        return;
      }
      if ((e.key === 'Enter' || e.key === 'Tab') && slashItems.length) {
        e.preventDefault();
        runSlash(slashItems[Math.min(slash.index, slashItems.length - 1)]!);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setSlash(null);
        return;
      }
    }
    if (isMod(e)) {
      if (e.code === 'KeyF' && e.shiftKey) return; // odak modu: üst bileşende
      if (e.code === 'KeyF') {
        e.preventDefault();
        setFinding(true);
        return;
      }
      if (e.code === 'KeyK') {
        // Komut paleti de ⌘K dinler; yazı alanındayken bağlantı araması açılır.
        e.preventDefault();
        e.stopPropagation();
        openLink();
        return;
      }
      if (e.code === 'Slash') {
        e.preventDefault();
        setHelp(true);
        return;
      }
      const k = KEYS.find((x) => x.test(e));
      if (k) {
        e.preventDefault();
        applyFormat(el, k.format);
      }
      return;
    }
    if (e.nativeEvent.isComposing || e.altKey) return;
    if (e.key === 'Enter' && !e.shiftKey) {
      const edit = smartEnter(el.value, el.selectionStart, el.selectionEnd);
      if (edit) {
        e.preventDefault();
        applyEdit(el, edit);
      }
    } else if (e.key === 'Tab') {
      const edit = indentList(el.value, el.selectionStart, el.selectionEnd, e.shiftKey);
      if (edit) {
        e.preventDefault();
        applyEdit(el, edit);
      }
    }
  };

  const onPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const el = e.currentTarget;
    const imgs = imagesOf(e.clipboardData.files);
    if (imgs.length) {
      e.preventDefault();
      uploadInBackground(imgs);
      return;
    }
    const text = e.clipboardData.getData('text/plain');
    const link = linkOnPaste(el.value, el.selectionStart, el.selectionEnd, text);
    if (link) {
      e.preventDefault();
      applyEdit(el, link);
      return;
    }
    // Google Docs, Notion ya da bir web sayfasından gelen biçimli metin Markdown'a çevrilir.
    const html = e.clipboardData.getData('text/html');
    if (html && hasItalic(html) && !italicTold.current) {
      italicTold.current = true;
      toast.info(pt('Italic text was pasted as plain text: the site’s design does not use italics. Use bold for emphasis.'));
    }
    if (html && isRichHtml(html)) {
      const md = htmlToMarkdown(html);
      if (md && md !== text.trim()) {
        e.preventDefault();
        insertText(el, el.selectionStart, el.selectionEnd, md);
      }
    }
  };

  const toolBtn = 'grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground';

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
        className="w-full resize-none bg-transparent text-3xl leading-tight font-bold tracking-tight outline-none [field-sizing:content] [font-stretch:92%] placeholder:text-muted-foreground sm:text-4xl"
      />}

      {/* Telefonda yazarken çubuk klavyenin üstüne yapışır (yeri boş kalır, metin kaymaz); öteki zamanlarda sayfanın üstünde durur. */}
      <div className={cn('sticky top-[4.25rem] z-10 -mx-1', docked && 'min-h-[3.125rem]', !noTitle && 'mt-3')} data-arac-cubugu>
        <div
          ref={bar}
          data-klavye={docked || undefined}
          className={cn(docked && 'fixed inset-x-0 z-40 !rounded-none !border-x-0 !border-b-0 !bg-card', 'flex items-center gap-0.5 overflow-x-auto [&>*]:shrink-0 rounded-lg border bg-card/90 p-1 [scrollbar-width:none] shadow-xs backdrop-blur')}
          style={{
            ...(docked && { bottom: dock }),
            ...(!docked && (edges.start || edges.end) && { maskImage: `linear-gradient(to right, ${edges.start ? 'transparent' : '#000'}, #000 1.5rem, #000 calc(100% - 1.5rem), ${edges.end ? 'transparent' : '#000'})` }),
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
          <span className="mx-0.5 h-5 w-px bg-border" />
          {TOOLS.map((t) => (
            <button
              key={t.format}
              type="button"
              title={t.label}
              aria-label={t.label}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => area.current && applyFormat(area.current, t.format)}
              className={toolBtn}
            >
              <t.icon className="size-4" />
            </button>
          ))}
          <button type="button" title={pt('Search and add a link (⌘K)')} aria-label={pt('Link')} onMouseDown={(e) => e.preventDefault()} onClick={() => area.current && openLink()} className={toolBtn}>
            <Link2 className="size-4" />
          </button>
          {ai && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button type="button" title={pt('Edit the selected text with AI (without a selection, the paragraph at the cursor)')} aria-label={pt('Edit with AI')} onMouseDown={(e) => e.preventDefault()} className={toolBtn}>
                  <WandSparkles className="size-4" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-60" onCloseAutoFocus={(e) => e.preventDefault()}>
                <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">{pt('The selected text or the paragraph at the cursor')}</DropdownMenuLabel>
                {(Object.keys(REWRITE_LABEL) as RewriteMode[]).map((m) => (
                  <DropdownMenuItem key={m} onSelect={() => askRewrite(m)}>{REWRITE_LABEL[m]}</DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <span className="mx-1 h-5 w-px bg-border" />
          <button
            type="button"
            title={pt('Add an image (you can also drag and drop or paste)')}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => picker.current?.click()}
            className="flex h-8 items-center gap-1.5 rounded-md px-2 text-sm text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <ImagePlus className="size-4" /> {pt('Image')}
          </button>
          <button
            type="button"
            title={pt('Add an image uploaded earlier')}
            aria-label={pt('Add an image from the library')}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onLibrary(inserter())}
            className="flex h-8 items-center gap-1.5 rounded-md px-2 text-sm text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <Images className="size-4" /> <span className="hidden sm:inline">{pt('Library')}</span>
          </button>
          {atImage && (
            <button
              type="button"
              title={pt('Alt text and caption of the image at the cursor')}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => area.current && openImage(area.current.selectionStart)}
              className="flex h-8 items-center gap-1.5 rounded-md bg-accent px-2 text-sm text-foreground hover:bg-accent/80"
            >
              <ImageIcon className="size-4" /> <span className="hidden sm:inline">{pt('Image settings')}</span>
            </button>
          )}
          <span className="tnum ms-auto shrink-0 px-2 text-xs whitespace-nowrap text-muted-foreground">
            {pt('{words} {words|word|words}{v2}', { words, v2: words > 0 && pt(' · {n} min', { n: readingMinutes(words) }) })}
            {longOn && words > 0 && <span className="text-caution">{pt(' · {longCount} long {longCount|sentence|sentences}', { longCount })}</span>}
          </span>
          {styled && (
            <button
              type="button"
              title={pt('Show long sentences (more than {LONG_SENTENCE} words)', { LONG_SENTENCE })}
              aria-label={pt('Show long sentences')}
              aria-pressed={longOn}
              onMouseDown={(e) => e.preventDefault()}
              onClick={toggleLong}
              className={cn(toolBtn, longOn && 'bg-accent text-foreground')}
            >
              <Highlighter className="size-4" />
            </button>
          )}
          <button type="button" title={pt('Find and replace (⌘F)')} aria-label={pt('Find and replace')} aria-pressed={finding} onClick={() => setFinding((v) => !v)} className={cn(toolBtn, finding && 'bg-accent text-foreground')}>
            <Search className="size-4" />
          </button>
          <button type="button" title={pt('Keyboard shortcuts (⌘/)')} aria-label={pt('Keyboard shortcuts')} onClick={() => setHelp(true)} className={cn(toolBtn, 'hidden sm:grid')}>
            <Keyboard className="size-4" />
          </button>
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

      <div className="relative mt-4">
      {styled && (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden text-[1.0625rem] leading-[1.75] break-words whitespace-pre-wrap text-foreground">
          {tokens.map((t, i) => (t.kinds.length ? <span key={i} className={t.kinds.map((k) => KIND[k]).join(' ')}>{t.text}</span> : t.text))}
          {/* Sondaki boş satır da yer kaplasın. */}
          {'\u200b'}
        </div>
      )}
      <textarea
        ref={area}
        value={draft.body}
        onChange={(e) => {
          const grew = e.target.value.length > draft.body.length;
          onChange({ body: e.target.value });
          if (!quiet.current) watchTriggers(e.target, grew);
          if (typewriter) revealCaret(e.target, e.target.selectionStart, true);
        }}
        onKeyDown={onKeyDown}
        onBlur={() => setSlash(null)}
        onSelect={(e) => {
          const el = e.currentTarget;
          const on = el.selectionStart === el.selectionEnd && Boolean(imageAt(el.value, el.selectionStart));
          if (on !== atImage) setAtImage(on);
        }}
        onClick={() => slash && setSlash(null)}
        onPaste={onPaste}
        onDragOver={(e) => {
          if ([...e.dataTransfer.items].some((i) => i.kind === 'file')) {
            e.preventDefault();
            setDragging(true);
          }
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          setDragging(false);
          const imgs = imagesOf(e.dataTransfer.files);
          if (imgs.length) {
            e.preventDefault();
            // Bırakılan yere yazılsın: imleç bırakma noktasına taşınır (tarayıcı destekliyorsa).
            const el = e.currentTarget;
            const pos = (document as Document & { caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null }).caretPositionFromPoint?.(e.clientX, e.clientY);
            if (pos && pos.offsetNode === el) el.setSelectionRange(pos.offset, pos.offset);
            uploadInBackground(imgs);
            return;
          }
          const md = markdownOf(e.dataTransfer.files);
          if (md && onImportFile) {
            e.preventDefault();
            onImportFile(md);
          }
        }}
        placeholder={hint.body}
        aria-label={pt('Post ({langName})', { langName })}
        aria-describedby={starter && !draft.body ? `baslangic-${locale}` : undefined}
        spellCheck
        className={cn(
          'relative block min-h-[55dvh] w-full resize-none rounded-lg bg-transparent text-[1.0625rem] leading-[1.75] outline-none [field-sizing:content] placeholder:text-muted-foreground',
          // Katman varken metin alanının yazısı saydamdır: görünen, arkadaki renklendirilmiş kopyadır; imleç ve seçim buradadır.
          styled && 'text-transparent caret-foreground selection:bg-write/20 selection:text-transparent',
          dragging && 'ring-2 ring-ring/60 ring-offset-4 ring-offset-background',
        )}
      />
      {/* Boş yazıda başlangıç seçenekleri: yer tutucunun altında, metin alanının üstünde durur (yazmaya başlayınca kaybolur,
          yerleşim kaymaz). */}
      {starter && !draft.body && (
        <div id={`baslangic-${locale}`} className="absolute top-[3.25rem] start-0 flex flex-wrap gap-2" role="group" aria-label={pt('Ways to start')}>
          {onTemplate && (
            <button type="button" onClick={() => onTemplate(inserter())} className="flex h-8 items-center gap-1.5 rounded-full border bg-card px-3 text-ui text-muted-foreground shadow-xs hover:text-foreground">
              <LayoutTemplate className="size-3.5" />{pt('Start from a template')}
            </button>
          )}
          {onImportFile && (
            <button type="button" onClick={() => mdPicker.current?.click()} className="flex h-8 items-center gap-1.5 rounded-full border bg-card px-3 text-ui text-muted-foreground shadow-xs hover:text-foreground">
              <FileUp className="size-3.5" />{pt('Import Markdown')}
            </button>
          )}
        </div>
      )}
      </div>

      {slash && <SlashMenu items={slashItems} index={Math.min(slash.index, Math.max(0, slashItems.length - 1))} at={slash.at} onPick={(i) => runSlash(i as (typeof SLASH)[number])} onHover={(index) => setSlash({ ...slash, index })} />}
      <LinkSearch open={Boolean(linking)} locale={locale} pool={linkPool} initial={linking?.label ?? ''} onPick={pickLink} onClose={() => { setLinking(null); area.current?.focus(); }} />
      <LinkSearch open={Boolean(filing)} only="downloads" locale={locale} pool={linkPool} initial="" onPick={pickFile} onClose={() => { setFiling(null); area.current?.focus(); }} />
      <Shortcuts open={help} onOpenChange={setHelp} />
      <ImageSettings
        image={imgEdit}
        onApply={applyImage}
        onClose={() => {
          setImgEdit(null);
          area.current?.focus();
        }}
      />
      <Rewrite
        state={rewrite}
        onApply={applyRewrite}
        onRetry={() => rewrite && askRewrite(rewrite.mode, { start: rewrite.start, end: rewrite.end, original: rewrite.original })}
        onClose={() => {
          rewriteReq.current?.abort();
          setRewrite(null);
          area.current?.focus();
        }}
      />
    </div>
  );
}
