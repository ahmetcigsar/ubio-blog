// Paylaşım kartı (Open Graph) görselleri: kapak görseli olmayan sayfalar için sunucuda 1200×630 PNG üretilir.
// Satori düzeni SVG'ye çevirir, resvg PNG'ye. Metin yalnızca veritabanından gelir; adresle keyfi yazı basılamaz.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import satori from 'satori';
import { Resvg } from '@resvg/resvg-js';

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
      h('div', { display: 'flex', alignItems: 'center', gap: 16, fontSize: 30, fontWeight: 800, letterSpacing: -0.5 }, mark(), card.site),
      h(
        'div',
        { display: 'flex', flexDirection: 'column', gap: 18 },
        h('div', { display: 'flex', alignItems: 'center', gap: 14, fontSize: 26, fontWeight: 500, color: '#d5d9e6' }, h('div', { width: 14, height: 14, borderRadius: 14, background: card.color }), card.kicker),
        h('div', { fontSize: size, fontWeight: 800, lineHeight: 1.04, letterSpacing: -size * 0.035, display: 'flex' }, title),
        card.subtitle ? h('div', { fontSize: 28, fontWeight: 500, color: '#d5d9e6', display: 'flex' }, clip(card.subtitle, 110)) : null,
      ),
    ),
  );
}

export async function renderOg(card: OgCard) {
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
        h(
          'div',
          { display: 'flex', alignItems: 'center', gap: 16, fontSize: 30, fontWeight: 800, letterSpacing: -0.5 },
          mark(),
          card.site,
        ),
        h(
          'div',
          { display: 'flex', flexDirection: 'column', gap: 22 },
          h(
            'div',
            { display: 'flex', alignItems: 'center', gap: 14, fontSize: 26, fontWeight: 500, color: '#9ca2b4' },
            h('div', { width: 14, height: 14, borderRadius: 14, background: card.color }),
            card.kicker,
          ),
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
export async function cachedOg(key: string, card: OgCard) {
  const hit = cache.get(key);
  if (hit) return hit;
  const png = await renderOg(card);
  if (cache.size > 300) cache.delete(cache.keys().next().value!);
  cache.set(key, png);
  return png;
}
