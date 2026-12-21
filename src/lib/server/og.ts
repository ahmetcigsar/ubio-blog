// Paylaşım kartı (Open Graph) görselleri: kapak görseli olmayan sayfalar için sunucuda 1200×630 PNG üretilir.
// Kart SVG olarak kurulur, çizim motoru (resvg) PNG'ye çevirir. Metin yalnızca veritabanından gelir; adresle keyfi yazı basılamaz.
import { svgToPng, type FontRef } from '@platform/draw';
import { siteHost } from './env';
import { ensureScript, scriptsOf } from './og-fonts';
import { isRtlText, textLayer } from './og-text';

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
  /** Kapağın odak noktası (yüzde) ve en/boy oranı: kart kırpılırken bu nokta görünür kalır. Yoksa orta. */
  coverFocus?: { x: number; y: number; ratio: number } | null;
  /** İnceleme puanı (1–10): bölüm adının altına beş yıldız olarak çizilir. */
  rating?: number | null;
  /** Büyük puan rozeti (inceleme): sayı ("4,5", "%90", "A") ve altında ölçek ("/5"); renk verilmezse bölüm rengi. Varsa
   *  yıldızlar çizilmez, başlık rozete yer açar. */
  badge?: { text: string; of: string; color?: string | null } | null;
  site: string;
};

export const OG_COLORS = {
  write: '#7089ff',
  watch: '#ff5c9b',
  read: '#36e2b1',
  listen: '#b787ff',
  signal: '#4ad8ff',
} as const;

async function inline(url: string) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) return null;
    const type = res.headers.get('content-type') ?? 'image/jpeg';
    // Çizim motoru AVIF okuyamaz.
    if (type.includes('avif')) return null;
    return `data:${type};base64,${Buffer.from(await res.arrayBuffer()).toString('base64')}`;
  } catch {
    return null;
  }
}

/** Çok uzun metin kartın dışına taşmasın. */
const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max).replace(/\s+\S*$/, '')}…` : s);

/** Sitenin işareti: dört renkli kare. */
const mark = (x: number, y: number) =>
  [OG_COLORS.write, OG_COLORS.watch, OG_COLORS.read, OG_COLORS.listen].map((c, i) => `<rect x="${x + (i % 2) * 19}" y="${y + (i > 1 ? 19 : 0)}" width="15" height="15" rx="4" fill="${c}"/>`).join('');

const picture = (url: string, x: number, y: number, w: number, h: number, extra = '') =>
  `<image href="${url}" x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="xMidYMid slice"${extra}/>`;

/** Kartı dolduran kapak: odak noktası seçilmişse taşan kenar ona göre kaydırılır, yoksa ortalanır. */
function focused(url: string, focus?: OgCard['coverFocus']) {
  if (!focus || !(focus.ratio > 0)) return picture(url, 0, 0, 1200, 630);
  const wide = focus.ratio > 1200 / 630;
  const w = wide ? 630 * focus.ratio : 1200;
  const h = wide ? 630 : 1200 / focus.ratio;
  const x = wide ? -(w - 1200) * (focus.x / 100) : 0;
  const y = wide ? 0 : -(h - 630) * (focus.y / 100);
  return `<image href="${url}" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" preserveAspectRatio="none"/>`;
}

/** Kapak görselli kart: görsel 1200×630'u doldurur, alttan koyulaşan geçişin üzerinde başlık durur. */
const coverShapes = (cover: string, focus?: OgCard['coverFocus']) =>
  `<defs><linearGradient id="shade" x2="0" y2="1">${[[0, 0.55], [0.3, 0.15], [0.68, 0.78], [1, 0.96]].map(([at, o]) => `<stop offset="${at}" stop-color="#060709" stop-opacity="${o}"/>`).join('')}</linearGradient></defs>${focused(cover, focus)}<rect width="1200" height="630" fill="url(#shade)"/>`;

/** Çerçeveli kart: köşeden sızan bölüm rengi (sağdan sola yazıda sol köşeden). */
const frameShapes = (color: string, rtl: boolean) =>
  `<defs><radialGradient id="glow"><stop stop-color="${color}" stop-opacity="0.333"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></radialGradient><clipPath id="frame"><rect x="36" y="36" width="1128" height="558" rx="40"/></clipPath></defs><rect x="36" y="36" width="1128" height="558" rx="40" fill="#0f1115"/><circle cx="${rtl ? 216 : 984}" cy="156" r="380" fill="url(#glow)" clip-path="url(#frame)"/><rect x="36.5" y="36.5" width="1127" height="557" rx="39.5" fill="none" stroke="#fff" stroke-opacity="0.09"/>`;

/** Afiş ya da kapak: yuvarlak köşeli, gölgeli. */
const artShapes = (art: string, x: number, w: number, h: number) => {
  const y = 315 - h / 2;
  return `<defs><filter id="blur" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="30"/></filter><clipPath id="art"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="22"/></clipPath></defs><g clip-path="url(#frame)"><rect x="${x}" y="${y + 30}" width="${w}" height="${h}" rx="22" fill-opacity="0.6" filter="url(#blur)"/></g>${picture(art, x, y, w, h, ' clip-path="url(#art)"')}`;
};

/** Puan: beş yıldız, puan kadarı dolu (yarım yıldızlar dahil). Şekil olarak çizilir: yazı tipinde yıldız işareti aranmaz. */
function starShapes(x: number, y: number, rating: number, color: string, empty: string) {
  const d = [0, 1, 2, 3, 4].map((i) => `M${10 + i * 20} 1.8l2.5 5.2 5.7.8-4.1 4 1 5.7-5.1-2.7-5.1 2.7 1-5.7-4.1-4 5.7-.8z`).join('');
  return `<defs><clipPath id="stars"><rect width="${Math.max(0, Math.min(10, rating)) * 10}" height="20"/></clipPath></defs><g transform="translate(${x} ${y}) scale(${STAR_SCALE})"><path d="${d}" fill="${empty}"/><path d="${d}" fill="${color}" clip-path="url(#stars)"/></g>`;
}
const STAR_SCALE = 1.7;

const esc = (v: string) => v.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
/** Puan rozeti: dolu daire, ortasında büyük puan ve altında ölçek. Metin rakam ve Latin harfidir; sitenin yazı tipiyle çizilir. */
function badgeShapes(cx: number, cy: number, b: NonNullable<OgCard['badge']>, color: string) {
  const fill = b.color && /^#[0-9a-f]{6}$/i.test(b.color) ? b.color : color;
  const size = b.text.length > 3 ? 54 : 70;
  return `<circle cx="${cx}" cy="${cy}" r="88" fill="${fill}"/><circle cx="${cx}" cy="${cy}" r="88" fill="none" stroke="#fff" stroke-opacity="0.35" stroke-width="3"/>`
    + `<text x="${cx}" y="${cy + (b.of ? 12 : 24)}" font-family="Site Sans" font-weight="800" font-size="${size}" fill="#0b0c10" text-anchor="middle">${esc(b.text)}</text>`
    + (b.of ? `<text x="${cx}" y="${cy + 48}" font-family="Site Sans" font-weight="600" font-size="26" fill="#0b0c10" fill-opacity="0.72" text-anchor="middle">${esc(b.of)}</text>` : '');
}

async function draw(card: OgCard, locale: string, fonts: FontRef[]) {
  const latin = !fonts.length;
  const rtl = isRtlText(card.title) || isRtlText(card.kicker);
  const cover = card.cover ? await inline(card.cover) : null;
  const art = !cover && card.art ? await inline(card.art.url) : null;
  const artW = art ? Math.round(Math.min(340, 420 * card.art!.ratio)) : 0;
  const artH = art ? Math.round(artW / card.art!.ratio) : 0;
  // Kartın iç alanı: kapaklı kartta kenarlardan 64, diğerinde çerçevenin (1128×558) iç boşluğundan sonra.
  const box = cover ? { left: 64, right: 1136, top: 64, bottom: 566 } : { left: 92, right: 1108, top: 92, bottom: 538 };
  // Rozet sağ altta (sağdan sola yazıda sol altta) durur: başlık onun yanına sığar.
  const space = art ? artW + 48 : card.badge ? 200 : 0;
  const left = box.left + (rtl ? space : 0);
  const right = box.right - (rtl ? 0 : space);
  const muted = cover ? '#d5d9e6' : '#9ca2b4';
  const title = clip(card.title, 90);
  const len = title.length;
  // Latin başlıkta ilk boyut uzunluğa göredir (kısa başlık büyük yazılır); sığmazsa küçüğü denenir.
  const first = cover ? (len > 60 ? 56 : len > 32 ? 68 : 84) : art ? (len > 50 ? 56 : len > 24 ? 70 : 88) : len > 60 ? 64 : len > 30 ? 80 : 104;
  const titleSizes = latin ? [first, 80, 70, 64, 56, 48, 42].filter((s, i) => !i || s < first) : art ? [80, 66, 54, 44] : [96, 80, 66, 54, 44];
  const text = textLayer({
    locale, rtl, fonts, latin, left, right, bottom: box.bottom, maxHeight: box.bottom - box.top - 62 - (card.rating && !card.badge ? 34 : 0),
    title, titleSizes, titleColor: cover ? '#ffffff' : '#eef0f6',
    subtitle: card.subtitle ? clip(card.subtitle, 120) : null, subtitleSize: latin && !cover ? 30 : 28, subtitleColor: muted,
    head: {
      // Bölüm adı sitenin adıyla aynıysa (bölüm sayfalarının kartı) yinelenmez.
      y: box.top + 28, site: card.site, siteX: rtl ? box.right - 50 : box.left + 50,
      kicker: card.kicker !== card.site ? clip(card.kicker, 40) : null, kickerX: rtl ? left : right, kickerColor: muted,
    },
  });
  const shapes = cover ? coverShapes(cover, card.coverFocus) : frameShapes(card.color, rtl) + (art ? artShapes(art, rtl ? box.left : box.right - artW, artW, artH) : '');
  // Yıldızlar bölüm adının altında, onunla aynı kenarda durur.
  const badge = card.badge && !art ? badgeShapes(rtl ? box.left + 88 : box.right - 88, box.bottom - 88, card.badge, card.color) : '';
  const stars = card.rating && !badge ? starShapes(rtl ? left : right - 100 * STAR_SCALE, box.top + 46, card.rating, cover ? '#ffffff' : card.color, cover ? 'rgba(255,255,255,0.32)' : '#2a2f3a') : '';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630"><rect width="1200" height="630" fill="#060709"/>${shapes}${mark(rtl ? box.right - 34 : box.left, box.top)}${stars}${badge}${text}</svg>`;
  return svgToPng(svg, 1200, fonts);
}

/** Yazı tipi bulunamayan yazının metni boş kutular yerine hiç yazılmaz. */
const latinOnly = (card: OgCard, locale: string): OgCard => {
  const keep = (s: string | null | undefined) => (s && !scriptsOf(s, locale).length ? s : '');
  const site = keep(card.site) || siteHost;
  return { ...card, site, kicker: keep(card.kicker), title: keep(card.title) || site, subtitle: keep(card.subtitle) || null };
};

/** Yazı tipi indirilemediyse kart o yazının metni olmadan üretilir ve eksik (`complete: false`) sayılır. */
export async function renderOg(card: OgCard, locale = 'en'): Promise<{ png: Uint8Array; complete: boolean }> {
  const scripts = scriptsOf([card.site, card.kicker, card.title, card.subtitle ?? ''].join(' '), locale);
  const fonts = await Promise.all(scripts.map(ensureScript));
  const ready = fonts.every((f) => f !== null);
  return { png: await draw(ready ? card : latinOnly(card, locale), locale, ready ? (fonts as FontRef[]) : []), complete: ready };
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
