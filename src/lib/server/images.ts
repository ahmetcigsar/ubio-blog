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
import { and, desc, eq, inArray, isNotNull, isNull, lt } from 'drizzle-orm';
import { editImage, imageColor, resizeImage, type ImageEdit } from '@platform/resize';
import { db, memo, schema } from '../../db';
import type { ImageVariant, Locale, FileKind } from '../../db/schema';
import { looksLike, stripMetadata, svgSize } from './image-meta';
import { putObject, deleteObjects, transformUrl, publicUrl, readObject, objectSize, restoreObjects, purgeTrashed, TRASH_PREFIX, LOCAL_TRASH_DAYS } from './storage';
import { imageEngine } from './providers';
import { defaultLocale } from '../locale';
import { CUSTOM_PREFIX as CUSTOM_PAGE_PREFIX } from './pages';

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

/** Dışarıdan görsel indirirken yalnızca bu kaynaklara izin verilir. Open Library kapakları
 *  archive.org'a yönlendirdiği için o alan adları da (yalnızca yönlendirme hedefi olarak) kabul edilir. */
const REMOTE_HOSTS = ['image.tmdb.org', 'covers.openlibrary.org', 'i.scdn.co', 'i.ytimg.com', 'books.google.com', 'images.igdb.com', 'lastfm.freetls.fastly.net'];
const REDIRECT_HOSTS = /^(archive\.org|ia\d+\.us\.archive\.org)$/;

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

/** Dosyaları depoya yazar ve boyutlarını üretir. İlk sürüm `originals/<kimlik>.<uzantı>` ve `img/<kimlik>/<genişlik>.<biçim>`
 *  adlarını, değiştirilen görselin sonraki sürümleri `originals/<kimlik>-v2.<uzantı>` ve `img/<kimlik>/v2/<genişlik>.<biçim>`
 *  adlarını alır: dosyalar bir yıl değişmez diye önbelleğe alındığından yeni görsel yeni adreste durmalıdır. */
async function storeImage(id: string, version: number, file: Prepared) {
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
  if (kind !== 'image') return { originalKey, width, height, variants, kind, bytes: data.byteLength, totalBytes, hash: file.hash, color };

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

  variants.sort((a, b) => a.w - b.w);
  return { originalKey, width, height, variants, kind, bytes: data.byteLength, totalBytes, hash: file.hash, color };
}

/** Yüklenen dosyanın adı: klasör ve denetim karakterleri atılır. */
const cleanName = (name: string | null | undefined) => name?.split(/[\\/]/).pop()!.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 120) || null;

export interface NewImage { name?: string | null; /** Görsel dışındaki dosyalar da kabul edilir. */ files?: boolean }

/** Dosyayı kütüphaneye ekler. Aynı dosya (üstverisi atılmış hâliyle bayt bayt aynı) zaten varsa yeniden saklanmaz:
 *  var olanın kimliği döner. Bir görsel birden çok yerde kullanılabildiği için bu güvenlidir (bkz. releaseImages). */
export async function addImage(data: Uint8Array, contentType: string, alt?: string, opts: NewImage = {}) {
  const file = prepare(data, contentType, opts.files);
  const same = db.select({ id: schema.images.id, alt: schema.images.alt }).from(schema.images).where(eq(schema.images.hash, file.hash)).get();
  if (same) {
    if (alt && !same.alt) db.update(schema.images).set({ alt }).where(eq(schema.images.id, same.id)).run();
    return { id: same.id, duplicate: true };
  }
  const id = randomBytes(9).toString('base64url');
  const stored = await storeImage(id, 1, file);
  await db.insert(schema.images).values({ id, ...stored, alt: alt ?? null, name: cleanName(opts.name) });
  return { id, duplicate: false };
}

export const createImage = async (data: Uint8Array, contentType: string, alt?: string, opts?: NewImage) => (await addImage(data, contentType, alt, opts)).id;

/** Özgün dosya adındaki sürüm (originals/<kimlik>-v3.jpg → 3; sürümsüz ad 1). Kimliğin kendisi "-v2" ile bitebilir;
 *  bu yüzden ad, kimlikten sonrasına bakılarak okunur. */
export const imageVersion = (row: Pick<ImageRow, 'id' | 'originalKey'>) =>
  Number(row.originalKey.slice(`originals/${row.id}`.length).match(/^-v(\d+)\./)?.[1] ?? 1);

/** Görselin dosyasını değiştirir; kimlik aynı kaldığından kullanıldığı her yerde (kapak, yazı metni, bülten taslağı,
 *  profil) yenisi görünür. Alt metin korunur; odak noktası yeni görsele uymayacağı için sıfırlanır. Eski dosyalar
 *  silinir (çöp önekine taşınır); yalnızca gönderilmiş bir bültende geçen görselinkiler kalır, çünkü giden e-postalar
 *  eski adresi gösterir. */
export async function replaceImage(id: string, data: Uint8Array, contentType: string, name?: string | null) {
  const row = db.select().from(schema.images).where(eq(schema.images.id, id)).get();
  if (!row) throw new ImageError(pt('Image not found.'), 404);
  const file = prepare(data, contentType, row.kind !== 'image');
  // Kapak ya da yazı görseli bir videoyla değişmesin: tür aynı kalır.
  if (file.kind !== row.kind) throw new ImageError(pt('Choose a file of the same type.'));
  const stored = await storeImage(id, imageVersion(row) + 1, file);
  db.update(schema.images).set({ ...stored, name: cleanName(name) ?? row.name, focusX: null, focusY: null }).where(eq(schema.images.id, id)).run();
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

const EDITABLE: Record<string, 'jpeg' | 'png' | 'webp' | 'avif'> = { jpg: 'jpeg', png: 'png', webp: 'webp', avif: 'avif' };
/** Kırpılıp döndürülebilen görsel mi (hareketli GIF ve diğer dosyalar değil). */
export const isEditable = (row: Pick<ImageRow, 'kind' | 'originalKey'>) => row.kind === 'image' && extOf(row.originalKey) in EDITABLE;

/** Görseli döndürür ve kırpar; sonuç görselin yeni sürümü olur (bkz. replaceImage). */
export async function editImageFile(id: string, edit: ImageEdit) {
  const row = db.select().from(schema.images).where(eq(schema.images.id, id)).get();
  if (!row) throw new ImageError(pt('Image not found.'), 404);
  if (!isEditable(row)) throw new ImageError(pt('This file cannot be cropped or rotated.'));
  const data = await readObject(row.originalKey);
  if (!data) throw new ImageError(pt('The original file is missing from storage.'));
  const ext = extOf(row.originalKey);
  return replaceImage(id, await editImage(data, edit, EDITABLE[ext]!), CONTENT_TYPES[ext]!, row.name);
}

export async function createImageFromFile(file: File, alt?: string, opts: NewImage = {}) {
  return createImage(new Uint8Array(await file.arrayBuffer()), file.type || mediaTypeOf(file.name) || '', alt, { name: file.name, ...opts });
}

export async function createImageFromUrl(url: string, alt?: string) {
  let u = new URL(url);
  if (u.protocol !== 'https:' || !REMOTE_HOSTS.includes(u.hostname)) {
    throw new ImageError(pt('Images cannot be fetched from this address.'));
  }
  // Yönlendirmeler elle izlenir: her adımda hedefin izinli bir alan adı olduğu denetlenir.
  let res = await fetch(u, { redirect: 'manual', signal: AbortSignal.timeout(15_000) });
  for (let hop = 0; res.status >= 300 && res.status < 400 && hop < 4; hop++) {
    const next = new URL(res.headers.get('location') ?? '', u);
    if (next.protocol !== 'https:' || !(REMOTE_HOSTS.includes(next.hostname) || REDIRECT_HOSTS.test(next.hostname))) {
      throw new ImageError(pt('The image redirected to an address that is not allowed.'));
    }
    u = next;
    res = await fetch(u, { redirect: 'manual', signal: AbortSignal.timeout(15_000) });
  }
  if (!res.ok) throw new ImageError(pt('The image could not be downloaded.'));
  return createImage(new Uint8Array(await res.arrayBuffer()), res.headers.get('content-type') ?? '', alt);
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
  return { ...row, createdAt: new Date(row.createdAt), alts: row.alts ?? {}, tags: row.tags ?? [], kind: row.kind ?? 'image' };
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
export interface ImageUse { label: string; href?: string; fixed?: boolean }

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
  const post = (id: number, what?: string): ImageUse => ({ label: pt('Post: {v1}{v2}', { v1: titles.get(id) ?? pt('Untitled post'), v2: what ? ` (${what})` : '' }), href: adm(`/posts/${id}`) });

  for (const r of db.select({ id: schema.posts.id, cover: schema.posts.coverImageId, social: schema.posts.socialImageId }).from(schema.posts).all()) {
    add(r.cover, post(r.id, 'kapak'));
    add(r.social, post(r.id, pt('share image')));
  }
  for (const r of db.select({ postId: schema.postTranslations.postId, body: schema.postTranslations.body }).from(schema.postTranslations).all()) inText(r.body, post(r.postId));
  // Geri yüklenebilen eski sürümlerdeki görseller de korunur (yoksa sürüm geri yüklenince kırık çıkar).
  for (const r of db.select({ postId: schema.postRevisions.postId, body: schema.postRevisions.body }).from(schema.postRevisions).all()) inText(r.body, post(r.postId, pt('old version')));

  for (const r of db.select({ id: schema.mediaItems.id, title: schema.mediaItems.title, imageId: schema.mediaItems.imageId, note: schema.mediaItems.note, i18n: schema.mediaItems.i18n }).from(schema.mediaItems).all()) {
    const use = { label: pt('Entry: {title}', { title: r.title }), href: adm(`/entries/${r.id}`) };
    add(r.imageId, use);
    // Kayıt notları (diğer dillerdekiler dahil).
    inText(`${r.note ?? ''} ${JSON.stringify(r.i18n)}`, use);
  }
  // Çöp kutusundaki kayıtların kapakları: kayıt geri alınınca kapağı da dönsün.
  for (const r of db.select({ title: schema.mediaTrash.title, imageId: schema.mediaTrash.imageId }).from(schema.mediaTrash).all()) {
    add(r.imageId, { label: pt('Deleted entry: {title}', { title: r.title }), href: adm('/entries/trash') });
  }

  for (const r of db.select({ key: schema.pages.key, title: schema.pages.title, imageId: schema.pages.imageId, body: schema.pages.body }).from(schema.pages).all()) {
    const use: ImageUse = r.key.startsWith(CUSTOM_PAGE_PREFIX)
      ? { label: pt('Page: {v1}', { v1: r.title || r.key.slice(CUSTOM_PAGE_PREFIX.length) }), href: adm(`/pages/${r.key.slice(CUSTOM_PAGE_PREFIX.length)}`) }
      : r.key === 'about'
        ? { label: pt('About page'), href: adm('/pages/about') }
        : r.key === 'privacy'
          ? { label: pt('Privacy page'), href: adm('/pages/privacy') }
          : r.key === 'now'
            ? { label: pt('Now page text'), href: adm('/pages') }
            : { label: pt('Page: {v1}', { v1: r.title || r.key }) };
    add(r.imageId, use);
    inText(r.body, use);
  }

  // Bağlantılar sayfasındaki düğmelerin küçük görselleri.
  for (const r of db.select({ label: schema.links.label, imageId: schema.links.imageId }).from(schema.links).all()) {
    add(r.imageId, { label: pt('Link: {label}', { label: r.label }), href: adm('/links') });
  }

  // Gönderilmiş ya da taslaktaki bültenler: gönderilen e-postadaki görsel silinirse e-posta kırık görünür.
  for (const r of db.select({ id: schema.newsletterIssues.id, subject: schema.newsletterIssues.subject, body: schema.newsletterIssues.body }).from(schema.newsletterIssues).all()) {
    inText(r.body, { label: pt('Newsletter: {v1}', { v1: r.subject || pt('No subject') }), href: adm(`/newsletter/${r.id}`), fixed: true });
  }
  // Kategori ya da liste tanıtımları (diğer dillerdekiler dahil).
  for (const r of db.select({ id: schema.lists.id, title: schema.lists.title, intro: schema.lists.intro, i18n: schema.lists.i18n }).from(schema.lists).all()) {
    inText(`${r.intro ?? ''} ${JSON.stringify(r.i18n)}`, { label: pt('List: {title}', { title: r.title }), href: adm(`/lists/${r.id}`) });
  }
  for (const r of db.select({ title: schema.categories.title, intro: schema.categories.intro, i18n: schema.categories.i18n }).from(schema.categories).all()) {
    inText(`${r.intro ?? ''} ${JSON.stringify(r.i18n)}`, { label: pt('Section: {title}', { title: r.title }), href: adm('/collections') });
  }

  // Henüz kaydedilmemiş otomatik kayıtlar (kapak kimliği dahil) ve ayarlardaki her şey (yazı şablonları,
  // site görselleri): JSON içindeki 12 karakterlik kimlikler de sayılır. Görsel olmayan bir değeri kimlik
  // sanmak zararsızdır; yalnızca o kimlikte bir görsel varsa korunur.
  const bare = (text: string, use: ImageUse) => {
    inText(text, use);
    for (const m of text.matchAll(/"([A-Za-z0-9_-]{12})"/g)) add(m[1]!, use);
  };
  for (const r of db.select({ postId: schema.postAutosaves.postId, data: schema.postAutosaves.data }).from(schema.postAutosaves).all()) bare(r.data, post(r.postId, pt('unsaved changes')));
  for (const r of db.select({ key: schema.settings.key, value: schema.settings.value }).from(schema.settings).all()) {
    // Sağlık denetiminin sonucu görsel kimlikleri taşır; kullanım değildir.
    if (r.key === HEALTH_KEY) continue;
    // Site ayarlarındaki profil görseli düz kimlik olarak durur.
    if (r.key === 'avatar') {
      const use = { label: pt('Profile picture'), href: adm('/site?section=identity'), fixed: true };
      add(r.value, use);
      bare(r.value, use);
    } else bare(r.value, { label: pt('Site settings'), href: adm('/site'), fixed: true });
  }
  return map;
}

/** Bir yazı, kayıt, sayfa, profil ya da eski sürüm tarafından kullanılan görsellerin kimlikleri. */
const usedImageIds = () => new Set(imageUsage().keys());

/** Artık bir yerden çıkarılan görselleri, başka hiçbir yerde kullanılmıyorlarsa siler. Kütüphaneden seçilen
 *  görsel birden çok yazıda bulunabildiği için kapak değişince ya da yazı silinince görsel körlemesine silinmez. */
export async function releaseImages(ids: (string | null | undefined)[]) {
  const list = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (!list.length) return;
  // Asıl işlem (kayıt, silme) bu çağrıdan önce veritabanına yazılmıştır. Depolama anlık hata verirse işlem
  // başarısız sayılmaz; artakalan görseli Sistem → "Kullanılmayan görselleri temizle" sonra süpürür.
  try {
    const used = usedImageIds();
    for (const id of list) if (!used.has(id)) await deleteImage(id);
  } catch (err) {
    console.warn('[image] old image could not be deleted; the next clean-up will remove it:', (err as Error).message);
  }
}
export const releaseImage = (id: string | null | undefined) => releaseImages([id]);

/** Medya kütüphanesi ekranının süzgeçleri: yazı ve sayfa görselleri, kayıt kapakları, görsel dışındaki dosyalar,
 *  kullanılmayanlar, alt metni olmayanlar, aynı dosyanın kopyaları ya da tümü. Kayıt kapakları alt metin denetimine
 *  girmez: sitede onların alt metni kaydın adıdır. */
export type MediaFilter = 'content' | 'covers' | 'files' | 'unused' | 'noalt' | 'dupes' | 'all';
export const MEDIA_FILTERS: MediaFilter[] = ['content', 'covers', 'files', 'unused', 'noalt', 'dupes', 'all'];
export type MediaSort = 'new' | 'old' | 'large' | 'name';
export const MEDIA_SORTS: MediaSort[] = ['new', 'old', 'large', 'name'];

export interface MediaAsset {
  id: string;
  kind: FileKind;
  url: string;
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
  createdAt: string;
  /** Kayıt kapağı (ya da çöpteki kaydın kapağı): alt metni sitede kaydın adıdır. */
  cover: boolean;
  /** Kırpılıp döndürülebilir. */
  editable: boolean;
  /** Kütüphanede aynı dosyadan başka kaç tane var. */
  twins: number;
  uses: ImageUse[];
}

/** Kayıtların ve çöpteki kayıtların kapakları. */
function coverIds(): Set<string> {
  const covers = new Set<string>();
  for (const r of db.select({ id: schema.mediaItems.imageId }).from(schema.mediaItems).where(isNotNull(schema.mediaItems.imageId)).all()) covers.add(r.id!);
  for (const r of db.select({ id: schema.mediaTrash.imageId }).from(schema.mediaTrash).where(isNotNull(schema.mediaTrash.imageId)).all()) covers.add(r.id!);
  return covers;
}

const asset = (r: ImageRow, uses: ImageUse[], cover: boolean, twins = 0): MediaAsset => ({
  id: r.id,
  kind: r.kind,
  url: imageUrl(r, 1600),
  thumb: imageUrl(r, 480),
  preview: imageUrl(r, 960),
  original: publicUrl(r.originalKey),
  name: r.name,
  alt: r.alt ?? '',
  alts: r.alts ?? {},
  width: r.width,
  height: r.height,
  bytes: r.totalBytes ?? r.bytes,
  color: r.color,
  focus: r.focusX === null || r.focusY === null ? null : [r.focusX, r.focusY],
  tags: r.tags ?? [],
  createdAt: r.createdAt.toISOString(),
  cover,
  editable: isEditable(r),
  twins,
  uses,
});

/** Aramada harf büyüklüğü ve Türkçe ı/i ayrımı gözetilmez. */
const fold = (text: string) => text.toLocaleLowerCase('tr').replace(/ı/g, 'i');
const isPicture = (r: Pick<ImageRow, 'kind'>) => r.kind === 'image' || r.kind === 'svg';

export interface MediaQuery {
  /** Alt metinde, dosya adında, etiketlerde ve kullanıldığı yerin adında aranır. */
  q?: string;
  filter?: MediaFilter;
  sort?: MediaSort;
  tag?: string;
  /** Yalnızca görseller (kapak ve paylaşım görseli seçerken video ya da PDF çıkmasın). */
  pictures?: boolean;
  offset?: number;
  limit?: number;
}

/** Medya kütüphanesi: bütün görseller ve dosyalar, kullanıldıkları yerlerle birlikte. Sayılar (süzgeç başına),
 *  etiketler ve toplam büyüklük arama dışındaki bütün kütüphane içindir. */
export function listMediaAssets(opts: MediaQuery = {}) {
  const limit = Math.min(Math.max(opts.limit ?? 48, 1), 96);
  const offset = Math.max(opts.offset ?? 0, 0);
  const q = fold(opts.q?.trim().slice(0, 80) ?? '');
  const filter = opts.filter ?? 'content';
  const usage = imageUsage();
  const covers = coverIds();
  const all = db.select().from(schema.images).orderBy(desc(schema.images.createdAt), desc(schema.images.id)).all();
  const sameFile = new Map<string, number>();
  for (const r of all) if (r.hash) sameFile.set(r.hash, (sameFile.get(r.hash) ?? 0) + 1);
  const twins = (r: ImageRow) => (r.hash ? sameFile.get(r.hash)! - 1 : 0);
  // Yeni yüklenmiş ama henüz bir yere eklenmemiş görsel "kullanılmayan" sayılır; toplu temizlik ("Hepsini sil") ise bir
  // günden yenileri atlar (bkz. findOrphanImages).
  const tests: Record<MediaFilter, (r: ImageRow) => boolean> = {
    all: () => true,
    covers: (r) => covers.has(r.id),
    files: (r) => !isPicture(r),
    unused: (r) => !usage.has(r.id),
    noalt: (r) => !covers.has(r.id) && isPicture(r) && !r.alt?.trim(),
    dupes: (r) => twins(r) > 0,
    content: (r) => !covers.has(r.id),
  };
  const counts = Object.fromEntries(MEDIA_FILTERS.map((f) => [f, 0])) as Record<MediaFilter, number>;
  const tagCounts = new Map<string, number>();
  let bytes = 0;
  let pending = 0;
  for (const r of all) {
    for (const f of MEDIA_FILTERS) if (tests[f](r)) counts[f]++;
    for (const t of r.tags ?? []) tagCounts.set(t, (tagCounts.get(t) ?? 0) + 1);
    bytes += r.totalBytes ?? r.bytes ?? 0;
    if (r.hash === null) pending++;
  }
  const matches = (r: ImageRow) =>
    !q || [r.alt, r.name, ...Object.values(r.alts ?? {}), ...(r.tags ?? []), ...(usage.get(r.id) ?? []).map((u) => u.label)].some((text) => text && fold(text).includes(q));
  const rows = all.filter((r) => tests[filter](r) && (!opts.pictures || isPicture(r)) && (!opts.tag || r.tags?.includes(opts.tag)) && matches(r));
  const sort = opts.sort ?? 'new';
  if (sort === 'old') rows.reverse();
  else if (sort === 'large') rows.sort((a, b) => (b.totalBytes ?? b.bytes ?? 0) - (a.totalBytes ?? a.bytes ?? 0));
  else if (sort === 'name') rows.sort((a, b) => (a.name ?? a.alt ?? '\uffff').localeCompare(b.name ?? b.alt ?? '\uffff', undefined, { numeric: true, sensitivity: 'base' }));
  return {
    items: rows.slice(offset, offset + limit).map((r) => asset(r, usage.get(r.id) ?? [], covers.has(r.id), twins(r))),
    total: rows.length,
    more: rows.length > offset + limit,
    counts,
    tags: [...tagCounts].map(([tag, n]) => ({ tag, n })).sort((a, b) => a.tag.localeCompare(b.tag)),
    /** Kütüphanenin depoda tuttuğu yer; `pending` kadar eski görsel henüz taranmadı (büyüklüğü bilinmiyor). */
    bytes,
    pending,
    trash: imageTrashCount(),
  };
}
export type MediaPage = ReturnType<typeof listMediaAssets>;

/** Kütüphanedeki bir görsel (yükleme sonrası ızgaraya eklemek için). */
export function mediaAsset(id: string) {
  const row = db.select().from(schema.images).where(eq(schema.images.id, id)).get();
  if (!row) return null;
  const twins = row.hash ? db.select({ id: schema.images.id }).from(schema.images).where(eq(schema.images.hash, row.hash)).all().length - 1 : 0;
  return asset(row, imageUsage().get(id) ?? [], coverIds().has(id), twins);
}

const cleanAlt = (alt: string) => alt.replace(/[[\]]/g, '').trim().slice(0, 200);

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
    .replace(/\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g, (all, label: string, url: string) => (has(url) ? label : all));
  if (out === text) return text;
  // Tek başına duran görsel satırıyla ve ardındaki boş satırla birlikte gider (paragraf aralığı ikiye katlanmasın).
  return out.replace(/(^|\n)[ \t]*\u0000[ \t]*\n[ \t]*\n/g, '$1').replace(/(^|\n)[ \t]*\u0000[ \t]*(?:\n|$)/g, '$1').replaceAll(GONE, '');
}

/** Kullanılan görseli bulunduğu yerlerden çıkarıp siler ("çıkar ve sil"): yazı, sayfa, kayıt notu ve tanıtım
 *  metinlerinden görsel çıkarılır; kapak, paylaşım görseli ve sayfa görseli alanları boşalır (yabancı anahtar).
 *  Gönderilmiş bülten, site ayarları ve profil görselinde (`fixed`) kullanılan görsel silinmez: oradan elle
 *  değiştirilmelidir. Yazıların eski sürümlerine dokunulmaz; görsel 45 gün çöp kutusundan geri alınabilir. */
export async function detachAndDelete(id: string) {
  const fixed = (imageUsage().get(id) ?? []).filter((u) => u.fixed);
  if (fixed.length) throw new ImageError(pt('This image cannot be removed automatically from: {places}. Change it there first.', { places: fixed.map((u) => u.label).join(', ') }));
  type Texts = Record<string, Partial<Record<string, string>>>;
  const inJson = <T extends Texts>(i18n: T): T => Object.fromEntries(Object.entries(i18n ?? {}).map(([l, fields]) => [l, Object.fromEntries(Object.entries(fields ?? {}).map(([k, v]) => [k, typeof v === 'string' ? withoutImage(v, id) : v]))])) as T;
  const changed = (a: unknown, b: unknown) => JSON.stringify(a) !== JSON.stringify(b);
  db.transaction((tx) => {
    for (const r of tx.select({ postId: schema.postTranslations.postId, locale: schema.postTranslations.locale, body: schema.postTranslations.body }).from(schema.postTranslations).all()) {
      const body = withoutImage(r.body, id);
      if (body !== r.body) tx.update(schema.postTranslations).set({ body }).where(and(eq(schema.postTranslations.postId, r.postId), eq(schema.postTranslations.locale, r.locale))).run();
    }
    for (const r of tx.select({ key: schema.pages.key, locale: schema.pages.locale, body: schema.pages.body }).from(schema.pages).all()) {
      const body = withoutImage(r.body, id);
      if (body !== r.body) tx.update(schema.pages).set({ body }).where(and(eq(schema.pages.key, r.key), eq(schema.pages.locale, r.locale))).run();
    }
    for (const r of tx.select({ id: schema.mediaItems.id, note: schema.mediaItems.note, i18n: schema.mediaItems.i18n }).from(schema.mediaItems).all()) {
      const next = { note: r.note ? withoutImage(r.note, id) : r.note, i18n: inJson(r.i18n) };
      if (changed(next, { note: r.note, i18n: r.i18n })) tx.update(schema.mediaItems).set(next).where(eq(schema.mediaItems.id, r.id)).run();
    }
    for (const r of tx.select({ id: schema.lists.id, intro: schema.lists.intro, i18n: schema.lists.i18n }).from(schema.lists).all()) {
      const next = { intro: r.intro ? withoutImage(r.intro, id) : r.intro, i18n: inJson(r.i18n) };
      if (changed(next, { intro: r.intro, i18n: r.i18n })) tx.update(schema.lists).set(next).where(eq(schema.lists.id, r.id)).run();
    }
    for (const r of tx.select({ id: schema.categories.id, intro: schema.categories.intro, i18n: schema.categories.i18n }).from(schema.categories).all()) {
      const next = { intro: r.intro ? withoutImage(r.intro, id) : r.intro, i18n: inJson(r.i18n) };
      if (changed(next, { intro: r.intro, i18n: r.i18n })) tx.update(schema.categories).set(next).where(eq(schema.categories.id, r.id)).run();
    }
  });
  await deleteImage(id);
}

/** Hiçbir yazı, kayıt ya da sayfa tarafından kullanılmayan görseller. Yeni yüklenmiş ama henüz
 *  kaydedilmemiş görseller silinmesin diye bir günden yeni olanlar sayılmaz. */
export function findOrphanImages() {
  const used = usedImageIds();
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
  return orphans.length;
}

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
  const webp = img.variants.filter((v) => v.format === 'webp' && v.w <= maxWidth);
  return webp.length ? publicUrl(webp[webp.length - 1]!.key) : publicUrl(img.originalKey);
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

/** Bu özellikten önce yüklenmiş görselleri sırayla tarar (özeti boş olanlar): özgün dosyanın üstverisi atılır
 *  (dosya aynı adda yeniden yazılır), büyüklükler, özet ve yer tutucu renk kaydedilir. Her turda birkaç görsel;
 *  tarama bitince tur boş döner. Dosyası okunamayan görsel "-" özetiyle işaretlenir ve yeniden denenmez. */
export async function imageBackfillTick(limit = 12, budgetMs = 20_000) {
  const started = Date.now();
  const rows = db.select().from(schema.images).where(isNull(schema.images.hash)).limit(limit).all();
  let done = 0;
  for (const row of rows) {
    if (Date.now() - started > budgetMs) break;
    try {
      const data = await readObject(row.originalKey);
      if (!data) {
        db.update(schema.images).set({ hash: '-' }).where(eq(schema.images.id, row.id)).run();
        continue;
      }
      const ext = extOf(row.originalKey);
      const clean = row.kind === 'image' ? stripMetadata(data, ext) : data;
      const hash = sha256(clean);
      if (clean !== data && hash !== sha256(data)) await putObject(row.originalKey, clean, CONTENT_TYPES[ext] ?? 'application/octet-stream');
      let totalBytes = clean.byteLength;
      for (const v of row.variants) totalBytes += (await objectSize(v.key)) ?? 0;
      const color = row.color ?? (ext === 'jpg' ? await imageColor(clean).catch(() => null) : null);
      db.update(schema.images).set({ hash, bytes: clean.byteLength, totalBytes, color }).where(eq(schema.images.id, row.id)).run();
      done++;
    } catch (err) {
      console.warn('[image] could not be scanned:', row.id, (err as Error).message);
      db.update(schema.images).set({ hash: '-' }).where(eq(schema.images.id, row.id)).run();
    }
  }
  return done;
}
