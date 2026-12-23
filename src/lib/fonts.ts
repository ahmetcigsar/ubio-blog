import { pt } from './pt';
// Görünüm → Yazı tipleri: yazı rolleri ve seçilebilen yazı tipleri. Panel ve site ortak kullanır.
// Katalogdaki aileler Google Fonts'tandır ve hepsi SIL Open Font License 1.1 ile dağıtılır (ticari kullanım,
// gömme ve sunucuda barındırma serbest). Hepsinde Türkçe harfler vardır: "latin-ext" alt kümesi olması yetmez, bazı ailelerde
// (Lato, Fredoka…) ğ, ş, İ yoktur. Aile eklerken harflere bakılır, sonra node scripts/font-names.mjs çalıştırılır. Dosyalar seçilince
// Google'dan bir kez indirilip veritabanında saklanır ve siteden sunulur: ziyaretçi Google'a bağlanmaz.

export type FontCategory = 'sans' | 'serif' | 'display' | 'hand' | 'mono';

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
/** Başlıkları ya da yazıyı izleyen bir rolde "izleme, sitenin kendi yazı tipinde kal" seçimi. */
export const OWN_FAMILY = 'own';
export const OWN_NAME = 'Mona Sans';

const v = (id: string, name: string, category: FontCategory, min: number, max: number): FontFamily => ({ id, name, category, weights: [min, max], variable: true });
const s = (id: string, name: string, category: FontCategory, weights: number[]): FontFamily => ({ id, name, category, weights, variable: false });

export const FONTS: FontFamily[] = [
  v('afacad', 'Afacad', 'sans', 400, 700),
  v('albert-sans', 'Albert Sans', 'sans', 100, 900),
  v('archivo', 'Archivo', 'sans', 100, 900),
  v('asap', 'Asap', 'sans', 100, 900),
  v('atkinson-hyperlegible-next', 'Atkinson Hyperlegible Next', 'sans', 200, 800),
  s('barlow', 'Barlow', 'sans', [300, 400, 500, 600, 700, 800]),
  s('be-vietnam-pro', 'Be Vietnam Pro', 'sans', [300, 400, 500, 600, 700, 800]),
  v('bricolage-grotesque', 'Bricolage Grotesque', 'sans', 200, 800),
  v('cabin', 'Cabin', 'sans', 400, 700),
  v('commissioner', 'Commissioner', 'sans', 100, 900),
  v('dm-sans', 'DM Sans', 'sans', 100, 900),
  v('epilogue', 'Epilogue', 'sans', 100, 900),
  v('exo-2', 'Exo 2', 'sans', 100, 900),
  v('familjen-grotesk', 'Familjen Grotesk', 'sans', 400, 700),
  v('figtree', 'Figtree', 'sans', 300, 900),
  s('fira-sans', 'Fira Sans', 'sans', [300, 400, 500, 600, 700, 800]),
  v('funnel-sans', 'Funnel Sans', 'sans', 300, 800),
  v('gabarito', 'Gabarito', 'sans', 400, 900),
  v('geist', 'Geist', 'sans', 100, 900),
  v('geologica', 'Geologica', 'sans', 100, 900),
  v('golos-text', 'Golos Text', 'sans', 400, 900),
  v('hanken-grotesk', 'Hanken Grotesk', 'sans', 100, 900),
  v('host-grotesk', 'Host Grotesk', 'sans', 300, 800),
  v('hubot-sans', 'Hubot Sans', 'sans', 200, 900),
  v('ibm-plex-sans', 'IBM Plex Sans', 'sans', 100, 700),
  v('instrument-sans', 'Instrument Sans', 'sans', 400, 700),
  v('inter', 'Inter', 'sans', 100, 900),
  v('inter-tight', 'Inter Tight', 'sans', 100, 900),
  v('josefin-sans', 'Josefin Sans', 'sans', 100, 700),
  v('jost', 'Jost', 'sans', 100, 900),
  v('karla', 'Karla', 'sans', 200, 800),
  v('kumbh-sans', 'Kumbh Sans', 'sans', 100, 900),
  v('lexend', 'Lexend', 'sans', 100, 900),
  v('libre-franklin', 'Libre Franklin', 'sans', 100, 900),
  v('manrope', 'Manrope', 'sans', 200, 800),
  v('montserrat', 'Montserrat', 'sans', 100, 900),
  v('mulish', 'Mulish', 'sans', 200, 900),
  v('noto-sans', 'Noto Sans', 'sans', 100, 900),
  v('nunito', 'Nunito', 'sans', 200, 900),
  v('nunito-sans', 'Nunito Sans', 'sans', 200, 900),
  v('onest', 'Onest', 'sans', 100, 900),
  v('open-sans', 'Open Sans', 'sans', 300, 800),
  v('outfit', 'Outfit', 'sans', 100, 900),
  v('overpass', 'Overpass', 'sans', 100, 900),
  v('parkinsans', 'Parkinsans', 'sans', 300, 800),
  v('plus-jakarta-sans', 'Plus Jakarta Sans', 'sans', 200, 800),
  s('poppins', 'Poppins', 'sans', [300, 400, 500, 600, 700, 800]),
  s('pt-sans', 'PT Sans', 'sans', [400, 700]),
  v('public-sans', 'Public Sans', 'sans', 100, 900),
  s('questrial', 'Questrial', 'sans', [400]),
  v('quicksand', 'Quicksand', 'sans', 300, 700),
  v('radio-canada-big', 'Radio Canada Big', 'sans', 400, 700),
  v('raleway', 'Raleway', 'sans', 100, 900),
  v('readex-pro', 'Readex Pro', 'sans', 200, 700),
  v('red-hat-display', 'Red Hat Display', 'sans', 300, 900),
  v('red-hat-text', 'Red Hat Text', 'sans', 300, 700),
  v('reddit-sans', 'Reddit Sans', 'sans', 200, 900),
  v('rethink-sans', 'Rethink Sans', 'sans', 400, 800),
  v('roboto', 'Roboto', 'sans', 100, 900),
  v('rubik', 'Rubik', 'sans', 300, 900),
  v('schibsted-grotesk', 'Schibsted Grotesk', 'sans', 400, 900),
  v('signika', 'Signika', 'sans', 300, 700),
  v('sora', 'Sora', 'sans', 100, 800),
  v('source-sans-3', 'Source Sans 3', 'sans', 200, 900),
  v('space-grotesk', 'Space Grotesk', 'sans', 300, 700),
  v('spline-sans', 'Spline Sans', 'sans', 300, 700),
  v('suse', 'SUSE', 'sans', 100, 900),
  s('titillium-web', 'Titillium Web', 'sans', [200, 300, 400, 600, 700, 900]),
  v('urbanist', 'Urbanist', 'sans', 100, 900),
  v('wix-madefor-text', 'Wix Madefor Text', 'sans', 400, 800),
  v('work-sans', 'Work Sans', 'sans', 100, 900),

  v('alegreya', 'Alegreya', 'serif', 400, 900),
  v('aleo', 'Aleo', 'serif', 100, 900),
  v('baskervville', 'Baskervville', 'serif', 400, 700),
  v('besley', 'Besley', 'serif', 400, 900),
  v('bitter', 'Bitter', 'serif', 100, 900),
  v('bodoni-moda', 'Bodoni Moda', 'serif', 400, 900),
  v('brygada-1918', 'Brygada 1918', 'serif', 400, 700),
  v('cormorant-garamond', 'Cormorant Garamond', 'serif', 300, 700),
  v('crimson-pro', 'Crimson Pro', 'serif', 200, 900),
  s('dm-serif-display', 'DM Serif Display', 'serif', [400]),
  v('domine', 'Domine', 'serif', 400, 700),
  v('eb-garamond', 'EB Garamond', 'serif', 400, 800),
  v('faustina', 'Faustina', 'serif', 300, 800),
  v('frank-ruhl-libre', 'Frank Ruhl Libre', 'serif', 300, 900),
  v('fraunces', 'Fraunces', 'serif', 100, 900),
  v('gelasio', 'Gelasio', 'serif', 400, 700),
  s('ibm-plex-serif', 'IBM Plex Serif', 'serif', [400, 500, 600, 700]),
  s('instrument-serif', 'Instrument Serif', 'serif', [400]),
  v('libre-baskerville', 'Libre Baskerville', 'serif', 400, 700),
  v('literata', 'Literata', 'serif', 200, 900),
  v('lora', 'Lora', 'serif', 400, 700),
  v('merriweather', 'Merriweather', 'serif', 300, 900),
  v('newsreader', 'Newsreader', 'serif', 200, 800),
  v('noto-serif', 'Noto Serif', 'serif', 100, 900),
  v('noto-serif-display', 'Noto Serif Display', 'serif', 100, 900),
  v('petrona', 'Petrona', 'serif', 100, 900),
  v('playfair-display', 'Playfair Display', 'serif', 400, 900),
  s('pt-serif', 'PT Serif', 'serif', [400, 700]),
  v('roboto-serif', 'Roboto Serif', 'serif', 100, 900),
  v('source-serif-4', 'Source Serif 4', 'serif', 200, 900),
  s('spectral', 'Spectral', 'serif', [300, 400, 500, 600, 700, 800]),
  v('stix-two-text', 'STIX Two Text', 'serif', 400, 700),
  v('vollkorn', 'Vollkorn', 'serif', 400, 900),
  s('young-serif', 'Young Serif', 'serif', [400]),
  s('zilla-slab', 'Zilla Slab', 'serif', [300, 400, 500, 600, 700]),

  s('abril-fatface', 'Abril Fatface', 'display', [400]),
  s('alfa-slab-one', 'Alfa Slab One', 'display', [400]),
  s('anton', 'Anton', 'display', [400]),
  s('archivo-black', 'Archivo Black', 'display', [400]),
  s('audiowide', 'Audiowide', 'display', [400]),
  s('barlow-condensed', 'Barlow Condensed', 'display', [300, 400, 500, 600, 700, 800]),
  s('bebas-neue', 'Bebas Neue', 'display', [400]),
  v('big-shoulders', 'Big Shoulders', 'display', 100, 900),
  s('bungee', 'Bungee', 'display', [400]),
  s('dela-gothic-one', 'Dela Gothic One', 'display', [400]),
  s('fjalla-one', 'Fjalla One', 'display', [400]),
  v('funnel-display', 'Funnel Display', 'display', 300, 800),
  s('league-gothic', 'League Gothic', 'display', [400]),
  v('league-spartan', 'League Spartan', 'display', 100, 900),
  s('limelight', 'Limelight', 'display', [400]),
  v('oswald', 'Oswald', 'display', 200, 700),
  s('paytone-one', 'Paytone One', 'display', [400]),
  s('righteous', 'Righteous', 'display', [400]),
  s('staatliches', 'Staatliches', 'display', [400]),
  v('syne', 'Syne', 'display', 400, 800),
  v('unbounded', 'Unbounded', 'display', 200, 900),

  s('amatic-sc', 'Amatic SC', 'hand', [400, 700]),
  v('caveat', 'Caveat', 'hand', 400, 700),
  s('courgette', 'Courgette', 'hand', [400]),
  v('dancing-script', 'Dancing Script', 'hand', 400, 700),
  s('great-vibes', 'Great Vibes', 'hand', [400]),
  s('kalam', 'Kalam', 'hand', [300, 400, 700]),
  s('kaushan-script', 'Kaushan Script', 'hand', [400]),
  s('lobster', 'Lobster', 'hand', [400]),
  s('mansalva', 'Mansalva', 'hand', [400]),
  v('merienda', 'Merienda', 'hand', 300, 900),
  s('pacifico', 'Pacifico', 'hand', [400]),
  s('patrick-hand', 'Patrick Hand', 'hand', [400]),
  v('playpen-sans', 'Playpen Sans', 'hand', 100, 800),
  v('shantell-sans', 'Shantell Sans', 'hand', 300, 800),

  s('anonymous-pro', 'Anonymous Pro', 'mono', [400, 700]),
  v('azeret-mono', 'Azeret Mono', 'mono', 100, 900),
  s('courier-prime', 'Courier Prime', 'mono', [400, 700]),
  s('cousine', 'Cousine', 'mono', [400, 700]),
  s('dm-mono', 'DM Mono', 'mono', [300, 400, 500]),
  v('fira-code', 'Fira Code', 'mono', 300, 700),
  s('fragment-mono', 'Fragment Mono', 'mono', [400]),
  v('geist-mono', 'Geist Mono', 'mono', 100, 900),
  s('ibm-plex-mono', 'IBM Plex Mono', 'mono', [400, 500, 600, 700]),
  v('inconsolata', 'Inconsolata', 'mono', 200, 900),
  v('jetbrains-mono', 'JetBrains Mono', 'mono', 100, 800),
  v('martian-mono', 'Martian Mono', 'mono', 100, 800),
  v('noto-sans-mono', 'Noto Sans Mono', 'mono', 100, 900),
  v('overpass-mono', 'Overpass Mono', 'mono', 300, 700),
  v('red-hat-mono', 'Red Hat Mono', 'mono', 300, 700),
  v('reddit-mono', 'Reddit Mono', 'mono', 200, 900),
  v('roboto-mono', 'Roboto Mono', 'mono', 100, 700),
  v('sometype-mono', 'Sometype Mono', 'mono', 400, 700),
  v('sono', 'Sono', 'mono', 200, 800),
  v('source-code-pro', 'Source Code Pro', 'mono', 200, 900),
  s('space-mono', 'Space Mono', 'mono', [400, 700]),
  v('spline-sans-mono', 'Spline Sans Mono', 'mono', 300, 700),
];

export const FONT_CATEGORIES: { key: FontCategory; label: string }[] = [
  { key: 'sans', get label() { return pt('Sans ##typeface'); } },
  { key: 'serif', get label() { return pt('Serif ##typeface'); } },
  { key: 'display', get label() { return pt('Display ##typeface'); } },
  { key: 'hand', get label() { return pt('Handwriting'); } },
  { key: 'mono', get label() { return pt('Mono ##typeface'); } },
];

/** Aramada büyük harf, aksan ve Türkçe "ı" ayrımı yapılmaz. */
const plain = (text: string) => text.toLowerCase().replace(/ı/g, 'i').normalize('NFD').replace(/\p{M}/gu, '');

/** Ada ve türe göre arama ("play", "roboto mono", "el yazısı"): her sözcük adda ya da türün adında geçmelidir. Adı aranan
 *  yazıyla başlayanlar önce, sonra bir sözcüğü onunla başlayanlar gelir. */
export function searchFonts(query: string, kind: FontCategory | null = null): FontFamily[] {
  const words = plain(query).split(/\s+/).filter(Boolean);
  const rank = (f: FontFamily) => (plain(f.name).startsWith(words[0]!) ? 0 : plain(f.name).split(' ').some((w) => w.startsWith(words[0]!)) ? 1 : 2);
  const found = FONTS.filter((f) => {
    if (kind && f.category !== kind) return false;
    const text = plain(`${f.name} ${FONT_CATEGORIES.find((c) => c.key === f.category)!.label}`);
    return words.every((w) => text.includes(w));
  });
  return words.length ? found.sort((a, b) => rank(a) - rank(b)) : found;
}

export const fontById = (id: string) => FONTS.find((f) => f.id === id);

/** Bir ailede seçilebilen kalınlıklar (100'lük adımlarla). */
export function familyWeights(id: string): number[] {
  if (id === DEFAULT_FAMILY || id === OWN_FAMILY) return [200, 300, 400, 500, 600, 700, 800, 900];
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
  hand: "'Site Sans Fallback', ui-sans-serif, system-ui, sans-serif",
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

/** Kendi ailesi seçilmeyen rolün izlediği rol: başlık değişince alt başlıklar ve site adı, yazı değişince menü, küçük
 *  yazılar ve alıntılar da değişir. Kod hiçbirini izlemez, varsayılanı sistemin eş aralıklı yazısıdır. */
export const FOLLOWS: Partial<Record<RoleKey, 'head' | 'body'>> = { sub: 'head', brand: 'head', quote: 'body', ui: 'body', meta: 'body' };

export interface Role {
  key: RoleKey;
  label: string;
  hint: string;
  /** Önizlemede gösterilen örnek ve sitedeki yaklaşık kalınlığı. */
  sample: string;
  defaultWeight: number;
}

export const ROLES: Role[] = [
  { key: 'head', get label() { return pt('Headings'); }, get hint() { return pt('Page titles, the featured post’s title, your name on the home page and the year'); }, get sample() { return pt('Tea in the shade, light on the city'); }, defaultWeight: 800 },
  { key: 'sub', get label() { return pt('Subheadings'); }, get hint() { return pt('Section headings, post lists, headings inside posts'); }, get sample() { return pt('Notes from the last few weeks'); }, defaultWeight: 740 },
  { key: 'body', get label() { return pt('Body'); }, get hint() { return pt('Text of posts and pages, taglines, excerpts'); }, get sample() { return pt('The gulls were screaming when I boarded the morning ferry; the ship moved slowly and spread the city’s light across the water.'); }, defaultWeight: 400 },
  { key: 'quote', get label() { return pt('Quotes'); }, get hint() { return pt('Quote boxes in posts'); }, get sample() { return pt('To read is to learn to see through someone else’s eyes.'); }, defaultWeight: 500 },
  { key: 'ui', get label() { return pt('Menu and buttons'); }, get hint() { return pt('Top and mobile menu, footer links, buttons, filters, pagination'); }, get sample() { return pt('Posts · About · Contact · Subscribe'); }, defaultWeight: 600 },
  { key: 'meta', get label() { return pt('Small text'); }, get hint() { return pt('Date and reading time lines, tags, image captions, author names'); }, get sample() { return pt('14 December 2026 · 6 min read · travel, city'); }, defaultWeight: 560 },
  { key: 'brand', get label() { return pt('Site name'); }, get hint() { return pt('Site name in the top bar and the footer'); }, get sample() { return pt('Your Name'); }, defaultWeight: 780 },
  { key: 'code', get label() { return pt('Code'); }, get hint() { return pt('Inline code and code blocks in posts'); }, get sample() { return pt('const city = "Lisbon";'); }, defaultWeight: 400 },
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
export const defaultTypography = () => Object.fromEntries(ROLES.map((r) => [r.key, defaultStyle()])) as Typography;

/** Rolün gerçekte kullandığı aile: kendi seçimi, yoksa izlediği rolünki. */
export function familyOf(t: Typography, key: RoleKey): string {
  const own = t[key].family;
  const lead = FOLLOWS[key];
  return own === DEFAULT_FAMILY && lead ? t[lead].family : own;
}

/** Kaydın biçimi. Sürümsüz kayıtlarda roller birbirini izlemiyordu (alıntı dışında). */
const VERSION = 2;

/** Kayıtlı değeri (JSON) okur; tanınmayan aile, aileye uymayan kalınlık ve aralık dışı boyut varsayılana döner. */
export function parseTypography(raw: string | undefined | null): Typography {
  let data: Record<string, unknown> = {};
  try {
    const v = JSON.parse(raw || '{}');
    if (v && typeof v === 'object' && !Array.isArray(v)) data = v;
  } catch {}
  const t = Object.fromEntries(ROLES.map((r) => [r.key, cleanStyle(data[r.key], r.key)])) as Typography;
  // Eski kayıt: başlığı ya da yazıyı izlemeye yeni başlayan roller sitenin kendi yazı tipinde kalır, görünüm değişmez.
  if (data.v !== VERSION) {
    for (const key of ['sub', 'brand', 'ui', 'meta'] as const) if (t[key].family === DEFAULT_FAMILY && t[FOLLOWS[key]!].family !== DEFAULT_FAMILY) t[key].family = OWN_FAMILY;
  }
  return fitWeights(t);
}

function cleanStyle(input: unknown, key: RoleKey): RoleStyle {
  const x = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const known = x.family === SYSTEM_FAMILY || (x.family === OWN_FAMILY && FOLLOWS[key]) || (typeof x.family === 'string' && fontById(x.family));
  const w = Number(x.weight);
  const n = Math.round(Number(x.size));
  return {
    family: known ? String(x.family) : DEFAULT_FAMILY,
    weight: w > 0 ? w : null,
    size: Number.isFinite(n) && x.size !== null && x.size !== '' ? Math.min(Math.max(n, SIZE_MIN), SIZE_MAX) : 100,
  };
}

/** Rolün ailesinde bulunmayan kalınlık sitedeki kalınlığa döner. */
export function fitWeights(t: Typography): Typography {
  return Object.fromEntries(ROLES.map(({ key }) => {
    const { weight } = t[key];
    return [key, weight !== null && !familyWeights(familyOf(t, key)).includes(weight) ? { ...t[key], weight: null } : t[key]];
  })) as Typography;
}

export const isDefaultStyle = (st: RoleStyle) => st.family === DEFAULT_FAMILY && st.weight === null && st.size === 100;

/** Kaydedilecek biçim: yalnızca değiştirilen roller. Hiçbiri değişmediyse boş. */
export function serializeTypography(t: Typography): string {
  const changed = ROLES.filter((r) => !isDefaultStyle(t[r.key]));
  return changed.length ? JSON.stringify({ v: VERSION, ...Object.fromEntries(changed.map((r) => [r.key, t[r.key]])) }) : '{}';
}

/** Google'dan indirilmesi gereken aileler. */
export const googleFamilies = (t: Typography) => [...new Set(ROLES.map((r) => t[r.key].family).filter((id) => fontById(id)))];

/** Rollerin sitedeki CSS değişkenleri (--f-… aile, --w-… kalınlık, --k-… boyut); null: değişken yazılmaz, sitenin ya da
 *  temanın kendi değeri geçerlidir. `ready`: dosyası hazır olmayan aile yazılmaz, yedek yazı tipine düşülmez. */
export function roleVars(t: Typography, ready: (id: string) => boolean): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  for (const { key } of ROLES) {
    const id = familyOf(t, key);
    // Alıntının CSS'te yedek değeri yoktur, metnin yazı tipini devralır: "kendi yazı tipinde kal" açıkça yazılır.
    out[`--f-${key}`] = id === SYSTEM_FAMILY || (fontById(id) && ready(id)) ? familyStack(id) : key === 'quote' && id === OWN_FAMILY ? 'var(--font)' : null;
    out[`--w-${key}`] = t[key].weight === null ? null : String(t[key].weight);
    out[`--k-${key}`] = t[key].size === 100 ? null : String(t[key].size / 100);
  }
  return out;
}

// --- Hazır seçimler ---

/** Birbirine yakışan başlık ve yazı aileleri; ilki sitenin kendi yazı tipi. */
export interface FontPair { key: string; label: string; head: string; body: string }
export const PAIRS: FontPair[] = [
  { key: 'own', get label() { return pt('Default'); }, head: DEFAULT_FAMILY, body: DEFAULT_FAMILY },
  { key: 'newspaper', get label() { return pt('Newspaper'); }, head: 'playfair-display', body: 'source-serif-4' },
  { key: 'modern', get label() { return pt('Modern'); }, head: 'space-grotesk', body: 'inter' },
  { key: 'magazine', get label() { return pt('Magazine'); }, head: 'newsreader', body: 'instrument-sans' },
  { key: 'book', get label() { return pt('Book ##typeface'); }, head: 'literata', body: 'literata' },
  { key: 'friendly', get label() { return pt('Friendly'); }, head: 'outfit', body: 'dm-sans' },
  { key: 'poster', get label() { return pt('Poster'); }, head: 'anton', body: 'work-sans' },
  { key: 'classic', get label() { return pt('Classic'); }, head: 'libre-baskerville', body: 'source-sans-3' },
  { key: 'elegant', get label() { return pt('Elegant'); }, head: 'cormorant-garamond', body: 'mulish' },
  { key: 'lively', get label() { return pt('Lively'); }, head: 'bricolage-grotesque', body: 'figtree' },
  { key: 'handwritten', get label() { return pt('Handwriting'); }, head: 'caveat', body: 'nunito' },
  { key: 'technical', get label() { return pt('Technical'); }, head: 'jetbrains-mono', body: 'ibm-plex-sans' },
];
/** Eşleşme yalnızca aileleri belirler: kalınlık ve boyut korunur, diğer roller yeniden başlığı ve yazıyı izler. */
export const applyPair = (t: Typography, p: FontPair): Typography =>
  fitWeights(Object.fromEntries(ROLES.map(({ key }) => [key, key === 'code' ? t.code : { ...t[key], family: key === 'head' ? p.head : key === 'body' ? p.body : DEFAULT_FAMILY }])) as Typography);
export const pairOf = (t: Typography) =>
  PAIRS.find((p) => t.head.family === p.head && t.body.family === p.body && Object.keys(FOLLOWS).every((k) => t[k as RoleKey].family === DEFAULT_FAMILY));

/** Boyutun hazır adımları (yüzde). */
export const SIZE_STEPS = [90, 100, 110, 125];

/** Başlık ve yazı için ince / sitedeki / kalın seçenekleri; ailede karşılığı olmayan yazılmaz. */
export function weightSteps(t: Typography, key: 'head' | 'body'): { light?: number; bold?: number } {
  const weights = familyWeights(familyOf(t, key));
  const usual = Math.min(Math.max(ROLES.find((r) => r.key === key)!.defaultWeight, weights[0]!), weights.at(-1)!);
  const near = (list: number[], to: number) => (list.length ? list.reduce((a, b) => (Math.abs(b - to) < Math.abs(a - to) ? b : a)) : undefined);
  return {
    light: near(weights.filter((w) => w < usual), key === 'head' ? 500 : 300),
    bold: near(weights.filter((w) => w > usual), key === 'head' ? 900 : 500),
  };
}
