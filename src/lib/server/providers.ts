// Altyapı sağlayıcıları: depolama, görsel boyutları, e-posta ve bot koruması.
// Her parçanın dış hesap gerektirmeyen bir varsayılanı vardır (yerel disk, sunucuda boyutlandırma, genel SMTP,
// bal küpü + hız sınırı); Cloudflare (R2, görsel dönüştürme, Email Service, Turnstile) isteğe bağlı seçenektir.
//
// Ayarın kaynağı, sırasıyla:
//   1. Ortam değişkeni: tanımlıysa o geçerlidir ve paneldeki alan kilitli görünür.
//   2. Panel (Sistem → Entegrasyonlar): `settings` tablosunda `providers` anahtarında JSON; gizli anahtarlar
//      APP_SECRET'ten türetilen anahtarla şifrelenir (yedeğin içinde düz durmasınlar).
//   3. Varsayılan.
import { pt } from '../pt';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { filesLocation } from '@platform/files';
import { getSettings, setSetting } from './content';
import { env } from './env';
import { UserError } from './http';

export class ProviderError extends UserError {}

export type Source = 'env' | 'panel' | 'default';

// ---------- Gizli değerler ----------

const keyFrom = (secret: string) => createHash('sha256').update(`providers:${secret}`).digest();
const ENC = 'enc:v1:';

/** AES-256-GCM. Çıktı: enc:v1:<iv>.<etiket>.<şifreli metin> (base64url). */
export function encryptSecret(plain: string) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', keyFrom(env.appSecret), iv);
  const body = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return ENC + [iv, c.getAuthTag(), body].map((b) => b.toString('base64url')).join('.');
}

function decryptWith(secret: string, stored: string) {
  try {
    const [iv, tag, body] = stored.slice(ENC.length).split('.').map((p) => Buffer.from(p, 'base64url'));
    const d = createDecipheriv('aes-256-gcm', keyFrom(secret), iv!, { authTagLength: 16 });
    d.setAuthTag(tag!);
    return Buffer.concat([d.update(body!), d.final()]).toString('utf8');
  } catch {
    return null;
  }
}
/** Çözülemeyen değer (APP_SECRET değişmiş ya da bozuk kayıt) boş sayılır: ayar "eksik" görünür, site çökmez. */
export function decryptSecret(stored: string | undefined | null) {
  if (!stored?.startsWith(ENC)) return '';
  return decryptWith(env.appSecret, stored) ?? (env.appSecretOld ? decryptWith(env.appSecretOld, stored) : null) ?? '';
}
/** Metindeki (ayar satırı) önceki anahtarla şifrelenmiş değerleri yeni anahtarla yeniden şifreler. */
export const reencrypt = (text: string) =>
  text.replace(/enc:v1:[\w-]+\.[\w-]+\.[\w-]*/g, (v) => {
    if (!env.appSecretOld || decryptWith(env.appSecret, v) !== null) return v;
    const plain = decryptWith(env.appSecretOld, v);
    return plain === null ? v : encryptSecret(plain);
  });

/** Panelde gösterilecek ipucu: yalnızca son dört karakter. */
export const secretHint = (plain: string) => (plain ? `••••${plain.slice(-4)}` : '');

// ---------- Paneldeki kayıt ----------

export interface S3Settings {
  endpoint: string;
  region: string;
  bucket: string;
  /** Dosyaların herkese açık adresi (bucket'a bağlı alan adı). */
  baseUrl: string;
  accessKeyId: string;
  /** Şifreli. */
  secret: string;
  /** MinIO gibi sunucular için: bucket adı alan adında değil yolda. */
  pathStyle: boolean;
}

interface Stored {
  storage?: { kind: 'local' | 's3'; s3?: S3Settings };
  /** Depolama değişikliği: dosyalar kopyalanana kadar eski depo etkin kalır (bkz. storage-move). */
  storageNext?: { kind: 'local' | 's3'; s3?: S3Settings };
  images?: 'sharp' | 'cloudflare';
  mail?: { host: string; port: number; secure: boolean; user: string; pass: string; from: string };
  captcha?: { kind: 'none' | 'turnstile'; siteKey?: string; secret?: string };
}

let parsed: { raw: string | undefined; value: Stored } | undefined;
function stored(): Stored {
  const raw = getSettings().providers;
  if (parsed && parsed.raw === raw) return parsed.value;
  let value: Stored = {};
  try {
    const v = raw ? JSON.parse(raw) : {};
    if (v && typeof v === 'object') value = v as Stored;
  } catch {
    // Bozuk kayıt: varsayılanlarla devam edilir.
  }
  parsed = { raw, value };
  return value;
}
function save(next: Stored) {
  setSetting('providers', JSON.stringify(next));
  parsed = undefined;
}

// ---------- Depolama ----------

export type StorageConfig =
  | { kind: 'local'; dir: string }
  | { kind: 's3'; endpoint: string; region: string; bucket: string; baseUrl: string; accessKeyId: string; secretAccessKey: string; pathStyle: boolean };

const clean = (u: string | undefined) => (u ?? '').trim().replace(/\/$/, '');
const envS3 = (): StorageConfig | null => {
  const e = env.s3;
  if (!e.accessKeyId && !e.secretAccessKey && !e.bucket) return null;
  return { kind: 's3', endpoint: clean(e.endpoint), region: e.region || 'auto', bucket: e.bucket ?? '', baseUrl: clean(e.baseUrl), accessKeyId: e.accessKeyId ?? '', secretAccessKey: e.secretAccessKey ?? '', pathStyle: e.pathStyle };
};
const fromStored = (s: Stored['storage']): StorageConfig =>
  s?.kind === 's3' && s.s3
    ? { kind: 's3', endpoint: clean(s.s3.endpoint), region: s.s3.region || 'auto', bucket: s.s3.bucket, baseUrl: clean(s.s3.baseUrl), accessKeyId: s.s3.accessKeyId, secretAccessKey: decryptSecret(s.s3.secret), pathStyle: Boolean(s.s3.pathStyle) }
    : { kind: 'local', dir: filesLocation() };

export const s3Complete = (c: StorageConfig) => c.kind === 's3' && Boolean(c.endpoint && c.bucket && c.baseUrl && c.accessKeyId && c.secretAccessKey);

/** Etkin depo ve ayarın nereden geldiği. Ortamdaki S3 ayarı eksikse `ready` yanlıştır (yüklemeler hata verir):
 *  yarım ayarla sessizce yerel diske yazmak, sonradan kaybolan görseller demektir. */
export function storageConfig(): { config: StorageConfig; source: Source; ready: boolean } {
  const fromEnv = envS3();
  if (fromEnv) return { config: fromEnv, source: 'env', ready: s3Complete(fromEnv) };
  const s = stored().storage;
  const config = fromStored(s);
  return { config, source: s ? 'panel' : 'default', ready: config.kind === 'local' || s3Complete(config) };
}

/** Panelden seçilmiş ama dosyaları henüz taşınmamış depo. */
export function pendingStorage(): StorageConfig | null {
  const n = stored().storageNext;
  return n && !envS3() ? fromStored(n) : null;
}

export interface StorageInput { kind: 'local' | 's3'; endpoint?: string; region?: string; bucket?: string; baseUrl?: string; accessKeyId?: string; secretAccessKey?: string; pathStyle?: boolean }

const sameStorage = (a: StorageConfig, b: StorageConfig) =>
  a.kind === 'local' || b.kind === 'local' ? a.kind === b.kind : a.endpoint === b.endpoint && a.bucket === b.bucket;

/** Paneldeki depolama seçimini doğrular ve "sıradaki depo" olarak kaydeder; etkinleşmesi dosyalar kopyalandıktan
 *  sonradır. Gizli anahtar boş gelirse (alan değiştirilmedi) kayıtlı olan korunur. Aynı depo yeniden seçildiyse
 *  (yalnızca adres ya da anahtar değişti) taşıma gerekmez: `moved` yanlış döner ve ayar hemen geçerlidir. */
export function chooseStorage(input: StorageInput): { moved: boolean } {
  if (envS3()) throw new ProviderError(pt('Storage is set through environment variables; it cannot be changed from the panel.'));
  const cur = stored();
  let next: NonNullable<Stored['storage']>;
  if (input.kind === 's3') {
    const prev = cur.storageNext?.s3 ?? cur.storage?.s3;
    const s3: S3Settings = {
      endpoint: clean(input.endpoint),
      region: (input.region ?? '').trim() || 'auto',
      bucket: (input.bucket ?? '').trim(),
      baseUrl: clean(input.baseUrl),
      accessKeyId: (input.accessKeyId ?? '').trim(),
      secret: input.secretAccessKey?.trim() ? encryptSecret(input.secretAccessKey.trim()) : prev?.secret ?? '',
      pathStyle: Boolean(input.pathStyle),
    };
    if (!/^https:\/\/[^\s/]+/.test(s3.endpoint) && !(env.dev && /^http:\/\//.test(s3.endpoint))) throw new ProviderError(pt('The endpoint must be an address starting with https://.'));
    if (!/^https?:\/\/[^\s/]+/.test(s3.baseUrl)) throw new ProviderError(pt('The public address must start with http(s)://.'));
    if (!s3.bucket || !s3.accessKeyId || !decryptSecret(s3.secret)) throw new ProviderError(pt('The bucket name, access key and secret key are required.'));
    next = { kind: 's3', s3 };
  } else if (input.kind === 'local') next = { kind: 'local' };
  else throw new ProviderError(pt('Invalid storage type.'));

  const active = fromStored(cur.storage);
  if (sameStorage(active, fromStored(next))) {
    const { storageNext: _drop, ...rest } = cur;
    save({ ...rest, storage: next });
    return { moved: false };
  }
  save({ ...cur, storageNext: next });
  return { moved: true };
}

/** Dosyalar kopyalandı: sıradaki depo etkin olur. */
export function activatePendingStorage() {
  const { storageNext, ...rest } = stored();
  if (storageNext) save({ ...rest, storage: storageNext });
}
export function cancelPendingStorage() {
  const { storageNext: _drop, ...rest } = stored();
  save(rest);
}

// ---------- Görsel boyutları ----------

export type ImageEngine = 'sharp' | 'cloudflare';

/** `cloudflare`: boyutlar deponun alan adındaki /cdn-cgi/image/ adresinden istenir (alan adı Cloudflare'de olmalı ve
 *  dönüştürme açık olmalı). Yerel depoda her zaman sunucuda üretilir. Bu ayardan önceki kurulumlar (R2_ACCOUNT_ID
 *  tanımlı, seçim yapılmamış) Cloudflare ile çalışmaya devam eder. */
export function imageEngine(): { engine: ImageEngine; source: Source } {
  if (storageConfig().config.kind === 'local') return { engine: 'sharp', source: env.imageEngine ? 'env' : 'default' };
  if (env.imageEngine) return { engine: env.imageEngine, source: 'env' };
  const s = stored().images;
  if (s) return { engine: s, source: 'panel' };
  return { engine: env.legacyR2 ? 'cloudflare' : 'sharp', source: 'default' };
}
export function chooseImageEngine(engine: string) {
  if (env.imageEngine) throw new ProviderError(pt('Image resizing is set through an environment variable; it cannot be changed from the panel.'));
  if (engine !== 'sharp' && engine !== 'cloudflare') throw new ProviderError(pt('Invalid choice.'));
  save({ ...stored(), images: engine });
}

// ---------- E-posta ----------

export interface MailConfig { host: string; port: number; secure: boolean; user: string; pass: string; from: string }

export const CLOUDFLARE_SMTP = { host: 'smtp.mx.cloudflare.net', port: 465, secure: true, user: 'api_token' };

function envMail(): MailConfig | null {
  const m = env.smtp;
  if (m.host) return { host: m.host, port: m.port ?? (m.secure === false ? 587 : 465), secure: m.secure ?? (m.port ? m.port === 465 : true), user: m.user ?? '', pass: m.pass ?? '', from: env.email.from ?? '' };
  // Önceki kurulumlar: yalnızca Cloudflare Email Service belirteci.
  if (env.email.token) return { ...CLOUDFLARE_SMTP, pass: env.email.token, from: env.email.from ?? '' };
  return null;
}

export function mailConfig(): { config: MailConfig | null; source: Source; ready: boolean } {
  const fromEnv = envMail();
  if (fromEnv) return { config: fromEnv, source: 'env', ready: Boolean(fromEnv.from) };
  const s = stored().mail;
  if (s?.host) {
    const config = { host: s.host, port: s.port, secure: s.secure, user: s.user, pass: decryptSecret(s.pass), from: s.from };
    return { config, source: 'panel', ready: Boolean(config.from) };
  }
  return { config: null, source: 'default', ready: false };
}
export const mailReady = () => mailConfig().ready;
/** Gönderen adresi (Ad <adres> biçiminde olabilir). */
export const mailFrom = () => mailConfig().config?.from || null;

export interface MailInput { host?: string; port?: number | string; secure?: boolean; user?: string; pass?: string; from?: string }
/** `host` boşsa paneldeki e-posta ayarı kaldırılır. Parola boş gelirse kayıtlı olan korunur. */
export function chooseMail(input: MailInput) {
  if (envMail()) throw new ProviderError(pt('Email is set through environment variables; it cannot be changed from the panel.'));
  const cur = stored();
  const host = (input.host ?? '').trim().toLowerCase();
  if (!host) {
    const { mail: _drop, ...rest } = cur;
    save(rest);
    return;
  }
  const port = Math.round(Number(input.port));
  const from = (input.from ?? '').trim();
  if (!/^[a-z0-9.-]+$/.test(host)) throw new ProviderError(pt('The SMTP server must be a domain name (e.g. smtp.example.com).'));
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new ProviderError(pt('The port must be between 1 and 65535.'));
  if (!/^[^\s<>]+@[^\s<>]+\.[^\s<>]+$/.test(from.match(/<([^>]+)>/)?.[1] ?? from)) throw new ProviderError(pt('The sender must be a valid email address (e.g. Name <hello@example.com>).'));
  const pass = input.pass ? encryptSecret(input.pass) : cur.mail?.host === host ? cur.mail.pass : '';
  save({ ...cur, mail: { host, port, secure: input.secure ?? port === 465, user: (input.user ?? '').trim(), pass, from } });
}

// ---------- Bot koruması ----------

/** on: Turnstile doğrulanır · off: bal küpü ve hız sınırıyla yetinilir (bilerek seçilmiş ya da geliştirme)
 *  · missing: hiçbir seçim yapılmamış; üretimde formlar kapalıdır (bot koruması olmadan sessizce açık kalmasın). */
export function captchaConfig(): { mode: 'on' | 'off' | 'missing'; siteKey: string | null; secretKey: string | null; source: Source } {
  const t = env.turnstile;
  if (t.secretKey && t.siteKey) return { mode: 'on', siteKey: t.siteKey, secretKey: t.secretKey, source: 'env' };
  if (t.off) return { mode: 'off', siteKey: null, secretKey: null, source: 'env' };
  const s = stored().captcha;
  if (s?.kind === 'turnstile' && s.siteKey && decryptSecret(s.secret)) return { mode: 'on', siteKey: s.siteKey, secretKey: decryptSecret(s.secret), source: 'panel' };
  if (s?.kind === 'none') return { mode: 'off', siteKey: null, secretKey: null, source: 'panel' };
  return { mode: env.dev ? 'off' : 'missing', siteKey: null, secretKey: null, source: 'default' };
}
export function chooseCaptcha(input: { kind?: string; siteKey?: string; secretKey?: string }) {
  if (captchaConfig().source === 'env') throw new ProviderError(pt('Bot protection is set through environment variables; it cannot be changed from the panel.'));
  const cur = stored();
  if (input.kind === 'none') return save({ ...cur, captcha: { kind: 'none' } });
  if (input.kind !== 'turnstile') throw new ProviderError(pt('Invalid choice.'));
  const siteKey = (input.siteKey ?? '').trim();
  const secret = input.secretKey?.trim() ? encryptSecret(input.secretKey.trim()) : cur.captcha?.secret ?? '';
  if (!siteKey || !decryptSecret(secret)) throw new ProviderError(pt('The Turnstile site key and secret key are required.'));
  save({ ...cur, captcha: { kind: 'turnstile', siteKey, secret } });
}

// ---------- Panel görünümü ----------

/** Sistem → Entegrasyonlar'daki formların başlangıç değerleri: gizli anahtarlar yalnızca ipucu olarak. */
export function providerForm() {
  const st = storageConfig();
  const pending = pendingStorage();
  const shown = pending ?? st.config;
  const mail = mailConfig();
  const cap = captchaConfig();
  const img = imageEngine();
  return {
    storage: {
      source: st.source,
      locked: st.source === 'env',
      ready: st.ready,
      active: st.config.kind,
      pending: pending?.kind ?? null,
      kind: shown.kind,
      localDir: filesLocation(),
      s3: shown.kind === 's3' ? { endpoint: shown.endpoint, region: shown.region, bucket: shown.bucket, baseUrl: shown.baseUrl, accessKeyId: shown.accessKeyId, secretHint: secretHint(shown.secretAccessKey), pathStyle: shown.pathStyle } : null,
    },
    images: { engine: img.engine, source: img.source, locked: img.source === 'env' || st.config.kind === 'local' },
    mail: {
      source: mail.source,
      locked: mail.source === 'env',
      ready: mail.ready,
      host: mail.config?.host ?? '',
      port: mail.config?.port ?? 465,
      secure: mail.config?.secure ?? true,
      user: mail.config?.user ?? '',
      passHint: secretHint(mail.config?.pass ?? ''),
      from: mail.config?.from ?? '',
    },
    captcha: { source: cap.source, locked: cap.source === 'env', mode: cap.mode, siteKey: cap.siteKey ?? '', secretHint: secretHint(cap.secretKey ?? '') },
  };
}
export type ProviderForm = ReturnType<typeof providerForm>;
