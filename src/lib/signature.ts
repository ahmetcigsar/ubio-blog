// Bir adı bitişik el yazısıyla tek çizgide yazar (giriş sayfasındaki "El yazısı" çizimi). Yazı tipi kullanılmaz: her harf
// birkaç noktadır, noktalardan geçen yumuşak eğri kalemin izidir. Harfler tabanda birleşir; aksanlar ayrı çizgilerdir.
// Latin harfleri dışında bir karakter varsa null döner, çizim eski karalamasını gösterir.

type Point = readonly [number, number];
interface Glyph { w: number; path: Point[]; extra?: Point[][] }

// Birim: x yüksekliği 70, üst uzantı 160, alt uzantı -75. Her harf solda tabandan başlar, sağda tabanda biter.
const G: Record<string, Glyph> = {
  a: { w: 78, path: [[10, 42], [26, 65], [45, 63], [25, 70], [7, 38], [19, 3], [41, 22], [53, 64], [54, 20], [66, 1]] },
  b: { w: 74, path: [[22, 70], [42, 138], [32, 160], [18, 128], [16, 40], [26, 3], [48, 12], [50, 46], [44, 62], [60, 50]] },
  c: { w: 58, path: [[11, 44], [28, 66], [44, 60], [28, 71], [8, 40], [20, 4], [42, 5]] },
  d: { w: 82, path: [[10, 42], [26, 65], [45, 63], [25, 70], [7, 38], [19, 3], [41, 22], [56, 110], [58, 160], [55, 90], [57, 20], [70, 1]] },
  e: { w: 58, path: [[24, 26], [40, 54], [28, 70], [10, 44], [18, 6], [42, 4]] },
  f: { w: 60, path: [[24, 70], [44, 138], [34, 160], [21, 128], [18, 0], [19, -58], [30, -74], [36, -46], [26, -2]] },
  g: { w: 76, path: [[10, 42], [26, 65], [45, 63], [25, 70], [7, 38], [19, 3], [41, 22], [53, 64], [52, 0], [44, -60], [28, -74], [18, -54], [40, -14]] },
  h: { w: 78, path: [[22, 70], [42, 138], [32, 160], [19, 128], [14, 2], [22, 40], [40, 66], [52, 52], [52, 16], [64, 1]] },
  i: { w: 46, path: [[20, 66], [20, 18], [32, 1]], extra: [[[25, 100], [26, 102]]] },
  j: { w: 48, path: [[22, 66], [22, 0], [14, -58], [0, -74], [-10, -54], [14, -14]], extra: [[[27, 100], [28, 102]]] },
  k: { w: 72, path: [[22, 70], [42, 138], [32, 160], [19, 128], [14, 2], [22, 44], [44, 66], [46, 46], [26, 36], [44, 12], [58, 1]] },
  l: { w: 50, path: [[24, 70], [42, 138], [32, 160], [18, 126], [16, 30], [32, 1]] },
  m: { w: 104, path: [[15, 62], [18, 2], [25, 44], [39, 66], [48, 48], [48, 2], [55, 44], [69, 66], [79, 50], [78, 16], [90, 1]] },
  n: { w: 78, path: [[15, 62], [18, 2], [26, 44], [42, 66], [53, 50], [52, 16], [64, 1]] },
  o: { w: 70, path: [[8, 34], [22, 65], [41, 56], [47, 28], [29, 1], [10, 18], [12, 50], [30, 69], [54, 58]] },
  p: { w: 74, path: [[17, 62], [18, 0], [15, -72], [20, -10], [28, 52], [46, 66], [57, 36], [44, 5], [28, 6], [48, 2]] },
  q: { w: 82, path: [[10, 42], [26, 65], [45, 63], [25, 70], [7, 38], [19, 3], [41, 22], [53, 64], [52, -40], [60, -72], [68, -50], [54, -4]] },
  r: { w: 68, path: [[16, 58], [20, 78], [28, 62], [44, 60], [43, 20], [55, 1]] },
  s: { w: 58, path: [[22, 52], [30, 74], [38, 38], [32, 6], [14, 6], [34, 2]] },
  t: { w: 54, path: [[22, 66], [29, 122], [25, 66], [25, 18], [40, 1]], extra: [[[6, 88], [48, 93]]] },
  u: { w: 82, path: [[17, 62], [16, 18], [30, 1], [46, 24], [55, 64], [55, 18], [68, 1]] },
  v: { w: 68, path: [[15, 62], [18, 24], [30, 2], [44, 32], [48, 64], [58, 54]] },
  w: { w: 98, path: [[15, 62], [16, 18], [28, 1], [42, 24], [47, 60], [48, 18], [60, 1], [74, 30], [77, 64], [87, 54]] },
  x: { w: 70, path: [[17, 60], [28, 62], [36, 30], [48, 3]], extra: [[[54, 64], [12, 2]]] },
  y: { w: 78, path: [[17, 62], [16, 22], [30, 4], [46, 24], [55, 64], [53, 0], [45, -60], [29, -74], [19, -54], [42, -14]] },
  z: { w: 68, path: [[14, 58], [38, 66], [42, 48], [16, 6], [38, 2], [42, -36], [26, -72], [14, -52], [36, -12]] },
};
// Aksanlar: harfin ortasına göre.
const MARK: Record<string, Point[][]> = {
  '\u0300': [[[-12, 112], [4, 96]]],
  '\u0301': [[[-4, 96], [12, 112]]],
  '\u0302': [[[-14, 94], [0, 110], [14, 94]]],
  '\u0303': [[[-16, 98], [-6, 108], [6, 98], [16, 108]]],
  '\u0306': [[[-15, 110], [-8, 97], [8, 97], [15, 110]]],
  '\u0307': [[[0, 100], [1, 102]]],
  '\u0308': [[[-11, 100], [-10, 102]], [[11, 100], [12, 102]]],
  '\u030a': [[[0, 94], [-9, 103], [0, 112], [9, 103], [0, 94]]],
  '\u030c': [[[-14, 110], [0, 95], [14, 110]]],
  '\u0327': [[[0, -4], [9, -18], [-4, -30]]],
  '\u0328': [[[6, 0], [-4, -16], [8, -26]]],
};
/** Aksanın ortalanacağı yer: gövdenin ortası. */
const MIDDLE: Record<string, number> = { d: 28, m: 48, u: 36, y: 36, n: 34, s: 26, c: 26, e: 26, i: 20, l: 28, t: 28, r: 28, z: 26, o: 28, a: 30, g: 30 };
const LETTERS: Record<string, string> = { ß: 'ss', ø: 'o', æ: 'ae', œ: 'oe', ł: 'l', đ: 'd', ð: 'd', þ: 'th' };

const BASE = 220;
const SLANT = 0.14;
const n = (v: number) => String(Math.round(v * 10) / 10);
const at = ([x, y]: Point): Point => [x + y * SLANT, BASE - y];

/** Noktalardan geçen yumuşak eğri (Catmull-Rom). */
function curve(points: Point[]): string {
  const p = points.map(at);
  let d = `M${n(p[0]![0])} ${n(p[0]![1])}`;
  if (p.length === 2) return `${d}L${n(p[1]![0])} ${n(p[1]![1])}`;
  for (let i = 0; i < p.length - 1; i++) {
    const [a, b, c, e] = [p[i - 1] ?? p[i]!, p[i]!, p[i + 1]!, p[i + 2] ?? p[i + 1]!];
    d += `C${n(b[0] + (c[0] - a[0]) / 6)} ${n(b[1] + (c[1] - a[1]) / 6)} ${n(c[0] - (e[0] - b[0]) / 6)} ${n(c[1] - (e[1] - b[1]) / 6)} ${n(c[0])} ${n(c[1])}`;
  }
  return d;
}

export interface Signature { width: number; height: number; /** Adın tek çizgisi; iki yanda uzayıp gider. */ line: string; /** Noktalar, çengeller ve çizgiler. */ marks: string }

export function signature(text: string, locale = 'tr'): Signature | null {
  const clean = [...text.trim().toLocaleLowerCase(locale)].map((c) => LETTERS[c] ?? c).join('');
  if (!clean) return null;
  const line: Point[] = [[-420, 26], [-160, 2], [-60, 14]];
  const marks: Point[][] = [];
  let x = 0;
  for (const char of clean) {
    if (/[\s'’.-]/.test(char)) {
      line.push([x + 14, 4]);
      x += 34;
      continue;
    }
    const [letter, ...accents] = char === 'ı' ? ['ı'] : [...char.normalize('NFD')];
    const key = letter === 'ı' ? 'i' : letter!;
    const g = G[key];
    if (!g || accents.some((a) => !MARK[a])) return null;
    line.push([x, 8], ...g.path.map(([px, py]) => [px + x, py] as const));
    // i ve j'nin noktası, üstüne başka bir işaret gelince ve ı'da yazılmaz.
    if (g.extra && letter !== 'ı' && !(accents.length && 'ij'.includes(key))) marks.push(...g.extra.map((s) => s.map(([px, py]) => [px + x, py] as const)));
    const mid = x + (MIDDLE[key] ?? g.w / 2 - 4);
    for (const a of accents) marks.push(...MARK[a]!.map((s) => s.map(([px, py]) => [px + mid, py] as const)));
    x += g.w;
  }
  line.push([x, 8], [x + 70, 22], [x + 220, 4], [x + 460, 20], [x + 900, 8]);
  return { width: Math.round(x + 10), height: 310, line: curve(line), marks: marks.map(curve).join('') };
}
