import { useEffect, useRef, useState } from 'react';
import {
  Bold, Clapperboard, Code, FileUp, Heading2, Heading3, ImagePlus, Images, Info, Keyboard, LayoutTemplate, Library, Lightbulb, Link2, List, ListOrdered,
  Minus, Quote, Search, Strikethrough, Superscript, Table, TriangleAlert,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { displayName, type Locale } from '@/lib/locale';
import { applyEdit, applyFormat, insertBlock, insertText, readingMinutes, wordCount, type Format } from './markdown';
import { htmlToMarkdown, indentList, isRichHtml, linkOnPaste, revealCaret, smartEnter, caretRect } from './editing';
import { FindBar } from './FindBar';
import { LinkSearch, type LinkPick } from './LinkSearch';
import { Shortcuts } from './Shortcuts';
import { filterSlash, SlashMenu, type SlashItem } from './SlashMenu';
import type { LinkTarget } from './SeoPanel';

export interface Draft { title: string; slug: string; slugTouched: boolean; excerpt: string; body: string; tags: string; series: string; seoTitle: string; seoDescription: string; focusKeyword: string; canonicalUrl: string; socialTitle: string; socialDescription: string }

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

const imageOf = (files: FileList | null | undefined) => [...(files ?? [])].find((f) => f.type.startsWith('image/')) ?? null;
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
  autoFocus?: boolean;
  label?: string;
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
  const [linking, setLinking] = useState<{ mode: 'link' | 'embed'; start: number; end: number; label: string } | null>(null);
  const words = wordCount(draft.body);
  const slashItems = filterSlash(SLASH.filter((s) => (s.action !== 'template' || onTemplate) && (s.action !== 'import' || onImportFile)), slash?.query ?? '') as typeof SLASH;

  /** İmlecin şimdiki yerine, sonradan verilen Markdown'ı yazan işlev. */
  const inserter = () => {
    const el = area.current!;
    const at = { s: el.selectionStart, e: el.selectionEnd };
    return (md: string) => {
      const before = el.value.slice(0, at.s);
      const pad = before && !before.endsWith('\n\n') ? (before.endsWith('\n') ? '\n' : '\n\n') : '';
      el.focus();
      el.setSelectionRange(at.s, at.e);
      const text = `${pad}${md}\n\n`;
      // Açık bir pencere odağı tutuyorsa (kütüphane) metin kutusu odağı alamaz; execCommand o zaman
      // pencerenin içindeki kutuya yazardı. Odak alınamadıysa metin doğrudan yazılır.
      if (document.activeElement !== el || !document.execCommand?.('insertText', false, text)) {
        el.setRangeText(text, at.s, at.e, 'end');
        el.dispatchEvent(new Event('input', { bubbles: true }));
      }
    };
  };
  const askImage = (file: File) => onImage(file, inserter());

  const openLink = (mode: 'link' | 'embed', range?: { start: number; end: number }) => {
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
      if (l.mode === 'embed') {
        insertBlock(el, p.path.startsWith('/') ? origin + p.path : p.path);
      } else {
        const text = l.label || p.title || p.path;
        insertText(el, l.start, l.end, `[${text.replace(/[[\]]/g, '')}](${p.path})`);
      }
    });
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
    const f = imageOf(e.clipboardData.files);
    if (f) {
      e.preventDefault();
      askImage(f);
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
      <textarea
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
      />

      <div className="sticky top-[4.25rem] z-10 -mx-1 mt-3" data-arac-cubugu>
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
          <span className="tnum ml-auto shrink-0 px-2 text-xs whitespace-nowrap text-muted-foreground">
            {words} kelime{words > 0 && ` · ${readingMinutes(words)} dk`}
          </span>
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

      <textarea
        ref={area}
        value={draft.body}
        onChange={(e) => {
          const grew = e.target.value.length > draft.body.length;
          onChange({ body: e.target.value });
          watchTriggers(e.target, grew);
          if (typewriter) revealCaret(e.target, e.target.selectionStart, true);
        }}
        onKeyDown={onKeyDown}
        onBlur={() => setSlash(null)}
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
          const f = imageOf(e.dataTransfer.files);
          if (f) {
            e.preventDefault();
            askImage(f);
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
        spellCheck
        className={cn(
          'mt-4 block min-h-[55dvh] w-full resize-none rounded-lg bg-transparent text-[1.0625rem] leading-[1.75] outline-none [field-sizing:content] placeholder:text-muted-foreground/60',
          dragging && 'ring-2 ring-ring/40 ring-offset-4 ring-offset-background',
        )}
      />

      {slash && <SlashMenu items={slashItems} index={Math.min(slash.index, Math.max(0, slashItems.length - 1))} at={slash.at} onPick={(i) => runSlash(i as (typeof SLASH)[number])} onHover={(index) => setSlash({ ...slash, index })} />}
      <LinkSearch open={Boolean(linking)} mode={linking?.mode ?? 'link'} locale={locale} pool={linkPool} initial={linking?.label ?? ''} onPick={pickLink} onClose={() => { setLinking(null); area.current?.focus(); }} />
      <Shortcuts open={help} onOpenChange={setHelp} />
    </div>
  );
}
