// Latin dışı yazılı paylaşım kartı. Satori Arapça harfleri birleştirmez, sağdan sola yazamaz ve Tayca işaretleri yerleştiremez;
// bu kartların metni SVG <text> olarak doğrudan çizim motoruna (resvg) verilir: harf biçimleme ve yön onun işidir.
// Burada yalnızca satırlar bölünür ve yerleştirilir.
import { resolve } from 'node:path';
import { Resvg } from '@resvg/resvg-js';

export interface TextBox { text: string; size: number; weight: 500 | 800; color: string; maxLines: number; lineHeight: number }

const RTL = /[\p{Script=Arabic}\p{Script=Hebrew}]/u;
export const isRtlText = (s: string) => RTL.test(s);

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Harfin yaklaşık genişliği (yazı boyutunun katı): satır bölmek için yeter, taşan satır sonradan ölçülüp küçültülür. */
function advance(ch: string) {
  if (/\p{M}/u.test(ch)) return 0;
  if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}　-〿＀-￯]/u.test(ch)) return 1;
  if (/\p{Script=Hangul}/u.test(ch)) return 0.93;
  if (/\p{Script=Thai}/u.test(ch)) return 0.62;
  if (/[\p{Script=Arabic}\p{Script=Hebrew}]/u.test(ch)) return 0.55;
  if (/\s/.test(ch)) return 0.28;
  return /\p{Lu}/u.test(ch) ? 0.72 : 0.58;
}
const widthOf = (s: string, size: number) => [...s].reduce((a, ch) => a + advance(ch), 0) * size;

/** Metni genişliğe sığan satırlara böler. Sınırlar kelimelerdir; Çince, Japonca ve Taycada da (Intl.Segmenter). */
export function breakLines(text: string, size: number, width: number, maxLines: number, locale: string): { lines: string[]; fits: boolean } {
  const parts: string[] = [];
  // Noktalama satır başında kalmasın: önceki kelimeye eklenir.
  for (const { segment } of new Intl.Segmenter(locale, { granularity: 'word' }).segment(text.replace(/\s+/g, ' ').trim()))
    if (parts.length && /^[\p{P}\p{S}]+$/u.test(segment) && !/^[«“‘「『（(《〈]$/u.test(segment)) parts[parts.length - 1] += segment;
    else parts.push(segment);
  const lines = [''];
  for (const part of parts) {
    const line = lines[lines.length - 1]!;
    if (line && widthOf(line + part.trimEnd(), size) > width) lines.push(part.trimStart());
    else lines[lines.length - 1] = line + part;
  }
  const clean = lines.map((l) => l.trim()).filter(Boolean);
  if (clean.length <= maxLines) return { lines: clean, fits: true };
  const kept = clean.slice(0, maxLines);
  kept[maxLines - 1] = `${kept[maxLines - 1]!.replace(/[\p{P}\s]+$/u, '')}…`;
  return { lines: kept, fits: false };
}

const fontOptions = (files: string[]) => ({
  fontFiles: [resolve('fonts/site-sans-heavy.ttf'), resolve('fonts/site-sans-medium.ttf'), ...files],
  loadSystemFonts: false,
  defaultFontFamily: 'Site Sans',
});

// fonts/ altındaki iki dosyanın ağırlık ve genişlik sınıfı: ikisi de tutmazsa çizim motoru diğer dosyayı seçer.
const HEAVY = 'font-weight="800" font-stretch="semi-expanded"';
const MEDIUM = 'font-weight="520"';

/** Bir satırın SVG'si. `x` satırın başladığı kenardır: sağdan sola yazıda sağ kenar. */
function line(text: string, x: number, y: number, b: Pick<TextBox, 'size' | 'weight' | 'color'>, end: boolean) {
  // Karışık metnin (tarih, sayı, Latin ad) genel yönü ilk harften değil kartın yönünden alınır.
  const t = isRtlText(text) ? `⁧${text}⁩` : text;
  return `<text x="${x}" y="${y.toFixed(1)}" font-family="Site Sans" ${b.weight === 800 ? HEAVY : MEDIUM} font-size="${b.size.toFixed(1)}" fill="${b.color}" text-anchor="${end ? 'end' : 'start'}">${esc(t)}</text>`;
}

/** Alt kenara yaslı metin bloğu (başlık, altında açıklama) ve üst satırdaki tekil metinler; kartın SVG'sine eklenir. */
export function textLayer(o: {
  locale: string; files: string[]; rtl: boolean;
  /** Başlığın ve açıklamanın alanı. */
  left: number; right: number; bottom: number; maxHeight: number;
  title: string; titleSizes: number[]; titleColor: string;
  subtitle?: string | null; subtitleSize: number; subtitleColor: string;
  /** Üst satır: site adı (işaretin yanında) ve bölüm adı (karşı kenarda). */
  head: { y: number; site: string; siteX: number; kicker?: string | null; kickerX: number; kickerColor: string };
}) {
  const width = o.right - o.left;
  const x = o.rtl ? o.right : o.left;
  const sub = o.subtitle ? breakLines(o.subtitle, o.subtitleSize, width, 2, o.locale).lines : [];
  const subHeight = sub.length ? sub.length * o.subtitleSize * 1.45 + 20 : 0;
  const LH = 1.28;
  let size = o.titleSizes[o.titleSizes.length - 1]!;
  let lines = breakLines(o.title, size, width, 3, o.locale).lines;
  for (const s of o.titleSizes) {
    const r = breakLines(o.title, s, width, 3, o.locale);
    if (r.fits && r.lines.length * s * LH + subHeight <= o.maxHeight) {
      size = s;
      lines = r.lines;
      break;
    }
  }
  // Tahmini genişlik tutmadıysa başlık gerçek genişliğine göre küçültülür.
  const probe = `<svg xmlns="http://www.w3.org/2000/svg" width="4000" height="800">${lines.map((l, i) => line(l, 0, 150 + i * 150, { size, weight: 800, color: '#000' }, false)).join('')}</svg>`;
  const box = new Resvg(probe, { font: fontOptions(o.files) }).getBBox();
  if (box && box.width > width) size *= width / box.width;

  const out: string[] = [];
  let y = o.bottom - 8;
  for (let i = sub.length - 1; i >= 0; i--, y -= o.subtitleSize * 1.45) out.push(line(sub[i]!, x, y, { size: o.subtitleSize, weight: 500, color: o.subtitleColor }, o.rtl));
  if (sub.length) y -= 20;
  for (let i = lines.length - 1; i >= 0; i--, y -= size * LH) out.push(line(lines[i]!, x, y - size * 0.06, { size, weight: 800, color: o.titleColor }, o.rtl));
  out.push(line(o.head.site, o.head.siteX, o.head.y, { size: 30, weight: 800, color: o.titleColor }, o.rtl));
  if (o.head.kicker) out.push(line(o.head.kicker, o.head.kickerX, o.head.y, { size: 26, weight: 500, color: o.head.kickerColor }, !o.rtl));
  return out.join('');
}

export const renderSvg = (svg: string, files: string[]) => new Resvg(svg, { fitTo: { mode: 'width', value: 1200 }, font: fontOptions(files) }).render().asPng();
