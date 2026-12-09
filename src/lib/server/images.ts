// Görsel hattı: özgün dosya R2'ye yüklenir, Cloudflare Images dönüştürmesinden
// geçirilerek AVIF ve WebP boyutları üretilir ve bunlar da R2'ye kaydedilir.
// Ziyaretçiye her zaman önceden üretilmiş dosyalar sunulur.
import { randomBytes } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { db, schema } from '../../db';
import type { ImageVariant } from '../../db/schema';
import { putObject, deleteObjects, transformUrl, publicUrl, canTransform } from './storage';

const WIDTHS = [480, 960, 1600, 2400];
const FORMATS = ['avif', 'webp'] as const;
const MAX_BYTES = 25 * 1024 * 1024;
const TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/avif': 'avif',
  'image/gif': 'gif',
};

/** Dışarıdan görsel indirirken yalnızca bu kaynaklara izin verilir. */
const REMOTE_HOSTS = ['image.tmdb.org', 'covers.openlibrary.org', 'i.scdn.co', 'i.ytimg.com', 'books.google.com'];

export class ImageError extends Error {}

export async function createImage(data: Uint8Array, contentType: string, alt?: string) {
  const ext = TYPES[contentType.split(';')[0]!.trim().toLowerCase()];
  if (!ext) throw new ImageError('Desteklenmeyen görsel türü. JPEG, PNG, WebP, AVIF ya da GIF yükleyin.');
  if (data.byteLength > MAX_BYTES) throw new ImageError('Görsel 25 MB sınırını aşıyor.');

  const id = randomBytes(9).toString('base64url');
  const originalKey = `originals/${id}.${ext}`;
  await putObject(originalKey, data, contentType);

  let width: number | null = null;
  let height: number | null = null;
  const variants: ImageVariant[] = [];

  if (canTransform) {
    try {
      const info = await fetch(transformUrl(originalKey, 'format=json'));
      if (info.ok) {
        const json = (await info.json()) as { original?: { width?: number; height?: number } };
        width = json.original?.width ?? null;
        height = json.original?.height ?? null;
      }
      const targets = width ? WIDTHS.filter((w) => w < width!).concat(Math.min(width, 2400)) : [960];
      const unique = [...new Set(targets)].sort((a, b) => a - b);
      await Promise.all(
        unique.flatMap((w) =>
          FORMATS.map(async (format) => {
            const res = await fetch(transformUrl(originalKey, `format=${format},width=${w},fit=scale-down,quality=78`));
            // AVIF çok büyük görsellerde başka biçime düşebilir; beklenen biçim değilse kaydetme.
            if (!res.ok || !res.headers.get('content-type')?.includes(format)) return;
            const key = `img/${id}/${w}.${format}`;
            await putObject(key, new Uint8Array(await res.arrayBuffer()), `image/${format}`);
            const h = width && height ? Math.round((w * height) / width) : 0;
            variants.push({ w, h, format, key });
          }),
        ),
      );
    } catch (err) {
      console.error('[görsel] dönüştürme başarısız, özgün dosya kullanılacak:', err);
    }
  }

  variants.sort((a, b) => a.w - b.w);
  await db.insert(schema.images).values({ id, originalKey, width, height, variants, alt: alt ?? null });
  return id;
}

export async function createImageFromFile(file: File, alt?: string) {
  return createImage(new Uint8Array(await file.arrayBuffer()), file.type, alt);
}

export async function createImageFromUrl(url: string, alt?: string) {
  const u = new URL(url);
  if (u.protocol !== 'https:' || !REMOTE_HOSTS.includes(u.hostname)) {
    throw new ImageError('Bu adresten görsel alınamaz.');
  }
  const res = await fetch(u, { redirect: 'error' });
  if (!res.ok) throw new ImageError('Görsel indirilemedi.');
  return createImage(new Uint8Array(await res.arrayBuffer()), res.headers.get('content-type') ?? '', alt);
}

export async function deleteImage(id: string | null | undefined) {
  if (!id) return;
  const row = db.select().from(schema.images).where(eq(schema.images.id, id)).get();
  if (!row) return;
  await deleteObjects([row.originalKey, ...row.variants.map((v) => v.key)]);
  await db.delete(schema.images).where(eq(schema.images.id, id));
}

export type ImageRow = typeof schema.images.$inferSelect;

/** Şablonlarda kullanılacak kaynak listesi. */
export function imageSources(img: ImageRow) {
  const set = (format: string) =>
    img.variants
      .filter((v) => v.format === format)
      .map((v) => `${publicUrl(v.key)} ${v.w}w`)
      .join(', ');
  const webp = img.variants.filter((v) => v.format === 'webp');
  const fallback = webp.length ? publicUrl(webp[Math.min(webp.length - 1, 2)]!.key) : publicUrl(img.originalKey);
  return { avif: set('avif'), webp: set('webp'), fallback, width: img.width, height: img.height, alt: img.alt ?? '' };
}

/** Paylaşım kartı (OG) ve Markdown içi kullanım için tek adres. */
export function imageUrl(img: ImageRow, maxWidth = 1600) {
  const webp = img.variants.filter((v) => v.format === 'webp' && v.w <= maxWidth);
  return webp.length ? publicUrl(webp[webp.length - 1]!.key) : publicUrl(img.originalKey);
}
