// Görsel hattı: özgün dosya depoya yazılır, AVIF ve WebP boyutları üretilir ve bunlar da depoya kaydedilir.
// Boyutlar varsayılan olarak sunucuda (sharp) üretilir; istenirse Cloudflare görsel dönüştürmesinden alınır
// (bkz. providers.imageEngine). Ziyaretçiye her zaman önceden üretilmiş dosyalar sunulur.
//
// Aynı tablo medya kütüphanesindeki diğer dosyaları da (SVG, video, ses, PDF) tutar: onlar boyutlandırılmaz, özgün
// dosya sunulur. Yüklenen görselin üstverisi (konum, cihaz) saklanmadan önce atılır (bkz. image-meta).
import { pt } from '../pt';
import { adm } from '../admin-path';
import { safeGetBytes } from './safe-fetch';
import { UserError } from './http';
import { createHash, randomBytes } from 'node:crypto';
import { and, desc, eq, inArray, isNull, lt, ne, or } from 'drizzle-orm';
import { editImage, imageColor, measureImage, resizeImage, type ImageEdit } from '@platform/resize';
import { db, memo, schema } from '../../db';
import type { ImageVariant, ImageVersion, Locale, FileKind } from '../../db/schema';
import { zonedDay } from '../time';
import { likeGroups, lookOf } from './image-likeness';
import { looksLike, stripMetadata, svgSize } from './image-meta';
import { putObject, deleteObjects, transformUrl, publicUrl, readObject, objectSize, restoreObjects, purgeTrashed, TRASH_PREFIX, LOCAL_TRASH_DAYS } from './storage';
import { imageEngine } from './providers';
import { defaultLocale } from '../locale';

const WIDTHS = [480, 960, 1600, 2400];
const FORMATS = ['avif', 'webp'] as const;
const MAX_BYTES = 25 * 1024 * 1024;
/** Görsel dışındaki dosyaların sınırı: dosya bellekte işlenir (Cloudflare'de 128 MB bellek). */
const FILE_MAX_BYTES = 50 * 1024 * 1024;
const TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/avif': 'avif',
  'image/gif': 'gif',
};
/** Kütüphaneye yüklenebilen diğer dosyalar. */
const FILE_TYPES: Record<string, { ext: string; kind: FileKind }> = {
  'image/svg+xml': { ext: 'svg', kind: 'svg' },
  'video/mp4': { ext: 'mp4', kind: 'video' },
  'video/webm': { ext: 'webm', kind: 'video' },
  'audio/mpeg': { ext: 'mp3', kind: 'audio' },
  'audio/mp3': { ext: 'mp3', kind: 'audio' },
  'audio/mp4': { ext: 'm4a', kind: 'audio' },
  'audio/x-m4a': { ext: 'm4a', kind: 'audio' },
  'audio/ogg': { ext: 'ogg', kind: 'audio' },
  'audio/wav': { ext: 'wav', kind: 'audio' },
  'audio/x-wav': { ext: 'wav', kind: 'audio' },
  'application/pdf': { ext: 'pdf', kind: 'pdf' },
};
/** Uzantıdan içerik türü: depodaki dosyalar bu türle sunulur (bkz. pages/media). */
export const CONTENT_TYPES: Record<string, string> = {
  jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', avif: 'image/avif', gif: 'image/gif', svg: 'image/svg+xml',
  mp4: 'video/mp4', webm: 'video/webm', mp3: 'audio/mpeg', m4a: 'audio/mp4', ogg: 'audio/ogg', wav: 'audio/wav', pdf: 'application/pdf',
};
const extOf = (key: string) => key.split('.').pop()!.toLowerCase();
/** Adresin (ya da anahtarın) gösterdiği dosyanın türü: metindeki görsel yazımı video ve ses için oynatıcıya çevrilir. */
export const kindOfUrl = (url: string): FileKind | null => {
  const ext = extOf(url.split(/[?#]/)[0]!);
  return ext in CONTENT_TYPES ? (Object.values(FILE_TYPES).find((t) => t.ext === ext)?.kind ?? 'image') : null;
};

export class ImageError extends UserError {}

/** Sağlık denetiminin sonucunun durduğu ayar. */
const HEALTH_KEY = 'mediaHealth';

const sha256 = (data: Uint8Array) => createHash('sha256').update(data).digest('hex');

interface Prepared { data: Uint8Array; mime: string; ext: string; kind: FileKind; hash: string }

/** Yüklenen dosyayı denetler ve saklanacak hâle getirir: tür ve boyut sınırı, içeriğin türe uyması, üstverinin
 *  atılması ve özet. `files`: görsel dışındaki dosyalar da kabul edilir (yalnızca medya kütüphanesi ve editör). */
function prepare(data: Uint8Array, contentType: string, files = false): Prepared {
  const mime = contentType.split(';')[0]!.trim().toLowerCase();
  const file = files ? FILE_TYPES[mime] : undefined;
  // Görselin gerçek türü içeriğinden okunur: bazı sunucular bildirdikleri türden başka biçim gönderir.
  let ext = TYPES[mime] ? (Object.values(TYPES).find((e) => looksLike(data, e)) ?? '') : (file?.ext ?? '');
  if (!TYPES[mime] && !file) throw new ImageError(files ? pt('Unsupported file type. Upload an image, SVG, MP4, WebM, MP3, M4A, OGG, WAV or PDF.') : pt('Unsupported image type. Upload a JPEG, PNG, WebP, AVIF or GIF.'));
  // "ftyp" imzası AVIF ile MP4'te ortaktır: bildirilen tür AVIF ise öyle kalır.
  if (TYPES[mime] === 'avif' && looksLike(data, 'avif')) ext = 'avif';
  if (!ext || !looksLike(data, ext)) throw new ImageError(pt('The file’s content does not match its type.'));
  const kind: FileKind = file && !TYPES[mime] ? file.kind : 'image';
  if (data.byteLength > (kind === 'image' ? MAX_BYTES : FILE_MAX_BYTES)) throw new ImageError(kind === 'image' ? pt('The image is over the 25 MB limit.') : pt('The file is over the 50 MB limit.'));
  const clean = kind === 'image' ? stripMetadata(data, ext) : data;
  return { data: clean, mime: CONTENT_TYPES[ext]!, ext, kind, hash: sha256(clean) };
}

/** Videonun tarayıcıda okunan bilgileri: kapak karesi (JPEG), süresi (saniye) ve ölçüleri. Sunucu videoyu çözmez. */
export interface VideoInfo { poster?: Uint8Array | null; duration?: number | null; width?: number | null; height?: number | null }

/** Videonun kapak karesini iki boyutta saklar. Her kare yeni ad alır: dosyalar bir yıl önbelleğe alınır. */
async function storePoster(id: string, poster: Uint8Array): Promise<{ variants: ImageVariant[]; bytes: number }> {
  const { data } = prepare(poster, 'image/jpeg');
  const folder = `img/${id}/p${Date.now().toString(36)}`;
  const variants: ImageVariant[] = [];
  let bytes = 0;
  await resizeImage(data, (full) => [...new Set([Math.min(480, full), Math.min(1280, full)])], ['webp'], async (w, h, format, body) => {
    await putObject(`${folder}/${w}.${format}`, body, `image/${format}`);
    bytes += body.byteLength;
    variants.push({ w, h, format, key: `${folder}/${w}.${format}` });
  });
  return { variants, bytes };
}
const wholeNumber = (n: unknown, max: number) => (typeof n === 'number' && Number.isFinite(n) && n > 0 && n <= max ? Math.round(n) : null);

/** Dosyaları depoya yazar ve boyutlarını üretir. İlk sürüm `originals/<kimlik>.<uzantı>` ve `img/<kimlik>/<genişlik>.<biçim>`
 *  adlarını, değiştirilen görselin sonraki sürümleri `originals/<kimlik>-v2.<uzantı>` ve `img/<kimlik>/v2/<genişlik>.<biçim>`
 *  adlarını alır: dosyalar bir yıl değişmez diye önbelleğe alındığından yeni görsel yeni adreste durmalıdır. */
async function storeImage(id: string, version: number, file: Prepared, video: VideoInfo = {}) {
  const { data, ext, kind, mime } = file;
  const originalKey = version > 1 ? `originals/${id}-v${version}.${ext}` : `originals/${id}.${ext}`;
  await putObject(originalKey, data, mime);

  let width: number | null = null;
  let height: number | null = null;
  let color: string | null = null;
  let totalBytes = data.byteLength;
  const variants: ImageVariant[] = [];
  const keyOf = (w: number, format: string) => (version > 1 ? `img/${id}/v${version}/${w}.${format}` : `img/${id}/${w}.${format}`);
  const widthsFor = (full: number | null) => (full ? [...new Set(WIDTHS.filter((w) => w < full).concat(Math.min(full, 2400)))].sort((a, b) => a - b) : [960]);
  if (kind === 'svg') ({ width, height } = svgSize(data));
  if (kind === 'video') {
    [width, height] = [wholeNumber(video.width, 20_000), wholeNumber(video.height, 20_000)];
    // Kapak karesi olmadan da video kütüphaneye girer.
    const poster = video.poster ? await storePoster(id, video.poster).catch((err) => (console.warn('[image] video cover could not be stored:', (err as Error).message), null)) : null;
    if (poster) {
      variants.push(...poster.variants);
      totalBytes += poster.bytes;
    }
  }
  if (kind !== 'image') return { originalKey, width, height, variants, kind, bytes: data.byteLength, totalBytes, hash: file.hash, color, look: '-', duration: kind === 'video' ? wholeNumber(video.duration, 864_000) : null };

  try {
    if (imageEngine().engine === 'cloudflare') {
      const info = await fetch(transformUrl(originalKey, 'format=json')!);
      if (info.ok) {
        const json = (await info.json()) as { original?: { width?: number; height?: number } };
        width = json.original?.width ?? null;
        height = json.original?.height ?? null;
      }
      await Promise.all(
        widthsFor(width).flatMap((w) =>
          FORMATS.map(async (format) => {
            const res = await fetch(transformUrl(originalKey, `format=${format},width=${w},fit=scale-down,quality=78`)!);
            // AVIF çok büyük görsellerde başka biçime düşebilir; beklenen biçim değilse kaydetme.
            if (!res.ok || !res.headers.get('content-type')?.includes(format)) return;
            const body = new Uint8Array(await res.arrayBuffer());
            await putObject(keyOf(w, format), body, `image/${format}`);
            totalBytes += body.byteLength;
            variants.push({ w, h: width && height ? Math.round((w * height) / width) : 0, format, key: keyOf(w, format) });
          }),
        ),
      );
    } else {
      // Hareketli GIF boyutlandırılmaz: özgün dosya sunulur (AVIF/WebP'ye çevirmek hareketi bozabilir).
      ({ width, height } = await resizeImage(data, (full) => (ext === 'gif' ? [] : widthsFor(full)), FORMATS, async (w, h, format, body) => {
        await putObject(keyOf(w, format), body, `image/${format}`);
        totalBytes += body.byteLength;
        variants.push({ w, h, format, key: keyOf(w, format) });
      }));
    }
  } catch (err) {
    console.error('[image] sizes could not be generated, the original file will be used:', err);
  }
  // Yer tutucu renk yalnızca JPEG'de: saydam olabilen biçimlerde renk görselin arkasında kalıcı görünürdü.
  if (ext === 'jpg') color = await imageColor(data).catch(() => null);

  const look = await lookOf(data);

  variants.sort((a, b) => a.w - b.w);
  return { originalKey, width, height, variants, kind, bytes: data.byteLength, totalBytes, hash: file.hash, color, look, duration: null };
}

/** Yüklenen dosyanın adı: klasör ve denetim karakterleri atılır. */
const cleanName = (name: string | null | undefined) => name?.split(/[\\/]/).pop()!.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 120) || null;

export interface NewImage {
  name?: string | null;
  /** Görsel dışındaki dosyalar da kabul edilir. */
  files?: boolean;
  video?: VideoInfo;
  /** Kopyalanan görselin metinleri ve etiketleri. */
  copy?: Pick<ImageRow, 'alts' | 'tags' | 'caption' | 'credit' | 'creditUrl' | 'license'>;
}

/** Dosyayı kütüphaneye ekler. Aynı dosya (üstverisi atılmış hâliyle bayt bayt aynı) zaten varsa yeniden saklanmaz:
 *  var olanın kimliği döner. Bir görsel birden çok yerde kullanılabildiği için bu güvenlidir. */
export async function addImage(data: Uint8Array, contentType: string, alt?: string, opts: NewImage = {}) {
  const file = prepare(data, contentType, opts.files);
  const same = db.select({ id: schema.images.id, alt: schema.images.alt }).from(schema.images).where(eq(schema.images.hash, file.hash)).get();
  if (same) {
    if (alt && !same.alt) db.update(schema.images).set({ alt }).where(eq(schema.images.id, same.id)).run();
    return { id: same.id, duplicate: true };
  }
  const id = randomBytes(9).toString('base64url');
  const stored = await storeImage(id, 1, file, opts.video);
  await db.insert(schema.images).values({ id, ...stored, ...opts.copy, alt: alt ?? null, name: cleanName(opts.name) });
  return { id, duplicate: false };
}

export const createImage = async (data: Uint8Array, contentType: string, alt?: string, opts?: NewImage) => (await addImage(data, contentType, alt, opts)).id;

/** Özgün dosya adındaki sürüm (originals/<kimlik>-v3.jpg → 3; sürümsüz ad 1). Kimliğin kendisi "-v2" ile bitebilir;
 *  bu yüzden ad, kimlikten sonrasına bakılarak okunur. */
export const imageVersion = (row: Pick<ImageRow, 'id' | 'originalKey'>) =>
  Number(row.originalKey.slice(`originals/${row.id}`.length).match(/^-v(\d+)\./)?.[1] ?? 1);

/** Görselin dosyasını değiştirir; kimlik aynı kaldığından kullanıldığı her yerde (kapak, yazı metni, bülten taslağı,
 *  profil) yenisi görünür. Alt metin korunur; odak noktası yeni görsele uymayacağı için sıfırlanır. Eski dosyalar
 *  çöp önekine taşınır ve 45 gün "önceki sürüm" olarak bekler (bkz. revertImage); gönderilmiş bir bültende geçen
 *  görselinkiler yerinde kalır, çünkü giden e-postalar eski adresi gösterir. */
export async function replaceImage(id: string, data: Uint8Array, contentType: string, name?: string | null, video?: VideoInfo) {
  const row = db.select().from(schema.images).where(eq(schema.images.id, id)).get();
  if (!row) throw new ImageError(pt('Image not found.'), 404);
  const file = prepare(data, contentType, row.kind !== 'image');
  // Kapak ya da yazı görseli bir videoyla değişmesin: tür aynı kalır.
  if (file.kind !== row.kind) throw new ImageError(pt('Choose a file of the same type.'));
  // Aynı dosya: yapılacak bir şey yok (boş yere yeni sürüm oluşmasın).
  if (file.hash === row.hash) return { keptOld: false };
  const stored = await storeImage(id, imageVersion(row) + 1, file, video);
  const old: ImageVersion = {
    v: imageVersion(row), at: Date.now(), name: row.name, originalKey: row.originalKey, variants: row.variants, width: row.width, height: row.height,
    totalBytes: row.totalBytes ?? row.bytes, focusX: row.focusX, focusY: row.focusY,
  };
  const versions = [old, ...row.versions];
  db.update(schema.images).set({ ...stored, name: cleanName(name) ?? row.name, focusX: null, focusY: null, versions: versions.slice(0, MAX_VERSIONS) }).where(eq(schema.images.id, id)).run();
  await dropVersionFiles(versions.slice(MAX_VERSIONS));
  const oldKeys = [row.originalKey, ...row.variants.map((v) => v.key)];
  const mailed = db
    .select({ body: schema.newsletterIssues.body })
    .from(schema.newsletterIssues)
    .where(inArray(schema.newsletterIssues.status, ['sending', 'sent']))
    .all()
    .some((r) => imageIdsIn(r.body).includes(id));
  if (!mailed) {
    // Yeni sürüm kaydedildi; eski dosyalar silinemezse işlem başarısız sayılmaz.
    await deleteObjects(oldKeys).catch((err) => console.warn('[image] old version could not be deleted:', (err as Error).message));
  }
  return { keptOld: mailed };
}

/** Saklanan önceki sürüm sayısı; daha eskisi silinir. */
const MAX_VERSIONS = 10;
const versionKeys = (v: Pick<ImageVersion, 'originalKey' | 'variants'>) => [v.originalKey, ...v.variants.map((x) => x.key)];
/** Önceki sürümlerin çöpteki dosyalarını kalıcı siler (bültende geçtiği için yerinde duran dosyalara dokunmaz). */
const dropVersionFiles = async (versions: ImageVersion[]) => {
  const keys = versions.flatMap(versionKeys);
  if (keys.length) await purgeTrashed(keys).catch((err) => console.warn('[image] old version could not be deleted:', (err as Error).message));
};
/** Önceki sürümün dosyası: çöpte ya da (gönderilmiş bültende geçiyorsa) yerinde. */
const readVersionFile = async (key: string) => (await readObject(TRASH_PREFIX + key)) ?? (await readObject(key));

/** Görseli önceki bir sürümüne döndürür. Dosya yeni bir sürüm olarak yeniden yazılır (eski ad bir yıl önbellekte
 *  kalmış olabilir); şimdiki hâli de önceki sürümler arasına girer, yani geri dönmek de geri alınabilir. */
export async function revertImage(id: string, v: number) {
  const row = db.select().from(schema.images).where(eq(schema.images.id, id)).get();
  if (!row) throw new ImageError(pt('Image not found.'), 404);
  const old = row.versions.find((x) => x.v === v);
  const data = old ? await readVersionFile(old.originalKey) : null;
  if (!old || !data) throw new ImageError(pt('The files of this version are no longer in storage.'));
  const poster = row.kind === 'video' ? old.variants.at(-1) : undefined;
  const { keptOld } = await replaceImage(id, data, CONTENT_TYPES[extOf(old.originalKey)]!, old.name);
  const now = db.select().from(schema.images).where(eq(schema.images.id, id)).get()!;
  // Kapak karesi yeniden çözülmez: dosyaları olduğu gibi yeni adla yazılır.
  const variants: ImageVariant[] = [];
  if (poster) {
    const folder = `img/${id}/p${Date.now().toString(36)}`;
    for (const x of old.variants) {
      const body = await readVersionFile(x.key);
      if (!body) continue;
      const key = `${folder}/${x.w}.${x.format}`;
      await putObject(key, body, `image/${x.format}`);
      variants.push({ ...x, key });
    }
  }
  db.update(schema.images).set({
    focusX: old.focusX, focusY: old.focusY, versions: now.versions.filter((x) => x.v !== v),
    ...(row.kind === 'video' ? { variants, width: old.width, height: old.height, duration: row.duration } : {}),
  }).where(eq(schema.images.id, id)).run();
  await dropVersionFiles([old]);
  return { keptOld };
}

/** Önceki sürümün küçük önizlemesi: çöp öneki herkese açık değildir, panel kendi ucundan okur. */
export async function versionPreview(id: string, v: number) {
  const old = db.select({ versions: schema.images.versions }).from(schema.images).where(eq(schema.images.id, id)).get()?.versions.find((x) => x.v === v);
  const key = old && (old.variants.find((x) => x.format === 'webp')?.key ?? (CONTENT_TYPES[extOf(old.originalKey)]?.startsWith('image/') ? old.originalKey : null));
  const body = key ? await readVersionFile(key) : null;
  return body && key ? { body, type: CONTENT_TYPES[extOf(key)] ?? 'application/octet-stream' } : null;
}

/** Videonun kapak karesini değiştirir (tarayıcıda seçilen kare). */
export async function setVideoPoster(id: string, video: VideoInfo) {
  const row = db.select().from(schema.images).where(eq(schema.images.id, id)).get();
  if (!row || row.kind !== 'video' || !video.poster) throw new ImageError(pt('Image not found.'), 404);
  const poster = await storePoster(id, video.poster);
  db.update(schema.images).set({
    variants: poster.variants, totalBytes: (row.bytes ?? 0) + poster.bytes,
    width: wholeNumber(video.width, 20_000) ?? row.width, height: wholeNumber(video.height, 20_000) ?? row.height, duration: wholeNumber(video.duration, 864_000) ?? row.duration,
  }).where(eq(schema.images.id, id)).run();
  await deleteObjects(row.variants.map((x) => x.key), { keep: false }).catch(() => undefined);
}

const EDITABLE: Record<string, 'jpeg' | 'png' | 'webp' | 'avif'> = { jpg: 'jpeg', png: 'png', webp: 'webp', avif: 'avif' };
/** Kırpılıp döndürülebilen görsel mi (hareketli GIF ve diğer dosyalar değil). */
export const isEditable = (row: Pick<ImageRow, 'kind' | 'originalKey'>) => row.kind === 'image' && extOf(row.originalKey) in EDITABLE;

/** "duvar.jpg" → "duvar-2.jpg" */
const copyName = (name: string | null) => (name ? name.replace(/(?:-(\d+))?(\.\w+)?$/, (_, n: string | undefined, ext = '') => `-${n && Number(n) < 1000 ? Number(n) + 1 : 2}${ext}`) : null);

/** Görseli döndürür ve kırpar; sonuç görselin yeni sürümü olur (bkz. replaceImage). `copy`: özgün görsel olduğu gibi
 *  kalır, sonuç aynı metinler ve etiketlerle yeni bir görsel olarak eklenir. Sonucun kimliğini döndürür. */
export async function editImageFile(id: string, edit: ImageEdit, copy = false): Promise<{ id: string; keptOld: boolean }> {
  const row = db.select().from(schema.images).where(eq(schema.images.id, id)).get();
  if (!row) throw new ImageError(pt('Image not found.'), 404);
  if (!isEditable(row)) throw new ImageError(pt('This file cannot be cropped or rotated.'));
  const data = await readObject(row.originalKey);
  if (!data) throw new ImageError(pt('The original file is missing from storage.'));
  const ext = extOf(row.originalKey);
  const edited = await editImage(data, edit, EDITABLE[ext]!);
  if (copy) {
    const { alts, tags, caption, credit, creditUrl, license } = row;
    return { id: await createImage(edited, CONTENT_TYPES[ext]!, row.alt ?? undefined, { name: copyName(row.name), copy: { alts, tags, caption, credit, creditUrl, license } }), keptOld: false };
  }
  return { id, ...(await replaceImage(id, edited, CONTENT_TYPES[ext]!, row.name)) };
}

export async function createImageFromFile(file: File, alt?: string, opts: NewImage = {}) {
  return createImage(new Uint8Array(await file.arrayBuffer()), file.type || mediaTypeOf(file.name) || '', alt, { name: file.name, ...opts });
}

/** Adresin son parçası dosya adı olarak (arama için); yoksa null. */
const nameFromUrl = (url: string) => {
  try {
    return decodeURIComponent(new URL(url).pathname.split('/').pop() ?? '') || null;
  } catch {
    return null;
  }
};

/** Başka bir sitedeki görseli indirir (yazı içe aktarma, kütüphanede "adresten ekle"): iç ağ adreslerine istek
 *  atılmaz, boyut sınırlıdır. */
export async function addImageFromSite(url: string, alt?: string) {
  const res = await safeGetBytes(url, { maxBytes: MAX_BYTES + 1, timeoutMs: 20_000 });
  if (res.status !== 200) throw new ImageError(pt('The image could not be downloaded.'));
  return addImage(res.body, res.contentType, alt, { name: nameFromUrl(url) });
}
export const createImageFromSite = async (url: string, alt?: string) => (await addImageFromSite(url, alt)).id;

/** Dosya adının uzantısından görsel türü; desteklenmiyorsa null. */
export const imageTypeOf = (name: string) => {
  const ext = name.split('.').pop()!.toLowerCase().replace('jpeg', 'jpg');
  return Object.keys(TYPES).find((t) => TYPES[t] === ext) ?? null;
};
/** Dosya adının uzantısından içerik türü (görsel dışındakiler dahil); desteklenmiyorsa null. */
export const mediaTypeOf = (name: string) => CONTENT_TYPES[extOf(name).replace('jpeg', 'jpg')] ?? null;

/** Görseli çöp kutusuna taşır: dosyaları depoda çöp önekine alınır, satırı `image_trash` tablosunda saklanır.
 *  45 gün içinde aynı kimlik ve adreslerle geri alınabilir (bkz. restoreImage). */
export async function deleteImage(id: string | null | undefined) {
  if (!id) return;
  const row = db.select().from(schema.images).where(eq(schema.images.id, id)).get();
  if (!row) return;
  await deleteObjects([row.originalKey, ...row.variants.map((v) => v.key)]);
  db.transaction((tx) => {
    const data = JSON.stringify(row);
    tx.insert(schema.imageTrash).values({ id, data }).onConflictDoUpdate({ target: schema.imageTrash.id, set: { data, deletedAt: new Date() } }).run();
    tx.delete(schema.images).where(eq(schema.images.id, id)).run();
  });
}

/** Çöpteki satır: tarih alanı JSON'dan geri çevrilir. */
const trashedRow = (data: string): ImageRow => {
  const row = JSON.parse(data) as ImageRow;
  return { ...row, createdAt: new Date(row.createdAt), alts: row.alts ?? {}, tags: row.tags ?? [], kind: row.kind ?? 'image', versions: row.versions ?? [] };
};

export interface TrashedAsset { id: string; kind: FileKind; name: string | null; alt: string; bytes: number | null; deletedAt: string; daysLeft: number }

/** Çöp kutusundaki görseller, en son silinen önce. */
export function listImageTrash(): TrashedAsset[] {
  return db.select().from(schema.imageTrash).orderBy(desc(schema.imageTrash.deletedAt)).all().map((t) => {
    const row = trashedRow(t.data);
    return {
      id: t.id, kind: row.kind, name: row.name ?? null, alt: row.alt ?? '', bytes: row.totalBytes ?? row.bytes ?? null, deletedAt: t.deletedAt.toISOString(),
      daysLeft: Math.max(0, LOCAL_TRASH_DAYS - Math.floor((Date.now() - t.deletedAt.getTime()) / 86_400_000)),
    };
  });
}
export const imageTrashCount = () => db.select({ id: schema.imageTrash.id }).from(schema.imageTrash).all().length;

/** Çöpteki görselin küçük önizlemesi: çöp öneki herkese açık sunulmadığından panel bunu kendi ucundan okur. */
export async function trashedPreview(id: string) {
  const t = db.select().from(schema.imageTrash).where(eq(schema.imageTrash.id, id)).get();
  if (!t) return null;
  const row = trashedRow(t.data);
  const key = row.variants.find((v) => v.format === 'webp')?.key ?? (row.kind === 'image' || row.kind === 'svg' ? row.originalKey : null);
  const body = key ? await readObject(TRASH_PREFIX + key) : null;
  return body && key ? { body, type: CONTENT_TYPES[extOf(key)] ?? 'application/octet-stream' } : null;
}

/** Çöpteki görselleri geri alır: dosyalar eski adlarına döner, satır aynı kimlikle yeniden eklenir. Dosyası depoda
 *  artık bulunmayan görsel geri alınamaz (`gone`). */
export async function restoreImages(ids: string[]) {
  const restored: string[] = [];
  const gone: string[] = [];
  for (const t of ids.length ? db.select().from(schema.imageTrash).where(inArray(schema.imageTrash.id, ids)).all() : []) {
    const row = trashedRow(t.data);
    const back = new Set(await restoreObjects([row.originalKey, ...row.variants.map((v) => v.key)]));
    if (!back.has(row.originalKey) && (await objectSize(row.originalKey)) === null) {
      gone.push(t.id);
      continue;
    }
    // Geri gelmeyen boyutlar listeden çıkar (özgün dosya sunulur; "Boyutları yeniden üret" hepsini geri getirir).
    const variants = row.variants.filter((v) => back.has(v.key));
    db.transaction((tx) => {
      tx.insert(schema.images).values({ ...row, variants }).onConflictDoNothing().run();
      tx.delete(schema.imageTrash).where(eq(schema.imageTrash.id, t.id)).run();
    });
    restored.push(t.id);
  }
  return { restored, gone };
}

/** Süresi dolan önceki sürümleri kalıcı siler (zamanlanmış tur). */
export async function purgeOldVersions(now = Date.now()) {
  const limit = now - LOCAL_TRASH_DAYS * 86_400_000;
  let n = 0;
  for (const r of db.select({ id: schema.images.id, versions: schema.images.versions }).from(schema.images).where(ne(schema.images.versions, [])).all()) {
    const old = r.versions.filter((v) => v.at < limit);
    if (!old.length) continue;
    db.update(schema.images).set({ versions: r.versions.filter((v) => v.at >= limit) }).where(eq(schema.images.id, r.id)).run();
    await dropVersionFiles(old);
    n += old.length;
  }
  return n;
}

/** Çöpü kalıcı siler: süresi dolanları (zamanlanmış tur), verilen kimlikleri ya da `all` ile hepsini. */
export async function purgeImageTrash(opts: { ids?: string[]; all?: boolean } = {}) {
  const old = db
    .select()
    .from(schema.imageTrash)
    .where(opts.all ? undefined : opts.ids ? (opts.ids.length ? inArray(schema.imageTrash.id, opts.ids) : isNull(schema.imageTrash.id)) : lt(schema.imageTrash.deletedAt, new Date(Date.now() - LOCAL_TRASH_DAYS * 86_400_000)))
    .all();
  for (const t of old) {
    const row = trashedRow(t.data);
    // Dosya çöpte artık yoksa (yaşam döngüsü kuralı silmiş olabilir) sorun değildir.
    await purgeTrashed([row.originalKey, ...row.variants.map((v) => v.key)]).catch((err) => console.warn('[image] trash file could not be deleted:', (err as Error).message));
    await dropVersionFiles(row.versions);
    db.delete(schema.imageTrash).where(eq(schema.imageTrash.id, t.id)).run();
  }
  return old.length;
}

export type ImageRow = typeof schema.images.$inferSelect;

/** Görselin o dildeki alt metni; o dilde yazılmamışsa genel alt metin. */
export const altOf = (img: Pick<ImageRow, 'alt' | 'alts'>, locale?: Locale) => (locale && img.alts?.[locale]?.trim()) || img.alt || '';

/** Kırpılan görselde görünür kalacak nokta (CSS object-position); odak seçilmemişse null (orta). */
export const focusOf = (img: Pick<ImageRow, 'focusX' | 'focusY'>) => (img.focusX === null || img.focusY === null ? null : `${img.focusX}% ${img.focusY}%`);

/** Şablonlarda kullanılacak kaynak listesi. */
export function imageSources(img: ImageRow, locale?: Locale) {
  const set = (format: string) =>
    img.variants
      .filter((v) => v.format === format)
      .map((v) => `${publicUrl(v.key)} ${v.w}w`)
      .join(', ');
  const webp = img.variants.filter((v) => v.format === 'webp');
  const fallback = webp.length ? publicUrl(webp[Math.min(webp.length - 1, 2)]!.key) : publicUrl(img.originalKey);
  return { avif: set('avif'), webp: set('webp'), fallback, width: img.width, height: img.height, alt: altOf(img, locale), color: img.color, position: focusOf(img) };
}

/** Görsel adresinden kimliği çıkarır (R2'deki boyutlar ya da özgün dosya, değiştirilmiş görselin sürümlü adları dahil).
 *  Kimlikler 12 karakterdir. */
export const IMAGE_ID_IN_URL = /\/(?:img\/([A-Za-z0-9_-]{12})\/(?:v\d+\/)?\d+\.\w+|originals\/([A-Za-z0-9_-]{12})(?:-v\d+)?\.\w+)/g;

export function imageIdsIn(text: string) {
  return [...text.matchAll(IMAGE_ID_IN_URL)].map((m) => (m[1] ?? m[2])!);
}

/** Bir görselin kullanıldığı yer: panelde gösterilecek ad ve (varsa) düzenleme adresi. `fixed`: görsel buradan
 *  kendiliğinden çıkarılamaz (gönderilmiş bülten, site ayarları, profil görseli): "çıkar ve sil" bunlarda yapılmaz. */
export interface ImageUse { label: string; href?: string; fixed?: boolean; place: MediaPlace }
/** Kullanıldığı yerin türü (süzgeç). */
export type MediaPlace = 'post' | 'page' | 'link' | 'download' | 'newsletter' | 'site';
export const MEDIA_PLACES: MediaPlace[] = ['post', 'page', 'link', 'download', 'newsletter', 'site'];

/** Eklenen örnek içeriğin listesini tutan ayar (bkz. sample-content). */
export const SAMPLE_KEY = 'sampleContent';

/** Görsel kimliğinden kullanıldığı yerlere: yazılar, kayıtlar, sayfalar, profil, eski sürümler, bültenler ve
 *  ayarlar. Kullanılmayan görselleri bulmak ve medya kütüphanesinde "nerede kullanılıyor" göstermek için. */
const usageCache = new Map<string, { stamp: string; at: number; value: Map<string, ImageUse[]> }>();
/** Kullanım haritası veri değişene kadar bir kez çıkarılır (bkz. db → memo): kütüphanenin her isteği bütün yazı,
 *  sürüm ve bülten metinlerini baştan taramaz. Dönen harita değiştirilmemelidir. */
export const imageUsage = () => memo(usageCache, 'usage', buildUsage);

function buildUsage() {
  const map = new Map<string, ImageUse[]>();
  const add = (id: string | null | undefined, use: ImageUse) => {
    if (!id) return;
    const list = map.get(id);
    if (!list) map.set(id, [use]);
    else if (!list.some((u) => u.label === use.label && u.href === use.href)) list.push(use);
  };
  const inText = (text: string, use: ImageUse) => imageIdsIn(text).forEach((id) => add(id, use));

  // Yazı başlıkları: varsayılan dildeki, yoksa ilk bulunan.
  const titles = new Map<number, string>();
  for (const r of db.select({ postId: schema.postTranslations.postId, locale: schema.postTranslations.locale, title: schema.postTranslations.title }).from(schema.postTranslations).all()) {
    if (!titles.has(r.postId) || r.locale === defaultLocale()) titles.set(r.postId, r.title || pt('Untitled post'));
  }
  const post = (id: number, what?: string): ImageUse => ({ label: pt('Post: {v1}{v2}', { v1: titles.get(id) ?? pt('Untitled post'), v2: what ? ` (${what})` : '' }), href: adm(`/posts/${id}`), place: 'post' });

  for (const r of db.select({ id: schema.posts.id, cover: schema.posts.coverImageId, social: schema.posts.socialImageId }).from(schema.posts).all()) {
    add(r.cover, post(r.id, pt('cover')));
    add(r.social, post(r.id, pt('share image')));
  }
  for (const r of db.select({ postId: schema.postTranslations.postId, body: schema.postTranslations.body }).from(schema.postTranslations).all()) inText(r.body, post(r.postId));
  // Geri yüklenebilen eski sürümlerdeki görseller de korunur (yoksa sürüm geri yüklenince kırık çıkar).
  for (const r of db.select({ postId: schema.postRevisions.postId, body: schema.postRevisions.body }).from(schema.postRevisions).all()) inText(r.body, post(r.postId, pt('old version')));

  for (const r of db.select({ key: schema.pages.key, title: schema.pages.title, imageId: schema.pages.imageId, body: schema.pages.body }).from(schema.pages).all()) {
    const use: ImageUse = r.key === 'about'
      ? { label: pt('About page'), href: adm('/pages/about'), place: 'page' }
      : r.key === 'privacy'
        ? { label: pt('Privacy page'), href: adm('/pages/privacy'), place: 'page' }
        : { label: pt('Page: {v1}', { v1: r.title || r.key }), place: 'page' };
    add(r.imageId, use);
    inText(r.body, use);
  }
  // Panelden eklenen sayfalar: metin, kapak ve geri yüklenebilen eski sürümler.
  const pageTitles = new Map<number, string>();
  const pageTexts = db.select({ pageId: schema.sitePageTranslations.pageId, locale: schema.sitePageTranslations.locale, title: schema.sitePageTranslations.title, slug: schema.sitePageTranslations.slug, body: schema.sitePageTranslations.body }).from(schema.sitePageTranslations).all();
  for (const r of pageTexts) if (!pageTitles.has(r.pageId) || r.locale === defaultLocale()) pageTitles.set(r.pageId, r.title || r.slug);
  const sitePage = (id: number, what?: string): ImageUse => ({ label: pt('Page: {v1}', { v1: `${pageTitles.get(id) ?? `#${id}`}${what ? ` (${what})` : ''}` }), href: adm(`/pages/${id}`), place: 'page' });
  for (const r of db.select({ id: schema.sitePages.id, cover: schema.sitePages.coverImageId }).from(schema.sitePages).all()) add(r.cover, sitePage(r.id));
  for (const r of pageTexts) inText(r.body, sitePage(r.pageId));
  for (const r of db.select({ pageId: schema.sitePageRevisions.pageId, body: schema.sitePageRevisions.body }).from(schema.sitePageRevisions).all()) inText(r.body, sitePage(r.pageId, pt('old version')));

  // Bağlantılar sayfasındaki düğmelerin küçük görselleri.
  for (const r of db.select({ label: schema.links.label, imageId: schema.links.imageId }).from(schema.links).all()) {
    add(r.imageId, { label: pt('Link: {label}', { label: r.label }), href: adm('/links'), place: 'link' });
  }

  // İndirmeler: kapak görselleri ve açıklamalardaki görseller (çöpteki dosyalarınki de: geri alınabilirler).
  for (const r of db.select({ title: schema.downloads.title, cover: schema.downloads.coverImageId, description: schema.downloads.description, i18n: schema.downloads.i18n, id: schema.downloads.id }).from(schema.downloads).all()) {
    const use: ImageUse = { label: pt('Download: {title}', { title: r.title }), href: adm(`/downloads?file=${r.id}`), place: 'download' };
    add(r.cover, use);
    inText([r.description, ...Object.values(r.i18n).map((t) => t.description)].join('\n'), use);
  }
  for (const r of db.select({ title: schema.downloadCollections.title, description: schema.downloadCollections.description, i18n: schema.downloadCollections.i18n }).from(schema.downloadCollections).all()) {
    inText([r.description, ...Object.values(r.i18n).map((t) => t.description)].join('\n'), { label: pt('Download: {title}', { title: r.title }), href: adm('/downloads?view=collections'), place: 'download' });
  }

  // Gönderilmiş ya da taslaktaki bültenler: gönderilen e-postadaki görsel silinirse e-posta kırık görünür.
  for (const r of db.select({ id: schema.newsletterIssues.id, subject: schema.newsletterIssues.subject, body: schema.newsletterIssues.body }).from(schema.newsletterIssues).all()) {
    inText(r.body, { label: pt('Newsletter: {v1}', { v1: r.subject || pt('No subject') }), href: adm(`/newsletter/${r.id}`), fixed: true, place: 'newsletter' });
  }
  // Henüz kaydedilmemiş otomatik kayıtlar (kapak kimliği dahil) ve ayarlardaki her şey (yazı şablonları,
  // site görselleri): JSON içindeki 12 karakterlik kimlikler de sayılır. Görsel olmayan bir değeri kimlik
  // sanmak zararsızdır; yalnızca o kimlikte bir görsel varsa korunur.
  const bare = (text: string, use: ImageUse) => {
    inText(text, use);
    for (const m of text.matchAll(/"([A-Za-z0-9_-]{12})"/g)) add(m[1]!, use);
  };
  for (const r of db.select({ postId: schema.postAutosaves.postId, data: schema.postAutosaves.data }).from(schema.postAutosaves).all()) bare(r.data, post(r.postId, pt('unsaved changes')));
  for (const r of db.select({ pageId: schema.sitePageAutosaves.pageId, data: schema.sitePageAutosaves.data }).from(schema.sitePageAutosaves).all()) bare(r.data, sitePage(r.pageId, pt('unsaved changes')));
  for (const r of db.select({ key: schema.settings.key, value: schema.settings.value }).from(schema.settings).all()) {
    // Sağlık denetiminin sonucu ve örnek içeriğin listesi görsel kimlikleri taşır; kullanım değildir.
    if (r.key === HEALTH_KEY || r.key === SAMPLE_KEY) continue;
    // Site ayarlarındaki profil görseli düz kimlik olarak durur.
    if (r.key === 'avatar') {
      const use: ImageUse = { label: pt('Profile picture'), href: adm('/site?section=identity'), fixed: true, place: 'site' };
      add(r.value, use);
      bare(r.value, use);
    } else if (r.key === 'loginLook') bare(r.value, { label: pt('Sign-in page'), href: adm('/appearance?section=sign-in'), fixed: true, place: 'site' });
    else bare(r.value, { label: pt('Site settings'), href: adm('/site'), fixed: true, place: 'site' });
  }
  return map;
}

/** Medya kütüphanesi ekranının görünümleri: hepsi, kullanılanlar, kullanılmayanlar, alt metni olmayanlar ya da kütüphanede
 *  birden çok kez duran (aynı ya da benzer) görseller. */
export type MediaFilter = 'all' | 'used' | 'unused' | 'noalt' | 'dupes';
export const MEDIA_FILTERS: MediaFilter[] = ['all', 'used', 'unused', 'noalt', 'dupes'];
export type MediaSort = 'new' | 'old' | 'large' | 'name';
export const MEDIA_SORTS: MediaSort[] = ['new', 'old', 'large', 'name'];
export const MEDIA_KINDS: FileKind[] = ['image', 'svg', 'video', 'audio', 'pdf'];
export type MediaShape = 'landscape' | 'portrait' | 'square';
export const MEDIA_SHAPES: MediaShape[] = ['landscape', 'portrait', 'square'];

export interface MediaAsset {
  id: string;
  kind: FileKind;
  url: string;
  /** Izgaradaki küçük resim; videoda kapak karesi. Yoksa boş metin (simge gösterilir). */
  thumb: string;
  preview: string;
  original: string;
  name: string | null;
  alt: string;
  /** Diğer dillerdeki alt metinler. */
  alts: Record<string, string>;
  width: number | null;
  height: number | null;
  /** Bütün dosyaların (özgün + boyutlar) bayt cinsinden büyüklüğü; eski görsel henüz taranmadıysa null. */
  bytes: number | null;
  color: string | null;
  /** Odak noktası (yüzde); seçilmemişse null. */
  focus: [number, number] | null;
  tags: string[];
  caption: string;
  credit: string;
  creditUrl: string;
  license: string;
  /** Video süresi (saniye). */
  duration: number | null;
  createdAt: string;
  /** Kırpılıp döndürülebilir. */
  editable: boolean;
  /** Geri dönülebilen önceki sürümler, en yenisi önce. */
  versions: { v: number; at: number; width: number | null; height: number | null; bytes: number | null }[];
  /** Kütüphanedeki aynı ya da benzer görseller. */
  alike: { id: string; name: string | null; thumb: string; width: number | null; height: number | null; bytes: number | null; /** Bayt bayt aynı dosya. */ same: boolean }[];
  uses: ImageUse[];
}

/** Aramada harf büyüklüğü ve Türkçe ı/i ayrımı gözetilmez. */
const fold = (text: string) => text.toLocaleLowerCase('tr').replace(/ı/g, 'i');
const isPicture = (r: Pick<ImageRow, 'kind'>) => r.kind === 'image' || r.kind === 'svg';
const sizeOf = (r: Pick<ImageRow, 'totalBytes' | 'bytes'>) => r.totalBytes ?? r.bytes ?? 0;
const shapeOf = (r: Pick<ImageRow, 'width' | 'height'>): MediaShape | null => {
  if (!r.width || !r.height) return null;
  const ratio = r.width / r.height;
  return ratio > 1.1 ? 'landscape' : ratio < 0.9 ? 'portrait' : 'square';
};
const thumbOf = (r: ImageRow) => (isPicture(r) ? imageUrl(r, 480) : (posterUrl(r, 480) ?? ''));

/** Bütün kütüphane, veri değişene kadar bir kez okunur: kaydırırken ve ararken gelen her istek tabloyu, kullanım
 *  haritasını ve benzerlikleri baştan çıkarmaz. Dönen değerler değiştirilmemelidir. */
const libraryCache = new Map<string, { stamp: string; at: number; value: ReturnType<typeof buildLibrary> }>();
const library = () => memo(libraryCache, 'library', buildLibrary);

function buildLibrary() {
  const usage = imageUsage();
  const rows = db.select().from(schema.images).orderBy(desc(schema.images.createdAt), desc(schema.images.id)).all();
  const byId = new Map(rows.map((r) => [r.id, r]));
  const alike = likeGroups(rows);
  const tests: Record<MediaFilter, (r: ImageRow) => boolean> = {
    all: () => true,
    used: (r) => usage.has(r.id),
    // Yeni yüklenmiş ama henüz bir yere eklenmemiş görsel de "kullanılmayan"dır; toplu temizlik ("Hepsini sil") ise bir
    // günden yenileri atlar (bkz. findOrphanImages).
    unused: (r) => !usage.has(r.id),
    noalt: (r) => isPicture(r) && !r.alt?.trim(),
    dupes: (r) => alike.has(r.id),
  };
  const counts = Object.fromEntries(MEDIA_FILTERS.map((f) => [f, 0])) as Record<MediaFilter, number>;
  const tags = new Map<string, number>();
  const months = new Map<string, number>();
  const kinds = new Map<FileKind, number>();
  const month = new Map<string, string>();
  let bytes = 0;
  let pending = 0;
  for (const r of rows) {
    for (const f of MEDIA_FILTERS) if (tests[f](r)) counts[f]++;
    for (const t of r.tags) tags.set(t, (tags.get(t) ?? 0) + 1);
    const m = zonedDay(r.createdAt).slice(0, 7);
    month.set(r.id, m);
    months.set(m, (months.get(m) ?? 0) + 1);
    kinds.set(r.kind, (kinds.get(r.kind) ?? 0) + 1);
    bytes += sizeOf(r);
    if (r.hash === null) pending++;
  }
  return {
    rows, byId, usage, alike, tests, month, counts, bytes, pending,
    /** Aranan metin, ilk aramada çıkarılır. */
    text: new Map<string, string>(),
    tags: [...tags].map(([tag, n]) => ({ tag, n })).sort((a, b) => a.tag.localeCompare(b.tag)),
    months: [...months].map(([key, n]) => ({ month: key, n })).sort((a, b) => b.month.localeCompare(a.month)),
    kinds: MEDIA_KINDS.filter((k) => kinds.has(k)).map((kind) => ({ kind, n: kinds.get(kind)! })),
  };
}

function toAsset(r: ImageRow, lib: ReturnType<typeof buildLibrary>): MediaAsset {
  return {
    id: r.id,
    kind: r.kind,
    url: imageUrl(r, 1600),
    thumb: thumbOf(r),
    preview: isPicture(r) ? imageUrl(r, 960) : (posterUrl(r) ?? ''),
    original: publicUrl(r.originalKey),
    name: r.name,
    alt: r.alt ?? '',
    alts: r.alts,
    width: r.width,
    height: r.height,
    bytes: r.totalBytes ?? r.bytes,
    color: r.color,
    focus: r.focusX === null || r.focusY === null ? null : [r.focusX, r.focusY],
    tags: r.tags,
    caption: r.caption ?? '',
    credit: r.credit ?? '',
    creditUrl: r.creditUrl ?? '',
    license: r.license ?? '',
    duration: r.duration,
    createdAt: r.createdAt.toISOString(),
    editable: isEditable(r),
    versions: r.versions.map((v) => ({ v: v.v, at: v.at, width: v.width, height: v.height, bytes: v.totalBytes })),
    alike: (lib.alike.get(r.id) ?? []).filter((id) => id !== r.id).slice(0, 12).map((id) => {
      const o = lib.byId.get(id)!;
      return { id, name: o.name, thumb: thumbOf(o), width: o.width, height: o.height, bytes: o.totalBytes ?? o.bytes, same: Boolean(r.hash) && r.hash !== '-' && o.hash === r.hash };
    }),
    uses: lib.usage.get(r.id) ?? [],
  };
}

export interface MediaQuery {
  /** Alt metinde, dosya adında, etiketlerde, altyazıda, kaynakta ve kullanıldığı yerin adında aranır. */
  q?: string;
  filter?: MediaFilter;
  sort?: MediaSort;
  tag?: string;
  kind?: FileKind;
  /** Yüklendiği ay: "2026-12" (sitenin saat dilimine göre). */
  month?: string;
  shape?: MediaShape;
  place?: MediaPlace;
  /** Yalnızca görseller (kapak ve paylaşım görseli seçerken video ya da PDF çıkmasın). */
  pictures?: boolean;
  offset?: number;
  limit?: number;
}

/** Medya kütüphanesi: bütün görseller ve dosyalar, kullanıldıkları yerlerle birlikte. Sayılar (görünüm başına), etiketler,
 *  aylar, türler ve toplam büyüklük arama ve süzgeçlerden bağımsızdır: bütün kütüphane içindir. */
export function listMediaAssets(opts: MediaQuery = {}) {
  const limit = Math.min(Math.max(opts.limit ?? 48, 1), 96);
  const offset = Math.max(opts.offset ?? 0, 0);
  const q = fold(opts.q?.trim().slice(0, 80) ?? '');
  const filter = opts.filter ?? 'all';
  const lib = library();
  const textOf = (r: ImageRow) => {
    let text = lib.text.get(r.id);
    if (text === undefined) lib.text.set(r.id, (text = fold([r.alt, r.name, ...Object.values(r.alts), ...r.tags, r.caption, r.credit, ...(lib.usage.get(r.id) ?? []).map((u) => u.label)].filter(Boolean).join('\n'))));
    return text;
  };
  const rows = lib.rows.filter((r) =>
    lib.tests[filter](r) &&
    (!opts.pictures || isPicture(r)) &&
    (!opts.kind || r.kind === opts.kind) &&
    (!opts.tag || r.tags.includes(opts.tag)) &&
    (!opts.month || lib.month.get(r.id) === opts.month) &&
    (!opts.shape || shapeOf(r) === opts.shape) &&
    (!opts.place || lib.usage.get(r.id)?.some((u) => u.place === opts.place)) &&
    (!q || textOf(r).includes(q)));
  const sort = opts.sort ?? 'new';
  if (filter === 'dupes') {
    // Kopyalar yan yana durur: kümeler, içlerindeki en yeni görselin sırasıyla.
    const at = new Map<string[], number>();
    rows.forEach((r, i) => at.has(lib.alike.get(r.id)!) || at.set(lib.alike.get(r.id)!, i));
    rows.sort((a, b) => at.get(lib.alike.get(a.id)!)! - at.get(lib.alike.get(b.id)!)! || sizeOf(b) - sizeOf(a));
  } else if (sort === 'old') rows.reverse();
  else if (sort === 'large') rows.sort((a, b) => sizeOf(b) - sizeOf(a));
  else if (sort === 'name') rows.sort((a, b) => (a.name ?? a.alt ?? '\uffff').localeCompare(b.name ?? b.alt ?? '\uffff', undefined, { numeric: true, sensitivity: 'base' }));
  return {
    items: rows.slice(offset, offset + limit).map((r) => toAsset(r, lib)),
    total: rows.length,
    more: rows.length > offset + limit,
    counts: lib.counts,
    tags: lib.tags,
    months: lib.months,
    kinds: lib.kinds,
    /** Kütüphanenin depoda tuttuğu yer; `pending` kadar eski görsel henüz taranmadı (büyüklüğü bilinmiyor). */
    bytes: lib.bytes,
    pending: lib.pending,
    trash: imageTrashCount(),
  };
}
export type MediaPage = ReturnType<typeof listMediaAssets>;

/** Kütüphanedeki bir görsel (yükleme sonrası ızgaraya eklemek için). */
export function mediaAsset(id: string) {
  const lib = library();
  const row = lib.byId.get(id);
  return row ? toAsset(row, lib) : null;
}

/** Depolama özeti: yerin türlere dağılımı, en büyük dosyalar ve boşaltılabilecek yer. */
export function mediaStats() {
  const lib = library();
  const sum = (rows: ImageRow[]) => ({ n: rows.length, bytes: rows.reduce((a, r) => a + sizeOf(r), 0) });
  // Her kümede en büyük dosya kalır, ötekiler fazladandır.
  const extra = [...new Set(lib.alike.values())].flatMap((ids) => ids.map((id) => lib.byId.get(id)!).sort((a, b) => sizeOf(b) - sizeOf(a)).slice(1));
  const trash = listImageTrash();
  const versions = lib.rows.flatMap((r) => r.versions);
  return {
    bytes: lib.bytes,
    pending: lib.pending,
    kinds: lib.kinds.map(({ kind }) => ({ kind, ...sum(lib.rows.filter((r) => r.kind === kind)) })),
    largest: [...lib.rows].sort((a, b) => sizeOf(b) - sizeOf(a)).slice(0, 5).map((r) => ({ id: r.id, kind: r.kind, name: r.name, alt: r.alt ?? '', thumb: thumbOf(r), bytes: sizeOf(r) })),
    unused: sum(lib.rows.filter(lib.tests.unused)),
    copies: sum(extra),
    trash: { n: trash.length, bytes: trash.reduce((a, t) => a + (t.bytes ?? 0), 0) },
    versions: { n: versions.length, bytes: versions.reduce((a, v) => a + (v.totalBytes ?? 0), 0) },
  };
}

/** Alt metnin en uzun hâli: kütüphanede, düzenleyicide ve SEO → Toplu düzenleme'de aynıdır. */
export const ALT_MAX = 200;
export const cleanAlt = (alt: string) => alt.replace(/[[\]]/g, '').trim().slice(0, ALT_MAX);

/** Görselin kendi alt metni: kapak, paylaşım görseli ve profil görseli bunu kullanır. Yazı gövdesindeki
 *  Markdown görselleri alt metni metnin içinde taşır; o metinler burada değişmez. `locale` verilirse o dilin
 *  alt metni yazılır (boş metin o dili siler: genel alt metne dönülür). */
export function setImageAlt(id: string, alt: string, locale?: Locale) {
  const clean = cleanAlt(alt);
  const row = db.select({ alts: schema.images.alts }).from(schema.images).where(eq(schema.images.id, id)).get();
  if (!row) throw new ImageError(pt('Image not found.'), 404);
  if (locale) {
    const alts = { ...row.alts };
    if (clean) alts[locale] = clean;
    else delete alts[locale];
    db.update(schema.images).set({ alts }).where(eq(schema.images.id, id)).run();
  } else db.update(schema.images).set({ alt: clean || null }).where(eq(schema.images.id, id)).run();
  return clean;
}

/** Boş alt metinleri doldurur (yapay zekâ önerisi): yazılmış olanlara dokunmaz. Yazılan dil sayısını döndürür. */
export function fillImageAlts(id: string, texts: Record<string, string>) {
  const row = db.select({ alt: schema.images.alt, alts: schema.images.alts }).from(schema.images).where(eq(schema.images.id, id)).get();
  if (!row) throw new ImageError(pt('Image not found.'), 404);
  let { alt } = row;
  const alts = { ...row.alts };
  let n = 0;
  for (const [locale, text] of Object.entries(texts)) {
    const clean = cleanAlt(text);
    if (!clean) continue;
    if (locale === defaultLocale()) {
      if (alt?.trim()) continue;
      alt = clean;
    } else {
      if (alts[locale]?.trim()) continue;
      alts[locale] = clean;
    }
    n++;
  }
  if (n) db.update(schema.images).set({ alt, alts }).where(eq(schema.images.id, id)).run();
  return n;
}

/** Dosyanın adı, altyazısı, kaynağı ve kullanım izni. Yalnızca verilen alanlar değişir; boş metin alanı siler. */
export function setImageInfo(id: string, info: { name?: string; caption?: string; credit?: string; creditUrl?: string; license?: string }) {
  const line = (v: string, max: number) => v.replace(/\s+/g, ' ').trim().slice(0, max) || null;
  const set: Partial<typeof schema.images.$inferInsert> = {};
  if (info.name !== undefined) set.name = cleanName(info.name);
  if (info.caption !== undefined) set.caption = line(info.caption, 200);
  if (info.credit !== undefined) set.credit = line(info.credit, 120);
  if (info.license !== undefined) set.license = line(info.license, 120);
  if (info.creditUrl !== undefined) {
    const url = info.creditUrl.trim();
    if (url && (!/^https?:\/\/[^\s"<>]+$/.test(url) || url.length > 500)) throw new ImageError(pt('The source address must start with https://.'));
    set.creditUrl = url || null;
  }
  if (!Object.keys(set).length) return;
  const res = db.update(schema.images).set(set).where(eq(schema.images.id, id)).run();
  if (!res.changes) throw new ImageError(pt('Image not found.'), 404);
}

/** Odak noktası: yüzde olarak (0–100); null ile ortaya döner. */
export function setImageFocus(id: string, focus: [number, number] | null) {
  const pct = (n: number) => Math.min(100, Math.max(0, Math.round(n)));
  const res = db.update(schema.images).set(focus ? { focusX: pct(focus[0]), focusY: pct(focus[1]) } : { focusX: null, focusY: null }).where(eq(schema.images.id, id)).run();
  if (!res.changes) throw new ImageError(pt('Image not found.'), 404);
}

/** Etiket: küçük harf, en çok 40 karakter; virgül ve köşeli ayraç içermez. */
export const cleanTag = (tag: string) => tag.replace(/[,[\]"]/g, ' ').replace(/\s+/g, ' ').trim().toLocaleLowerCase().slice(0, 40);

/** Görsellerin etiketlerini değiştirir: `set` hepsini yazar (tek görsel), `add` ve `remove` seçili görsellere uygulanır. */
export function tagImages(ids: string[], change: { set?: string[]; add?: string; remove?: string }) {
  const rows = ids.length ? db.select({ id: schema.images.id, tags: schema.images.tags }).from(schema.images).where(inArray(schema.images.id, ids.slice(0, 500))).all() : [];
  for (const r of rows) {
    let tags = change.set ? change.set.map(cleanTag) : [...(r.tags ?? [])];
    if (change.add) tags.push(cleanTag(change.add));
    if (change.remove) tags = tags.filter((t) => t !== cleanTag(change.remove!));
    tags = [...new Set(tags.filter(Boolean))].slice(0, 20).sort((a, b) => a.localeCompare(b));
    db.update(schema.images).set({ tags }).where(eq(schema.images.id, r.id)).run();
  }
  return rows.length;
}

/** Etiketi bütün görsellerde yeniden adlandırır (var olan bir etiketin adı verilirse ikisi birleşir) ya da `to` boşsa
 *  kaldırır. Değişen görsel sayısını döndürür. */
export function renameTag(from: string, to: string | null) {
  const next = to ? cleanTag(to) : '';
  if (to !== null && !next) throw new ImageError(pt('Enter a name for the tag.'));
  const ids = library().rows.filter((r) => r.tags.includes(from)).map((r) => r.id);
  db.transaction((tx) => {
    for (const id of ids) {
      const tags = tx.select({ tags: schema.images.tags }).from(schema.images).where(eq(schema.images.id, id)).get()?.tags ?? [];
      const left = tags.filter((t) => t !== from);
      tx.update(schema.images).set({ tags: [...new Set(next ? [...left, next] : left)].sort((a, b) => a.localeCompare(b)) }).where(eq(schema.images.id, id)).run();
    }
  });
  return ids.length;
}

/** Kütüphaneden silme: yalnızca hiçbir yerde kullanılmayan görseller silinir (çöp kutusuna gider), yoksa yazılarda
 *  kırık görsel kalır. */
export async function deleteUnusedImages(ids: string[]) {
  const usage = imageUsage();
  const list = [...new Set(ids)].slice(0, 200);
  const blocked = list.filter((id) => usage.has(id));
  const gone: string[] = [];
  for (const id of list) {
    if (usage.has(id)) continue;
    await deleteImage(id);
    gone.push(id);
  }
  return { deleted: gone, blocked };
}

/** Metindeki bu görsele (ya da dosyaya) işaret eden Markdown görsellerini ve HTML etiketlerini çıkarır; dosyaya
 *  verilen bağlantının yalnızca metni kalır. Tek başına bir satırdaki görsel satırıyla birlikte gider. */
export function withoutImage(text: string, id: string) {
  const has = (url: string) => imageIdsIn(url).includes(id);
  const GONE = '\u0000';
  const out = text
    .replace(/!\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g, (all, url: string) => (has(url) ? GONE : all))
    .replace(/<img\b[^>]*>/gi, (all) => (has(all) ? GONE : all))
    .replace(/\[?\[([^\]]*)\]\]?\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g, (all, label: string, url: string) => (has(url) ? label : all));
  if (out === text) return text;
  // Tek başına duran görsel satırıyla ve ardındaki boş satırla birlikte gider (paragraf aralığı ikiye katlanmasın).
  return out.replace(/(^|\n)[ \t]*\u0000[ \t]*\n[ \t]*\n/g, '$1').replace(/(^|\n)[ \t]*\u0000[ \t]*(?:\n|$)/g, '$1').replaceAll(GONE, '');
}

/** Kullanılan görseli bulunduğu yerlerden çıkarıp siler ("çıkar ve sil"): yazı, sayfa ve indirme metinlerinden görsel
 *  çıkarılır; kapak, paylaşım görseli ve sayfa görseli alanları boşalır (yabancı anahtar).
 *  Gönderilmiş bülten, site ayarları ve profil görselinde (`fixed`) kullanılan görsel silinmez: oradan elle
 *  değiştirilmelidir. Yazıların eski sürümlerine dokunulmaz; görsel 45 gün çöp kutusundan geri alınabilir. */
export async function detachAndDelete(id: string) {
  const fixed = (imageUsage().get(id) ?? []).filter((u) => u.fixed);
  if (fixed.length) throw new ImageError(pt('This image cannot be removed automatically from: {places}. Change it there first.', { places: fixed.map((u) => u.label).join(', ') }));
  db.transaction((tx) => {
    for (const r of tx.select({ postId: schema.postTranslations.postId, locale: schema.postTranslations.locale, body: schema.postTranslations.body }).from(schema.postTranslations).all()) {
      const body = withoutImage(r.body, id);
      if (body !== r.body) tx.update(schema.postTranslations).set({ body }).where(and(eq(schema.postTranslations.postId, r.postId), eq(schema.postTranslations.locale, r.locale))).run();
    }
    for (const r of tx.select({ key: schema.pages.key, locale: schema.pages.locale, body: schema.pages.body }).from(schema.pages).all()) {
      const body = withoutImage(r.body, id);
      if (body !== r.body) tx.update(schema.pages).set({ body }).where(and(eq(schema.pages.key, r.key), eq(schema.pages.locale, r.locale))).run();
    }
    for (const r of tx.select({ pageId: schema.sitePageTranslations.pageId, locale: schema.sitePageTranslations.locale, body: schema.sitePageTranslations.body }).from(schema.sitePageTranslations).all()) {
      const body = withoutImage(r.body, id);
      if (body !== r.body) tx.update(schema.sitePageTranslations).set({ body }).where(and(eq(schema.sitePageTranslations.pageId, r.pageId), eq(schema.sitePageTranslations.locale, r.locale))).run();
    }
    for (const table of [schema.downloads, schema.downloadCollections]) {
      for (const r of tx.select({ id: table.id, description: table.description, i18n: table.i18n }).from(table).all()) {
        const description = r.description && withoutImage(r.description, id);
        const i18n = Object.fromEntries(Object.entries(r.i18n).map(([l, t]) => [l, t.description ? { ...t, description: withoutImage(t.description, id) } : t]));
        if (description !== r.description || JSON.stringify(i18n) !== JSON.stringify(r.i18n)) tx.update(table).set({ description, i18n }).where(eq(table.id, r.id)).run();
      }
    }
  });
  await deleteImage(id);
}

/** Hiçbir yazı ya da sayfa tarafından kullanılmayan görseller. Yeni yüklenmiş ama henüz
 *  kaydedilmemiş görseller silinmesin diye bir günden yeni olanlar sayılmaz. */
export function findOrphanImages() {
  const used = imageUsage();
  return db
    .select()
    .from(schema.images)
    .where(lt(schema.images.createdAt, new Date(Date.now() - 86400_000)))
    .all()
    .filter((img) => !used.has(img.id));
}

export async function deleteOrphanImages() {
  const orphans = findOrphanImages();
  for (const img of orphans) await deleteImage(img.id);
  return orphans.map((img) => img.id);
}

/** Kütüphanede bu kimlikte bir görsel (video ya da belge değil) varsa kimliği, yoksa null: formlarda seçilen görsel. */
export const pictureId = (id: string | null | undefined) =>
  (id && db.select({ id: schema.images.id }).from(schema.images).where(and(eq(schema.images.id, id), inArray(schema.images.kind, ['image', 'svg']))).get()?.id) || null;

export const imagesById = (ids: string[]) =>
  ids.length ? db.select().from(schema.images).where(inArray(schema.images.id, ids)).all() : [];

/** `imageUrl`in seçtiği dosyanın piksel boyutu (og:image:width/height için); bilinmiyorsa null. */
export function imageSize(img: ImageRow, maxWidth = 1600): { width: number; height: number } | null {
  const webp = img.variants.filter((v) => v.format === 'webp' && v.w <= maxWidth);
  const hit = webp[webp.length - 1];
  if (hit) return hit.w > 0 && hit.h > 0 ? { width: hit.w, height: hit.h } : null;
  return img.width && img.height ? { width: img.width, height: img.height } : null;
}

/** Paylaşım kartı (OG) ve Markdown içi kullanım için tek adres. Görsel dışındaki dosyada özgün dosyanın adresi. */
export function imageUrl(img: ImageRow, maxWidth = 1600) {
  // Videonun boyutları kapak karesidir; adresi videonun kendisidir (bkz. posterUrl).
  if (img.kind !== 'image') return publicUrl(img.originalKey);
  // O kadar küçük bir boyut yoksa en küçüğü verilir: özgün dosya birkaç megabayt olabilir.
  const webp = img.variants.filter((v) => v.format === 'webp');
  const hit = webp.filter((v) => v.w <= maxWidth).at(-1) ?? webp[0];
  return publicUrl(hit?.key ?? img.originalKey);
}

/** Videonun kapak karesi; yoksa null. */
export function posterUrl(img: ImageRow, maxWidth = 1280) {
  const all = img.kind === 'video' ? img.variants : [];
  const hit = all.filter((v) => v.w <= maxWidth).at(-1) ?? all[0];
  return hit ? publicUrl(hit.key) : null;
}

// --- Sağlık denetimi ve onarım ---

export interface MediaHealth {
  at: number;
  checked: number;
  /** Dosyası eksik görseller: özgün dosya yoksa `original`, eksik boyut sayısı `variants`. */
  problems: { id: string; label: string; original: boolean; variants: number }[];
}
const health = globalThis as { __mediaHealth?: { done: number; total: number } | null };

/** Bir görselin depodaki dosyaları yerinde mi. */
async function missingFiles(row: ImageRow) {
  const original = (await objectSize(row.originalKey)) === null;
  let variants = 0;
  for (const v of row.variants) if ((await objectSize(v.key)) === null) variants++;
  return { original, variants };
}

/** Son denetimin sonucu ve sürüyorsa ilerlemesi. */
export function mediaHealth(): { running: { done: number; total: number } | null; last: MediaHealth | null } {
  const raw = db.select({ value: schema.settings.value }).from(schema.settings).where(eq(schema.settings.key, HEALTH_KEY)).get()?.value;
  let last: MediaHealth | null = null;
  try {
    last = raw ? (JSON.parse(raw) as MediaHealth) : null;
  } catch {
    last = null;
  }
  return { running: health.__mediaHealth ?? null, last };
}

/** Bütün görsellerin dosyalarını depoda arar (arka planda; panel ilerlemeyi sorar). Aynı anda bir denetim çalışır. */
export function startHealthCheck() {
  if (health.__mediaHealth) return;
  const rows = db.select().from(schema.images).all();
  const state = (health.__mediaHealth = { done: 0, total: rows.length });
  const result: MediaHealth = { at: Date.now(), checked: rows.length, problems: [] };
  void (async () => {
    try {
      for (const row of rows) {
        const m = await missingFiles(row).catch(() => null);
        if (m && (m.original || m.variants)) result.problems.push({ id: row.id, label: row.name || row.alt || row.id, ...m });
        state.done++;
      }
      result.at = Date.now();
      const value = JSON.stringify({ ...result, problems: result.problems.slice(0, 500) });
      db.insert(schema.settings).values({ key: HEALTH_KEY, value }).onConflictDoUpdate({ target: schema.settings.key, set: { value } }).run();
    } catch (err) {
      console.error('[image] health check failed:', err);
    } finally {
      health.__mediaHealth = null;
    }
  })();
}

/** Özgün dosyası depoda bulunmayan görseli geri getirmenin yolu (yedek deposu); backup.ts kaydeder. Görsel modülü
 *  yedek modülünü içe aktarmaz (döngü olurdu). */
let fromBackup: ((row: ImageRow) => Promise<Uint8Array | null>) | null = null;
export const setImageRescue = (fn: typeof fromBackup) => void (fromBackup = fn);

/** Görselin boyutlarını özgün dosyadan yeniden üretir (eksik ya da bozuk boyutlar; boyut kümesi değiştiğinde).
 *  Özgün dosya da eksikse ve görsel yedeği varsa oradan geri getirilir. Dosyalar aynı adlara yazılır. */
export async function regenerateImage(id: string) {
  const row = db.select().from(schema.images).where(eq(schema.images.id, id)).get();
  if (!row) throw new ImageError(pt('Image not found.'), 404);
  const data = (await readObject(row.originalKey)) ?? (fromBackup ? await fromBackup(row).catch(() => null) : null);
  if (!data) throw new ImageError(pt('The original file is missing from storage.'));
  const ext = extOf(row.originalKey);
  const clean = row.kind === 'image' ? stripMetadata(data, ext) : data;
  const file: Prepared = { data: clean, mime: CONTENT_TYPES[ext] ?? 'application/octet-stream', ext, kind: row.kind, hash: sha256(clean) };
  const stored = await storeImage(id, imageVersion(row), file);
  db.update(schema.images).set(stored).where(eq(schema.images.id, id)).run();
  // Yeni kümede olmayan eski boyutlar depoda kalmasın.
  const now = new Set(stored.variants.map((v) => v.key));
  await deleteObjects(row.variants.map((v) => v.key).filter((k) => !now.has(k)), { keep: false }).catch(() => undefined);
  const last = mediaHealth().last;
  if (last?.problems.some((p) => p.id === id)) {
    const value = JSON.stringify({ ...last, problems: last.problems.filter((p) => p.id !== id) });
    db.update(schema.settings).set({ value }).where(eq(schema.settings.key, HEALTH_KEY)).run();
  }
}

// --- Eski görsellerin taranması ---

/** Bu özelliklerden önce yüklenmiş görselleri sırayla tarar: özeti boş olanlarda özgün dosyanın üstverisi atılır (dosya
 *  aynı adda yeniden yazılır), büyüklükler, özet ve yer tutucu renk kaydedilir; görünüş izi boş olanlarda iz ve eksikse
 *  ölçüler yazılır. Her turda birkaç görsel; tarama bitince tur boş döner. Dosyası okunamayan görsel "-" ile
 *  işaretlenir ve yeniden denenmez. */
export async function imageBackfillTick(limit = 12, budgetMs = 20_000) {
  const started = Date.now();
  const rows = db.select().from(schema.images).where(or(isNull(schema.images.hash), and(eq(schema.images.kind, 'image'), isNull(schema.images.look)))).limit(limit).all();
  let done = 0;
  for (const row of rows) {
    if (Date.now() - started > budgetMs) break;
    const skip = { hash: row.hash ?? '-', look: '-' };
    try {
      const data = await readObject(row.originalKey);
      if (!data) {
        db.update(schema.images).set(skip).where(eq(schema.images.id, row.id)).run();
        continue;
      }
      const ext = extOf(row.originalKey);
      const set: Partial<typeof schema.images.$inferInsert> = {};
      let clean = data;
      if (row.hash === null) {
        clean = row.kind === 'image' ? stripMetadata(data, ext) : data;
        const hash = sha256(clean);
        if (clean !== data && hash !== sha256(data)) await putObject(row.originalKey, clean, CONTENT_TYPES[ext] ?? 'application/octet-stream');
        let totalBytes = clean.byteLength;
        for (const v of row.variants) totalBytes += (await objectSize(v.key)) ?? 0;
        Object.assign(set, { hash, bytes: clean.byteLength, totalBytes, color: row.color ?? (ext === 'jpg' ? await imageColor(clean).catch(() => null) : null) });
      }
      if (row.kind === 'image') {
        if (!row.width || !row.height) Object.assign(set, await measureImage(clean).catch(() => ({})));
        set.look = await lookOf(clean);
      }
      db.update(schema.images).set(set).where(and(eq(schema.images.id, row.id), eq(schema.images.originalKey, row.originalKey))).run();
      done++;
    } catch (err) {
      console.warn('[image] could not be scanned:', row.id, (err as Error).message);
      db.update(schema.images).set(skip).where(eq(schema.images.id, row.id)).run();
    }
  }
  return done;
}
