// Paylaşım kartı (Open Graph) görselleri: kapak görseli olmayan sayfalar için sunucuda 1200×630 PNG üretilir.
// Satori düzeni SVG'ye çevirir, resvg PNG'ye. Metin yalnızca veritabanından gelir; adresle keyfi yazı basılamaz.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import satori from 'satori';
import { Resvg } from '@resvg/resvg-js';
import { siteHost } from './env';
import { ensureScript, scriptsOf } from './og-fonts';
import { isRtlText, renderSvg, textLayer } from './og-text';

export type OgCard = {
  /** Kartın bölüm rengi (koyu tema değerleri). */
  color: string;
  kicker: string;
  title: string;
  subtitle?: string | null;
  /** Sağda gösterilecek görsel (afiş, kapak); herkese açık bir adres. */
  art?: { url: string; ratio: number } | null;
  /** Kartın tamamını kaplayan zemin görseli (yazı kapağı): başlık üzerine koyu bir geçişle yazılır. */
  cover?: string | null;
  site: string;
};

export const OG_COLORS = {
  write: '#7089ff',
  watch: '#ff5c9b',
  read: '#36e2b1',
  listen: '#b787ff',
  signal: '#4ad8ff',
} as const;

let fonts: { name: string; data: Buffer; weight: 500 | 800; style: 'normal' }[] | undefined;
const loadFonts = () =>
  (fonts ??= [
    { name: 'Site', data: readFileSync(resolve('fonts/site-sans-heavy.ttf')), weight: 800, style: 'normal' },
    { name: 'Site', data: readFileSync(resolve('fonts/site-sans-medium.ttf')), weight: 500, style: 'normal' },
  ]);

type Node = { type: string; props: Record<string, unknown> };
const h = (type: string, style: Record<string, unknown>, ...children: (Node | string | null | false | undefined)[]): Node => ({
  type,
  props: { style, children: children.filter((c) => c !== null && c !== false && c !== undefined) },
});

async function inline(url: string) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) return null;
    const type = res.headers.get('content-type') ?? 'image/jpeg';
    // Satori AVIF okuyamaz; WebP, JPEG ve PNG desteklenir.
    if (type.includes('avif')) return null;
    return `data:${type};base64,${Buffer.from(await res.arrayBuffer()).toString('base64')}`;
  } catch {
    return null;
  }
}

const mark = () =>
  h(
    'div',
    { display: 'flex', flexWrap: 'wrap', width: 34, height: 34, gap: 4 },
    ...[OG_COLORS.write, OG_COLORS.watch, OG_COLORS.read, OG_COLORS.listen].map((c) =>
      h('div', { width: 15, height: 15, borderRadius: 4, background: c }),
    ),
  );

/** Üst satır: solda işaret ve site adı, sağda bölümün adı. Başlığın üstünde ayrı bir etiket satırı yoktur
 *  (sitenin kendisindeki gibi); kart tek başına görüldüğünde bölüm adı yine okunur. */
const head = (card: OgCard, muted: string) =>
  h(
    'div',
    { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 24 },
    h('div', { display: 'flex', alignItems: 'center', gap: 16, fontSize: 30, fontWeight: 800, letterSpacing: -0.5 }, mark(), card.site),
    // Bölüm adı sitenin adıyla aynıysa (bölüm sayfalarının kartı) yinelenmez.
    card.kicker && card.kicker !== card.site ? h('div', { display: 'flex', fontSize: 26, fontWeight: 500, color: muted }, clip(card.kicker, 40)) : null,
  );

/** Çok uzun metin kartın dışına taşmasın. */
const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max).replace(/\s+\S*$/, '')}…` : s);

/** Kapak görselli kart: görsel 1200×630'u doldurur, alttan koyulaşan geçişin üzerinde başlık durur. */
function coverTree(card: OgCard, cover: string) {
  const title = clip(card.title, 90);
  const size = title.length > 60 ? 56 : title.length > 32 ? 68 : 84;
  return h(
    'div',
    { width: 1200, height: 630, display: 'flex', position: 'relative', background: '#060709', fontFamily: 'Site', color: '#ffffff' },
    { type: 'img', props: { src: cover, width: 1200, height: 630, style: { position: 'absolute', top: 0, left: 0, width: 1200, height: 630, objectFit: 'cover' } } },
    h('div', { position: 'absolute', top: 0, left: 0, width: 1200, height: 630, backgroundImage: 'linear-gradient(180deg, rgba(6,7,9,0.55) 0%, rgba(6,7,9,0.15) 30%, rgba(6,7,9,0.78) 68%, rgba(6,7,9,0.96) 100%)' }),
    h(
      'div',
      // İç boşluk yerine kesin ölçü: Satori'de iç boşluk yüksekliğe eklenir ve alt satır kartın dışına taşardı.
      { position: 'absolute', top: 64, left: 64, width: 1072, height: 502, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' },
      head(card, '#d5d9e6'),
      h(
        'div',
        { display: 'flex', flexDirection: 'column', gap: 18 },
        h('div', { fontSize: size, fontWeight: 800, lineHeight: 1.04, letterSpacing: -size * 0.035, display: 'flex' }, title),
        card.subtitle ? h('div', { fontSize: 28, fontWeight: 500, color: '#d5d9e6', display: 'flex' }, clip(card.subtitle, 110)) : null,
      ),
    ),
  );
}

/** Metninde Latin dışı yazı olan kart (bkz. og-text): zemin, işaret ve görsel Satori ile, metin ayrı katmanda çizilir.
 *  Yazı tipi indirilemediyse null döner: kart o yazının metni olmadan üretilir. */
async function renderScripts(card: OgCard, locale: string, cover: string | null, art: string | null, artW: number, artH: number) {
  const files = await Promise.all(scriptsOf([card.site, card.kicker, card.title, card.subtitle ?? ''].join(' '), locale).map(ensureScript));
  if (files.some((f) => f === null)) return null;
  const rtl = isRtlText(card.title) || isRtlText(card.kicker);
  // Kartın iç alanı: kapaklı kartta kenarlardan 64, diğerinde çerçevenin (1016×446) iç boşluğundan sonra.
  const box = cover ? { left: 64, right: 1136, top: 64, bottom: 566 } : { left: 149, right: 1051, top: 149, bottom: 481 };
  const abs = (style: Record<string, unknown>) => ({ position: 'absolute', ...style });
  const shapes = h(
    'div',
    { width: 1200, height: 630, display: 'flex', position: 'relative', background: '#060709', fontFamily: 'Site' },
    cover ? { type: 'img', props: { src: cover, width: 1200, height: 630, style: abs({ top: 0, left: 0, width: 1200, height: 630, objectFit: 'cover' }) } } : null,
    cover ? h('div', abs({ top: 0, left: 0, width: 1200, height: 630, backgroundImage: 'linear-gradient(180deg, rgba(6,7,9,0.55) 0%, rgba(6,7,9,0.15) 30%, rgba(6,7,9,0.78) 68%, rgba(6,7,9,0.96) 100%)' })) : null,
    cover ? null : h(
      'div',
      { position: 'absolute', top: 92, left: 92, width: 1016, height: 446, display: 'flex', borderRadius: 40, border: '1px solid rgba(255,255,255,0.09)', background: '#0f1115', overflow: 'hidden' },
      h('div', abs({ top: -260, ...(rtl ? { left: -200 } : { right: -200 }), width: 760, height: 760, borderRadius: 760, background: `radial-gradient(closest-side, ${card.color}55, ${card.color}00)` })),
    ),
    h('div', abs({ top: box.top, left: rtl ? box.right - 34 : box.left, display: 'flex' }), mark()),
    art ? { type: 'img', props: { src: art, width: artW, height: artH, style: abs({ top: 315 - artH / 2, left: rtl ? box.left : box.right - artW, width: artW, height: artH, borderRadius: 22, objectFit: 'cover' }) } } : null,
  );
  const svg = await satori(shapes as never, { width: 1200, height: 630, fonts: loadFonts() });
  const space = art ? artW + 48 : 0;
  const muted = cover ? '#d5d9e6' : '#9ca2b4';
  const layer = textLayer({
    locale, rtl, files: files as string[],
    left: box.left + (rtl ? space : 0), right: box.right - (rtl ? 0 : space), bottom: box.bottom, maxHeight: box.bottom - box.top - 62,
    title: card.title, titleSizes: art ? [80, 66, 54, 44] : [96, 80, 66, 54, 44], titleColor: cover ? '#ffffff' : '#eef0f6',
    subtitle: card.subtitle, subtitleSize: 28, subtitleColor: muted,
    head: {
      y: box.top + 28, site: card.site, siteX: rtl ? box.right - 50 : box.left + 50,
      kicker: card.kicker !== card.site ? clip(card.kicker, 40) : null, kickerX: rtl ? box.left + space : box.right - space, kickerColor: muted,
    },
  });
  return renderSvg(svg.replace(/<\/svg>\s*$/, `${layer}</svg>`), files as string[]);
}

/** Yazı tipi bulunamayan yazının metni boş kutular yerine hiç yazılmaz. */
const latinOnly = (card: OgCard, locale: string): OgCard => {
  const keep = (s: string | null | undefined) => (s && !scriptsOf(s, locale).length ? s : '');
  const site = keep(card.site) || siteHost;
  return { ...card, site, kicker: keep(card.kicker), title: keep(card.title) || site, subtitle: keep(card.subtitle) || null };
};

export async function renderOg(card: OgCard, locale = 'en'): Promise<{ png: Uint8Array; complete: boolean }> {
  if (!scriptsOf([card.site, card.kicker, card.title, card.subtitle ?? ''].join(' '), locale).length) return { png: await renderLatin(card), complete: true };
  const cover = card.cover ? await inline(card.cover) : null;
  const art = !cover && card.art ? await inline(card.art.url) : null;
  const artW = card.art ? Math.round(Math.min(300, 330 * card.art.ratio)) : 0;
  const png = await renderScripts(card, locale, cover, art, artW, card.art ? Math.round(artW / card.art.ratio) : 0);
  return png ? { png, complete: true } : { png: await renderLatin(latinOnly(card, locale)), complete: false };
}

async function renderLatin(card: OgCard) {
  const cover = card.cover ? await inline(card.cover) : null;
  if (cover) {
    const svg = await satori(coverTree(card, cover) as never, { width: 1200, height: 630, fonts: loadFonts() });
    return new Resvg(svg, { fitTo: { mode: 'width', value: 1200 } }).render().asPng();
  }
  card = { ...card, title: clip(card.title, 90), subtitle: card.subtitle ? clip(card.subtitle, 120) : card.subtitle };
  const art = card.art ? await inline(card.art.url) : null;
  const artW = card.art ? Math.round(Math.min(340, 420 * card.art.ratio)) : 0;
  const artH = card.art ? Math.round(artW / card.art.ratio) : 0;
  const len = card.title.length;
  const size = art ? (len > 50 ? 56 : len > 24 ? 70 : 88) : len > 60 ? 64 : len > 30 ? 80 : 104;

  const tree = h(
    'div',
    {
      width: 1200,
      height: 630,
      display: 'flex',
      background: '#060709',
      alignItems: 'center',
      justifyContent: 'center',
      fontFamily: 'Site',
      color: '#eef0f6',
    },
    h(
      'div',
      {
        width: 1016,
        height: 446,
        flexShrink: 0,
        display: 'flex',
        position: 'relative',
        borderRadius: 40,
        border: '1px solid rgba(255,255,255,0.09)',
        background: '#0f1115',
        overflow: 'hidden',
        padding: 56,
        gap: 48,
      },
      // Köşeden sızan bölüm rengi
      h('div', {
        position: 'absolute',
        top: -260,
        right: -200,
        width: 760,
        height: 760,
        borderRadius: 760,
        background: `radial-gradient(closest-side, ${card.color}55, ${card.color}00)`,
      }),
      h(
        'div',
        { flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' },
        head(card, '#9ca2b4'),
        h(
          'div',
          { display: 'flex', flexDirection: 'column', gap: 22 },
          h('div', { fontSize: size, fontWeight: 800, lineHeight: 1.02, letterSpacing: -size * 0.035, display: 'flex' }, card.title),
          card.subtitle ? h('div', { fontSize: 30, fontWeight: 500, color: '#9ca2b4', display: 'flex' }, card.subtitle) : null,
        ),
      ),
      art
        ? h(
            'div',
            { display: 'flex', alignItems: 'center' },
            {
              type: 'img',
              props: {
                src: art,
                width: artW,
                height: artH,
                style: { borderRadius: 22, objectFit: 'cover', boxShadow: '0 30px 60px rgba(0,0,0,0.6)' },
              },
            },
          )
        : null,
    ),
  );

  const svg = await satori(tree as never, { width: 1200, height: 630, fonts: loadFonts() });
  return new Resvg(svg, { fitTo: { mode: 'width', value: 1200 } }).render().asPng();
}

// Aynı kart tekrar tekrar üretilmesin: içerik değişince anahtar da değişir.
const cache = new Map<string, Uint8Array>();
/** Görselin dosyası değişince (Medya → Görseli değiştir) kimliği aynı kaldığından anahtar değişmez: önbellek boşaltılır. */
export const clearOgCache = () => cache.clear();
export async function cachedOg(key: string, card: OgCard, locale: string) {
  const hit = cache.get(key);
  if (hit) return hit;
  const { png, complete } = await renderOg(card, locale);
  // Yazı tipi henüz indirilememişse kart eksiktir: saklanmaz, sonraki istekte yeniden denenir.
  if (!complete) return png;
  if (cache.size > 300) cache.delete(cache.keys().next().value!);
  cache.set(key, png);
  return png;
}
