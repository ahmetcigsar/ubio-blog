import { pt } from './pt';
// Site → Görünüm → Yazı tipleri: yazı rolleri ve seçilebilen yazı tipleri. Panel ve site ortak kullanır.
// Katalogdaki aileler Google Fonts'tandır ve hepsi SIL Open Font License 1.1 ile dağıtılır (ticari kullanım,
// gömme ve sunucuda barındırma serbest). Hepsinin Türkçe harfleri (latin-ext) vardır. Dosyalar seçilince
// Google'dan bir kez indirilip veritabanında saklanır ve siteden sunulur: ziyaretçi Google'a bağlanmaz.

export type FontCategory = 'sans' | 'serif' | 'mono' | 'display';

export interface FontFamily {
  id: string;
  /** Google Fonts'taki ve CSS'teki adı. */
  name: string;
  category: FontCategory;
  /** Değişken ailede [en ince, en kalın]; sabit ailede tek tek kalınlıklar. */
  weights: number[];
  variable: boolean;
}

/** Sitenin kendi yazı tipi (Mona Sans, dosyaları sitede gömülü) ve cihazın sistem yazı tipi. */
export const DEFAULT_FAMILY = 'default';
export const SYSTEM_FAMILY = 'system';

const v = (id: string, name: string, category: FontCategory, min: number, max: number): FontFamily => ({ id, name, category, weights: [min, max], variable: true });
const s = (id: string, name: string, category: FontCategory, weights: number[]): FontFamily => ({ id, name, category, weights, variable: false });

export const FONTS: FontFamily[] = [
  v('inter', 'Inter', 'sans', 100, 900),
  v('inter-tight', 'Inter Tight', 'sans', 100, 900),
  v('geist', 'Geist', 'sans', 100, 900),
  v('manrope', 'Manrope', 'sans', 200, 800),
  v('plus-jakarta-sans', 'Plus Jakarta Sans', 'sans', 200, 800),
  v('dm-sans', 'DM Sans', 'sans', 100, 900),
  v('figtree', 'Figtree', 'sans', 300, 900),
  v('onest', 'Onest', 'sans', 100, 900),
  v('outfit', 'Outfit', 'sans', 100, 900),
  v('sora', 'Sora', 'sans', 100, 800),
  v('space-grotesk', 'Space Grotesk', 'sans', 300, 700),
  v('schibsted-grotesk', 'Schibsted Grotesk', 'sans', 400, 900),
  v('hanken-grotesk', 'Hanken Grotesk', 'sans', 100, 900),
  v('albert-sans', 'Albert Sans', 'sans', 100, 900),
  v('urbanist', 'Urbanist', 'sans', 100, 900),
  v('work-sans', 'Work Sans', 'sans', 100, 900),
  v('ibm-plex-sans', 'IBM Plex Sans', 'sans', 100, 700),
  v('archivo', 'Archivo', 'sans', 100, 900),
  v('instrument-sans', 'Instrument Sans', 'sans', 400, 700),
  v('public-sans', 'Public Sans', 'sans', 100, 900),
  v('red-hat-display', 'Red Hat Display', 'sans', 300, 900),
  v('rubik', 'Rubik', 'sans', 300, 900),
  v('lexend', 'Lexend', 'sans', 100, 900),
  v('roboto', 'Roboto', 'sans', 100, 900),
  v('open-sans', 'Open Sans', 'sans', 300, 800),
  v('noto-sans', 'Noto Sans', 'sans', 100, 900),

  v('newsreader', 'Newsreader', 'serif', 200, 800),
  v('source-serif-4', 'Source Serif 4', 'serif', 200, 900),
  v('literata', 'Literata', 'serif', 200, 900),
  v('lora', 'Lora', 'serif', 400, 700),
  v('merriweather', 'Merriweather', 'serif', 300, 900),
  v('playfair-display', 'Playfair Display', 'serif', 400, 900),
  v('noto-serif', 'Noto Serif', 'serif', 100, 900),
  s('ibm-plex-serif', 'IBM Plex Serif', 'serif', [400, 500, 600, 700]),

  v('unbounded', 'Unbounded', 'display', 200, 900),
  v('oswald', 'Oswald', 'display', 200, 700),
  s('anton', 'Anton', 'display', [400]),
  s('archivo-black', 'Archivo Black', 'display', [400]),

  v('jetbrains-mono', 'JetBrains Mono', 'mono', 100, 800),
  v('geist-mono', 'Geist Mono', 'mono', 100, 900),
  v('fira-code', 'Fira Code', 'mono', 300, 700),
  v('source-code-pro', 'Source Code Pro', 'mono', 200, 900),
  v('roboto-mono', 'Roboto Mono', 'mono', 100, 700),
  s('ibm-plex-mono', 'IBM Plex Mono', 'mono', [400, 500, 600, 700]),
  s('space-mono', 'Space Mono', 'mono', [400, 700]),
];

export const FONT_CATEGORIES: { key: FontCategory; label: string }[] = [
  { key: 'sans', get label() { return pt('Plain (sans)'); } },
  { key: 'serif', get label() { return pt('Serif'); } },
  { key: 'display', get label() { return pt('Display heading'); } },
  { key: 'mono', get label() { return pt('Monospaced (mono)'); } },
];

export const fontById = (id: string) => FONTS.find((f) => f.id === id);

/** Bir ailede seçilebilen kalınlıklar (100'lük adımlarla). */
export function familyWeights(id: string): number[] {
  if (id === DEFAULT_FAMILY) return [200, 300, 400, 500, 600, 700, 800, 900];
  if (id === SYSTEM_FAMILY) return [300, 400, 500, 600, 700, 800, 900];
  const f = fontById(id);
  if (!f) return [];
  if (!f.variable) return f.weights;
  const out: number[] = [];
  for (let w = Math.ceil(f.weights[0]! / 100) * 100; w <= f.weights[1]!; w += 100) out.push(w);
  return out;
}

const FALLBACK: Record<FontCategory, string> = {
  sans: "'Site Sans Fallback', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif",
  display: "'Site Sans Fallback', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif",
  serif: "ui-serif, Georgia, 'Times New Roman', serif",
  mono: "ui-monospace, 'SF Mono', Menlo, Consolas, monospace",
};
export const SYSTEM_STACK = "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";

/** CSS font-family değeri; sitenin kendi yazı tipi için null (rolün varsayılanı kullanılır). */
export function familyStack(id: string): string | null {
  if (id === SYSTEM_FAMILY) return SYSTEM_STACK;
  const f = fontById(id);
  return f ? `"${f.name}", ${FALLBACK[f.category]}` : null;
}

// --- Roller ---

export type RoleKey = 'head' | 'sub' | 'body' | 'quote' | 'ui' | 'meta' | 'brand' | 'code';

export interface Role {
  key: RoleKey;
  label: string;
  hint: string;
  /** Önizlemede gösterilen örnek ve sitedeki yaklaşık boyutu, kalınlığı. */
  sample: string;
  previewSize: string;
  defaultWeight: number;
  /** Rolün varsayılan ailesinin adı (önizleme ve seçim kutusu için). */
  defaultLabel: string;
}

export const ROLES: Role[] = [
  { key: 'head', get label() { return pt('Headings'); }, get hint() { return pt('Page titles, the featured post’s title, your name on the home page and the year'); }, get sample() { return pt('Tea in the shade, light on the city'); }, previewSize: '2.1rem', defaultWeight: 800, defaultLabel: 'Mona Sans' },
  { key: 'sub', get label() { return pt('Subheadings'); }, get hint() { return pt('Section and tile headings, post lists, headings inside posts'); }, get sample() { return pt('What I read and watched lately'); }, previewSize: '1.4rem', defaultWeight: 740, defaultLabel: 'Mona Sans' },
  { key: 'body', get label() { return pt('Body'); }, get hint() { return pt('Text of posts and pages, taglines, excerpts'); }, get sample() { return pt('The gulls were screaming when I boarded the morning ferry; the ship moved slowly and spread the city’s light across the water.'); }, previewSize: '1.06rem', defaultWeight: 400, defaultLabel: 'Mona Sans' },
  { key: 'quote', get label() { return pt('Quotes'); }, get hint() { return pt('Quote boxes in posts'); }, get sample() { return pt('To read is to learn to see through someone else’s eyes.'); }, previewSize: '1.12rem', defaultWeight: 500, get defaultLabel() { return pt('Same as body'); } },
  { key: 'ui', get label() { return pt('Menu and buttons'); }, get hint() { return pt('Top and mobile menu, footer links, buttons, filters, pagination'); }, get sample() { return pt('Posts · About · Contact · Subscribe'); }, previewSize: '0.92rem', defaultWeight: 600, defaultLabel: 'Mona Sans' },
  { key: 'meta', get label() { return pt('Small text'); }, get hint() { return pt('Date and reading time lines, tags, image captions, author names'); }, get sample() { return pt('14 December 2026 · 6 min read · travel, city'); }, previewSize: '0.86rem', defaultWeight: 560, defaultLabel: 'Mona Sans' },
  { key: 'brand', get label() { return pt('Site name'); }, get hint() { return pt('Site name in the top bar and the footer'); }, get sample() { return pt('Your Name'); }, previewSize: '1.1rem', defaultWeight: 780, defaultLabel: 'Mona Sans' },
  { key: 'code', get label() { return pt('Code'); }, get hint() { return pt('Inline code and code blocks in posts'); }, get sample() { return pt('const city = "Lisbon";'); }, previewSize: '0.95rem', defaultWeight: 400, get defaultLabel() { return pt('The system’s monospaced font'); } },
];

export const SIZE_MIN = 70;
export const SIZE_MAX = 150;

export interface RoleStyle {
  /** Aile kimliği: DEFAULT_FAMILY, SYSTEM_FAMILY ya da katalogdaki bir aile. */
  family: string;
  /** null: sitedeki her öğenin kendi kalınlığı. */
  weight: number | null;
  /** Yüzde: 100 sitedeki boyutlardır. */
  size: number;
}
export type Typography = Record<RoleKey, RoleStyle>;

export const defaultStyle = (): RoleStyle => ({ family: DEFAULT_FAMILY, weight: null, size: 100 });

/** Kayıtlı değeri (JSON) okur; tanınmayan aile, aileye uymayan kalınlık ve aralık dışı boyut varsayılana döner. */
export function parseTypography(raw: string | undefined | null): Typography {
  let data: Record<string, unknown> = {};
  try {
    const v = JSON.parse(raw || '{}');
    if (v && typeof v === 'object' && !Array.isArray(v)) data = v;
  } catch {}
  return Object.fromEntries(ROLES.map((r) => [r.key, cleanStyle(data[r.key])])) as Typography;
}

export function cleanStyle(input: unknown): RoleStyle {
  const x = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const family = typeof x.family === 'string' && (x.family === DEFAULT_FAMILY || x.family === SYSTEM_FAMILY || fontById(x.family)) ? x.family : DEFAULT_FAMILY;
  const w = Number(x.weight);
  const weight = familyWeights(family).includes(w) ? w : null;
  const n = Math.round(Number(x.size));
  const size = Number.isFinite(n) && x.size !== null && x.size !== '' ? Math.min(Math.max(n, SIZE_MIN), SIZE_MAX) : 100;
  return { family, weight, size };
}

export const isDefaultStyle = (st: RoleStyle) => st.family === DEFAULT_FAMILY && st.weight === null && st.size === 100;

/** Kaydedilecek biçim: yalnızca değiştirilen roller. */
export function serializeTypography(t: Typography): string {
  const out: Partial<Record<RoleKey, RoleStyle>> = {};
  for (const r of ROLES) if (!isDefaultStyle(t[r.key])) out[r.key] = t[r.key];
  return JSON.stringify(out);
}

/** Google'dan indirilmesi gereken aileler. */
export const googleFamilies = (t: Typography) => [...new Set(ROLES.map((r) => t[r.key].family).filter((id) => fontById(id)))];
