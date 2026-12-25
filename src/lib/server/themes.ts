// Temalar iki türdür:
//   - Stil teması: başkalarının hazırladığı, yalnızca görünümü değiştiren paket (.zip). İçinde theme.json (kimlik, renkler,
//     ölçüler) ve isteğe bağlı olarak theme.css, preview.*, images/ ve fonts/ bulunur; betik, HTML ya da sunucu kodu bulunamaz.
//     Değiştirebileceği adlar: lib/theme. CSS denetimi: theme-css.
//   - Kod teması: depoda duran ve siteyle derlenen tema (bkz. code-themes); sayfaların HTML'ini de kendisi yazar.
// Etkinleştirme, önizleme ve listeleme ikisi için ortaktır.
import { createHash } from 'node:crypto';
import type { APIContext } from 'astro';
import { asc, eq, sql } from 'drizzle-orm';
import { db, memo, schema } from '../../db';
import { pt } from '../pt';
import { HOME_BLOCKS, HOME_LIMITS, HOME_SIZES, HOME_STYLES, isPostBlock, THEME_COLORS, type HomeBlock } from '../theme';
import { getSettings, setSetting } from './content';
import { CODE_PREFIX, codeThemeFiles, type CodeThemeFiles } from './code-themes';
import { checkCss, contrastWarnings, isColor, isColorName, isSafeValue, isValueName, ThemeError, variablesCss, type Colors, type Values } from './theme-css';
import { unzip } from './zip';

export { ThemeError } from './theme-css';

const MB = 1024 * 1024;
export const THEME_LIMITS = { zip: 5 * MB, unpacked: 6 * MB, file: 1.5 * MB, css: 200_000, files: 60, all: 24 * MB };
/** 2: ana sayfa düzeni (home). Eski sürümler bu paketi "önce siteyi güncelleyin" diyerek reddeder. */
const FORMAT = 2;
const { themes, themeFiles } = schema;

export interface ThemeManifest {
  id: string;
  name: string;
  version: string;
  author: string;
  url: string;
  license: string;
  description: string;
  colors: Colors;
  values: Values;
  /** Ana sayfanın blokları; yoksa (ya da tema eski biçimdeyse) sitenin kendi düzeni. */
  home?: HomeBlock[];
}
export interface ThemeFile { name: string; type: string; data: Buffer }
export interface ThemePackage { manifest: ThemeManifest; css: string; hash: string; files: ThemeFile[]; warnings: string[] }

// --- Paket okuma ---

const ascii = (b: Buffer, from: number, to: number) => b.toString('latin1', from, to);
/** Dosyanın içeriğine bakarak türü; uzantıya güvenilmez. SVG betik taşıyabildiği için kabul edilmez. */
function typeOf(b: Buffer): { type: string; ext: RegExp } | null {
  if (ascii(b, 0, 4) === 'wOF2') return { type: 'font/woff2', ext: /\.woff2$/ };
  if (ascii(b, 0, 8) === '\x89PNG\r\n\x1a\n') return { type: 'image/png', ext: /\.png$/ };
  if (ascii(b, 0, 3) === '\xff\xd8\xff') return { type: 'image/jpeg', ext: /\.jpe?g$/ };
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WEBP') return { type: 'image/webp', ext: /\.webp$/ };
  if (/^ftypavi[fs]$/.test(ascii(b, 4, 12))) return { type: 'image/avif', ext: /\.avif$/ };
  return null;
}

const ASSET = /^(?:preview\.(?:webp|png|jpe?g|avif)|images\/[A-Za-z0-9][\w.-]*\.(?:webp|png|jpe?g|avif)|fonts\/[A-Za-z0-9][\w.-]*\.woff2)$/;
/** Pakette durabilen ama saklanmayan dosyalar. */
const NOTES = /^(?:readme|licen[cs]e|ofl|changelog)(?:[-.][\w.-]+)?$|^fonts\/(?:licen[cs]e|ofl)(?:[-.][\w.-]+)?$/i;

const utf8 = (b: Buffer) => new TextDecoder('utf-8', { fatal: true }).decode(b);

export function readTheme(zip: Uint8Array): ThemePackage {
  if (zip.length > THEME_LIMITS.zip) throw new ThemeError(pt('The theme is over the {max} MB limit.', { max: THEME_LIMITS.zip / MB }));
  let entries: { name: string; data: Buffer }[];
  try {
    entries = unzip(zip, THEME_LIMITS.unpacked);
  } catch {
    throw new ThemeError(pt('The ZIP file could not be read: it is damaged or too large when unpacked.'));
  }
  // Klasörün kendisi sıkıştırılmışsa (orman/theme.json) o klasör kök sayılır.
  const root = entries.map((e) => /^([^/]+\/)?theme\.json$/.exec(e.name)).find(Boolean)?.[1] ?? '';
  const pack = new Map<string, Buffer>();
  for (const e of entries) {
    const name = e.name.startsWith(root) ? e.name.slice(root.length) : e.name;
    if (NOTES.test(name)) continue;
    if ((name !== 'theme.json' && name !== 'theme.css' && !ASSET.test(name)) || name.includes('..') || pack.has(name)) throw new ThemeError(pt('{file} cannot be part of a theme.', { file: e.name.slice(0, 80) }));
    pack.set(name, e.data);
  }
  if (pack.size > THEME_LIMITS.files) throw new ThemeError(pt('A theme can have at most {max} files.', { max: THEME_LIMITS.files }));

  const manifest = readManifest(json(pack.get('theme.json')));
  const files: ThemeFile[] = [];
  for (const [name, data] of pack) {
    if (!ASSET.test(name)) continue;
    const kind = typeOf(data);
    if (!kind || !kind.ext.test(name)) throw new ThemeError(pt('{file} is not what its name says, or is a type themes cannot use.', { file: name }));
    if (data.length > THEME_LIMITS.file) throw new ThemeError(pt('{file} is over the {max} MB limit.', { file: name, max: THEME_LIMITS.file / MB }));
    files.push({ name, type: kind.type, data });
  }

  let own = '';
  const raw = pack.get('theme.css');
  if (raw) {
    if (raw.length > THEME_LIMITS.css) throw new ThemeError(pt('{file} is over the {max} MB limit.', { file: 'theme.css', max: THEME_LIMITS.css / 1e6 }));
    try {
      own = utf8(raw);
    } catch {
      own = '\0';
    }
    if (own.includes('\0')) throw new ThemeError(pt('{file} is not what its name says, or is a type themes cannot use.', { file: 'theme.css' }));
    checkCss(own, new Set(files.map((f) => f.name)));
  }
  const css = variablesCss(manifest.colors, manifest.values) + own;
  const hash = createHash('sha256').update(css);
  for (const f of files) hash.update(`\0${f.name}\0`).update(f.data);
  return { manifest, css, hash: hash.digest('hex').slice(0, 12), files, warnings: contrastWarnings(manifest.colors) };
}

function json(data: Buffer | undefined): unknown {
  try {
    return JSON.parse(utf8(data!));
  } catch {
    return null; // readManifest bildirir
  }
}

function readManifest(raw: unknown): ThemeManifest {
  const m = raw as Record<string, unknown> | null;
  if (!m || typeof m !== 'object' || Array.isArray(m)) throw new ThemeError(pt('theme.json is missing or could not be read.'));
  const invalid = (field: string) => new ThemeError(pt('theme.json: “{field}” is missing or not valid.', { field: field.slice(0, 60) }));
  if (typeof m.format === 'number' && m.format > FORMAT) throw new ThemeError(pt('This theme was made for a newer version of the software. Update the site first.'));
  if (m.format !== 1 && m.format !== FORMAT) throw invalid('format');

  const text = (field: string, max: number, opts: { required?: boolean; pattern?: RegExp } = {}) => {
    const v = m[field] === undefined ? '' : m[field];
    if (typeof v !== 'string' || v.length > max || /[\u0000-\u001f]/.test(v) || (v.trim() ? opts.pattern && !opts.pattern.test(v.trim()) : opts.required)) throw invalid(field);
    return v.trim();
  };
  const table = (field: string) => {
    const v = m[field] ?? {};
    if (typeof v !== 'object' || Array.isArray(v)) throw invalid(field);
    return Object.entries(v as Record<string, unknown>);
  };
  const unknown = (field: string) => new ThemeError(pt('theme.json: themes cannot change “{field}”.', { field: field.slice(0, 60) }));

  const colors: Colors = {};
  for (const [k, v] of table('colors')) {
    if (!isColorName(k)) throw unknown(`colors.${k}`);
    const pair = (Array.isArray(v) ? v : [v, v]) as unknown[];
    if (pair.length !== 2 || !pair.every((c): c is string => typeof c === 'string' && isColor(c.trim()))) throw invalid(`colors.${k}`);
    colors[k] = [pair[0]!.trim(), pair[1]!.trim()];
  }
  const values: Values = {};
  for (const [k, v] of table('values')) {
    if (!isValueName(k)) throw unknown(`values.${k}`);
    if (typeof v !== 'string' || !isSafeValue(v)) throw invalid(`values.${k}`);
    values[k] = v.trim();
  }
  const home = m.home === undefined ? undefined : readHome(m.home, invalid, unknown);
  // Eski biçimde yazılmış düzen: eski sürümler onu sessizce yok sayardı.
  if (home && m.format === 1) throw new ThemeError(pt('theme.json: “home” needs "format": 2.'));
  return {
    id: text('id', 40, { required: true, pattern: /^[a-z0-9]+(-[a-z0-9]+)*$/ }),
    name: text('name', 60, { required: true }),
    version: text('version', 20, { required: true, pattern: /^\d[\w.+-]*$/ }),
    author: text('author', 80, { required: true }),
    url: text('url', 200, { pattern: /^https?:\/\/[^\s"<>]+$/i }),
    license: text('license', 60),
    description: text('description', 300),
    colors,
    values,
    ...(home && { home }),
  };
}

/** theme.json → home: [{ block, size, style, count }]. Hata, bloğun dizideki yerini söyler: home[2].size */
function readHome(v: unknown, invalid: (field: string) => ThemeError, unknown: (field: string) => ThemeError): HomeBlock[] {
  if (!Array.isArray(v) || !v.length || v.length > HOME_LIMITS.blocks) throw invalid('home');
  const once = new Set<string>();
  return v.flatMap((b: unknown, i) => {
    const at = `home[${i}]`;
    if (!b || typeof b !== 'object' || Array.isArray(b)) throw invalid(at);
    // Kayıtlarla birlikte kaldırılan kapak rafı: eski temalarda kalan blok yok sayılır.
    if ((b as Record<string, unknown>).block === 'shelf') return [];
    const { block, size = 'full', style = 'list', count = 4, ...rest } = b as Record<string, unknown>;
    const extra = Object.keys(rest)[0];
    if (extra !== undefined) throw unknown(`${at}.${extra}`);
    const kind = HOME_BLOCKS.find((k) => k === block);
    if (!kind) throw invalid(`${at}.block`);
    const posts = isPostBlock(kind);
    if (!posts && once.has(kind)) throw new ThemeError(pt('theme.json: “{block}” can be used only once on the home page.', { block: kind }));
    once.add(kind);
    if (!posts) for (const k of ['style', 'count']) if (k in b) throw unknown(`${at}.${k}`);
    if (typeof size !== 'string' || !Object.hasOwn(HOME_SIZES, size)) throw invalid(`${at}.size`);
    const look = HOME_STYLES.find((s) => s === style);
    if (!look) throw invalid(`${at}.style`);
    if (typeof count !== 'number' || !Number.isInteger(count) || count < 1 || count > HOME_LIMITS.count) throw invalid(`${at}.count`);
    return [{ block: kind, size: size as HomeBlock['size'], style: look, count }];
  });
}

// --- Kod temaları ---

export interface CodeTheme {
  dir: string;
  /** Renklerin ve ölçülerin CSS'i. Temanın çizmediği sayfalarda sitenin kendi görünümüne de uygulanır. */
  vars: string;
  /** Temanın çizdiği sayfalarda sitenin CSS'inden ne yüklenir: hiçbiri, yazı metninin görünümü ya da hepsi. */
  siteCss: false | 'prose' | true;
}
/** Klasördeki temayı okur. theme.json ZIP temanınkiyle aynıdır; `format` ve `id` yazılmaz (kimlik klasörün adıdır). */
export function readCodeTheme({ dir, manifest: raw }: CodeThemeFiles): ThemeManifest & Pick<CodeTheme, 'siteCss'> {
  const { siteCss = false, home: _, ...rest } = raw;
  if (siteCss !== false && siteCss !== true && siteCss !== 'prose') throw new ThemeError(pt('theme.json: “{field}” is missing or not valid.', { field: 'siteCss' }));
  return { ...readManifest({ ...rest, format: FORMAT, id: dir.replace(/^_/, '') }), siteCss };
}
/** Derlemeye giren kod temaları. Okunamayan tema siteyi durdurmaz, listeye girmez; tests/code-themes.test.ts bunu yakalar. */
let codeList: { files: CodeThemeFiles; manifest: ReturnType<typeof readCodeTheme> }[] | undefined;
const codeThemes = () =>
  (codeList ??= codeThemeFiles().flatMap((files) => {
    try {
      return [{ files, manifest: readCodeTheme(files) }];
    } catch (e) {
      console.error(`[themes] src/themes/${files.dir}: ${(e as Error).message}`);
      return [];
    }
  }));

// --- Saklama ---

/** Paketi denetleyip kaydeder; aynı kimlikli tema varsa yerine geçer. Etkinleştirmez. */
export function installTheme(zip: Uint8Array) {
  const { manifest, css, hash, files, warnings } = readTheme(zip);
  // Yedek alınırken dosyalar belleğe girer (Cloudflare'de 128 MB): temaların toplamı sınırlıdır.
  const others = db.select({ n: sql<number>`coalesce(sum(length(${themeFiles.data})), 0)` }).from(themeFiles).where(sql`${themeFiles.theme} <> ${manifest.id}`).get()!.n;
  if (others + files.reduce((n, f) => n + f.data.length, 0) > THEME_LIMITS.all) throw new ThemeError(pt('The installed themes take up too much space. Delete one you do not use.'));
  return db.transaction((tx) => {
    const replaced = Boolean(tx.select({ id: themes.id }).from(themes).where(eq(themes.id, manifest.id)).get());
    const row = { manifest: JSON.stringify(manifest), css, hash, updatedAt: new Date() };
    tx.insert(themes).values({ id: manifest.id, ...row }).onConflictDoUpdate({ target: themes.id, set: row }).run();
    tx.delete(themeFiles).where(eq(themeFiles.theme, manifest.id)).run();
    for (const f of files) tx.insert(themeFiles).values({ theme: manifest.id, ...f }).run();
    return { manifest, replaced, warnings };
  });
}

const fileUrl = (id: string, hash: string, name: string) => `/theme-files/${id}/${hash}/${name}`;

export type ThemeRow = ReturnType<typeof listThemes>[number];
export function listThemes() {
  const active = activeThemeId();
  const previews = new Map(db.select({ theme: themeFiles.theme, name: themeFiles.name }).from(themeFiles).where(sql`substr(${themeFiles.name}, 1, 8) = 'preview.'`).all().map((f) => [f.theme, f.name]));
  const installed = db.select({ id: themes.id, manifest: themes.manifest, hash: themes.hash, updatedAt: themes.updatedAt }).from(themes).orderBy(asc(themes.id)).all().map((t) => {
    const preview = previews.get(t.id);
    return { ...(JSON.parse(t.manifest) as ThemeManifest), updatedAt: t.updatedAt as Date | null, active: t.id === active, preview: preview ? fileUrl(t.id, t.hash, preview) : null, builtIn: false };
  });
  const code = codeThemes().map(({ files, manifest: { siteCss: _, ...m } }) => {
    const id = CODE_PREFIX + files.dir;
    return { ...m, id, updatedAt: null, active: id === active, preview: files.preview, builtIn: true };
  });
  return [...code, ...installed];
}

/** Etkin temanın kimliği; tema silinmişse ya da hiç seçilmemişse null (sitenin kendi görünümü). */
export const activeThemeId = () => siteTheme()?.id ?? null;

/** Temayı etkinleştirir; null sitenin kendi görünümüne döner. */
export function activateTheme(id: string | null) {
  if (id !== null && !siteTheme(id)) throw new ThemeError(pt('This theme is not installed.'), 404);
  setSetting('activeTheme', id ?? '');
}

/** Temanın adı; yüklü değilse kimliği. */
export const themeName = (id: string) => siteTheme(id)?.name ?? id;

export function deleteTheme(id: string) {
  if (id.startsWith(CODE_PREFIX)) throw new ThemeError(pt('This theme is part of the software and cannot be deleted here.'));
  if (id === activeThemeId()) throw new ThemeError(pt('The active theme cannot be deleted. Switch to another one first.'));
  db.transaction((tx) => {
    tx.delete(themeFiles).where(eq(themeFiles.theme, id)).run();
    tx.delete(themes).where(eq(themes.id, id)).run();
  });
}

// --- Sunum ---

/** Yöneticinin önizlediği tema (bkz. api/admin/theme-preview). Yalnızca oturum açıkken dikkate alınır. */
export const THEME_PREVIEW_COOKIE = 'tema_onizleme';

export interface SiteTheme {
  id: string;
  name: string;
  /** Stil dosyasının adresi; kod temasının dosyası olmayabilir. */
  css: string | null;
  /** Temanın değiştirdiği renkler (açık, koyu). */
  colors: Colors;
  /** Sayfa zemini (açık, koyu): tarayıcı çubuğunun rengi ve özel vurgu renginin karşıtlığı buna göredir. */
  bg: readonly [string, string];
  /** Tema yazı tipini değiştiriyor: sitenin kendi yazı tipi önceden yüklenmez. */
  ownFont: boolean;
  /** Temanın ana sayfa düzeni; null: sitenin kendi düzeni. */
  home: HomeBlock[] | null;
  /** Kod teması; ZIP temada null. */
  code: CodeTheme | null;
}
const cache = new Map<string, { stamp: string; at: number; value: SiteTheme | null }>();
/** Sayfalara uygulanacak tema. `id` verilmezse etkin olan; yoksa null. */
export function siteTheme(id = getSettings().activeTheme): SiteTheme | null {
  if (!id) return null;
  if (id.startsWith(CODE_PREFIX)) {
    const found = codeThemes().find((t) => CODE_PREFIX + t.files.dir === id);
    if (!found) return null;
    const { files, manifest: { name, colors, values, siteCss } } = found;
    return { id, name, colors, css: files.css, bg: colors.bg ?? THEME_COLORS.bg, ownFont: Boolean(values.font), home: null, code: { dir: files.dir, vars: variablesCss(colors, values), siteCss } };
  }
  return memo(cache, id, () => {
    const row = db.select({ manifest: themes.manifest, hash: themes.hash }).from(themes).where(eq(themes.id, id)).get();
    if (!row) return null;
    const { name, colors, values, home } = JSON.parse(row.manifest) as ThemeManifest;
    return { id, name, colors, css: fileUrl(id, row.hash, 'theme.css'), bg: colors.bg ?? THEME_COLORS.bg, ownFont: Boolean(values.font), home: home ?? null, code: null };
  });
}

/** Sayfaya uygulanan tema: yönetici başka bir temayı önizliyorsa o (`preview`), yoksa etkin olan. */
export function pageTheme({ locals, cookies }: Pick<APIContext, 'locals' | 'cookies'>) {
  const preview = locals.admin ? siteTheme(cookies.get(THEME_PREVIEW_COOKIE)?.value ?? '') : null;
  return { preview, theme: preview ?? siteTheme() };
}

/** Temanın bir dosyası ve adresteki sürümün hâlâ geçerli olup olmadığı. */
export function themeFile(id: string, hash: string, name: string) {
  const row = db.select({ hash: themes.hash, css: themes.css }).from(themes).where(eq(themes.id, id)).get();
  if (!row) return null;
  const current = row.hash === hash;
  if (name === 'theme.css') return { type: 'text/css; charset=utf-8', data: row.css, current };
  const f = db.select({ type: themeFiles.type, data: themeFiles.data }).from(themeFiles).where(sql`${themeFiles.theme} = ${id} and ${themeFiles.name} = ${name}`).get();
  return f ? { type: f.type, data: new Uint8Array(f.data), current } : null;
}
