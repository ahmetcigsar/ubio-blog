// Dosya depolama. Varsayılan sitenin kendi deposudur (sunucuda disk, Cloudflare'de R2; `/media/...` adresinden sunulur); S3 uyumlu bir depo
// (Cloudflare R2, Backblaze, MinIO, AWS…) ortam değişkenleriyle ya da panelden seçilebilir (bkz. providers).
// Her işlem etkin depoya gider; `*In` biçimleri belirli bir depoyu hedefler (depo değişince dosya taşıma).
import { pt } from '../pt';
import { S3Client, PutObjectCommand, DeleteObjectsCommand, CopyObjectCommand, GetObjectCommand, HeadObjectCommand } from '@aws-sdk/client-s3';
import { fileSize, moveFile, purgeFiles, putFile, readStoredFile, removeFile } from '@platform/files';
import { storageConfig, s3Complete, type StorageConfig } from './providers';

/** Yerel dosyaların sunulduğu yol (bkz. pages/media). */
export const LOCAL_PREFIX = '/media/';

/** Silinen dosyaların taşındığı önek. S3'te bu önek için yaşam döngüsü kuralı (örn. 45 gün sonra sil) kurulur;
 *  yerel diskte aynı süreyi uygulama uygular (bkz. purgeLocalTrash). Böylece yanlışlıkla silinen görsel ya da eski
 *  bir veritabanı yedeğinin gösterdiği görsel bu süre içinde geri getirilebilir (docs/operations.md → Backups). */
export const TRASH_PREFIX = 'trash/';
export const LOCAL_TRASH_DAYS = 45;

const clients = new Map<string, S3Client>();
function s3(c: Extract<StorageConfig, { kind: 's3' }>) {
  if (!s3Complete(c)) throw new Error(pt('Storage settings are incomplete (endpoint, bucket, keys and public address).'));
  const id = `${c.endpoint}|${c.accessKeyId}|${c.secretAccessKey}|${c.region}|${c.pathStyle}`;
  let client = clients.get(id);
  if (!client) {
    client = new S3Client({ region: c.region, endpoint: c.endpoint, forcePathStyle: c.pathStyle, credentials: { accessKeyId: c.accessKeyId, secretAccessKey: c.secretAccessKey } });
    clients.set(id, client);
  }
  return client;
}

const active = () => storageConfig().config;

export async function putObjectIn(c: StorageConfig, key: string, body: Uint8Array, contentType: string) {
  if (c.kind === 'local') {
    if (!(await putFile(key, body, contentType))) throw new Error(pt('Invalid file name.'));
    return;
  }
  await s3(c).send(new PutObjectCommand({ Bucket: c.bucket, Key: key, Body: body, ContentType: contentType, CacheControl: 'public, max-age=31536000, immutable' }));
}
export const putObject = (key: string, body: Uint8Array, contentType: string) => putObjectIn(active(), key, body, contentType);

/** Dosyanın içeriği; yoksa null. */
export async function readObjectIn(c: StorageConfig, key: string): Promise<Uint8Array | null> {
  if (c.kind === 'local') return readStoredFile(key);
  try {
    const res = await s3(c).send(new GetObjectCommand({ Bucket: c.bucket, Key: key }));
    return res.Body ? await res.Body.transformToByteArray() : null;
  } catch (err) {
    if (['NoSuchKey', 'NotFound'].includes((err as { name?: string })?.name ?? '')) return null;
    throw err;
  }
}

export const readObject = (key: string) => readObjectIn(active(), key);

const missing = (err: unknown) => ['NoSuchKey', 'NotFound'].includes((err as { name?: string })?.name ?? '');

/** Dosyanın bayt cinsinden büyüklüğü; yoksa null (içerik okunmaz). */
export async function objectSize(key: string): Promise<number | null> {
  const c = active();
  if (c.kind === 'local') return fileSize(key);
  try {
    const res = await s3(c).send(new HeadObjectCommand({ Bucket: c.bucket, Key: key }));
    return res.ContentLength ?? 0;
  } catch (err) {
    if (missing(err)) return null;
    throw err;
  }
}

/** Çöp önekindeki dosyaları eski adlarına geri taşır (silinen görseli geri alma). Çöpte artık bulunmayan dosya atlanır;
 *  geri gelenlerin anahtarlarını döndürür. */
export async function restoreObjects(keys: string[]) {
  const c = active();
  const back: string[] = [];
  for (const key of keys) {
    if (c.kind === 'local') {
      await moveFile(TRASH_PREFIX + key, key);
      if ((await fileSize(key)) !== null) back.push(key);
      continue;
    }
    try {
      await s3(c).send(new CopyObjectCommand({ Bucket: c.bucket, Key: key, CopySource: `${c.bucket}/${encodeURI(TRASH_PREFIX + key)}` }));
      await s3(c).send(new DeleteObjectsCommand({ Bucket: c.bucket, Delete: { Objects: [{ Key: TRASH_PREFIX + key }] } }));
      back.push(key);
    } catch (err) {
      if (!missing(err)) throw err;
    }
  }
  return back;
}

/** Çöpteki dosyaları kalıcı siler. */
export const purgeTrashed = (keys: string[]) => deleteObjects(keys.map((k) => TRASH_PREFIX + k), { keep: false });

/** Tek dosyayı doğrudan siler (çöpe almadan); deneme dosyaları için. */
export async function removeObjectIn(c: StorageConfig, key: string) {
  if (c.kind === 'local') return removeFile(key);
  await s3(c).send(new DeleteObjectsCommand({ Bucket: c.bucket, Delete: { Objects: [{ Key: key }] } }));
}

/** Dosyaları siler. Önce çöp önekine alınırlar (`keep: false` ile doğrudan silinir). */
export async function deleteObjects(keys: string[], opts: { keep?: boolean } = {}) {
  if (!keys.length) return;
  const c = active();
  if (c.kind === 'local') {
    await Promise.all(keys.map((k) => (opts.keep === false ? removeFile(k) : moveFile(k, TRASH_PREFIX + k))));
    return;
  }
  const client = s3(c);
  if (opts.keep !== false) {
    // Sırayla değil, beşerli gruplar halinde kopyalanır; kopyalanamayan dosya silinmez.
    const kept: string[] = [];
    for (let i = 0; i < keys.length; i += 5) {
      const group = keys.slice(i, i + 5);
      const done = await Promise.allSettled(group.map((k) => client.send(new CopyObjectCommand({ Bucket: c.bucket, Key: TRASH_PREFIX + k, CopySource: `${c.bucket}/${encodeURI(k)}` }))));
      done.forEach((r, j) => {
        if (r.status === 'fulfilled') kept.push(group[j]!);
        else if ((r.reason as { name?: string })?.name === 'NoSuchKey') kept.push(group[j]!);
        else console.warn('[storage] could not be copied to the trash:', group[j], (r.reason as Error)?.message);
      });
    }
    keys = kept;
    if (!keys.length) return;
  }
  for (let i = 0; i < keys.length; i += 1000) {
    await client.send(new DeleteObjectsCommand({ Bucket: c.bucket, Delete: { Objects: keys.slice(i, i + 1000).map((Key) => ({ Key })) } }));
  }
}

/** Yerel çöpte süresi dolan dosyaları kalıcı siler (günde bir, bkz. retention). Silinen dosya sayısını döndürür. */
export async function purgeLocalTrash(now = Date.now()) {
  return active().kind === 'local' ? purgeFiles(TRASH_PREFIX, now - LOCAL_TRASH_DAYS * 86_400_000) : 0;
}

export const publicUrlIn = (c: StorageConfig, key: string) => (c.kind === 'local' ? `${LOCAL_PREFIX}${key}` : `${c.baseUrl}/${key}`);
export const publicUrl = (key: string) => publicUrlIn(active(), key);

/** Dosyaların sunulduğu ayrı alan adı (varsa): sayfalar buraya önceden bağlanır. */
export function mediaOrigin() {
  const c = active();
  try {
    return c.kind === 's3' && c.baseUrl ? new URL(c.baseUrl).origin : null;
  } catch {
    return null;
  }
}

/** Cloudflare görsel dönüştürme adresi (kaynak aynı zone'daki depo alan adıdır). Yalnızca S3 depoda anlamlıdır. */
export function transformUrl(key: string, options: string) {
  const c = active();
  return c.kind === 's3' ? `${c.baseUrl}/cdn-cgi/image/${options}/${key}` : null;
}

/** Yerel bir dosya adresinden (/media/..., eski /dev-media/...) anahtarı çıkarır. */
export const localKeyOf = (url: string) => url.match(/^\/(?:media|dev-media)\/(.+)$/)?.[1] ?? null;
