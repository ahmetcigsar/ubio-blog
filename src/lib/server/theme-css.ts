// Yüklenen temanın CSS'inin denetimi ve theme.json'daki değerlerin CSS'e çevrilmesi. Veritabanına dokunmaz.
//
// Denetim CSS belirteçleri üzerinden yapılır (düzenli ifadeyle değil): `\75rl(…)` gibi kaçışlı yazımlar da tarayıcının
// gördüğü hâliyle okunur. Kural: CSS yalnızca paketteki dosyaları gösterebilir. CSP dış görsellere izin verdiği için
// (img-src https:) bunu tarayıcı engellemez; dış adres ziyaretçinin IP'sini başkasına bildirirdi.
import { ident, string, url } from 'css-tree/utils';
import { tokenize, tokenTypes as T } from 'css-tree/tokenizer';
import { pt } from '../pt';
import { THEME_COLORS, THEME_FIXED_COLORS, THEME_VALUES, type ThemeColor } from '../theme';
import { contrast } from '../maintenance';
import { UserError } from './http';

export class ThemeError extends UserError {}

/** Temanın kullanabileceği @ kuralları; @import, @namespace ve @document başka adres gösterebildiği için dışarıdadır. */
const AT_RULES = new Set(['media', 'supports', 'container', 'layer', 'scope', 'starting-style', 'font-face', 'font-feature-values', 'keyframes', '-webkit-keyframes', 'property', 'counter-style', 'view-transition', 'font-palette-values', 'position-try']);
/** url() dışında adres kabul eden işlevler. Adres düz metinle, hatta bir değişkenden verilebildiği için hiç kabul edilmez. */
const URL_FUNCTIONS = new Set(['src', 'image', 'image-set', '-webkit-image-set', '-moz-image-set', 'expression']);

interface Token { type: number; text: string; start: number }
function tokens(css: string) {
  const out: Token[] = [];
  tokenize(css, (type, start, end) => out.push({ type, start, text: css.slice(start, end) }));
  return out;
}
const functionName = (t: Token) => ident.decode(t.text.slice(0, -1)).toLowerCase();

/** theme.css'i denetler; izin verilmeyen ilk parçada satırıyla birlikte hata verir. `files`: paketteki görsel ve yazı tipleri. */
export function checkCss(css: string, files: ReadonlySet<string>) {
  const list = tokens(css);
  const line = (t: Token) => css.slice(0, t.start).split(/\r\n|[\n\r\f]/).length;
  const refuse = (t: Token, what = t.text) => new ThemeError(pt('theme.css, line {line}: {what} is not allowed.', { line: line(t), what: what.slice(0, 60) }));
  const address = (t: Token, ref: string) => {
    if (!files.has(ref.replace(/^\.\//, ''))) throw new ThemeError(pt('theme.css, line {line}: {file} is not in the theme. A theme can only use its own files.', { line: line(t), file: ref.slice(0, 80) || 'url()' }));
  };
  for (let i = 0; i < list.length; i++) {
    const t = list[i]!;
    if (t.type === T.BadString || t.type === T.BadUrl) throw refuse(t);
    if (t.type === T.AtKeyword && !AT_RULES.has(ident.decode(t.text.slice(1)).toLowerCase())) throw refuse(t);
    if (t.type === T.Url) address(t, url.decode(t.text));
    if (t.type !== T.Function) continue;
    const name = functionName(t);
    if (URL_FUNCTIONS.has(name)) throw refuse(t, `${name}()`);
    if (name !== 'url') continue;
    // url("…"): işlevin içinde yalnızca metin olabilir.
    let j = i + 1;
    while (list[j]?.type === T.WhiteSpace || list[j]?.type === T.Comment) j++;
    if (list[j]?.type !== T.String) throw refuse(t, 'url()');
    address(t, string.decode(list[j]!.text));
  }
}

const COLOR = /^(#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})|(rgb|hsl)a?\([\d\s.,%/a-z+-]+\)|(hwb|lab|lch|oklab|oklch)\([\d\s.%/a-z+-]+\)|transparent)$/i;
export const isColor = (v: string) => v.length <= 80 && COLOR.test(v);

/** Tek bir bildirimin değeri olarak güvenle yazılabilir mi: bildirimi ya da kuralı kapatamaz, adres gösteremez. */
export function isSafeValue(v: string) {
  if (!v.trim() || v.length > 300) return false;
  const bad = new Set([T.BadString, T.BadUrl, T.Url, T.AtKeyword, T.LeftCurlyBracket, T.RightCurlyBracket, T.CDO, T.CDC, T.Comment]);
  // Sona eklenen noktalı virgül tek başına okunmalıdır: kapanmamış tırnak ya da kaçış onu yutardı.
  const list = tokens(`${v};`);
  let depth = 0;
  for (const [i, t] of list.entries()) {
    if (bad.has(t.type) || (t.type === T.Semicolon) !== (i === list.length - 1)) return false;
    if (t.type === T.Delim && (t.text === '!' || t.text === '\\')) return false;
    if (t.type === T.Function && (functionName(t) === 'url' || URL_FUNCTIONS.has(functionName(t)))) return false;
    if (t.type === T.Function || t.type === T.LeftParenthesis || t.type === T.LeftSquareBracket) depth++;
    if (t.type === T.RightParenthesis || t.type === T.RightSquareBracket) depth--;
    if (depth < 0) return false;
  }
  return depth === 0;
}

/** theme.json'daki renkler: açık ve koyu değer. Tek değer verilirse ikisi de odur. */
export type Colors = Record<string, [light: string, dark: string]>;
export type Values = Record<string, string>;
export const isColorName = (k: string) => Object.hasOwn(THEME_COLORS, k) || (THEME_FIXED_COLORS as readonly string[]).includes(k);
export const isValueName = (k: string) => (THEME_VALUES as readonly string[]).includes(k);

/** Değişkenlerin CSS'i. light-dark() tanımayan tarayıcılar için tokens.css'teki yedekle aynı seçiciler yazılır: tema sonra
 *  yüklendiği için aynı ağırlıktaki kural onundur. */
export function variablesCss(colors: Colors, values: Values) {
  const pairs = Object.entries(colors);
  const set = (i: 0 | 1) => pairs.map(([k, v]) => `--${k}:${v[i]}`).join(';');
  const base = [...pairs.map(([k, [l, d]]) => `--${k}:${l === d ? l : `light-dark(${l},${d})`}`), ...Object.entries(values).map(([k, v]) => `--${k}:${v}`)];
  if (!base.length) return '';
  const old = pairs.length
    ? `\n@supports not (color:light-dark(#000,#fff)){html:root{${set(0)}}@media (prefers-color-scheme:dark){:root:not([data-theme='light']){${set(1)}}}:root[data-theme='dark']{${set(1)}}}`
    : '';
  return `:root{${base.join(';')}}${old}\n`;
}

/** #rgb ve #rrggbb → #rrggbb; saydam ya da başka biçimdeki renk ölçülmez (null). */
export function hexOf(color: string) {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color)?.[1];
  return m ? `#${m.length === 3 ? [...m].map((c) => c + c).join('') : m}`.toLowerCase() : null;
}

const PAIRS: [text: string, ground: string][] = [['ink', 'tile'], ['ink', 'bg'], ['ink-2', 'tile'], ['ink-2', 'bg'], ['on-c', 'write'], ['code-ink', 'code-bg'], ['art-ink', 'art-bg']];
/** Okunması zor renk çiftleri: yüklemeyi engellemez, panelde uyarı olarak gösterilir. */
export function contrastWarnings(colors: Colors) {
  const of = (k: string, i: 0 | 1) => colors[k]?.[i] ?? THEME_COLORS[k as ThemeColor]?.[i];
  const out: string[] = [];
  for (const [text, ground] of PAIRS) {
    if (!colors[text] && !colors[ground]) continue;
    for (const i of [0, 1] as const) {
      const [a, b] = [hexOf(of(text, i) ?? ''), hexOf(of(ground, i) ?? '')];
      if (!a || !b) continue;
      const ratio = contrast(a, b);
      if (ratio >= 4.5) continue;
      const names = { text, ground, ratio: (Math.floor(ratio * 10) / 10).toFixed(1) };
      out.push(i ? pt('Dark mode: “{text}” on “{ground}” is hard to read (contrast {ratio}; at least 4.5 is recommended).', names) : pt('Light mode: “{text}” on “{ground}” is hard to read (contrast {ratio}; at least 4.5 is recommended).', names));
    }
  }
  return out;
}
