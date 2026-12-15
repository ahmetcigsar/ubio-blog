import { countWords } from '@/lib/words';
import { aiRequest } from './ai';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bold, Clapperboard, Code, FileUp, Heading2, Heading3, Highlighter, Image as ImageIcon, ImagePlus, Images, Info, Keyboard, LayoutTemplate, Library, Lightbulb, Link2, List, ListOrdered,
  Minus, Quote, Search, Strikethrough, Superscript, Table, TriangleAlert, WandSparkles,
} from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { uploadImage } from './ImageDialog';
import { displayName, type Locale } from '@/lib/locale';
import { applyEdit, applyFormat, insertBlock, insertText, readingMinutes, wordCount, type Format } from './markdown';
import { htmlToMarkdown, imageAt, imageMarkdown, indentList, isRichHtml, linkOnPaste, paragraphAt, revealCaret, smartEnter, caretRect } from './editing';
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

export interface Draft { title: string; slug: string; slugTouched: boolean; excerpt: string; body: string; tags: string; series: string; seoTitle: string; seoDescription: string; focusKeyword: string; canonicalUrl: string; socialTitle: string; socialDescription: string; /** Yapay zekâ (GEO) için kısa yanıt; eski taslaklarda olmayabilir. */ summary?: string; /** E-bülten: duyuru e-postasının başındaki kişisel not. */ newsletterNote?: string }

const TOOLS: { format: Format; label: string; icon: typeof Bold }[] = [
  { format: 'h2', label: 'Ara başlık (⌘⌥2)', icon: Heading2 },
  { format: 'h3', label: 'Küçük başlık (⌘⌥3)', icon: Heading3 },
  { format: 'bold', label: 'Kalın (⌘B)', icon: Bold },
  { format: 'strike', label: 'Üstü çizili (⌘⇧X)', icon: Strikethrough },
  { format: 'quote', label: 'Alıntı (⌘⇧9)', icon: Quote },
  { format: 'ul', label: 'Madde listesi (⌘⇧8)', icon: List },
  { format: 'ol', label: 'Numaralı liste (⌘⇧7)', icon: ListOrdered },
  { format: 'code', label: 'Kod (⌘E)', icon: Code },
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

const SLASH: (SlashItem & { action: Format | 'image' | 'library' | 'video' | 'embed' | 'link' | 'template' | 'import' })[] = [
  { id: 'h2', action: 'h2', label: 'Ara başlık', hint: '##', icon: Heading2, keywords: 'baslik heading h2' },
  { id: 'h3', action: 'h3', label: 'Küçük başlık', hint: '###', icon: Heading3, keywords: 'baslik heading h3' },
  { id: 'ul', action: 'ul', label: 'Madde listesi', hint: '-', icon: List, keywords: 'liste list madde' },
  { id: 'ol', action: 'ol', label: 'Numaralı liste', hint: '1.', icon: ListOrdered, keywords: 'liste list sira' },
  { id: 'quote', action: 'quote', label: 'Alıntı', hint: '>', icon: Quote, keywords: 'quote alinti' },
  { id: 'note', action: 'note', label: 'Not kutusu', icon: Info, keywords: 'callout not bilgi' },
  { id: 'tip', action: 'tip', label: 'İpucu kutusu', icon: Lightbulb, keywords: 'callout ipucu tip' },
  { id: 'warning', action: 'warning', label: 'Uyarı kutusu', icon: TriangleAlert, keywords: 'callout uyari dikkat' },
  { id: 'image', action: 'image', label: 'Görsel yükle', icon: ImagePlus, keywords: 'resim foto image gorsel' },
  { id: 'library', action: 'library', label: 'Kütüphaneden görsel', icon: Images, keywords: 'resim foto image kutuphane' },
  { id: 'video', action: 'video', label: 'Video ya da müzik göm', hint: 'YouTube, Vimeo, Spotify', icon: Clapperboard, keywords: 'video youtube vimeo spotify muzik embed gom' },
  { id: 'embed', action: 'embed', label: 'Kayıt göm', hint: 'kart', icon: Library, keywords: 'kayit film kitap album kart embed gom' },
  { id: 'link', action: 'link', label: 'İç bağlantı', hint: '⌘K', icon: Link2, keywords: 'link baglanti yazi' },
  { id: 'code', action: 'code', label: 'Kod bloğu', hint: '```', icon: Code, keywords: 'kod code' },
  { id: 'table', action: 'table', label: 'Tablo', icon: Table, keywords: 'tablo table' },
  { id: 'hr', action: 'hr', label: 'Ayraç', hint: '---', icon: Minus, keywords: 'ayrac cizgi hr divider' },
  { id: 'footnote', action: 'footnote', label: 'Dipnot', hint: '[^1]', icon: Superscript, keywords: 'dipnot footnote kaynak' },
  { id: 'template', action: 'template', label: 'Şablon ekle', icon: LayoutTemplate, keywords: 'sablon template kalip' },
  { id: 'import', action: 'import', label: 'Markdown dosyası içe aktar', hint: '.md', icon: FileUp, keywords: 'ice aktar import dosya md' },
];

// Yer tutucular metnin dilindedir; çevirisi olmayan dilde İngilizcesi gösterilir.
const HINTS: Record<string, { title: string; body: string }> = {
  tr: { title: 'Başlık', body: 'Yazmaya başlayın… Blok eklemek için / yazın.' },
  en: { title: 'Title', body: 'Start writing… Type / to add a block.' },
};

// Markdown görünümünde parça türlerinin biçimi. Yalnızca renk, zemin, alt çizgi ve çizgiyle kalınlık izlenimi:
// yazı tipi, boyut ya da boşluk değişirse arka katmandaki satırlar metin alanındakilerden kayar.
const KIND: Record<Kind, string> = {
  mark: 'text-muted-foreground/55',
  heading: 'text-foreground [-webkit-text-stroke:0.035em_currentColor]',
  strong: '[-webkit-text-stroke:0.03em_currentColor]',
  strike: 'text-muted-foreground line-through',
  quote: 'text-muted-foreground',
  code: 'rounded-sm bg-muted text-foreground',
  codeblock: 'bg-muted/70 text-muted-foreground',
  link: 'text-[color:var(--write)] underline decoration-[color:var(--write)]/35 underline-offset-4',
  url: 'text-muted-foreground/55',
  list: 'text-[color:var(--write)]',
  // Uzun cümle: yalnızca zemin (satırlar kaymasın).
  long: 'rounded-[2px] bg-[color:var(--caution)]/20',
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
  origin,
  typewriter,
  autoFocus,
  label,
  dir,
  starter,
  onRecord,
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
  /** Sitenin adresi (https://ahmet.bio): gömülen kayıtlar tam adresle yazılır ki kendi satırında bağlantıya dönüşsün. */
  origin: string;
  /** Odak modunda imleç satırı ekranın ortasında tutulur. */
  typewriter?: boolean;
  /** Metin boşken başlangıç seçenekleri (şablon, kayıt hakkında yaz, içe aktar) gösterilsin. */
  starter?: boolean;
  /** "Bir kayıt hakkında yaz"da seçilen kayıt: kartı metne yazılır; başlık ve kapak üst bileşende dolar. */
  onRecord?: (p: LinkPick) => void;
  /** Yapay zekâ yardımı açık (seçili metni kısalt, sadeleştir, imla düzelt). */
  ai?: boolean;
  autoFocus?: boolean;
  label?: string;
  /** Başlık alanı gösterilmez (sayfa ve bülten metni gibi yalnızca gövdesi olan alanlar). */
  noTitle?: boolean;
}) {
  const hint = HINTS[locale] ?? HINTS.en!;
  const langName = displayName(locale, 'tr');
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
  const [slash, setSlash] = useState<{ start: number; query: string; index: number; at: { top: number; left: number } } | null>(null);
  const [linking, setLinking] = useState<{ mode: 'link' | 'embed' | 'start'; start: number; end: number; label: string } | null>(null);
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
  const slashItems = filterSlash(SLASH.filter((s) => (s.action !== 'template' || onTemplate) && (s.action !== 'import' || onImportFile)), slash?.query ?? '') as typeof SLASH;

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
      const name = file.name.replace(/[[\]()]/g, '').slice(0, 40) || 'görsel';
      const placeholder = `![Yükleniyor: ${name}…](${token})`;
      inserter()(placeholder);
      uploadImage(file, '')
        .then((img) => {
          const md = `![](${img.url})`;
          replaceText(placeholder, md);
          toast.success(files.length > 1 ? `“${name}” eklendi` : 'Görsel eklendi', {
            description: 'Alt metin, görseli göremeyenler ve arama motorları içindir.',
            action: {
              label: 'Alt metin yaz',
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
          toast.error(`“${name}” yüklenemedi: ${err.message}`);
        });
    }
  };

  const openLink = (mode: 'link' | 'embed' | 'start', range?: { start: number; end: number }) => {
    const el = area.current!;
    const start = range?.start ?? el.selectionStart;
    const end = range?.end ?? el.selectionEnd;
    setLinking({ mode, start, end, label: range ? '' : el.value.slice(start, end) });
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
      if (l.mode === 'embed' || l.mode === 'start') {
        insertBlock(el, p.path.startsWith('/') ? origin + p.path : p.path);
        if (l.mode === 'start') onRecord?.(p);
      } else {
        const text = l.label || p.title || p.path;
        insertText(el, l.start, l.end, `[${text.replace(/[[\]]/g, '')}](${p.path})`);
      }
    });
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
    if (countWords(r.original) < 3) return void toast.error('Düzenlemek için bir paragraf ya da birkaç cümle seçin.');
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
    if (start < 0) return void toast.error('Seçili metin bu arada değişti; yeniden seçip deneyin.');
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
    const a = item.action;
    if (a === 'image') return picker.current?.click();
    if (a === 'library') return onLibrary(inserter());
    if (a === 'template') return onTemplate?.(inserter());
    if (a === 'import') return mdPicker.current?.click();
    if (a === 'link') return openLink('link', { start: s.start, end: s.start });
    if (a === 'embed') return openLink('embed', { start: s.start, end: s.start });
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
      openLink('link', { start: pos - 2, end: pos });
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
        openLink('link');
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
          if (e.key === 'Enter') {
            e.preventDefault();
            area.current?.focus();
          }
        }}
        rows={1}
        maxLength={200}
        placeholder={hint.title}
        aria-label={`Başlık (${langName})`}
        className="w-full resize-none bg-transparent text-[1.9rem] leading-tight font-bold tracking-tight outline-none [field-sizing:content] [font-stretch:92%] placeholder:text-muted-foreground/50 sm:text-[2.25rem]"
      />}

      <div className={cn('sticky top-[4.25rem] z-10 -mx-1', !noTitle && 'mt-3')} data-arac-cubugu>
        <div className="flex items-center gap-0.5 overflow-x-auto [&>*]:shrink-0 rounded-lg border bg-card/90 p-1 [scrollbar-width:none] shadow-xs backdrop-blur" role="toolbar" aria-label="Biçim">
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
          <button type="button" title="Bağlantı ara ve ekle (⌘K)" aria-label="Bağlantı" onMouseDown={(e) => e.preventDefault()} onClick={() => area.current && openLink('link')} className={toolBtn}>
            <Link2 className="size-4" />
          </button>
          {ai && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button type="button" title="Seçili metni yapay zekâyla düzenle (seçim yoksa imlecin paragrafı)" aria-label="Yapay zekâyla düzenle" onMouseDown={(e) => e.preventDefault()} className={toolBtn}>
                  <WandSparkles className="size-4" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-60" onCloseAutoFocus={(e) => e.preventDefault()}>
                <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Seçili metin ya da imlecin paragrafı</DropdownMenuLabel>
                {(Object.keys(REWRITE_LABEL) as RewriteMode[]).map((m) => (
                  <DropdownMenuItem key={m} onSelect={() => askRewrite(m)}>{REWRITE_LABEL[m]}</DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <span className="mx-1 h-5 w-px bg-border" />
          <button
            type="button"
            title="Görsel ekle (sürükleyip bırakabilir ya da yapıştırabilirsiniz)"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => picker.current?.click()}
            className="flex h-8 items-center gap-1.5 rounded-md px-2 text-sm text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <ImagePlus className="size-4" /> Görsel
          </button>
          <button
            type="button"
            title="Daha önce yüklenmiş bir görseli ekle"
            aria-label="Kütüphaneden görsel ekle"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onLibrary(inserter())}
            className="flex h-8 items-center gap-1.5 rounded-md px-2 text-sm text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <Images className="size-4" /> <span className="hidden sm:inline">Kütüphane</span>
          </button>
          {atImage && (
            <button
              type="button"
              title="İmlecin üzerindeki görselin alt metni ve altyazısı"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => area.current && openImage(area.current.selectionStart)}
              className="flex h-8 items-center gap-1.5 rounded-md bg-accent px-2 text-sm text-foreground hover:bg-accent/80"
            >
              <ImageIcon className="size-4" /> <span className="hidden sm:inline">Görsel ayarları</span>
            </button>
          )}
          <span className="tnum ml-auto shrink-0 px-2 text-xs whitespace-nowrap text-muted-foreground">
            {words} kelime{words > 0 && ` · ${readingMinutes(words)} dk`}
            {longOn && words > 0 && <span className="text-[color:var(--caution)]">{` · ${longCount} uzun cümle`}</span>}
          </span>
          {styled && (
            <button
              type="button"
              title={`Uzun cümleleri göster (${LONG_SENTENCE} kelimeden uzun)`}
              aria-label="Uzun cümleleri göster"
              aria-pressed={longOn}
              onMouseDown={(e) => e.preventDefault()}
              onClick={toggleLong}
              className={cn(toolBtn, longOn && 'bg-accent text-foreground')}
            >
              <Highlighter className="size-4" />
            </button>
          )}
          <button type="button" title="Bul ve değiştir (⌘F)" aria-label="Bul ve değiştir" aria-pressed={finding} onClick={() => setFinding((v) => !v)} className={cn(toolBtn, finding && 'bg-accent text-foreground')}>
            <Search className="size-4" />
          </button>
          <button type="button" title="Klavye kısayolları (⌘/)" aria-label="Klavye kısayolları" onClick={() => setHelp(true)} className={cn(toolBtn, 'hidden sm:grid')}>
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
        aria-label={`Yazı (${langName})`}
        aria-describedby={starter && !draft.body ? `baslangic-${locale}` : undefined}
        spellCheck
        className={cn(
          'relative block min-h-[55dvh] w-full resize-none rounded-lg bg-transparent text-[1.0625rem] leading-[1.75] outline-none [field-sizing:content] placeholder:text-muted-foreground/60',
          // Katman varken metin alanının yazısı saydamdır: görünen, arkadaki renklendirilmiş kopyadır; imleç ve seçim buradadır.
          styled && 'text-transparent caret-foreground selection:bg-[color:var(--write)]/25 selection:text-transparent',
          dragging && 'ring-2 ring-ring/40 ring-offset-4 ring-offset-background',
        )}
      />
      {/* Boş yazıda başlangıç seçenekleri: yer tutucunun altında, metin alanının üstünde durur (yazmaya başlayınca kaybolur,
          yerleşim kaymaz). */}
      {starter && !draft.body && (
        <div id={`baslangic-${locale}`} className="absolute top-[3.25rem] left-0 flex flex-wrap gap-2" role="group" aria-label="Başlangıç seçenekleri">
          {onTemplate && (
            <button type="button" onClick={() => onTemplate(inserter())} className="flex h-8 items-center gap-1.5 rounded-full border bg-card px-3 text-[0.8125rem] text-muted-foreground shadow-xs hover:text-foreground">
              <LayoutTemplate className="size-3.5" />Şablondan başla
            </button>
          )}
          {onRecord && (
            <button type="button" onClick={() => openLink('start', { start: 0, end: 0 })} className="flex h-8 items-center gap-1.5 rounded-full border bg-card px-3 text-[0.8125rem] text-muted-foreground shadow-xs hover:text-foreground">
              <Library className="size-3.5" />Bir kayıt hakkında yaz
            </button>
          )}
          {onImportFile && (
            <button type="button" onClick={() => mdPicker.current?.click()} className="flex h-8 items-center gap-1.5 rounded-full border bg-card px-3 text-[0.8125rem] text-muted-foreground shadow-xs hover:text-foreground">
              <FileUp className="size-3.5" />Markdown içe aktar
            </button>
          )}
        </div>
      )}
      </div>

      {slash && <SlashMenu items={slashItems} index={Math.min(slash.index, Math.max(0, slashItems.length - 1))} at={slash.at} onPick={(i) => runSlash(i as (typeof SLASH)[number])} onHover={(index) => setSlash({ ...slash, index })} />}
      <LinkSearch open={Boolean(linking)} mode={linking?.mode === 'link' || !linking ? 'link' : 'embed'} locale={locale} pool={linkPool} initial={linking?.label ?? ''} onPick={pickLink} onClose={() => { setLinking(null); area.current?.focus(); }} />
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
