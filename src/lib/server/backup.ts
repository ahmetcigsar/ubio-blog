// Veritabanı yedeği: SQLite'ın tutarlı bir kopyası bellekte alınır, sıkıştırılır
// ve herkese kapalı ayrı bir R2 bucket'ına yüklenir. Sunucu diskine dosya yazılmaz.
import { S3Client, PutObjectCommand, ListObjectsV2Command, DeleteObjectsCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { gzipSync } from 'node:zlib';
import { sqlite } from '../../db';
import { getSettings, setSetting } from './content';
import { env } from './env';

const KEEP = 30; // saklanacak yedek sayısı
const EVERY_MS = 24 * 3600_000;
const PREFIX = 'veritabani/';

export const backupReady = Boolean(
  env.r2.accountId && env.r2.accessKeyId && env.r2.secretAccessKey && env.r2.backupBucket,
);

/** Yedek bucket'ı medya bucket'ıyla aynıysa yedekler herkese açık alan adından okunabilir; buna izin verilmez. */
export const backupMisconfigured = Boolean(env.r2.backupBucket && env.r2.backupBucket === env.r2.bucket);

let client: S3Client | undefined;
const s3 = () =>
  (client ??= new S3Client({
    region: 'auto',
    endpoint: `https://${env.r2.accountId}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId: env.r2.accessKeyId!, secretAccessKey: env.r2.secretAccessKey! },
  }));

/** Veritabanının sıkıştırılmış, tutarlı kopyası. */
export function snapshot() {
  const image = sqlite.serialize();
  // Canlı veritabanı WAL kipinde çalışır; kopya ise tek başına duran bir dosyadır.
  // Başlıktaki biçim sürümü baytları (18-19) 1 yapılarak kopya klasik kipte açılır hale getirilir.
  image[18] = 1;
  image[19] = 1;
  return gzipSync(image, { level: 9 });
}

export function backupStatus() {
  const s = getSettings();
  return {
    lastAt: s.backupLastAt ? new Date(Number(s.backupLastAt)) : null,
    lastSize: s.backupLastSize ? Number(s.backupLastSize) : null,
    lastError: s.backupLastError || null,
  };
}

const BACKUP_KEY = /^veritabani\/ahmet-[0-9TZ-]+\.db\.gz$/;

/** Bucket'taki yedekler, en yenisi önce. */
export async function listBackups() {
  if (!backupReady || backupMisconfigured) throw new Error('Yedekleme kurulu değil.');
  const list = await s3().send(new ListObjectsV2Command({ Bucket: env.r2.backupBucket, Prefix: PREFIX }));
  return (list.Contents ?? [])
    .filter((o) => o.Key && BACKUP_KEY.test(o.Key))
    .map((o) => ({ key: o.Key!, name: o.Key!.slice(PREFIX.length), size: o.Size ?? 0, at: o.LastModified?.toISOString() ?? null }))
    .sort((a, b) => b.key.localeCompare(a.key));
}

/** Tek bir yedeğin içeriği (indirme için). Yalnızca bu uygulamanın yazdığı adlar kabul edilir. */
export async function readBackup(key: string) {
  if (!backupReady || backupMisconfigured) throw new Error('Yedekleme kurulu değil.');
  if (!BACKUP_KEY.test(key)) throw new Error('Geçersiz yedek adı.');
  const res = await s3().send(new GetObjectCommand({ Bucket: env.r2.backupBucket, Key: key }));
  if (!res.Body) throw new Error('Yedek okunamadı.');
  return { body: res.Body.transformToWebStream(), size: res.ContentLength ?? null, name: key.slice(PREFIX.length) };
}

let running = false;

export async function runBackup() {
  if (!backupReady) throw new Error('Yedekleme ayarları eksik (R2_BACKUP_BUCKET ve R2 anahtarları).');
  if (backupMisconfigured) throw new Error('R2_BACKUP_BUCKET, medya bucket’ından farklı olmalı.');
  if (running) throw new Error('Bir yedekleme zaten sürüyor.');
  running = true;
  try {
    const body = snapshot();
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    await s3().send(
      new PutObjectCommand({
        Bucket: env.r2.backupBucket,
        Key: `${PREFIX}ahmet-${stamp}.db.gz`,
        Body: body,
        ContentType: 'application/gzip',
      }),
    );
    setSetting('backupLastAt', String(Date.now()));
    setSetting('backupLastSize', String(body.byteLength));
    setSetting('backupLastError', '');

    // En yeni KEEP yedek dışındakileri sil. Adlar tarih sıralı olduğundan ada göre sıralamak yeterli.
    const list = await s3().send(new ListObjectsV2Command({ Bucket: env.r2.backupBucket, Prefix: PREFIX }));
    const old = (list.Contents ?? [])
      .map((o) => o.Key!)
      .filter((k) => k.endsWith('.db.gz'))
      .sort()
      .slice(0, -KEEP);
    if (old.length) {
      await s3().send(
        new DeleteObjectsCommand({ Bucket: env.r2.backupBucket, Delete: { Objects: old.map((Key) => ({ Key })) } }),
      );
    }
    return body.byteLength;
  } catch (err) {
    setSetting('backupLastError', `${new Date().toISOString()} ${(err as Error).message}`.slice(0, 300));
    throw err;
  } finally {
    running = false;
  }
}

/** Saatte bir bakar; son yedek 24 saatten eskiyse yenisini alır. Son yedek zamanı veritabanında durduğu için
 *  sunucu yeniden başlasa da gereksiz yedek alınmaz. */
export function startBackupSchedule() {
  const g = globalThis as { __backupTimer?: NodeJS.Timeout };
  if (g.__backupTimer || env.dev || !backupReady || backupMisconfigured) return;
  const tick = () => {
    const { lastAt } = backupStatus();
    if (lastAt && Date.now() - lastAt.getTime() < EVERY_MS) return;
    runBackup().catch((err) => console.error('[yedek] alınamadı:', err));
  };
  g.__backupTimer = setInterval(tick, 3600_000);
  g.__backupTimer.unref();
  setTimeout(tick, 60_000).unref();
}
