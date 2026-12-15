// Site → Görünüm → Yazı tipleri: Google Fonts dosyalarının indirilmesi, saklanması ve sitenin <head>'ine giden CSS.
// Dosyalar seçim kaydedilirken (ya da panelde önizlenirken) Google'dan bir kez indirilir ve font_files tablosunda durur;
// site onları /yazi-tipi/<id>.woff2 adresinden sunar. Ziyaretçinin tarayıcısı Google'a hiç bağlanmaz (KVKK, CSP font-src 'self').
import { pt } from '../pt';
import { and, eq, inArray, notInArray } from 'drizzle-orm';
import { db, memo, schema } from '../../db';
import {
  DEFAULT_FAMILY, familyStack, fontById, googleFamilies, parseTypography, ROLES, type FontFamily, type RoleKey, type Typography,
} from '../fonts';
import { getSettings } from './content';

const CSS_API = 'https://fonts.googleapis.com/css2';
// Google, woff2 ve unicode-range'e bölünmüş dosyaları yalnızca güncel tarayıcılara verir.
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
const SUBSETS = ['latin', 'latin-ext'];
const MAX_FILE = 2 * 1024 * 1024;

export class FontError extends Error {}

const files = schema.fontFiles;

export const hasFamily = (id: string) => Boolean(db.select({ id: files.id }).from(files).where(eq(files.family, id)).limit(1).get());

function cssUrl(f: FontFamily) {
  const axis = f.variable ? `${f.weights[0]}..${f.weights[1]}` : f.weights.join(';');
  return `${CSS_API}?family=${encodeURIComponent(f.name).replace(/%20/g, '+')}:wght@${axis}&display=swap`;
}

async function get(url: string) {
  const res = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(15_000), redirect: 'error' });
  if (!res.ok) throw new FontError(pt('Google Fonts did not respond ({status}).', { status: res.status }));
  return res;
}

/** Ailenin dosyaları yoksa Google Fonts'tan indirir. Aynı aile için aynı anda tek indirme yapılır. */
const pending = new Map<string, Promise<void>>();
export function ensureFamily(id: string): Promise<void> {
  const f = fontById(id);
  if (!f) return Promise.reject(new FontError(pt('This typeface is not on the list.')));
  if (hasFamily(id)) return Promise.resolve();
  let job = pending.get(id);
  if (!job) {
    job = download(f).finally(() => pending.delete(id));
    pending.set(id, job);
  }
  return job;
}

async function download(f: FontFamily) {
  let css: string;
  try {
    css = await (await get(cssUrl(f))).text();
  } catch (err) {
    throw err instanceof FontError ? err : new FontError(pt('{name} could not be downloaded: Google Fonts cannot be reached.', { name: f.name }));
  }
  // Her blok: /* latin-ext */ @font-face { ... font-weight: 100 900; src: url(...) format('woff2'); unicode-range: ...; }
  const blocks = [...css.matchAll(/\/\*\s*([\w-]+)\s*\*\/\s*@font-face\s*\{([^}]*)\}/g)]
    .map(([, subset, body]) => ({
      subset: subset!,
      weight: /font-weight:\s*([\d ]+);/.exec(body!)?.[1]?.trim(),
      url: /src:\s*url\(([^)]+)\)/.exec(body!)?.[1],
      range: /unicode-range:\s*([^;]+);/.exec(body!)?.[1]?.trim(),
    }))
    // Değerler sitenin <style>'ına yazılır: yalnızca beklenen biçim kabul edilir.
    .filter((b) => SUBSETS.includes(b.subset) && /^\d{3,4}( \d{3,4})?$/.test(b.weight ?? '') && b.url && /^U\+[0-9A-F?-]+(,\s*U\+[0-9A-F?-]+)*$/i.test(b.range ?? ''));
  if (!blocks.some((b) => b.subset === 'latin')) throw new FontError(pt('No file found for {name}.', { name: f.name }));

  const rows = await Promise.all(
    blocks.map(async (b) => {
      const url = new URL(b.url!);
      if (url.protocol !== 'https:' || url.hostname !== 'fonts.gstatic.com') throw new FontError(pt('{name}: unexpected file address.', { name: f.name }));
      const res = await get(url.href).catch(() => {
        throw new FontError(pt('{name} could not be downloaded.', { name: f.name }));
      });
      const data = Buffer.from(await res.arrayBuffer());
      // woff2 imzası: "wOF2".
      if (data.length > MAX_FILE || data.subarray(0, 4).toString('latin1') !== 'wOF2') throw new FontError(pt('{name}: the file could not be read.', { name: f.name }));
      return { id: `${f.id}-${b.subset}-${b.weight!.replace(' ', '-')}`, family: f.id, subset: b.subset, weight: b.weight!, unicodeRange: b.range!, data };
    }),
  );
  db.transaction((tx) => {
    tx.delete(files).where(eq(files.family, f.id)).run();
    for (const row of rows) tx.insert(files).values(row).run();
  });
}

/** Kullanılmayan ailelerin dosyalarını siler (önizlenip seçilmeyenler, bırakılanlar). */
export function pruneFamilies(keep: string[]) {
  db.delete(files).where(keep.length ? notInArray(files.family, keep) : undefined).run();
}

export function fontFile(id: string) {
  return db.select({ data: files.data }).from(files).where(eq(files.id, id)).get()?.data ?? null;
}

const fileUrl = (id: string) => `/yazi-tipi/${id}.woff2`;

/** Ailelerin @font-face kuralları (dosya içeriği okunmaz). Önce latin-ext, sonra latin: Google'ın sırası. */
export function fontFaces(families: string[]): string {
  if (!families.length) return '';
  const rows = db
    .select({ id: files.id, family: files.family, subset: files.subset, weight: files.weight, unicodeRange: files.unicodeRange })
    .from(files)
    .where(inArray(files.family, families))
    .all();
  return rows
    .sort((a, b) => a.family.localeCompare(b.family) || b.subset.localeCompare(a.subset) || a.weight.localeCompare(b.weight))
    .map((r) => `@font-face{font-family:"${fontById(r.family)!.name}";font-style:normal;font-weight:${r.weight};font-display:swap;src:url(${fileUrl(r.id)}) format("woff2");unicode-range:${r.unicodeRange}}`)
    .join('\n');
}

/** Ailenin latin dosyaları: ilk boyamada gereken (önceden yüklenecek) dosyalar. */
function latinFiles(family: string) {
  return db.select({ id: files.id }).from(files).where(and(eq(files.family, family), eq(files.subset, 'latin'))).all().map((r) => fileUrl(r.id));
}

export const typography = (): Typography => parseTypography(getSettings().typography);

const cache = new Map<string, { stamp: string; at: number; value: SiteFonts }>();
export interface SiteFonts {
  /** <head>'e satır içi giden CSS: @font-face kuralları ve rol değişkenleri. Hiçbir rol değişmediyse boş. */
  css: string;
  /** Önceden yüklenecek dosyalar: başlık ve yazı rollerindeki ailelerin latin dosyaları. */
  preload: string[];
  /** Sitenin kendi yazı tipi (Mona Sans) hâlâ bir yerde kullanılıyor mu (yüklenmesi gerekir mi). */
  usesDefault: boolean;
}

/** Sitenin <head>'i için yazı tipi çıktısı. Veri değişene kadar önbellekte kalır. */
export function siteFonts(): SiteFonts {
  return memo(cache, 'site', () => {
    const t = typography();
    const vars: string[] = [];
    for (const r of ROLES) {
      const st = t[r.key];
      const stack = familyStack(st.family);
      // Dosyası indirilmemiş aile (örneğin yedekten dönülmüş veritabanı) yazılmaz: yedek yazı tipine düşmek yerine site kendi yazısını korur.
      if (stack && (st.family === 'system' || hasFamily(st.family))) vars.push(`--f-${r.key}:${stack}`);
      if (st.weight !== null) vars.push(`--w-${r.key}:${st.weight}`);
      if (st.size !== 100) vars.push(`--k-${r.key}:${st.size / 100}`);
    }
    const families = googleFamilies(t).filter(hasFamily);
    const faces = fontFaces(families);
    const css = [faces, vars.length ? `:root{${vars.join(';')}}` : ''].filter(Boolean).join('\n');
    const preload = [...new Set((['head', 'body'] as RoleKey[]).map((k) => t[k].family).filter((id) => families.includes(id)))].flatMap(latinFiles);
    // Alıntı ve kod rolleri varsayılanda Mona Sans'ı değil yazı rolünü ve sistemin mono yazısını kullanır.
    const usesDefault = ROLES.some((r) => r.key !== 'code' && r.key !== 'quote' && (t[r.key].family === DEFAULT_FAMILY || (t[r.key].family !== 'system' && !families.includes(t[r.key].family))));
    return { css, preload, usesDefault };
  });
}
