// Dosya depolama: üretimde her şey Cloudflare R2'de durur.
// R2 ayarları yoksa ve geliştirme modundaysak, yalnızca yerelde denemek için
// data/dev-media klasörü kullanılır (üretimde bu yol kapalıdır).
import { S3Client, PutObjectCommand, DeleteObjectsCommand, CopyObjectCommand } from '@aws-sdk/client-s3';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import { dirname, resolve, join } from 'node:path';
import { env, r2Ready } from './env';

export const DEV_MEDIA_DIR = resolve('data/dev-media');
const useLocal = !r2Ready && env.dev;

let client: S3Client | undefined;
function s3() {
  if (!r2Ready) throw new Error('R2 ayarları eksik (R2_* ve MEDIA_BASE_URL).');
  return (client ??= new S3Client({
    region: 'auto',
    endpoint: `https://${env.r2.accountId}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId: env.r2.accessKeyId!, secretAccessKey: env.r2.secretAccessKey! },
  }));
}

export async function putObject(key: string, body: Uint8Array, contentType: string) {
  if (useLocal) {
    const file = join(DEV_MEDIA_DIR, key);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, body);
    return;
  }
  await s3().send(
    new PutObjectCommand({
      Bucket: env.r2.bucket,
      Key: key,
      Body: body,
      ContentType: contentType,
      CacheControl: 'public, max-age=31536000, immutable',
    }),
  );
}

/** Silinen dosyaların taşındığı önek. Bucket'ta bu önek için yaşam döngüsü kuralı (örn. 45 gün sonra sil)
 *  kurulur; böylece yanlışlıkla silinen görsel ya da eski bir veritabanı yedeğinin gösterdiği görsel bu süre
 *  içinde geri getirilebilir (README → Yedek). */
export const TRASH_PREFIX = 'trash/';

/** Dosyaları siler. Görseller önce çöp önekine kopyalanır (`keep: false` ile doğrudan silinir). */
export async function deleteObjects(keys: string[], opts: { keep?: boolean } = {}) {
  if (!keys.length) return;
  if (useLocal) {
    await Promise.all(keys.map((k) => rm(join(DEV_MEDIA_DIR, k), { force: true })));
    return;
  }
  if (opts.keep !== false) {
    // Sırayla değil, beşerli gruplar halinde kopyalanır; kopyalanamayan dosya silinmez.
    const kept: string[] = [];
    for (let i = 0; i < keys.length; i += 5) {
      const group = keys.slice(i, i + 5);
      const done = await Promise.allSettled(
        group.map((k) => s3().send(new CopyObjectCommand({ Bucket: env.r2.bucket, Key: TRASH_PREFIX + k, CopySource: `${env.r2.bucket}/${encodeURI(k)}` }))),
      );
      done.forEach((r, j) => {
        if (r.status === 'fulfilled') kept.push(group[j]!);
        else if ((r.reason as { name?: string })?.name === 'NoSuchKey') kept.push(group[j]!);
        else console.warn('[depolama] çöpe kopyalanamadı:', group[j], (r.reason as Error)?.message);
      });
    }
    keys = kept;
    if (!keys.length) return;
  }
  for (let i = 0; i < keys.length; i += 1000) {
    await s3().send(new DeleteObjectsCommand({ Bucket: env.r2.bucket, Delete: { Objects: keys.slice(i, i + 1000).map((Key) => ({ Key })) } }));
  }
}

export function publicUrl(key: string) {
  return useLocal ? `/dev-media/${key}` : `${env.r2.baseUrl}/${key}`;
}

/** Cloudflare görsel dönüştürme adresi (kaynak aynı zone'daki R2 alan adıdır). */
export function transformUrl(key: string, options: string) {
  return `${env.r2.baseUrl}/cdn-cgi/image/${options}/${key}`;
}

export const canTransform = !useLocal;
