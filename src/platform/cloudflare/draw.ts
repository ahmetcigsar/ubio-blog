// Çizim motoru (resvg, WebAssembly) ve indirilen yazı tiplerinin saklandığı yer (R2).
import { initWasm, Resvg } from '@resvg/resvg-wasm';
import wasm from '@resvg/resvg-wasm/index_bg.wasm';
import heavy from '../../../fonts/site-sans-heavy.ttf?inline';
import medium from '../../../fonts/site-sans-medium.ttf?inline';
import { putFile, readStoredFile } from './files';

export type FontRef = Uint8Array;

/** Motor istek beklemeden hazırlanır (bkz. worker). */
export const drawingReady = initWasm(wasm);

const bytes = (url: string) => new Uint8Array(Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
const own = [bytes(heavy), bytes(medium)];
const options = (fonts: FontRef[]) => ({ fontBuffers: [...own, ...fonts], defaultFontFamily: 'Site Sans' });

export function svgToPng(svg: string, width: number, fonts: FontRef[] = []): Uint8Array {
  const image = new Resvg(svg, { fitTo: { mode: 'width', value: width }, font: options(fonts) });
  const rendered = image.render();
  try {
    return rendered.asPng();
  } finally {
    // WebAssembly belleği kendiliğinden boşalmaz.
    rendered.free();
    image.free();
  }
}

export function drawnWidth(svg: string, fonts: FontRef[] = []) {
  const image = new Resvg(svg, { font: options(fonts) });
  try {
    return image.getBBox()?.width ?? 0;
  } finally {
    image.free();
  }
}

const keyOf = (name: string) => `fonts/${name}.ttf`;
export const findFont = (name: string): Promise<FontRef | null> => readStoredFile(keyOf(name));
export async function saveFont(name: string, data: Uint8Array): Promise<FontRef> {
  await putFile(keyOf(name), data, 'font/ttf');
  return data;
}
