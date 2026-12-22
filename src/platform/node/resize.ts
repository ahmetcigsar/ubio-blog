// Görsel boyutlandırma: sharp.
export interface Sizes { width: number | null; height: number | null }

/** Görselin ölçülerini okur ve istenen her genişlik ile biçim için `emit`i çağırır.
 *  `widths` görselin kendi genişliğine göre üretilecek genişlikleri verir; boşsa yalnızca ölçü okunur. */
export async function resizeImage(
  data: Uint8Array,
  widths: (full: number) => number[],
  formats: readonly ('avif' | 'webp')[],
  emit: (w: number, h: number, format: 'avif' | 'webp', body: Uint8Array) => Promise<void>,
): Promise<Sizes> {
  const { default: sharp } = await import('sharp');
  // EXIF yönü uygulanır (telefon fotoğrafları yan durmasın); ölçüler döndürülmüş hâle göredir.
  const meta = await sharp(data).metadata();
  const turned = (meta.orientation ?? 1) >= 5;
  const width = (turned ? meta.height : meta.width) ?? null;
  const height = (turned ? meta.width : meta.height) ?? null;
  if (!width || !height) return { width, height };
  // Sırayla üretilir: büyük bir görselde sekiz boyutu aynı anda kodlamak belleği şişirir.
  for (const w of widths(width)) {
    for (const format of formats) {
      const pipe = sharp(data).rotate().resize({ width: w, withoutEnlargement: true });
      const out = await (format === 'avif' ? pipe.avif({ quality: 55, effort: 4 }) : pipe.webp({ quality: 78 })).toBuffer({ resolveWithObject: true });
      await emit(w, out.info.height, format, new Uint8Array(out.data));
    }
  }
  return { width, height };
}

const hex = (r: number, g: number, b: number) => `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;

/** Görselin ortalama rengi (#rrggbb): yüklenirken yerinde görünür. Okunamazsa null. */
export async function imageColor(data: Uint8Array): Promise<string | null> {
  const { default: sharp } = await import('sharp');
  const px = await sharp(data).resize(1, 1, { fit: 'fill' }).flatten({ background: '#ffffff' }).raw().toBuffer();
  return px.length >= 3 ? hex(px[0]!, px[1]!, px[2]!) : null;
}

/** Görselin ölçüleri (göründüğü yönde); boyut üretilmez. */
export const measureImage = (data: Uint8Array): Promise<Sizes> => resizeImage(data, () => [], [], async () => undefined);

/** Görselin `width`×`height` piksele sıkıştırılmış hâlinin RGB baytları (oran korunmaz; saydam yerler beyaz). */
export async function tinyPixels(data: Uint8Array, width: number, height: number): Promise<Uint8Array | null> {
  const { default: sharp } = await import('sharp');
  const px = await sharp(data).rotate().resize(width, height, { fit: 'fill' }).flatten({ background: '#ffffff' }).toColourspace('srgb').removeAlpha().raw().toBuffer();
  // Gri tonlu görselde tek kanal gelir.
  if (px.length === width * height) return new Uint8Array(px.length * 3).map((_, i) => px[Math.floor(i / 3)]!);
  return px.length === width * height * 3 ? new Uint8Array(px) : null;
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
  const { default: sharp } = await import('sharp');
  // Döndürme ve kırpma ayrı adımlardır: tek boru hattında sharp işlemlerin sırasını kendi belirler.
  const oriented = sharp(data).autoOrient();
  const turned = await (edit.rotate ? oriented.rotate(edit.rotate) : oriented).raw().toBuffer({ resolveWithObject: true });
  const { width: W, height: H } = turned.info;
  let pipe = sharp(turned.data, { raw: { width: W, height: H, channels: turned.info.channels } });
  if (edit.crop) {
    const left = Math.max(0, Math.min(W - 1, Math.round(edit.crop.x * W)));
    const top = Math.max(0, Math.min(H - 1, Math.round(edit.crop.y * H)));
    pipe = pipe.extract({ left, top, width: Math.max(1, Math.min(W - left, Math.round(edit.crop.width * W))), height: Math.max(1, Math.min(H - top, Math.round(edit.crop.height * H))) });
  }
  const out = format === 'jpeg' ? pipe.jpeg({ quality: 92, mozjpeg: true }) : format === 'png' ? pipe.png() : format === 'webp' ? pipe.webp({ quality: 92 }) : pipe.avif({ quality: 70 });
  return new Uint8Array(await out.toBuffer());
}
