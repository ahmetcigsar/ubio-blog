import { useEffect, useRef, useState } from 'react';
import { Bold, Code, Heading2, Heading3, ImagePlus, Images, Link2, List, ListOrdered, Quote } from 'lucide-react';
import { cn } from '@/lib/utils';
import { displayName, type Locale } from '@/lib/locale';
import { applyFormat, readingMinutes, wordCount, type Format } from './markdown';

export interface Draft { title: string; slug: string; slugTouched: boolean; excerpt: string; body: string; tags: string; seoTitle: string; seoDescription: string; focusKeyword: string; canonicalUrl: string; socialTitle: string; socialDescription: string }

const TOOLS: { format: Format; label: string; icon: typeof Bold; key?: string }[] = [
  { format: 'h2', label: 'Ara başlık', icon: Heading2 },
  { format: 'h3', label: 'Küçük başlık', icon: Heading3 },
  { format: 'bold', label: 'Kalın (⌘B)', icon: Bold, key: 'b' },
  { format: 'link', label: 'Bağlantı', icon: Link2 },
  { format: 'quote', label: 'Alıntı', icon: Quote },
  { format: 'ul', label: 'Madde listesi', icon: List },
  { format: 'ol', label: 'Numaralı liste', icon: ListOrdered },
  { format: 'code', label: 'Kod', icon: Code },
];

// Yer tutucular metnin dilindedir; çevirisi olmayan dilde İngilizcesi gösterilir.
const HINTS: Record<string, { title: string; body: string }> = {
  tr: { title: 'Başlık', body: 'Yazmaya başlayın… Markdown kullanabilirsiniz.' },
  en: { title: 'Title', body: 'Start writing… Markdown works here.' },
};

const imageOf = (files: FileList | null | undefined) => [...(files ?? [])].find((f) => f.type.startsWith('image/')) ?? null;

/** Bir dilin başlık + Markdown gövdesi. Görsel sürükle-bırak ya da yapıştırmayla eklenir. */
export function MarkdownPane({
  locale,
  draft,
  onChange,
  onImage,
  onLibrary,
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
  const picker = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const words = wordCount(draft.body);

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

      <div className="sticky top-[4.25rem] z-10 -mx-1 mt-3 flex items-center gap-0.5 overflow-x-auto [&>*]:shrink-0 rounded-lg border bg-card/90 p-1 [scrollbar-width:none] shadow-xs backdrop-blur lg:top-[4.25rem]" role="toolbar" aria-label="Biçim">
        {TOOLS.map((t) => (
          <button
            key={t.format}
            type="button"
            title={t.label}
            aria-label={t.label}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => area.current && applyFormat(area.current, t.format)}
            className="grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <t.icon className="size-4" />
          </button>
        ))}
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
        <span className="tnum ml-auto shrink-0 px-2 text-xs whitespace-nowrap text-muted-foreground">
          {words} kelime{words > 0 && ` · ${readingMinutes(words)} dk`}
        </span>
      </div>

      <textarea
        ref={area}
        value={draft.body}
        onChange={(e) => onChange({ body: e.target.value })}
        onKeyDown={(e) => {
          const tool = TOOLS.find((t) => t.key && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === t.key);
          if (tool) {
            e.preventDefault();
            applyFormat(e.currentTarget, tool.format);
          }
        }}
        onPaste={(e) => {
          const f = imageOf(e.clipboardData.files);
          if (f) {
            e.preventDefault();
            askImage(f);
          }
        }}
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
    </div>
  );
}
