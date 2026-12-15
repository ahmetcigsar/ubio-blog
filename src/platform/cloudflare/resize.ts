// Görsel boyutlandırma: Cloudflare Images. Görsel burada çözülmez; baytları hizmete verilir.
import { site } from './context';

export interface Sizes { width: number | null; height: number | null }

const stream = (data: Uint8Array) => new Blob([data as BlobPart]).stream();

export async function resizeImage(
  data: Uint8Array,
  widths: (full: number) => number[],
  formats: readonly ('avif' | 'webp')[],
  emit: (w: number, h: number, format: 'avif' | 'webp', body: Uint8Array) => Promise<void>,
): Promise<Sizes> {
  const images = site().env.IMAGES;
  const info = await images.info(stream(data));
  if (!('width' in info)) return { width: null, height: null };
  let { width, height } = info;
  let turned: boolean | null = null;
  for (const w of widths(width)) {
    for (const format of formats) {
      const result = await images.input(stream(data)).transform({ width: w, fit: 'scale-down' }).output({ format: `image/${format}`, quality: format === 'avif' ? 55 : 78 });
      const body = new Uint8Array(await result.response().arrayBuffer());
      if (turned === null) {
        // Telefon fotoğraflarının yönü EXIF'tedir: çıktı döndürülmüş, okunan ölçü döndürülmemiş olabilir.
        const out = await images.info(stream(body));
        turned = 'width' in out && width !== height && out.width > out.height !== width > height;
        if (turned) [width, height] = [height, width];
      }
      await emit(w, Math.round((w * height) / width), format, body);
    }
  }
  return { width, height };
}
