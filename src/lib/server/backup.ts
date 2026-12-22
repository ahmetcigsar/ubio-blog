// Veritabanı yedeği: SQLite'ın tutarlı bir kopyası alınır, sıkıştırılır ve yedek deposuna yazılır. Kopyanın biçimi ortama
// bağlıdır (bkz. platform/backups). Depo, sırasıyla: ortam değişkenlerindeki ayrı S3 bucket'ı, panelde seçilen yer
// (S3 uyumlu bucket ya da sitenin kendi yedek deposu), Cloudflare'de BACKUPS bağlaması. Seçilmemişse yedek alınmaz.
//
// Eski yedekler: en yeni N yedek dışındakileri uygulama siler (panelden ya da BACKUP_KEEP ile; varsayılan 30). Bucket'ta
// R2 bucket kilidi (Bucket Lock) ve yaşam döngüsü kuralı kullanılıyorsa 0 verilir; o zaman uygulama
// hiçbir yedeği silmez ve sızan bir anahtar ya da ele geçirilen uygulama yedekleri yok edemez (docs/operations.md → Backups).
import { panelTag, pt } from '../pt';
import { adm } from '../admin-path';
import { timeZone } from '../time';
import { S3Client, PutObjectCommand, ListObjectsV2Command, DeleteObjectsCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { BACKUP_EXTENSION, OWN_BACKUPS_BY_DEFAULT, ownBackupsLocation, ownBackupStore, snapshotOf, toPortable, type BackupStore } from '@platform/backups';
import { migrateDatabase } from '@platform/database';
import { and, eq, isNull, ne, or } from 'drizzle-orm';
import { db, schema, sqlite } from '../../db';
import { decryptBackup, encryptBackup, isEncrypted, madeWith, newBackupKey, type BackupKey } from '../../db/backup-crypto';
import { checkDump, dumpDatabase, replaceDatabase } from '../../db/dump';
import { getSettings, setSetting } from './content';
import { env, siteHost } from './env';
import { sendEmail } from './email';
import { UserError } from './http';
import { onShutdown } from './lifecycle';
import { clearRenderCache } from './markdown';
import { refreshLanguages } from '../i18n';
import { forgetPostCategories } from './post-categories';
import { forgetRedirects } from './redirects';
import { dropSuppressedSubscribers } from './subscribers';
import { decryptSecret, encryptSecret, ProviderError, secretHint, storageConfig } from './providers';
import { CONTENT_TYPES, setImageRescue } from './images';
import { readObject } from './storage';

const KEEP_DEFAULT = 30;
const KEEP_MAX = 365;
const keepFromEnv = () => process.env.BACKUP_KEEP?.trim() || null;
/** Saklanan yedek sayısı; 0: uygulama yedek silmez. */
export const backupKeep = () => Math.max(0, Math.round(Number(keepFromEnv() ?? getSettings().backupKeep ?? KEEP_DEFAULT)) || 0);
const EVERY_MS = 24 * 3600_000;
/** Son başarılı yedek bundan eskiyse yöneticiye e-posta gider (günde en fazla bir kez). */
export const STALE_MS = 26 * 3600_000;
const PREFIX = 'veritabani/';

// ---------- Yedek deposu ----------

interface S3Target { endpoint: string; region: string; bucket: string; accessKeyId: string; secretAccessKey: string; pathStyle: boolean }
type Target = { kind: 's3'; s3: S3Target; source: 'env' | 'panel' } | { kind: 'own'; source: 'panel' | 'default' };
interface Saved { kind: 'none' | 'own' | 's3'; s3?: Omit<S3Target, 'secretAccessKey'> & { /** Şifreli. */ secret: string } }

const fromEnv = (): S3Target | null => {
  const e = env.s3;
  return e.endpoint && e.accessKeyId && e.secretAccessKey && e.backupBucket
    ? { endpoint: e.endpoint, region: e.region ?? 'auto', bucket: e.backupBucket, accessKeyId: e.accessKeyId, secretAccessKey: e.secretAccessKey, pathStyle: e.pathStyle }
    : null;
};
function saved(): Saved | null {
  try {
    const v = JSON.parse(getSettings().backupTarget || 'null') as Saved | null;
    return v && ['none', 'own', 's3'].includes(v.kind) ? v : null;
  } catch {
    return null;
  }
}

function target(): Target | null {
  const e = fromEnv();
  if (e) return { kind: 's3', s3: e, source: 'env' };
  const s = saved();
  if (s?.kind === 's3' && s.s3) {
    const { secret, ...rest } = s.s3;
    return { kind: 's3', s3: { ...rest, secretAccessKey: decryptSecret(secret) }, source: 'panel' };
  }
  if (s ? s.kind === 'own' : OWN_BACKUPS_BY_DEFAULT) return ownBackupStore() ? { kind: 'own', source: s ? 'panel' : 'default' } : null;
  return null;
}

/** Yedek bucket'ı medya bucket'ıyla aynıysa yedekler herkese açık alan adından okunabilir; buna izin verilmez. */
function isMediaBucket(t: S3Target) {
  const media = storageConfig().config;
  return (media.kind === 's3' && media.bucket === t.bucket && media.endpoint === t.endpoint.replace(/\/$/, '')) || Boolean(env.s3.bucket && env.s3.bucket === t.bucket && env.s3.endpoint === t.endpoint);
}

export const backupReady = () => Boolean(target());
export function backupMisconfigured() {
  const t = target();
  return t?.kind === 's3' && isMediaBucket(t.s3);
}
const usable = () => backupReady() && !backupMisconfigured();

const clients = new Map<string, S3Client>();
function s3ClientOf(c: S3Target) {
  const id = JSON.stringify(c);
  let client = clients.get(id);
  if (!client) {
    clients.clear();
    client = new S3Client({ region: c.region, endpoint: c.endpoint, forcePathStyle: c.pathStyle, credentials: { accessKeyId: c.accessKeyId, secretAccessKey: c.secretAccessKey } });
    clients.set(id, client);
  }
  return client;
}
function s3StoreOf(c: S3Target): BackupStore {
  const s3 = s3ClientOf(c);
  return {
    put: async (key, body) => void (await s3.send(new PutObjectCommand({ Bucket: c.bucket, Key: key, Body: body, ContentType: 'application/gzip' }))),
    // Bin nesneden sonrası da: liste sayfa sayfa okunur.
    async list(prefix) {
      const out: Awaited<ReturnType<BackupStore['list']>> = [];
      let token: string | undefined;
      do {
        const page = await s3.send(new ListObjectsV2Command({ Bucket: c.bucket, Prefix: prefix, ContinuationToken: token }));
        for (const o of page.Contents ?? []) if (o.Key) out.push({ key: o.Key, size: o.Size ?? 0, at: o.LastModified ?? null });
        token = page.IsTruncated ? page.NextContinuationToken : undefined;
      } while (token);
      return out;
    },
    async read(key) {
      const res = await s3.send(new GetObjectCommand({ Bucket: c.bucket, Key: key }));
      return res.Body ? { body: res.Body.transformToWebStream() as never, size: res.ContentLength ?? null } : null;
    },
    remove: async (keys) => void (await s3.send(new DeleteObjectsCommand({ Bucket: c.bucket, Delete: { Objects: keys.map((Key) => ({ Key })) } }))),
  };
}
const storeOf = (t: Target) => (t.kind === 's3' ? s3StoreOf(t.s3) : ownBackupStore()!);
const store = () => storeOf(target()!);

/** Paneldeki form: gizli anahtar yalnızca ipucu olarak döner. */
export function backupForm() {
  const t = target();
  const s = saved()?.s3;
  return {
    locked: t?.source === 'env',
    kind: (t?.kind ?? 'none') as 'none' | 'own' | 's3',
    /** Sitenin kendi deposu var mı ve nerede (sunucudaki klasör; Cloudflare'de adı yoktur). */
    own: Boolean(ownBackupStore()),
    ownLocation: ownBackupsLocation(),
    bucket: t?.kind === 's3' ? t.s3.bucket : null,
    keep: backupKeep(),
    keepLocked: Boolean(keepFromEnv()),
    s3: s ? { endpoint: s.endpoint, region: s.region, bucket: s.bucket, accessKeyId: s.accessKeyId, pathStyle: s.pathStyle, secretHint: secretHint(decryptSecret(s.secret)) } : null,
  };
}
export type BackupForm = ReturnType<typeof backupForm>;

export interface BackupInput { kind?: string; keep?: string; endpoint?: string; region?: string; bucket?: string; accessKeyId?: string; secretAccessKey?: string; pathStyle?: boolean }

/** Paneldeki yedek ayarını kaydeder. S3 seçildiyse önce bucket'a yazılıp silinebildiği denenir. */
export async function chooseBackup(input: BackupInput) {
  if (!keepFromEnv() && input.keep !== undefined) {
    const keep = Number(input.keep);
    if (!Number.isInteger(keep) || keep < 0 || keep > KEEP_MAX) throw new ProviderError(pt('The number of backups must be between 0 and {max}.', { max: KEEP_MAX }));
    setSetting('backupKeep', String(keep));
  }
  if (fromEnv()) return;
  const before = saved();
  let next: Saved;
  if (input.kind === 's3') {
    const s3 = {
      endpoint: (input.endpoint ?? '').trim().replace(/\/$/, ''),
      region: (input.region ?? '').trim() || 'auto',
      bucket: (input.bucket ?? '').trim(),
      accessKeyId: (input.accessKeyId ?? '').trim(),
      pathStyle: Boolean(input.pathStyle),
      secret: input.secretAccessKey?.trim() ? encryptSecret(input.secretAccessKey.trim()) : before?.s3?.secret ?? '',
    };
    if (!/^https:\/\/[^\s/]+/.test(s3.endpoint) && !(env.dev && /^http:\/\//.test(s3.endpoint))) throw new ProviderError(pt('The endpoint must be an address starting with https://.'));
    const secretAccessKey = decryptSecret(s3.secret);
    if (!s3.bucket || !s3.accessKeyId || !secretAccessKey) throw new ProviderError(pt('The bucket name, access key and secret key are required.'));
    const full = { ...s3, secretAccessKey };
    if (isMediaBucket(full)) throw new ProviderError(pt('Choose a bucket other than the one for images: backups in it could be read from its public address.'));
    try {
      const probe = s3StoreOf(full);
      await probe.put('panel-deneme.txt', new TextEncoder().encode('ok'));
      await probe.remove(['panel-deneme.txt']);
    } catch (err) {
      throw new ProviderError(pt('The bucket could not be written to; the setting was not saved. {v1}', { v1: (err as Error).message?.slice(0, 200) ?? '' }).trim());
    }
    next = { kind: 's3', s3 };
  } else if (input.kind === 'own' && ownBackupStore()) next = { kind: 'own', s3: before?.s3 };
  else if (input.kind === 'none') next = { kind: 'none', s3: before?.s3 };
  else throw new ProviderError(pt('Invalid storage type.'));
  setSetting('backupTarget', JSON.stringify(next));
  setSetting('backupLastError', '');
}

// ---------- Yedek alma ----------

export const snapshot = () => snapshotOf(sqlite);

// ---------- Yedek parolası ----------
// Parolanın kendisi saklanmaz; ondan türetilen anahtar, zamanlanmış yedekler kendiliğinden alınabilsin diye APP_SECRET ile
// şifrelenmiş olarak durur (`backupKey`). Yedeği başka bir sunucuda açmak için yalnızca parola gerekir.

export const BACKUP_PASSWORD_MIN = 12;
function backupKey(): BackupKey | null {
  try {
    const v = JSON.parse(decryptSecret(getSettings().backupKey) || 'null') as { salt: string; key: string } | null;
    return v && { salt: Buffer.from(v.salt, 'base64url'), key: Buffer.from(v.key, 'base64url') };
  } catch {
    return null;
  }
}
/** Yedek şifrelemesi seçildi mi. Seçildiyse ama anahtar okunamıyorsa (APP_SECRET değişmiş) yedek alınmaz: şifresiz yedek
 *  sessizce yazılmasın. */
export const backupEncrypted = () => Boolean(getSettings().backupKey);
export function setBackupPassword(password: string, repeat: string) {
  if ([...password].length < BACKUP_PASSWORD_MIN) throw new ProviderError(pt('The password must be at least {PASSWORD_MIN} characters.', { PASSWORD_MIN: BACKUP_PASSWORD_MIN }));
  if (password !== repeat) throw new ProviderError(pt('The two passwords are not the same.'));
  const k = newBackupKey(password);
  setSetting('backupKey', encryptSecret(JSON.stringify({ salt: k.salt.toString('base64url'), key: k.key.toString('base64url') })));
}
export const removeBackupPassword = () => setSetting('backupKey', '');

/** Dosya şifreli ve verilen parola (ya da bu sitenin kayıtlı anahtarı) onu açmıyor: panel parolayı sorar. */
export class BackupPasswordError extends UserError {}
function unlock(data: Uint8Array, password?: string): Uint8Array {
  if (!isEncrypted(data)) return data;
  const own = backupKey();
  const plain = (own && madeWith(data, own) && decryptBackup(data, own)) || (password ? decryptBackup(data, password) : null);
  if (!plain) throw new BackupPasswordError(password ? pt('The backup password is wrong.') : pt('This backup is encrypted. Enter the password it was made with.'));
  return plain;
}

/** Yedek deposuna yazılacak kopya: parola belirlenmişse şifreli. */
async function packed() {
  const body = await snapshot();
  if (!backupEncrypted()) return { body, name: nameOf() };
  const key = backupKey();
  if (!key) throw new Error(pt('The backup password cannot be read because APP_SECRET has changed. Set it again.'));
  return { body: encryptBackup(body, key), name: `${nameOf()}.enc` };
}

const TEST_EVERY_MS = 7 * 86_400_000;
/** Son yedeği depodan geri okuyup açar: yedek yalnızca yazılmış değil, geri yüklenebilir de olmalı. */
export async function testBackup() {
  const [last] = await listBackups();
  if (!last) throw new UserError(pt('No backup yet'));
  try {
    const data = new Uint8Array(await new Response((await readBackup(last.key)).body as BodyInit).arrayBuffer());
    const own = backupKey();
    // Parola bu yedekten sonra değişmiş ya da kapatılmış: yedek bozuk değildir, yalnızca bu siteden denetlenemez.
    if (isEncrypted(data) && !(own && madeWith(data, own))) throw new BackupPasswordError(pt('The last backup was made with an earlier password. Make a new one first.'));
    const plain = own && isEncrypted(data) ? decryptBackup(data, own) : data;
    if (!plain) throw new UserError(pt('The backup file is damaged.'));
    const rows = checkDump(toPortable(plain));
    setSetting('backupTestedAt', String(Date.now()));
    setSetting('backupTestError', '');
    return { name: last.name, rows };
  } catch (err) {
    if (!(err instanceof BackupPasswordError)) setSetting('backupTestError', (err as Error).message.slice(0, 300));
    throw err;
  }
}

export function backupStatus() {
  const s = getSettings();
  const lastAt = s.backupLastAt ? new Date(Number(s.backupLastAt)) : null;
  return {
    lastAt,
    lastSize: s.backupLastSize ? Number(s.backupLastSize) : null,
    lastError: s.backupLastError || null,
    testedAt: s.backupTestedAt ? new Date(Number(s.backupTestedAt)) : null,
    testError: s.backupTestError || null,
    /** Yedekleme kurulu ama son başarılı yedek 26 saatten eski (ya da hiç alınmamış). */
    stale: usable() && (!lastAt || Date.now() - lastAt.getTime() > STALE_MS),
  };
}

// Önceki adla (ahmet-…) alınmış yedekler de listelenir ve indirilir.
const BACKUP_KEY = /^veritabani\/(?:site|ahmet)-[0-9TZ-]+\.(?:db|jsonl)\.gz(?:\.enc)?$/;

/** Bucket'taki yedekler, en yenisi önce. */
export async function listBackups() {
  if (!usable()) throw new Error(pt('Backups are not set up.'));
  return (await store().list(PREFIX))
    .filter((o) => BACKUP_KEY.test(o.key))
    .map((o) => ({ key: o.key, name: o.key.slice(PREFIX.length), size: o.size, at: o.at?.toISOString() ?? null }))
    .sort((a, b) => b.key.localeCompare(a.key));
}

/** Tek bir yedeğin içeriği (indirme için). Yalnızca bu uygulamanın yazdığı adlar kabul edilir. */
export async function readBackup(key: string) {
  if (!usable()) throw new Error(pt('Backups are not set up.'));
  if (!BACKUP_KEY.test(key)) throw new Error(pt('Invalid backup name.'));
  const file = await store().read(key);
  if (!file) throw new Error(pt('The backup could not be read.'));
  return { ...file, name: key.slice(PREFIX.length) };
}

/** En yeni N yedek dışındakileri siler. Silme başarısız olursa (örn. bucket kilidi) yedek yine başarılı sayılır. */
async function pruneOld() {
  const keep = backupKeep();
  if (!keep) return;
  try {
    const old = (await store().list(PREFIX))
      .map((o) => o.key)
      .filter((k) => BACKUP_KEY.test(k))
      .sort()
      .slice(0, -keep);
    for (let i = 0; i < old.length; i += 1000) await store().remove(old.slice(i, i + 1000));
  } catch (err) {
    console.warn('[backup] old backups could not be deleted:', (err as Error).message);
  }
}

const nameOf = () => `${PREFIX}site-${new Date().toISOString().replace(/[:.]/g, '-')}.${BACKUP_EXTENSION}`;

let running: Promise<number> | null = null;
// Kapanırken süren yükleme beklenir.
onShutdown(() => running);

export async function runBackup() {
  if (!backupReady()) throw new Error(pt('Backups are not set up.'));
  if (backupMisconfigured()) throw new Error(pt('The backup bucket must be different from the bucket for images.'));
  if (running) throw new Error(pt('A backup is already running.'));
  running = (async () => {
    try {
      const { body, name } = await packed();
      await store().put(name, body);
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

// ---------- Görsellerin yedeği ----------
// Veritabanı yedeği görsellerin kendisini taşımaz. Yedek deposu ayrı bir S3 bucket'ıysa (sunucudan bağımsız bir yer)
// kütüphanedeki her dosyanın özgün hâli de oraya kopyalanır: `medya/<özgün anahtar>`. Boyutlar kopyalanmaz; özgün
// dosyadan yeniden üretilir (Medya → Dosya denetimi → "Boyutları yeniden üret"). Sitenin kendi yedek deposu aynı
// diskte ya da aynı hesapta durduğu için görseller oraya kopyalanmaz.
const MEDIA_PREFIX = 'medya/';
const mediaTarget = () => {
  const t = usable() ? target() : null;
  return t?.kind === 's3' ? t.s3 : null;
};

/** Görsel yedeği açık mı ve ne kadarı kopyalandı; yedek deposu S3 değilse null. */
export function imageBackupStatus() {
  if (!mediaTarget()) return null;
  const rows = db.select({ key: schema.images.originalKey, backup: schema.images.backupKey }).from(schema.images).all();
  return { total: rows.length, done: rows.filter((r) => r.backup === r.key).length };
}

/** Henüz kopyalanmamış (ya da dosyası değişmiş) özgün dosyaları yedek deposuna yazar; her turda süre dolana kadar.
 *  Kopyalanan dosya sayısını döndürür. */
export async function backupImages(budgetMs = 25_000) {
  const c = mediaTarget();
  if (!c) return 0;
  const started = Date.now();
  const s3 = s3ClientOf(c);
  const { images } = schema;
  const rows = db.select({ id: images.id, key: images.originalKey, old: images.backupKey }).from(images).where(or(isNull(images.backupKey), ne(images.backupKey, images.originalKey))).limit(200).all();
  let done = 0;
  for (const r of rows) {
    if (Date.now() - started > budgetMs) break;
    const data = await readObject(r.key).catch(() => null);
    if (!data) continue;
    await s3.send(new PutObjectCommand({ Bucket: c.bucket, Key: MEDIA_PREFIX + r.key, Body: data, ContentType: CONTENT_TYPES[r.key.split('.').pop()!] ?? 'application/octet-stream' }));
    // Görsel bu arada yeniden değişmiş olabilir: yalnızca kopyalanan sürüm işaretlenir.
    db.update(images).set({ backupKey: r.key }).where(and(eq(images.id, r.id), eq(images.originalKey, r.key))).run();
    // Değiştirilen görselin eski sürümü yedekte yer tutmasın.
    if (r.old && r.old !== r.key) await s3.send(new DeleteObjectsCommand({ Bucket: c.bucket, Delete: { Objects: [{ Key: MEDIA_PREFIX + r.old }] } })).catch(() => undefined);
    done++;
  }
  return done;
}

/** Özgün dosyası depodan kaybolan görseli yedekten okur (bkz. images.ts regenerateImage). */
setImageRescue(async (row) => {
  const c = mediaTarget();
  if (!c || !row.backupKey) return null;
  const res = await s3ClientOf(c).send(new GetObjectCommand({ Bucket: c.bucket, Key: MEDIA_PREFIX + row.backupKey }));
  return res.Body ? await res.Body.transformToByteArray() : null;
});

/** Saatte bir bakar; son yedek 24 saatten eskiyse yenisini alır. Son yedek zamanı veritabanında durduğu için
 *  sunucu yeniden başlasa da gereksiz yedek alınmaz. Yedek uzun süre alınamazsa e-postayla haber verir. */
export async function backupTick() {
  if (!usable()) return;
  const { lastAt } = backupStatus();
  if (!lastAt || Date.now() - lastAt.getTime() >= EVERY_MS) {
    const made = await runBackup().catch((err) => console.error('[backup] failed:', err));
    if (made && Date.now() - (backupStatus().testedAt?.getTime() ?? 0) >= TEST_EVERY_MS) await testBackup().catch((err) => console.error('[backup] the last backup could not be read back:', err));
  }
  await backupImages().catch((err) => console.error('[backup] images could not be copied:', err));
  await alertIfStale().catch((err) => console.error('[backup] warning email could not be sent:', err));
}

// ---------- Geri yükleme ----------

/** Bu kurulumda kalanlar: giriş yöntemleri ve açık oturumlar (eski bir yedek panelden dışarıda bırakmasın), yedekten sonra
 *  abonelikten çıkanlar (yeniden e-posta almasınlar)… */
const KEEP_TABLES = ['passkeys', 'sessions', 'recovery_codes', 'otp_codes', 'auth_state', 'newsletter_suppressions'];
/** …yedeğin nereye gittiği, panelin adresi, API anahtarları, webhook'lar (iptal edilmiş bir anahtar geri gelmesin) ve giriş ayarları. */
const keepSetting = (key: string) => key.startsWith('backup') || ['adminPath', 'apiKeys', 'webhooks', 'adminUsername', 'adminPassword', 'loginEmailCode', 'loginPasskeyOnly', 'loginSecondStep', 'loginTotp', 'secretMark', 'secretChangedAt', 'newsletterStopKey'].includes(key) || key.startsWith('passwordLeak');
const lastMigration = () => Number((sqlite.prepare('select max(created_at) as at from __drizzle_migrations').get() as { at: number | null }).at ?? 0);

/** Yedek alındıktan sonra gitmiş olabilecek duyurular ve bültenler yeniden gönderilmesin. */
function muteOldSends() {
  const now = Math.floor(Date.now() / 1000);
  const run = (sql: string, ...args: unknown[]) => void sqlite.prepare(sql).run(...args);
  run("update posts set announce = 0 where announce = 1 and notified_at is null and status = 'published' and published_at <= ?", now);
  run("delete from newsletter_issues where kind = 'digest' and status = 'draft'");
  run('update newsletter_issues set send_at = null where send_at is not null');
  run("update newsletter_issues set status = 'sent', finished_at = ? where status in ('sending', 'paused')", now);
  dropSuppressedSubscribers();
  run("update posts set live_at = published_at where live_at is null and status = 'published' and published_at <= ?", now);
  run('delete from outbox');
  setSetting('goLiveCheckedAt', String(Date.now()));
}

/** Veritabanını yedektekiyle değiştirir. Önce şimdiki durumun yedeği alınır; yükleme ya da göçler başarısız olursa eski
 *  içerik geri konur. Dosyalar (görseller) yedekte değildir, oldukları yerde kalırlar. */
export async function restoreBackup(file: Uint8Array, password?: string) {
  if (running) throw new UserError(pt('A backup is already running.'));
  const data = unlock(file, password);
  let portable: Uint8Array;
  try {
    portable = toPortable(data);
  } catch (err) {
    throw new UserError(pt('This file is not a backup that can be restored. {message}', { message: (err as Error).message }));
  }
  // Yedekleme kurulu değilse (ya da deposuna ulaşılamıyorsa) sitenin kendi deposuna yazılır.
  if (usable()) await runBackup();
  else if (ownBackupStore()) {
    const { body, name } = await packed();
    await ownBackupStore()!.put(name, body);
  }
  else throw new UserError(pt('Set up backups first: the current state is backed up before restoring.'));

  const current = dumpDatabase(sqlite as never);
  const ours = lastMigration();
  const kept = KEEP_TABLES.map((t) => ({ t, rows: sqlite.prepare(`select * from ${t}`).all() as Record<string, unknown>[] }));
  const settings = (sqlite.prepare('select key, value from settings').all() as { key: string; value: string }[]).filter((s) => keepSetting(s.key));
  const problem = new UserError(pt('This backup was made by a newer version of the software. Update the site first.'));
  try {
    replaceDatabase(sqlite as never, portable, () => {
      for (const t of ['posts', 'settings', '__drizzle_migrations']) sqlite.prepare(`select count(*) from ${t}`).get();
      if (lastMigration() > ours) throw problem;
    });
  } catch (err) {
    if (err === problem) throw err;
    throw new UserError(pt('This file is not a backup that can be restored. {message}', { message: (err as Error).message }));
  }
  try {
    migrateDatabase(sqlite);
    sqlite.transaction(() => {
      for (const { t, rows } of kept) {
        sqlite.prepare(`delete from ${t}`).run();
        for (const r of rows) sqlite.prepare(`insert into ${t} (${Object.keys(r).map((c) => `"${c}"`).join(', ')}) values (${Object.keys(r).map(() => '?').join(', ')})`).run(...Object.values(r));
      }
      for (const { key } of (sqlite.prepare('select key from settings').all() as { key: string }[]).filter((s) => keepSetting(s.key))) sqlite.prepare('delete from settings where key = ?').run(key);
      for (const s of settings) sqlite.prepare('insert into settings (key, value) values (?, ?)').run(s.key, s.value);
      muteOldSends();
    })();
  } catch (err) {
    console.error('[restore] could not be completed; the previous content is put back:', err);
    replaceDatabase(sqlite as never, current, () => {});
    throw new UserError(pt('The backup could not be restored; the site was left as it was. {message}', { message: (err as Error).message }), 500);
  } finally {
    // Veritabanı yerinde değişti: kayıtta tazelenen bellek kopyaları (kategoriler, yönlendirmeler, diller) eski içeriği
    // göstermesin. Damgaya bağlı önbellekler (ayarlar, modüller) kendiliğinden tazelenir.
    clearRenderCache();
    forgetPostCategories();
    forgetRedirects();
    refreshLanguages();
  }
}
