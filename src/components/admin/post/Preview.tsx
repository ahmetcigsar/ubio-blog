import { pt } from '@/lib/pt';
import { useEffect, useState } from 'react';
import { Monitor, Smartphone } from 'lucide-react';
import { cn } from '@/lib/utils';
import { trustedHtml } from '../trusted-html';
import { readingMinutes, wordCount } from './markdown';

/** Sitedeki işleyiciyle (sunucuda) üretilen canlı önizleme; yazmayı durdurduktan kısa süre sonra yenilenir.
 *  Yazı sayfasındaki gibi kapak, tarih, okuma süresi ve etiketlerle; telefon genişliği de denenebilir. */
export function Preview({ title, body, lang, dir, cover, date, tags, scrollRef, scrolls, intro }: {
  /** Sayfanın tanıtımı: verilirse (boş olsa da) yazıya özgü tarih satırının yerinde görünür. */
  intro?: string;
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
        const res = await fetch('/api/admin/preview', {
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
        <span className="text-xs text-muted-foreground">{pt('Preview')}</span>
        <div className="inline-flex rounded-lg bg-muted p-0.5" role="group" aria-label={pt('Preview width')}>
          <button type="button" className={btn(device === 'desktop')} aria-pressed={device === 'desktop'} onClick={() => setDevice('desktop')} title={pt('Desktop')}><Monitor className="size-3.5" /></button>
          <button type="button" className={btn(device === 'mobile')} aria-pressed={device === 'mobile'} onClick={() => setDevice('mobile')} title={pt('Phone (390 px)')}><Smartphone className="size-3.5" /></button>
        </div>
      </div>
      <div ref={scrollRef} className={cn(scrolls && 'max-h-[calc(100dvh-8rem)] overflow-y-auto overscroll-contain rounded-2xl')}>
        <article
          lang={lang}
          dir={dir}
          className={cn('yazi-onizleme mx-auto rounded-2xl border bg-card px-6 py-7 shadow-tile sm:px-9', device === 'mobile' && 'max-w-[390px] px-5 sm:px-5')}
        >
          {cover && <img src={cover} alt="" className="mb-6 aspect-[1.91/1] w-full rounded-xl object-cover" />}
          <h1 className="onizleme-baslik">{title || <span className="text-muted-foreground">{pt('Untitled')}</span>}</h1>
          {intro !== undefined && intro && <p className="text-lg text-muted-foreground">{intro}</p>}
          {intro === undefined && <p className="onizleme-bilgi">
            <span>{date || pt('Draft')}</span>
            {words > 0 && <span>{pt('{words} min read', { words: readingMinutes(words) })}</span>}
            {tags?.map((t) => <span key={t}>#{t}</span>)}
          </p>}
          {failed && <p className="text-sm text-destructive">{pt('The preview could not be loaded.')}</p>}
          {/* html, sunucuda renderMarkdown içinde sanitize-html'den geçmiştir (sitedeki yazılarla aynı izin listesi). */}
          {body.trim() ? <div dangerouslySetInnerHTML={{ __html: trustedHtml(html) }} /> : <p className="text-muted-foreground">{intro === undefined ? pt('As you write, the post appears here as it will look on the site.') : pt('As you write, the page appears here as it will look on the site.')}</p>}
        </article>
      </div>
    </div>
  );
}
