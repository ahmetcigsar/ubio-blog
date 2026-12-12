import { useEffect, useState } from 'react';
import { Monitor, Smartphone } from 'lucide-react';
import { cn } from '@/lib/utils';
import { readingMinutes, wordCount } from './markdown';

/** Sitedeki işleyiciyle (sunucuda) üretilen canlı önizleme; yazmayı durdurduktan kısa süre sonra yenilenir.
 *  Yazı sayfasındaki gibi kapak, tarih, okuma süresi ve etiketlerle; telefon genişliği de denenebilir. */
export function Preview({ title, body, lang, dir, cover, date, tags, scrollRef, scrolls }: {
  title: string;
  body: string;
  lang: string;
  dir?: 'ltr' | 'rtl';
  cover?: string | null;
  /** Yayın tarihi (gösterilecek biçimde); boşsa "Taslak". */
  date?: string;
  tags?: string[];
  /** Bölünmüş görünümde kaydırma eşlemesi için kaydırılan kutu. */
  scrollRef?: React.Ref<HTMLDivElement>;
  /** Önizleme kendi içinde kaydırılsın mı (bölünmüş görünüm). */
  scrolls?: boolean;
}) {
  const [html, setHtml] = useState('');
  const [failed, setFailed] = useState(false);
  const [device, setDevice] = useState<'desktop' | 'mobile'>('desktop');

  useEffect(() => {
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      try {
        const res = await fetch('/api/yonetim/onizleme', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ body, locale: lang }),
          signal: ctrl.signal,
        });
        if (!res.ok) throw new Error();
        setHtml((await res.json()).html);
        setFailed(false);
      } catch (e) {
        if ((e as Error).name !== 'AbortError') setFailed(true);
      }
    }, 300);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [body, lang]);

  const words = wordCount(body);
  const btn = (on: boolean) => cn('grid size-7 place-items-center rounded-md', on ? 'bg-card text-foreground shadow-sm dark:bg-white/12' : 'text-muted-foreground hover:text-foreground');

  return (
    <div className="grid gap-2">
      <div className="flex items-center justify-end gap-2">
        <span className="text-xs text-muted-foreground">Önizleme</span>
        <div className="inline-flex rounded-lg bg-muted p-0.5" role="group" aria-label="Önizleme genişliği">
          <button type="button" className={btn(device === 'desktop')} aria-pressed={device === 'desktop'} onClick={() => setDevice('desktop')} title="Masaüstü"><Monitor className="size-3.5" /></button>
          <button type="button" className={btn(device === 'mobile')} aria-pressed={device === 'mobile'} onClick={() => setDevice('mobile')} title="Telefon (390 px)"><Smartphone className="size-3.5" /></button>
        </div>
      </div>
      <div ref={scrollRef} className={cn(scrolls && 'max-h-[calc(100dvh-8rem)] overflow-y-auto overscroll-contain rounded-2xl')}>
        <article
          lang={lang}
          dir={dir}
          className={cn('yazi-onizleme mx-auto rounded-2xl border bg-card px-6 py-7 shadow-tile sm:px-9', device === 'mobile' && 'max-w-[390px] px-5 sm:px-5')}
        >
          {cover && <img src={cover} alt="" className="mb-6 aspect-[1.91/1] w-full rounded-xl object-cover" />}
          <h1 className="onizleme-baslik">{title || <span className="text-muted-foreground">Başlıksız</span>}</h1>
          <p className="onizleme-bilgi">
            <span>{date || 'Taslak'}</span>
            {words > 0 && <span>{readingMinutes(words)} dk okuma</span>}
            {tags?.map((t) => <span key={t}>#{t}</span>)}
          </p>
          {failed && <p className="text-sm text-destructive">Önizleme yüklenemedi.</p>}
          {/* html, sunucuda renderMarkdown içinde sanitize-html'den geçmiştir (sitedeki yazılarla aynı izin listesi). */}
          {body.trim() ? <div dangerouslySetInnerHTML={{ __html: html }} /> : <p className="text-muted-foreground">Yazdıkça burada sitedeki görünümü belirir.</p>}
        </article>
      </div>
    </div>
  );
}
