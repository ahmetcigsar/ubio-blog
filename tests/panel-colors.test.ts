import { globSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Panelin renk düzeni (bkz. styles/admin.css başı): okunaklılık sınırları ve ortak ölçeklerin dışına çıkılmaması.
const css = readFileSync('src/styles/admin.css', 'utf8');
type Tokens = Record<string, string>;
const block = (selector: string): Tokens => {
  const start = css.indexOf(`\n${selector} {`);
  return Object.fromEntries([...css.slice(start, css.indexOf('\n}', start)).matchAll(/^\s*--([\w-]+):\s*([^;]+);/gm)].map((m) => [m[1]!, m[2]!.trim()]));
};
const light = block(':root');
const dark = { ...light, ...block('.dark') };
const THEMES: [string, Tokens][] = [['açık', light], ['koyu', dark], ['mürekkep (açık)', { ...light, ...block('.murekkep') }], ['mürekkep (koyu)', { ...dark, ...block('.murekkep') }]];

type Rgb = [number, number, number];
/** Belirteci, yarı saydamsa altındaki zeminle birleştirip çözer. */
function color(t: Tokens, name: string, under: Rgb = [255, 255, 255]): Rgb {
  let v = t[name] ?? '';
  while (v.startsWith('var(')) v = t[v.slice(6, -1)] ?? '';
  const hex = v.match(/^#([0-9a-f]{6})$/i);
  if (hex) return [0, 2, 4].map((i) => parseInt(hex[1]!.slice(i, i + 2), 16)) as Rgb;
  const rgb = v.match(/^rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)\)$/);
  if (!rgb) throw new Error(`Çözülemeyen renk: --${name}: ${v}`);
  return mix([+rgb[1]!, +rgb[2]!, +rgb[3]!], under, +rgb[4]!);
}
const mix = (top: Rgb, under: Rgb, a: number) => top.map((c, i) => c * a + under[i]! * (1 - a)) as Rgb;
const lum = (c: Rgb) => { const [r, g, b] = c.map((x) => ((x /= 255) <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!; };
const contrast = (a: Rgb, b: Rgb) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x! + 0.05) / (y! + 0.05); };

const TONES = ['write', 'watch', 'read', 'listen', 'signal', 'sun', 'success', 'caution', 'destructive', 'info'];
const TEXTS = ['foreground', 'muted-foreground', 'primary', ...TONES];

describe.each(THEMES)('Panel renkleri: %s', (name, t) => {
  const ground = color(t, 'background');
  const surfaces = (name.startsWith('mürekkep') ? ['background', 'card', 'muted', 'accent'] : ['background', 'card', 'popover', 'muted', 'accent']).map((s) => [s, color(t, s, ground)] as const);

  it('yazılar her zeminde okunur (4,5)', () => {
    const low = surfaces.flatMap(([s, bg]) => TEXTS.map((x) => [`${x} / ${s}`, contrast(color(t, x), bg)] as const)).filter(([, c]) => c < 4.5);
    expect(low).toEqual([]);
  });

  it('renkli rozetlerde ve bildirimlerde yazı okunur (4,5)', () => {
    const low = surfaces.filter(([s]) => ['background', 'card', 'popover'].includes(s)).flatMap(([s, bg]) => TONES.flatMap((x) => {
      const tint = mix(color(t, `${x}-fill`), bg, 0.1);
      return [[`${x} / ${s}`, contrast(color(t, x), tint)] as const, [`yazı / ${x} / ${s}`, contrast(color(t, 'foreground'), tint)] as const];
    })).filter(([, c]) => c < 4.5);
    expect(low).toEqual([]);
  });

  it('dolu düğmelerde beyaz yazı okunur (4,5)', () => {
    for (const fill of ['action', 'destructive-fill']) expect(contrast([255, 255, 255], color(t, fill)), fill).toBeGreaterThanOrEqual(4.5);
  });

  it('mürekkep düğmede yazı okunur (4,5)', () => {
    for (const fill of ['ink', 'ink-hover']) expect(contrast(color(t, 'ink-foreground'), color(t, fill, ground)), fill).toBeGreaterThanOrEqual(4.5);
  });

  it('noktalar, çubuklar ve odak halkası zeminden ayrılır (3)', () => {
    const low = [...TONES.map((x) => `${x}-fill`), 'ring'].map((x) => [x, contrast(color(t, x), color(t, 'card', ground))] as const).filter(([, c]) => c < 3);
    expect(low).toEqual([]);
  });
});

describe.each(THEMES.slice(0, 2))('Panel yüzeyleri: %s', (_, t) => {
  it('menüdeki yazılar gri çerçevede okunur (4,5)', () => {
    const canvas = color(t, 'canvas');
    for (const text of ['foreground', 'muted-foreground']) expect(contrast(color(t, text), canvas), text).toBeGreaterThanOrEqual(4.5);
  });

  it('yazı alanlarının ve kapalı anahtarların kenarı seçilir (3)', () => {
    expect(contrast(color(t, 'field'), color(t, 'card'))).toBeGreaterThanOrEqual(3);
  });
  it('seçili seçeneğin yazısı ve sayısı okunur (4,5)', () => {
    for (const x of ['foreground', 'muted-foreground', 'caution']) expect(contrast(color(t, x), color(t, 'selected')), x).toBeGreaterThanOrEqual(4.5);
  });
  it('kart zeminden, açılır menü karttan ayrılır', () => {
    if (t === dark) {
      expect(contrast(color(t, 'card'), color(t, 'background'))).toBeGreaterThan(1.1);
      expect(contrast(color(t, 'popover'), color(t, 'card'))).toBeGreaterThan(1.1);
      expect(contrast(color(t, 'selected'), color(t, 'muted'))).toBeGreaterThan(1.25);
    } else expect(contrast(color(t, 'card'), color(t, 'background'))).toBeGreaterThan(1.05);
  });
});

describe('Panel sınıfları', () => {
  const files = globSync(['src/components/admin/**/*.{astro,tsx,ts}', 'src/pages/admin/**/*.astro', 'src/layouts/{Admin,Setup}.astro']);
  const find = (re: RegExp, skip?: RegExp) => files.filter((f) => !skip?.test(f)).flatMap((f) => [...readFileSync(f, 'utf8').matchAll(re)].map((m) => `${f}: ${m[0]}`));
  const T = 'write|watch|read|listen|signal|sun|caution|destructive|success|info|primary';

  it('hazır Tailwind renkleri kullanılmaz: renk paletten gelir', () => {
    expect(find(/\b(?:bg|text|border|ring|fill|from|to)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/g)).toEqual([]);
  });
  it('yazı boyları ölçekten gelir (text-2xs … text-5xl)', () => {
    // Yazı düzenleyicinin gövdesi ve üstüne binen renkli kopyası sitedeki yazıyla aynı boydadır.
    expect(find(/\btext-\[[\d.]+(?:rem|px|em)\]/g, /MarkdownPane/)).toEqual([]);
  });
  it('köşeler dört boydadır: sm, md, lg, 2xl', () => {
    expect(find(/\brounded(?:-(?:t|b|s|e|ss|se|es|ee))?-(?:xs|xl|3xl|4xl)\b/g, /admin\/login/)).toEqual([]);
  });
  it('odak halkası her yerde aynıdır', () => {
    expect(find(/ring-ring\/(?!60\b)\d+/g)).toEqual([]);
  });
  it('renkli zemin ve kenarlar üç yoğunluktadır: 10, 20, 40', () => {
    expect(find(new RegExp(`\\b(?:bg|border)-(?:${T})/(?!(?:10|20|40)\\b)\\d+`, 'g'), /EditorDialog|Admin\.astro/)).toEqual([]);
  });
});
