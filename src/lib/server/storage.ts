// Dosya depolama: üretimde her şey Cloudflare R2'de durur.
// R2 ayarları yoksa ve geliştirme modundaysak, yalnızca yerelde denemek için
// data/dev-media klasörü kullanılır (üretimde bu yol kapalıdır).
import { S3Client, PutObjectCommand, DeleteObjectsCommand } from '@aws-sdk/client-s3';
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

export async function deleteObjects(keys: string[]) {
  if (!keys.length) return;
  if (useLocal) {
    await Promise.all(keys.map((k) => rm(join(DEV_MEDIA_DIR, k), { force: true })));
    return;
  }
  await s3().send(
    new DeleteObjectsCommand({ Bucket: env.r2.bucket, Delete: { Objects: keys.map((Key) => ({ Key })) } }),
  );
}

export function publicUrl(key: string) {
  return useLocal ? `/dev-media/${key}` : `${env.r2.baseUrl}/${key}`;
}

/** Cloudflare görsel dönüştürme adresi (kaynak aynı zone'daki R2 alan adıdır). */
export function transformUrl(key: string, options: string) {
  return `${env.r2.baseUrl}/cdn-cgi/image/${options}/${key}`;
}

export const canTransform = !useLocal;
