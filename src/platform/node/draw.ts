// Çizim motoru (resvg) ve indirilen yazı tiplerinin saklandığı yer: Node sunucusu.
import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { Resvg } from '@resvg/resvg-js';
import { env } from '../../lib/server/env';

/** Çizime verilecek yazı tipi. Node'da dosya yolu, Cloudflare'de dosyanın kendisidir; ortak kod içine bakmaz. */
export type FontRef = string;

const options = (fonts: FontRef[]) => ({
  fontFiles: [resolve('fonts/site-sans-heavy.ttf'), resolve('fonts/site-sans-medium.ttf'), ...fonts],
  loadSystemFonts: false,
  defaultFontFamily: 'Site Sans',
});

/** SVG'yi verilen genişlikte PNG'ye çevirir. */
export const svgToPng = (svg: string, width: number, fonts: FontRef[] = []): Uint8Array =>
  new Resvg(svg, { fitTo: { mode: 'width', value: width }, font: options(fonts) }).render().asPng();

/** SVG'de çizilenlerin genişliği. */
export const drawnWidth = (svg: string, fonts: FontRef[] = []) => new Resvg(svg, { font: options(fonts) }).getBBox()?.width ?? 0;

const fileOf = (name: string) => join(dirname(resolve(env.databasePath)), 'fonts', `${name}.ttf`);

/** Daha önce indirilmiş yazı tipi; yoksa null. */
export const findFont = async (name: string): Promise<FontRef | null> => (existsSync(fileOf(name)) ? fileOf(name) : null);

export async function saveFont(name: string, data: Uint8Array): Promise<FontRef> {
  const file = fileOf(name);
  mkdirSync(dirname(file), { recursive: true });
  // Yarım kalan indirme geçerli dosya sanılmasın.
  writeFileSync(`${file}.yeni`, data);
  renameSync(`${file}.yeni`, file);
  return file;
}
