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
