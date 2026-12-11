import { useEffect, useState } from 'react';

/** Sitedeki işleyiciyle (sunucuda) üretilen canlı önizleme; yazmayı durdurduktan kısa süre sonra yenilenir. */
export function Preview({ title, body, lang, dir }: { title: string; body: string; lang: string; dir?: 'ltr' | 'rtl' }) {
  const [html, setHtml] = useState('');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      try {
        const res = await fetch('/api/yonetim/onizleme', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ body }),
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
  }, [body]);

  return (
    <article lang={lang} dir={dir} className="yazi-onizleme rounded-2xl border bg-card px-6 py-7 shadow-tile sm:px-9">
      <h1 className="onizleme-baslik">{title || <span className="text-muted-foreground">Başlıksız</span>}</h1>
      {failed && <p className="text-sm text-destructive">Önizleme yüklenemedi.</p>}
      {/* html, sunucuda renderMarkdown içinde sanitize-html'den geçmiştir (sitedeki yazılarla aynı izin listesi). */}
      {body.trim() ? <div dangerouslySetInnerHTML={{ __html: html }} /> : <p className="text-muted-foreground">Yazdıkça burada sitedeki görünümü belirir.</p>}
    </article>
  );
}
