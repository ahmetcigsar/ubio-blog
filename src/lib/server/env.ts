import { existsSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
// Çalışma zamanı ortam değişkenleri. Geliştirmede .env dosyası elle yüklenir;
// üretimde değerler Dokploy'un ortam değişkenlerinden gelir.
// Testlerde .env okunmaz: sonuçlar geliştiricinin kendi ayarlarına göre değişmesin (CI'da da dosya yoktur).
if (import.meta.env.DEV && !process.env.VITEST) {
  try {
    process.loadEnvFile();
  } catch {
    // .env yoksa varsayılanlarla devam edilir.
  }
}

const e = process.env;

/** Veritabanı dosyası: DATABASE_PATH, yoksa ./data/site.db. Dosya henüz yokken yanında önceki adla (ahmet.db)
 *  bir veritabanı duruyorsa o açılır: ad değişikliği var olan bir kurulumu boş veritabanıyla açmaz.
 *  Aynı kural scripts/start.mjs'te de vardır (göçler sunucudan önce orada uygulanır). */
function databasePath() {
  const file = e.DATABASE_PATH?.trim() || './data/site.db';
  const old = join(dirname(file), 'ahmet.db');
  return basename(file) === 'site.db' && !existsSync(file) && existsSync(old) ? old : file;
}

function siteUrl() {
  const raw = e.SITE_URL?.trim();
  if (!raw) {
    if (import.meta.env.DEV) return 'http://localhost:4321';
    throw new Error('SITE_URL is not set. Set the site’s address (e.g. SITE_URL=https://example.com).');
  }
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new Error(`SITE_URL is not a valid address: ${raw}`);
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('SITE_URL must start with http:// or https://.');
  // Yalnızca köken: sondaki / ve yol atılır.
  return u.origin;
}

const str = (v: string | undefined) => (v && v.trim() ? v.trim() : undefined);

export const env = {
  dev: import.meta.env.DEV,
  /** Sitenin herkese açık adresi. Üretimde zorunludur: canonical, site haritası, e-posta bağlantıları, passkey ve
   *  köken denetimi buna göre çalışır. */
  siteUrl: siteUrl(),
  databasePath: databasePath(),
  appSecret: str(e.APP_SECRET) ?? (import.meta.env.DEV ? 'dev-secret' : ''),
  /** APP_SECRET değiştirilirken önceki değeri: şifreli anahtarlar açılışta yeni anahtara geçirilir (bkz. secret-rotation). */
  appSecretOld: str(e.APP_SECRET_OLD),
  /** Cloudflare kurulumunun ürettiği tek kullanımlık kurulum belirteci: `<bitiş anı>.<rastgele>` (bkz. scripts/cloudflare.mjs). */
  setupToken: str(e.SETUP_TOKEN),
  adminEmail: str(e.ADMIN_EMAIL)?.toLowerCase(),
  /** Yerel depolamanın klasörü; boşsa veritabanının yanındaki `media` (bkz. platform/node/files). */
  mediaDir: str(e.MEDIA_DIR),
  /** S3 uyumlu depolama (R2, Backblaze, MinIO, AWS…). Eski R2_* adları da okunur: uç nokta hesap kimliğinden çıkarılır.
   *  Tanımlıysa paneldeki depolama seçimi kilitlenir. */
  s3: {
    endpoint: str(e.S3_ENDPOINT) ?? (str(e.R2_ACCOUNT_ID) ? `https://${str(e.R2_ACCOUNT_ID)}.r2.cloudflarestorage.com` : undefined),
    region: str(e.S3_REGION),
    accessKeyId: str(e.S3_ACCESS_KEY_ID) ?? str(e.R2_ACCESS_KEY_ID),
    secretAccessKey: str(e.S3_SECRET_ACCESS_KEY) ?? str(e.R2_SECRET_ACCESS_KEY),
    bucket: str(e.S3_BUCKET) ?? str(e.R2_BUCKET),
    baseUrl: str(e.MEDIA_BASE_URL)?.replace(/\/$/, ''),
    pathStyle: e.S3_FORCE_PATH_STYLE === '1',
    /** Yedekler için ayrı, herkese kapalı bucket. */
    backupBucket: str(e.S3_BACKUP_BUCKET) ?? str(e.R2_BACKUP_BUCKET),
  },
  /** Bu ayarlardan önceki kurulum (R2_ACCOUNT_ID ile): görsel boyutları seçilmediyse Cloudflare ile üretilmeye devam eder. */
  legacyR2: Boolean(str(e.R2_ACCOUNT_ID)),
  /** Görsel boyutları: `sharp` (sunucuda) ya da `cloudflare` (görsel dönüştürme). Boşsa panelden seçilir. */
  imageEngine: (str(e.IMAGE_ENGINE) === 'sharp' || str(e.IMAGE_ENGINE) === 'cloudflare' ? str(e.IMAGE_ENGINE) : undefined) as 'sharp' | 'cloudflare' | undefined,
  /** Genel SMTP. SMTP_HOST tanımlıysa paneldeki e-posta ayarı kilitlenir. */
  smtp: {
    host: str(e.SMTP_HOST),
    port: str(e.SMTP_PORT) ? Number(e.SMTP_PORT) : undefined,
    secure: str(e.SMTP_SECURE) ? e.SMTP_SECURE === '1' || e.SMTP_SECURE === 'true' : undefined,
    user: str(e.SMTP_USER),
    pass: str(e.SMTP_PASS),
  },
  email: {
    /** Cloudflare Email Service belirteci (eski ad; SMTP_HOST yoksa Cloudflare'in SMTP ucu kullanılır). */
    token: str(e.CF_EMAIL_API_TOKEN),
    from: str(e.EMAIL_FROM),
  },
  turnstile: {
    siteKey: str(e.TURNSTILE_SITE_KEY),
    secretKey: str(e.TURNSTILE_SECRET_KEY),
    /** Üretimde anahtarlar yoksa formlar kapanır; Turnstile'sız çalışmak bilerek seçilmelidir (TURNSTILE_OFF=1). */
    off: e.TURNSTILE_OFF === '1',
  },
  // İçerik kaynakları, yapay zekâ, Search Console, PageSpeed ve istatistik anahtarları panelden de girilebilir: bkz. keys.ts.
};

/** Sitenin alan adı (e-posta konuları, panel başlığı): ornek.com */
export const siteHost = new URL(env.siteUrl).host;

if (!env.dev && !env.appSecret) {
  throw new Error('APP_SECRET is not set.');
}
