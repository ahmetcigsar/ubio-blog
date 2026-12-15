// Veritabanı yedeği: SQLite'ın tutarlı bir kopyası bellekte alınır, sıkıştırılır
// ve herkese kapalı ayrı bir R2 bucket'ına yüklenir. Sunucu diskine dosya yazılmaz.
//
// Eski yedekler: varsayılan olarak en yeni BACKUP_KEEP (30) yedek dışındakileri uygulama siler. Bucket'ta
// R2 bucket kilidi (Bucket Lock) ve yaşam döngüsü kuralı kullanılıyorsa BACKUP_KEEP=0 verilir; o zaman uygulama
// hiçbir yedeği silmez ve sızan bir anahtar ya da ele geçirilen uygulama yedekleri yok edemez (docs/operations.md → Backups).
import { panelTag, pt } from '../pt';
import { adm } from '../admin-path';
import { timeZone } from '../time';
import { S3Client, PutObjectCommand, ListObjectsV2Command, DeleteObjectsCommand, GetObjectCommand, type _Object } from '@aws-sdk/client-s3';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import { sqlite } from '../../db';
import { getSettings, setSetting } from './content';
import { env, siteHost } from './env';
import { sendEmail } from './email';
import { onShutdown } from './lifecycle';

const gzipAsync = promisify(gzip);
const KEEP = Math.max(0, Number(process.env.BACKUP_KEEP ?? 30) || 0); // 0: uygulama yedek silmez
const EVERY_MS = 24 * 3600_000;
/** Son başarılı yedek bundan eskiyse yöneticiye e-posta gider (günde en fazla bir kez). */
export const STALE_MS = 26 * 3600_000;
const PREFIX = 'veritabani/';

// Yedek deposu yalnızca ortam değişkenleriyle tanımlanır (S3_* ya da eski R2_* ve yedek bucket'ı): veritabanının
// içindeki bir ayarla yedeklenen veritabanı, geri yüklenince kendi yedeğinin yerini değiştirebilirdi.
export const backupReady = Boolean(env.s3.endpoint && env.s3.accessKeyId && env.s3.secretAccessKey && env.s3.backupBucket);

/** Yedek bucket'ı medya bucket'ıyla aynıysa yedekler herkese açık alan adından okunabilir; buna izin verilmez. */
export const backupMisconfigured = Boolean(env.s3.backupBucket && env.s3.backupBucket === env.s3.bucket);

let client: S3Client | undefined;
const s3 = () =>
  (client ??= new S3Client({
    region: env.s3.region ?? 'auto',
    endpoint: env.s3.endpoint,
    forcePathStyle: env.s3.pathStyle,
    credentials: { accessKeyId: env.s3.accessKeyId!, secretAccessKey: env.s3.secretAccessKey! },
  }));

/** Veritabanının sıkıştırılmamış, tek başına açılabilen tutarlı kopyası. */
export function snapshotImage() {
  const image = sqlite.serialize();
  // Canlı veritabanı WAL kipinde çalışır; kopya ise tek başına duran bir dosyadır.
  // Başlıktaki biçim sürümü baytları (18-19) 1 yapılarak kopya klasik kipte açılır hale getirilir.
  image[18] = 1;
  image[19] = 1;
  return image;
}

/** Sıkıştırılmış kopya. Sıkıştırma iş parçacığı havuzunda yapılır: büyük veritabanında sunucu yanıt vermeye devam eder. */
export async function snapshot() {
  return gzipAsync(snapshotImage(), { level: 9 });
}

export function backupStatus() {
  const s = getSettings();
  const lastAt = s.backupLastAt ? new Date(Number(s.backupLastAt)) : null;
  return {
    lastAt,
    lastSize: s.backupLastSize ? Number(s.backupLastSize) : null,
    lastError: s.backupLastError || null,
    /** Yedekleme kurulu ama son başarılı yedek 26 saatten eski (ya da hiç alınmamış). */
    stale: backupReady && !backupMisconfigured && (!lastAt || Date.now() - lastAt.getTime() > STALE_MS),
  };
}

// Önceki adla (ahmet-…) alınmış yedekler de listelenir ve indirilir.
const BACKUP_KEY = /^veritabani\/(?:site|ahmet)-[0-9TZ-]+\.db\.gz$/;

/** Bucket'taki bütün yedek nesneleri (bin nesneden sonrası da: liste sayfa sayfa okunur). */
async function allObjects() {
  const out: _Object[] = [];
  let token: string | undefined;
  do {
    const page = await s3().send(new ListObjectsV2Command({ Bucket: env.s3.backupBucket, Prefix: PREFIX, ContinuationToken: token }));
    out.push(...(page.Contents ?? []));
    token = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (token);
  return out;
}

/** Bucket'taki yedekler, en yenisi önce. */
export async function listBackups() {
  if (!backupReady || backupMisconfigured) throw new Error(pt('Backups are not set up.'));
  return (await allObjects())
    .filter((o) => o.Key && BACKUP_KEY.test(o.Key))
    .map((o) => ({ key: o.Key!, name: o.Key!.slice(PREFIX.length), size: o.Size ?? 0, at: o.LastModified?.toISOString() ?? null }))
    .sort((a, b) => b.key.localeCompare(a.key));
}

/** Tek bir yedeğin içeriği (indirme için). Yalnızca bu uygulamanın yazdığı adlar kabul edilir. */
export async function readBackup(key: string) {
  if (!backupReady || backupMisconfigured) throw new Error(pt('Backups are not set up.'));
  if (!BACKUP_KEY.test(key)) throw new Error(pt('Invalid backup name.'));
  const res = await s3().send(new GetObjectCommand({ Bucket: env.s3.backupBucket, Key: key }));
  if (!res.Body) throw new Error(pt('The backup could not be read.'));
  return { body: res.Body.transformToWebStream(), size: res.ContentLength ?? null, name: key.slice(PREFIX.length) };
}

/** En yeni KEEP yedek dışındakileri siler. Silme başarısız olursa (örn. bucket kilidi) yedek yine başarılı sayılır. */
async function pruneOld() {
  if (!KEEP) return;
  try {
    const old = (await allObjects())
      .map((o) => o.Key!)
      .filter((k) => BACKUP_KEY.test(k))
      .sort()
      .slice(0, -KEEP);
    for (let i = 0; i < old.length; i += 1000) {
      await s3().send(new DeleteObjectsCommand({ Bucket: env.s3.backupBucket, Delete: { Objects: old.slice(i, i + 1000).map((Key) => ({ Key })) } }));
    }
  } catch (err) {
    console.warn('[backup] old backups could not be deleted:', (err as Error).message);
  }
}

let running: Promise<number> | null = null;
// Kapanırken süren yükleme beklenir.
onShutdown(() => running);

export async function runBackup() {
  if (!backupReady) throw new Error(pt('Backup settings are incomplete (R2_BACKUP_BUCKET and the R2 keys).'));
  if (backupMisconfigured) throw new Error(pt('R2_BACKUP_BUCKET must be different from the media bucket.'));
  if (running) throw new Error(pt('A backup is already running.'));
  running = (async () => {
    try {
      const body = await snapshot();
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      await s3().send(
        new PutObjectCommand({
          Bucket: env.s3.backupBucket,
          Key: `${PREFIX}site-${stamp}.db.gz`,
          Body: body,
          ContentType: 'application/gzip',
        }),
      );
      setSetting('backupLastAt', String(Date.now()));
      setSetting('backupLastSize', String(body.byteLength));
      setSetting('backupLastError', '');
      await pruneOld();
      return body.byteLength;
    } catch (err) {
      setSetting('backupLastError', `${new Date().toISOString()} ${(err as Error).message}`.slice(0, 300));
      throw err;
    } finally {
      running = null;
    }
  })();
  return running;
}

/** Son yedek 26 saatten eskiyse ya da son deneme hata verdiyse yöneticiye e-posta gönderir (günde en fazla bir kez). */
export async function alertIfStale(now = Date.now()) {
  const status = backupStatus();
  if (!status.stale || !env.adminEmail) return false;
  const last = Number(getSettings().backupAlertAt) || 0;
  if (now - last < 24 * 3600_000) return false;
  setSetting('backupAlertAt', String(now));
  const when = status.lastAt ? new Intl.DateTimeFormat(panelTag(), { dateStyle: 'long', timeStyle: 'short', timeZone: timeZone() }).format(status.lastAt) : pt('never made');
  await sendEmail({
    to: env.adminEmail,
    subject: pt('The database cannot be backed up · {siteHost}', { siteHost }),
    text: [
      pt('The {siteHost} database has not been backed up for more than a day.', { siteHost }),
      '',
      pt('Last successful backup: {when}', { when }),
      status.lastError ? pt('Last error: {error}', { error: status.lastError }) : '',
      '',
      pt('Details and “Back up now”: {siteUrl}{v2}', { siteUrl: env.siteUrl, v2: adm('/system?section=backup') }),
    ].filter((l, i, a) => l || a[i - 1]).join('\n'),
  });
  return true;
}

/** Saatte bir bakar; son yedek 24 saatten eskiyse yenisini alır. Son yedek zamanı veritabanında durduğu için
 *  sunucu yeniden başlasa da gereksiz yedek alınmaz. Yedek uzun süre alınamazsa e-postayla haber verir. */
export function startBackupSchedule() {
  const g = globalThis as { __backupTimer?: NodeJS.Timeout };
  if (g.__backupTimer || env.dev || !backupReady || backupMisconfigured) return;
  const tick = async () => {
    const { lastAt } = backupStatus();
    if (!lastAt || Date.now() - lastAt.getTime() >= EVERY_MS) await runBackup().catch((err) => console.error('[backup] failed:', err));
    await alertIfStale().catch((err) => console.error('[backup] warning email could not be sent:', err));
  };
  g.__backupTimer = setInterval(() => void tick(), 3600_000);
  g.__backupTimer.unref();
  setTimeout(() => void tick(), 60_000).unref();
}
