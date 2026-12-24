// Sunucu formlarındaki Markdown alanı (Hakkımda, Gizlilik, serbest sayfalar, e-bülten): yazı düzenleyicisinin
// araç çubuğu, "/" menüsü, görsel yükleme ve kütüphane, iç bağlantı araması burada da çalışır. Değer gizli bir
// alanla formla birlikte gönderilir; değişince formun "kaydedilmemiş değişiklik" uyarısı için `input` olayı atılır.
import { useEffect, useRef, useState } from 'react';
import type { Locale } from '@/lib/locale';
import { MarkdownPane, type Draft, type PaneArea } from './post/MarkdownPane';
import { ImageDialog, type Uploaded } from './post/ImageDialog';
import { LibraryDialog, libraryMarkdown } from './post/LibraryDialog';

const EMPTY: Draft = { title: '', slug: '', slugTouched: false, excerpt: '', body: '', tags: '', series: '', seoTitle: '', seoDescription: '', focusKeyword: '', canonicalUrl: '', socialTitle: '', socialDescription: '' };

export default function MarkdownField({
  name,
  value,
  locale,
  dir,
  label,
  minHeight = '16rem',
  id,
  onChange,
  onArea,
}: {
  /** Formdaki alan adı. */
  name: string;
  value: string;
  locale: Locale;
  dir?: 'ltr' | 'rtl';
  label?: string;
  minHeight?: string;
  /** Metin değişince (React içinde kullanılırken); `name` boşsa formda ayrıca alan oluşmaz. */
  onChange?: (body: string) => void;
  /** Metin alanı: imlecin yerine blok yazan düğmeler için. */
  onArea?: (el: PaneArea | null) => void;
  /** Kabın kimliği (sayfadaki önizleme düğmesi kabı gizleyip gösterir). */
  id?: string;
}) {
  const [body, setBody] = useState(value);
  const [upload, setUpload] = useState<{ file: File; insert: (md: string) => void } | null>(null);
  const [library, setLibrary] = useState<((md: string) => void) | null>(null);
  const hidden = useRef<HTMLInputElement>(null);
  const first = useRef(true);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    hidden.current?.dispatchEvent(new Event('input', { bubbles: true }));
    onChange?.(body);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [body]);

  const onUploaded = (img: Uploaded) => {
    upload?.insert(`![${img.alt}](${img.url}${img.caption ? ` "${img.caption.replace(/"/g, "'")}"` : ''})`);
    setUpload(null);
  };
  const onPicked = (img: Uploaded) => {
    library?.(libraryMarkdown([img]));
    setLibrary(null);
  };
  const onPickedMany = (imgs: Uploaded[]) => {
    library?.(libraryMarkdown(imgs));
    setLibrary(null);
  };

  return (
    <div id={id} className="rounded-lg border bg-background px-3 pt-2 pb-3 [&_.yazi-alani]:[--yazi-en-az:var(--mf-min)]" style={{ '--mf-min': minHeight } as React.CSSProperties}>
      <input ref={hidden} type="hidden" name={name || undefined} value={body} />
      <MarkdownPane
        noTitle
        onArea={onArea}
        locale={locale}
        dir={dir}
        label={label}
        draft={{ ...EMPTY, body }}
        onChange={(p) => p.body !== undefined && setBody(p.body)}
        onImage={(file, insert) => setUpload({ file, insert })}
        onLibrary={(insert) => setLibrary(() => insert)}
        linkPool={[]}
      />
      <ImageDialog file={upload?.file ?? null} purpose="body" onDone={onUploaded} onCancel={() => setUpload(null)} />
      <LibraryDialog open={Boolean(library)} purpose="body" onPick={onPicked} onPickMany={onPickedMany} onCancel={() => setLibrary(null)} />
    </div>
  );
}
