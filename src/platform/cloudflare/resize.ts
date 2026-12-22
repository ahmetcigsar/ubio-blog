// Görsel boyutlandırma: Cloudflare Images. Görsel burada çözülmez; baytları hizmete verilir.
import { pt } from '../../lib/pt';
import { UserError } from '../../lib/server/http';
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

const hex = (r: number, g: number, b: number) => `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;

/** Görselin ortalama rengi (#rrggbb): yüklenirken yerinde görünür. Okunamazsa null. */
export async function imageColor(data: Uint8Array): Promise<string | null> {
  const result = await site().env.IMAGES.input(stream(data)).transform({ width: 1, height: 1, fit: 'cover' }).output({ format: 'rgb', background: '#ffffff' });
  const px = new Uint8Array(await result.response().arrayBuffer());
  return px.length >= 3 ? hex(px[0]!, px[1]!, px[2]!) : null;
}

/** Görselin ölçüleri (göründüğü yönde). Okunan ölçü döndürülmemiş olabilir: küçük bir çıktının oranı görünen hâli verir. */
export async function measureImage(data: Uint8Array): Promise<Sizes> {
  const images = site().env.IMAGES;
  const info = await images.info(stream(data));
  if (!('width' in info)) return { width: null, height: null };
  const { width, height } = info;
  const probe = await images.input(stream(data)).transform({ width: 64, fit: 'scale-down' }).output({ format: 'image/webp' });
  const seen = await images.info(stream(new Uint8Array(await probe.response().arrayBuffer())));
  return 'width' in seen && width !== height && seen.width > seen.height !== width > height ? { width: height, height: width } : { width, height };
}

/** Görselin `width`×`height` piksele sıkıştırılmış hâlinin RGB baytları (oran korunmaz; saydam yerler beyaz). */
export async function tinyPixels(data: Uint8Array, width: number, height: number): Promise<Uint8Array | null> {
  const result = await site().env.IMAGES.input(stream(data)).transform({ width, height, fit: 'squeeze' }).output({ format: 'rgb', background: '#ffffff' });
  const px = new Uint8Array(await result.response().arrayBuffer());
  return px.length === width * height * 3 ? px : null;
}

export interface ImageEdit {
  /** Saat yönünde döndürme. */
  rotate?: 0 | 90 | 180 | 270;
  /** Döndürmeden sonraki görselde kırpılacak alan: görselin eninin ve boyunun kesri olarak (0–1). Ölçü dosyadan
   *  okunur; kayıtlı ölçüsü olmayan eski görseller de kırpılabilir. */
  crop?: { x: number; y: number; width: number; height: number };
}

/** Görseli döndürür ve kırpar; aynı biçimde, yüksek kaliteyle yeniden kodlar. Koordinatlar görselin göründüğü
 *  hâle göredir (EXIF yönü uygulanmış, sonra `rotate` kadar döndürülmüş). */
export async function editImage(data: Uint8Array, edit: ImageEdit, format: 'jpeg' | 'png' | 'webp' | 'avif'): Promise<Uint8Array> {
  const images = site().env.IMAGES;
  let pipe = images.input(stream(data));
  if (edit.rotate) pipe = pipe.transform({ rotate: edit.rotate });
  let want: { width: number; height: number } | null = null;
  if (edit.crop) {
    const info = await images.info(stream(data));
    if (!('width' in info)) throw new UserError(pt('The image could not be cropped here. Crop it before uploading, or replace the file.'));
    let { width, height } = info;
    // Telefon fotoğraflarının yönü EXIF'tedir: okunan ölçü döndürülmemiş olabilir (bkz. resizeImage). Küçük bir
    // çıktının oranı görselin göründüğü hâli verir.
    const probe = await images.input(stream(data)).transform({ width: 64, fit: 'scale-down' }).output({ format: 'image/webp' });
    const seen = await images.info(stream(new Uint8Array(await probe.response().arrayBuffer())));
    if ('width' in seen && width !== height && seen.width > seen.height !== width > height) [width, height] = [height, width];
    if (edit.rotate === 90 || edit.rotate === 270) [width, height] = [height, width];
    const left = Math.max(0, Math.round(edit.crop.x * width));
    const top = Math.max(0, Math.round(edit.crop.y * height));
    want = { width: Math.max(1, Math.min(width - left, Math.round(edit.crop.width * width))), height: Math.max(1, Math.min(height - top, Math.round(edit.crop.height * height))) };
    pipe = pipe.transform({ trim: { left, top, ...want } });
  }
  const result = await pipe.output({ format: `image/${format}`, quality: format === 'avif' ? 70 : 92 });
  const out = new Uint8Array(await result.response().arrayBuffer());
  if (want) {
    // Kırpma uygulanmadıysa (yerel geliştirme ortamının Images öykünmesi `trim`i tanımaz) görsel, kırpılmamış bir
    // kopyasıyla sessizce değiştirilmez.
    const made = await images.info(stream(out));
    const fits = 'width' in made && Math.abs(made.width - want.width) <= 2 && Math.abs(made.height - want.height) <= 2;
    if (!fits) throw new UserError(pt('The image could not be cropped here. Crop it before uploading, or replace the file.'));
  }
  return out;
}
