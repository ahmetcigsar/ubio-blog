// Çalışma zamanı ortam değişkenleri. Geliştirmede .env dosyası elle yüklenir;
// üretimde değerler Dokploy'un ortam değişkenlerinden gelir.
if (import.meta.env.DEV) {
  try {
    process.loadEnvFile();
  } catch {
    // .env yoksa varsayılanlarla devam edilir.
  }
}

const e = process.env;
const str = (v: string | undefined) => (v && v.trim() ? v.trim() : undefined);

export const env = {
  dev: import.meta.env.DEV,
  siteUrl: (str(e.SITE_URL) ?? (import.meta.env.DEV ? 'http://localhost:4321' : 'https://ahmet.bio')).replace(/\/$/, ''),
  databasePath: str(e.DATABASE_PATH) ?? './data/ahmet.db',
  appSecret: str(e.APP_SECRET) ?? (import.meta.env.DEV ? 'dev-secret' : ''),
  adminEmail: str(e.ADMIN_EMAIL)?.toLowerCase(),
  r2: {
    accountId: str(e.R2_ACCOUNT_ID),
    accessKeyId: str(e.R2_ACCESS_KEY_ID),
    secretAccessKey: str(e.R2_SECRET_ACCESS_KEY),
    bucket: str(e.R2_BUCKET),
    baseUrl: str(e.MEDIA_BASE_URL)?.replace(/\/$/, ''),
    /** Yedekler için ayrı, herkese kapalı bucket. */
    backupBucket: str(e.R2_BACKUP_BUCKET),
  },
  email: {
    token: str(e.CF_EMAIL_API_TOKEN),
    from: str(e.EMAIL_FROM),
  },
  turnstile: {
    siteKey: str(e.TURNSTILE_SITE_KEY),
    secretKey: str(e.TURNSTILE_SECRET_KEY),
    /** Üretimde anahtarlar yoksa formlar kapanır; Turnstile'sız çalışmak bilerek seçilmelidir (TURNSTILE_OFF=1). */
    off: e.TURNSTILE_OFF === '1',
  },
  tmdbKey: str(e.TMDB_API_KEY),
  spotify: { id: str(e.SPOTIFY_CLIENT_ID), secret: str(e.SPOTIFY_CLIENT_SECRET) },
  youtubeKey: str(e.YOUTUBE_API_KEY),
  /** Paneldeki yapay zekâ yardımı (çeviri, öneriler, alt metin). Sağlayıcı Modüller → Yapay zekâ yardımı'ndan seçilir;
   *  hiçbir anahtar yoksa düğmeler görünmez. Model adları isteğe bağlıdır (boşsa ai-providers'taki varsayılan). */
  ai: {
    claude: { key: str(e.ANTHROPIC_API_KEY), model: str(e.ANTHROPIC_MODEL) },
    openai: { key: str(e.OPENAI_API_KEY), model: str(e.OPENAI_MODEL) },
    gemini: { key: str(e.GEMINI_API_KEY), model: str(e.GEMINI_MODEL) },
  },
  /** Google Search Console için servis hesabı anahtarı (JSON ya da base64 JSON). Boşsa SEO → Search Console kapalıdır. */
  gscServiceAccount: str(e.GSC_SERVICE_ACCOUNT),
  /** Google PageSpeed Insights API anahtarı (isteğe bağlı; anahtarsız da çalışır, kota düşüktür). */
  pagespeedKey: str(e.PAGESPEED_API_KEY),
  /** Cloudflare Web Analytics belirteci (çerezsiz). Boşsa analitik betiği eklenmez. */
  analyticsToken: str(e.CF_ANALYTICS_TOKEN),
};

if (!env.dev && !env.appSecret) {
  throw new Error('APP_SECRET tanımlı değil.');
}

export const r2Ready = Boolean(
  env.r2.accountId && env.r2.accessKeyId && env.r2.secretAccessKey && env.r2.bucket && env.r2.baseUrl,
);
