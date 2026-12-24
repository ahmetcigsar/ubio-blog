// Yapay zekâ yardımı: { action: 'translate', from, to, draft }, { action: 'suggest', locale, draft } ve
// seçili metin için { action: 'rewrite', locale, mode, text, title, instruction }; yazının devamı için
// { action: 'continue', locale, title, before, after } ve başlık önerileri için { action: 'titles', locale, draft }.
//
// Uzun bir yazının çevirisi dakikalar sürebilir; Cloudflare 100 saniye hiç bayt gelmeyen isteği keser (524).
// Bu yüzden geçerli istekte yanıt hemen başlar ve satır satır JSON (NDJSON) olarak akar: beklerken her
// 10 saniyede bir `{"bekle":true}` satırı, en sonda `{"draft":…}` / `{"suggestions":…}` / `{"text":…}` ya da
// `{"error":"…"}` satırı. İstemci bağlantıyı kapatırsa sağlayıcıya giden istek de iptal edilir.
import { defaultLocale } from '../../../lib/locale';
import { pt } from '../../../lib/pt';
import { countWords } from '../../../lib/words';
import type { APIRoute } from 'astro';
import { isLocale } from '../../../lib/i18n';
import { AiError, aiReady, ALT_MEDIA_TYPES, cleanDraft, continueText, describeImage, REWRITE_MODES, rewriteText, suggestAlt, suggestAltForImage, suggestFields, suggestTitles, translateDraft, translateNote, type AltMediaType } from '../../../lib/server/ai';
import { tagPool } from '../../../lib/server/admin';
import { siteIdentity } from '../../../lib/server/content';
import { listMediaAssets } from '../../../lib/server/images';

const KEEPALIVE_MS = 10_000;

/** İşi arka planda çalıştırır, beklerken canlı tutma satırları yazar; sonucu ya da hatayı son satırda verir. */
function streamed(request: Request, work: (signal: AbortSignal) => Promise<Record<string, unknown>>) {
  const ctrl = new AbortController();
  request.signal.addEventListener('abort', () => ctrl.abort(), { once: true });
  const enc = new TextEncoder();
  let timer: ReturnType<typeof setInterval> | undefined;
  const body = new ReadableStream<Uint8Array>({
    start(out) {
      const line = (v: unknown) => out.enqueue(enc.encode(`${JSON.stringify(v)}\n`));
      timer = setInterval(() => line({ bekle: true }), KEEPALIVE_MS);
      work(ctrl.signal)
        .then(line, (err) => {
          if (!(err instanceof AiError)) console.error('[yz]', err);
          line({ error: err instanceof AiError ? err.message : pt('The action could not be completed.') });
        })
        .finally(() => {
          clearInterval(timer);
          try {
            out.close();
          } catch {
            // istemci zaten ayrıldı
          }
        });
    },
    cancel() {
      clearInterval(timer);
      ctrl.abort();
    },
  });
  return new Response(body, { headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' } });
}

export const POST: APIRoute = async ({ request }) => {
  if (!aiReady()) return Response.json({ error: pt('AI assistance is off: no provider has a key (System → Integrations) or the module is off.') }, { status: 503 });
  const b = (await request.json().catch(() => null)) as { action?: unknown; from?: unknown; to?: unknown; locale?: unknown; draft?: unknown; mode?: unknown; text?: unknown; title?: unknown; note?: unknown; image?: unknown; mediaType?: unknown; context?: unknown; locales?: unknown; tags?: unknown; instruction?: unknown; before?: unknown; after?: unknown } | null;
  const draft = cleanDraft(b?.draft);
  if (b?.action === 'translate' && typeof b.from === 'string' && typeof b.to === 'string' && isLocale(b.from) && isLocale(b.to) && b.from !== b.to) {
    if (!draft.title.trim() && !draft.body.trim()) return Response.json({ error: pt('There is no text to translate in the source language.') }, { status: 400 });
    const [from, to] = [b.from, b.to];
    return streamed(request, async (signal) => ({ draft: await translateDraft(draft, from, to, signal) }));
  }
  if (b?.action === 'suggest' && typeof b.locale === 'string' && isLocale(b.locale)) {
    if (countWords(draft.body) < 30) return Response.json({ error: pt('Write a little more before asking for suggestions (at least 30 words).') }, { status: 400 });
    const locale = b.locale;
    return streamed(request, async (signal) => ({ suggestions: await suggestFields(draft, locale, tagPool()[locale] ?? [], siteIdentity(locale).name, signal) }));
  }
  if (b?.action === 'rewrite' && typeof b.locale === 'string' && isLocale(b.locale) && REWRITE_MODES.includes(b.mode as never) && typeof b.text === 'string') {
    const text = b.text.slice(0, 20_000);
    if (countWords(text) < 3) return Response.json({ error: pt('Select a slightly longer text to edit.') }, { status: 400 });
    const [locale, mode, title] = [b.locale, b.mode as (typeof REWRITE_MODES)[number], typeof b.title === 'string' ? b.title.slice(0, 200) : ''];
    const instruction = typeof b.instruction === 'string' ? b.instruction.trim().slice(0, 500) : '';
    if (mode === 'custom' && !instruction) return Response.json({ error: pt('Say in your own words what should change.') }, { status: 400 });
    return streamed(request, async (signal) => ({ text: await rewriteText(text, mode, locale, title, signal, instruction) }));
  }
  if (b?.action === 'continue' && typeof b.locale === 'string' && isLocale(b.locale) && typeof b.before === 'string') {
    const [locale, input] = [b.locale, { title: typeof b.title === 'string' ? b.title.slice(0, 200) : '', before: b.before, after: typeof b.after === 'string' ? b.after : '' }];
    if (countWords(`${input.title} ${input.before.slice(-2000)}`) < 5) return Response.json({ error: pt('Write a few words first, so there is something to continue.') }, { status: 400 });
    return streamed(request, async (signal) => ({ text: await continueText(input, locale, signal) }));
  }
  if (b?.action === 'titles' && typeof b.locale === 'string' && isLocale(b.locale)) {
    if (countWords(draft.body) < 30) return Response.json({ error: pt('Write a little more before asking for suggestions (at least 30 words).') }, { status: 400 });
    const locale = b.locale;
    return streamed(request, async (signal) => ({ titles: await suggestTitles(draft, locale, signal) }));
  }
  if (b?.action === 'alt' && typeof b.image === 'string' && ALT_MEDIA_TYPES.includes(b.mediaType as AltMediaType) && typeof b.locale === 'string' && isLocale(b.locale)) {
    // Tarayıcı görseli küçültüp gönderir; 5 MB'tan büyüğü kabul edilmez.
    if (b.image.length > 7_000_000 || !/^[A-Za-z0-9+/=]+$/.test(b.image)) return Response.json({ error: pt('The image is too large or could not be read.') }, { status: 400 });
    const [image, mediaType, locale, context] = [b.image, b.mediaType as AltMediaType, b.locale, typeof b.context === 'string' ? b.context : ''];
    return streamed(request, async (signal) => ({ alt: await suggestAlt(image, mediaType, locale, context, signal) }));
  }
  if (b?.action === 'alt-image' && typeof b.image === 'string' && /^[A-Za-z0-9_-]{12}$/.test(b.image)) {
    const [image, locale, context] = [b.image, typeof b.locale === 'string' && isLocale(b.locale) ? b.locale : defaultLocale(), typeof b.context === 'string' ? b.context.slice(0, 200) : ''];
    return streamed(request, async (signal) => ({ alt: await suggestAltForImage(image, locale, signal, context) }));
  }
  // Medya kütüphanesindeki toplu işlemler: istenen dillerde alt metin ve/veya etiket, tek istekte.
  if (b?.action === 'describe-image' && typeof b.image === 'string' && /^[A-Za-z0-9_-]{12}$/.test(b.image)) {
    const [image, context] = [b.image, typeof b.context === 'string' ? b.context.slice(0, 200) : ''];
    const locales = Array.isArray(b.locales) ? b.locales.filter((l): l is string => typeof l === 'string' && isLocale(l)) : [];
    const tags = b.tags === true ? [...listMediaAssets({ limit: 1 }).tags].sort((x, y) => y.n - x.n).map((t) => t.tag) : undefined;
    if (locales.length || tags) return streamed(request, async (signal) => ({ ...(await describeImage(image, { locales, tags, context }, signal)) }));
  }
  if (b?.action === 'translate-note' && typeof b.from === 'string' && typeof b.to === 'string' && isLocale(b.from) && isLocale(b.to) && b.from !== b.to) {
    const input = { title: typeof b.title === 'string' ? b.title : '', note: typeof b.note === 'string' ? b.note : '' };
    // Yalnızca başlık da çevrilebilir (kayıt düzenleyicisindeki diğer dil başlığı).
    if (!input.note.trim() && !input.title.trim()) return Response.json({ error: pt('There is no note to translate.') }, { status: 400 });
    const [from, to] = [b.from, b.to];
    return streamed(request, async (signal) => ({ result: await translateNote(input, from, to, signal) }));
  }
  return Response.json({ error: pt('Invalid request.') }, { status: 400 });
};
