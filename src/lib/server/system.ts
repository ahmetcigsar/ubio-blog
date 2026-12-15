// Sistem sayfası: entegrasyonların durumu ve tek tıkla denenmesi.
import { zoned } from '../time';
import { deleteObjects, putObject } from './storage';
import { sendEmail } from './email';
import { env, siteHost } from './env';
import { captchaConfig, imageEngine, mailConfig, storageConfig } from './providers';
import { searchSource } from './sources';
import { backupMisconfigured, backupReady, backupStatus } from './backup';
import { desc } from 'drizzle-orm';
import { statfsSync, statSync } from 'node:fs';
import { dirname } from 'node:path';
import { db, schema, sqlite } from '../../db';
import { getSettings } from './content';
import { gscAccount } from './search-console';
import { lastScan } from './seo-scan';
import { lastRun, type JobRun } from './jobs';
import { turnstileMode } from './security';
import { activeProvider, configuredProviders, pingAi, PROVIDER_INFO, providerModel } from './ai';
import { moduleOn } from './modules';

export type IntegrationKey = 'r2' | 'email' | 'turnstile' | 'tmdb' | 'spotify' | 'youtube' | 'openlibrary' | 'backup' | 'analytics' | 'ai';

export interface Integration {
  key: IntegrationKey;
  label: string;
  purpose: string;
  ready: boolean;
  /** Eksikse tanımlanması gereken ortam değişkenleri. */
  needs: string;
  testable: boolean;
  /** Sistem sayfasında altyapı (sitenin çalışması için) ve içerik kaynakları (kayıt araması) ayrı listelenir. */
  group: 'altyapi' | 'kaynak';
}

export function integrations(): Integration[] {
  return [
    { key: 'r2', label: 'Görsel depolama', purpose: storagePurpose(), ready: storageConfig().ready, needs: 'Uç nokta, bucket, erişim anahtarları ve herkese açık adres (aşağıdan ya da S3_* değişkenleriyle)', testable: true, group: 'altyapi' },
    { key: 'email', label: 'E-posta', purpose: `Giriş kodu, yorum bildirimi, bülten ve mesaj yanıtları.${mailConfig().config ? ` Sunucu: ${mailConfig().config!.host}.` : ''}`, ready: mailConfig().ready, needs: 'SMTP sunucusu ve gönderen adresi (aşağıdan ya da SMTP_* ve EMAIL_FROM ile)', testable: Boolean(env.adminEmail), group: 'altyapi' },
    { key: 'backup', label: 'Veritabanı yedeği', purpose: 'Günde bir kez ayrı ve herkese kapalı bir S3 bucket’ına. Yalnızca ortam değişkenleriyle tanımlanır.', ready: backupReady && !backupMisconfigured, needs: 'S3_ENDPOINT, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY ve S3_BACKUP_BUCKET (medya bucket’ından farklı)', testable: false, group: 'altyapi' },
    { key: 'turnstile', label: 'Bot koruması', purpose: captchaConfig().mode === 'on' ? 'Yorum, iletişim ve abonelik formlarında Cloudflare Turnstile.' : captchaConfig().mode === 'off' ? 'Formlar gizli alan (bal küpü) ve hız sınırıyla korunuyor; Turnstile kapalı.' : 'Henüz seçilmedi: üretimde yorum, iletişim ve abonelik formları kapalı.', ready: captchaConfig().mode !== 'missing', needs: 'Aşağıdan bir seçim yapın', testable: false, group: 'altyapi' },
    { key: 'tmdb', label: 'TMDB', purpose: 'Film ve dizi araması, afişler, yönetmenler.', ready: Boolean(env.tmdbKey), needs: 'TMDB_API_KEY', testable: true, group: 'kaynak' },
    { key: 'spotify', label: 'Spotify', purpose: 'Albüm ve şarkı araması, sanatçı takipçileri.', ready: Boolean(env.spotify.id && env.spotify.secret), needs: 'SPOTIFY_CLIENT_ID, SPOTIFY_CLIENT_SECRET', testable: true, group: 'kaynak' },
    { key: 'youtube', label: 'YouTube', purpose: 'Video araması ve kanal abone sayısı.', ready: Boolean(env.youtubeKey), needs: 'YOUTUBE_API_KEY', testable: true, group: 'kaynak' },
    { key: 'openlibrary', label: 'Open Library', purpose: 'Kitap araması ve kapaklar. Anahtar gerekmez.', ready: true, needs: '', testable: true, group: 'kaynak' },
    { key: 'analytics', label: 'Ziyaret istatistikleri', purpose: 'Çerezsiz Cloudflare Web Analytics.', ready: Boolean(env.analyticsToken), needs: 'CF_ANALYTICS_TOKEN', testable: false, group: 'altyapi' },
    { key: 'ai', label: 'Yapay zekâ yardımı', purpose: aiPurpose(), ready: configuredProviders().length > 0, needs: 'ANTHROPIC_API_KEY, OPENAI_API_KEY ya da GEMINI_API_KEY (en az biri)', testable: configuredProviders().length > 0, group: 'altyapi' },
  ];
}

/** Görsellerin nerede durduğu ve boyutların nasıl üretildiği. */
function storagePurpose() {
  const { config } = storageConfig();
  const where = config.kind === 'local' ? `Sunucudaki diskte (${config.dir}).` : `S3 uyumlu depoda (${config.bucket}).`;
  return `Kapak ve yazı görselleri. ${where} Boyutlar ${imageEngine().engine === 'cloudflare' ? 'Cloudflare görsel dönüştürmesiyle' : 'sunucuda'} üretilir.`;
}

/** Çeviri, öneri ve alt metin; hangi sağlayıcının kullanıldığı ve anahtarı tanımlı olanlar. */
function aiPurpose() {
  const base = 'Çeviri, özet ve SEO önerileri, alt metin, not çevirisi (Claude, ChatGPT ya da Gemini). Sağlayıcı Modüller’den seçilir.';
  const list = configuredProviders();
  if (!list.length) return base;
  const active = activeProvider()!;
  const others = list.filter((p) => p !== active).map((p) => PROVIDER_INFO[p].label);
  return `${base} Kullanılan: ${PROVIDER_INFO[active].label} (${providerModel(active)})${others.length ? `; anahtarı tanımlı diğerleri: ${others.join(', ')}` : ''}.${moduleOn('ai') ? '' : ' Modül şu an kapalı.'}`;
}

/** Entegrasyonu gerçekten çağırarak dener; süreyi ve kısa bir sonucu döndürür. */
export async function testIntegration(key: IntegrationKey): Promise<{ ok: boolean; ms: number; message: string }> {
  const started = Date.now();
  const done = (ok: boolean, message: string) => ({ ok, ms: Date.now() - started, message });
  try {
    switch (key) {
      case 'r2': {
        const k = `panel-deneme/${Date.now()}.txt`;
        await putObject(k, new TextEncoder().encode('ok'), 'text/plain');
        await deleteObjects([k], { keep: false });
        return done(true, storageConfig().config.kind === 's3' ? 'Yazma ve silme çalışıyor.' : 'Yerel diske yazma ve silme çalışıyor.');
      }
      case 'email': {
        if (!env.adminEmail) return done(false, 'ADMIN_EMAIL tanımlı değil.');
        await sendEmail({ to: env.adminEmail, subject: `Deneme e-postası · ${siteHost}`, text: 'Yönetim panelinden gönderilen deneme e-postasıdır. Bu e-postayı aldıysanız ayarlar doğru.' });
        return done(true, env.dev && !mailConfig().ready ? 'Geliştirmede sunucu günlüğüne yazıldı.' : `${env.adminEmail} adresine gönderildi.`);
      }
      case 'tmdb':
      case 'spotify':
      case 'youtube':
      case 'openlibrary': {
        const q = { tmdb: 'Stalker', spotify: 'Kind of Blue', youtube: 'Miles Davis', openlibrary: 'Invisible Cities' }[key];
        const r = await searchSource(key, q);
        return done(r.length > 0, r.length ? `“${q}” araması ${r.length} sonuç döndürdü.` : 'Arama sonuç döndürmedi.');
      }
      case 'ai': {
        // Anahtarı tanımlı her sağlayıcı ayrı ayrı denenir (Modüller'de kapalı olsa da).
        const results = await Promise.all(
          configuredProviders().map(async (p) => {
            const t = Date.now();
            try {
              const ok = await pingAi(p);
              return { ok, text: `${PROVIDER_INFO[p].label}: ${ok ? `yanıt verdi (${((Date.now() - t) / 1000).toLocaleString('tr', { maximumFractionDigits: 1 })} sn)` : 'beklenmeyen yanıt'}` };
            } catch (err) {
              return { ok: false, text: `${PROVIDER_INFO[p].label}: ${(err as Error).message}` };
            }
          }),
        );
        return done(results.length > 0 && results.every((r) => r.ok), results.map((r) => r.text).join(' · ') || 'Hiçbir anahtar tanımlı değil.');
      }
      default:
        return done(false, 'Bu entegrasyon buradan denenemez.');
    }
  } catch (err) {
    return done(false, (err as Error).message || 'Bağlantı kurulamadı.');
  }
}

// --- Ortam değişkenleri ---

export interface EnvVar { name: string; group: string; set: boolean; required?: boolean; secret?: boolean }

/** Uygulamanın okuduğu ortam değişkenleri (bkz. env.ts). Değerler hiçbir zaman gösterilmez; yalnızca tanımlı olup olmadığı. */
const ENV_VARS: { group: string; vars: { name: string; required?: boolean; secret?: boolean }[] }[] = [
  { group: 'Temel', vars: [{ name: 'SITE_URL', required: true }, { name: 'APP_SECRET', required: true, secret: true }, { name: 'ADMIN_EMAIL' }, { name: 'DATABASE_PATH' }] },
  { group: 'Görsel depolama', vars: [{ name: 'MEDIA_DIR' }, { name: 'S3_ENDPOINT' }, { name: 'S3_REGION' }, { name: 'S3_ACCESS_KEY_ID', secret: true }, { name: 'S3_SECRET_ACCESS_KEY', secret: true }, { name: 'S3_BUCKET' }, { name: 'S3_FORCE_PATH_STYLE' }, { name: 'MEDIA_BASE_URL' }, { name: 'S3_BACKUP_BUCKET' }, { name: 'IMAGE_ENGINE' }, { name: 'R2_ACCOUNT_ID' }, { name: 'R2_ACCESS_KEY_ID', secret: true }, { name: 'R2_SECRET_ACCESS_KEY', secret: true }, { name: 'R2_BUCKET' }, { name: 'R2_BACKUP_BUCKET' }] },
  { group: 'E-posta', vars: [{ name: 'SMTP_HOST' }, { name: 'SMTP_PORT' }, { name: 'SMTP_SECURE' }, { name: 'SMTP_USER' }, { name: 'SMTP_PASS', secret: true }, { name: 'EMAIL_FROM' }, { name: 'CF_EMAIL_API_TOKEN', secret: true }] },
  { group: 'Bot koruması', vars: [{ name: 'TURNSTILE_SITE_KEY' }, { name: 'TURNSTILE_SECRET_KEY', secret: true }, { name: 'TURNSTILE_OFF' }] },
  { group: 'İçerik kaynakları', vars: [{ name: 'TMDB_API_KEY', secret: true }, { name: 'SPOTIFY_CLIENT_ID' }, { name: 'SPOTIFY_CLIENT_SECRET', secret: true }, { name: 'YOUTUBE_API_KEY', secret: true }] },
  { group: 'Yapay zekâ', vars: [{ name: 'ANTHROPIC_API_KEY', secret: true }, { name: 'ANTHROPIC_MODEL' }, { name: 'OPENAI_API_KEY', secret: true }, { name: 'OPENAI_MODEL' }, { name: 'GEMINI_API_KEY', secret: true }, { name: 'GEMINI_MODEL' }] },
  { group: 'SEO ve istatistik', vars: [{ name: 'GSC_SERVICE_ACCOUNT', secret: true }, { name: 'PAGESPEED_API_KEY', secret: true }, { name: 'CF_ANALYTICS_TOKEN' }] },
  { group: 'Sürüm', vars: [{ name: 'SOURCE_COMMIT' }] },
];
/** Bu öneklerle başlayıp listede olmayan değişken büyük olasılıkla yanlış yazılmıştır ya da artık kullanılmıyordur. */
const OWN_PREFIX = /^(SITE_|APP_|ADMIN_|DATABASE_|R2_|S3_|SMTP_|IMAGE_|MEDIA_|CF_|EMAIL_|TURNSTILE_|TMDB_|SPOTIFY_|YOUTUBE_|ANTHROPIC_|OPENAI_|GEMINI_|GSC_|PAGESPEED_)/;

export function envAudit() {
  const has = (n: string) => Boolean(process.env[n]?.trim());
  const known = new Set(ENV_VARS.flatMap((g) => g.vars.map((v) => v.name)));
  const groups = ENV_VARS.map((g) => ({ group: g.group, vars: g.vars.map((v) => ({ ...v, group: g.group, set: has(v.name) })) }));
  const unknown = Object.keys(process.env).filter((k) => OWN_PREFIX.test(k) && !known.has(k)).sort();
  const all = groups.flatMap((g) => g.vars);
  return {
    groups,
    unknown,
    set: all.filter((v) => v.set).length,
    total: all.length,
    // Geliştirmede zorunlular varsayılanla çalışır; eksik sayılmaz.
    missingRequired: env.dev ? [] : all.filter((v) => v.required && !v.set).map((v) => v.name),
  };
}

// --- Zamanlanmış işler ---

export type JobState = 'ok' | 'error' | 'late' | 'waiting' | 'off';
export interface JobInfo { key: string; label: string; purpose: string; every: string; state: JobState; lastAt: number | null; nextAt: number | null; note: string | null }

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY_MS = 24 * HOUR;

/** Sunucudaki arka plan işleri: son çalışma, sonuç ve tahmini sıradaki çalışma. Seyrek işler son çalışmalarını
 *  ayarlardan, sık işler bellekteki kayıttan (jobs.ts) okunur. Geliştirmede çoğu iş çalışmaz. */
export function jobsOverview(): JobInfo[] {
  const s = getSettings();
  const num = (v: string | undefined) => (Number(v) > 0 ? Number(v) : null);
  const mem = (r: JobRun | null) => ({ lastAt: r?.at ?? null, error: r && !r.ok ? r.error ?? 'Hata' : null });
  const backup = backupStatus();
  const scoreDay = db.select({ day: schema.seoScores.day }).from(schema.seoScores).orderBy(desc(schema.seoScores.day)).limit(1).get()?.day;
  const scan = lastScan();

  const defs: { key: string; label: string; purpose: string; everyMs: number; every: string; on: boolean; offWhy?: string; lastAt: number | null; error?: string | null }[] = [
    { key: 'yedek', label: 'Veritabanı yedeği', purpose: 'Günlük yedek; 26 saati geçerse e-posta uyarısı.', everyMs: DAY_MS, every: 'Günde bir',
      on: !env.dev && backupReady && !backupMisconfigured, offWhy: env.dev ? 'Geliştirmede çalışmaz' : 'Yedek kurulu değil',
      lastAt: backup.lastAt?.getTime() ?? null, error: backup.lastError },
    { key: 'bulten', label: 'E-bülten kuyruğu', purpose: 'Duyurular, zamanlanmış bültenler ve yarım kalan gönderimler.', everyMs: 5 * MIN, every: '5 dakikada bir',
      on: true, ...mem(lastRun('bulten')) },
    { key: 'yayin', label: 'Zamanlı yayın', purpose: 'Saati gelen yazıları arama motorlarına ve bahsedilenlere bildirir.', everyMs: 5 * MIN, every: '5 dakikada bir',
      on: true, ...mem(lastRun('yayin')) },
    { key: 'cop', label: 'Çöp ve saklama süreleri', purpose: 'Süresi dolan çöpü ve eski kayıtları siler.', everyMs: HOUR, every: 'Saatte bir',
      on: true, ...mem(lastRun('cop')) },
    { key: 'takipci', label: 'Takipçi sayıları', purpose: 'Bağlantılardaki sosyal hesapların takipçileri.', everyMs: DAY_MS, every: 'Günde bir',
      on: !env.dev, offWhy: 'Geliştirmede çalışmaz', lastAt: num(s.followersLastRun) },
    { key: 'gsc', label: 'Search Console', purpose: 'Arama sorguları ve dizin durumu.', everyMs: 12 * HOUR, every: '12 saatte bir',
      on: !env.dev && Boolean(gscAccount()), offWhy: env.dev ? 'Geliştirmede çalışmaz' : 'Bağlı değil', lastAt: num(s.gscLastRun), error: s.gscLastError || null },
    { key: 'seo-puan', label: 'SEO puanı', purpose: 'Günlük site puanı (SEO grafiği için).', everyMs: DAY_MS, every: 'Günde bir',
      on: !env.dev, offWhy: 'Geliştirmede çalışmaz', lastAt: scoreDay ? zoned(`${scoreDay}T00:00:00`).getTime() : null },
    { key: 'seo-tarama', label: 'SEO taraması ve rapor', purpose: 'Haftalık site taraması, hız ölçümü ve rapor e-postası.', everyMs: 7 * DAY_MS, every: 'Haftada bir',
      on: !env.dev && moduleOn('seo'), offWhy: env.dev ? 'Geliştirmede çalışmaz' : 'SEO modülü kapalı', lastAt: scan ? new Date(scan.at).getTime() : null },
  ];

  const now = Date.now();
  return defs.map((d) => {
    // Gecikme payı: sık işlerde iki tur, seyreklerde aralığın yarısı (en az bir saat).
    const grace = d.everyMs <= HOUR ? d.everyMs * 2 : Math.max(HOUR, d.everyMs / 2);
    const state: JobState = !d.on ? 'off' : d.error ? 'error' : !d.lastAt ? 'waiting' : now - d.lastAt > d.everyMs + grace ? 'late' : 'ok';
    return {
      key: d.key, label: d.label, purpose: d.purpose, every: d.every, state, lastAt: d.lastAt,
      // Henüz hiç çalışmamış iş sunucu açıldıktan birkaç dakika sonra çalışır: tahmin verilmez.
      nextAt: d.on && d.lastAt ? Math.max(now, d.lastAt + d.everyMs) : null,
      note: !d.on ? d.offWhy ?? null : d.error ?? null,
    };
  });
}

// --- Disk ve veritabanı ---

/** Veri klasörünün diski, veritabanı ve WAL dosyası boyutu, geri kazanılabilir boş sayfalar. */
export function storageHealth() {
  const file = env.databasePath;
  const size = (p: string) => {
    try {
      return statSync(p).size;
    } catch {
      return 0;
    }
  };
  let disk: { free: number; total: number } | null = null;
  try {
    const st = statfsSync(dirname(file));
    disk = { free: st.bavail * st.bsize, total: st.blocks * st.bsize };
  } catch {
    disk = null;
  }
  const pageSize = sqlite.pragma('page_size', { simple: true }) as number;
  const freePages = sqlite.pragma('freelist_count', { simple: true }) as number;
  return { disk, db: size(file), wal: size(`${file}-wal`), reclaimable: freePages * pageSize };
}

/** Hızlı bütünlük denetimi: "ok" ya da bulunan ilk sorunlar. */
export function checkIntegrity() {
  const rows = sqlite.pragma('quick_check(20)') as { quick_check: string }[];
  const problems = rows.map((r) => r.quick_check).filter((v) => v !== 'ok');
  return { ok: problems.length === 0, problems };
}

/** Bakım: WAL dosyası ana dosyaya işlenip kısaltılır, boş sayfalar geri kazanılır, sorgu planlayıcı istatistikleri
 *  güncellenir. Küçük veritabanında bir iki saniye sürer; bu sırada yazmalar bekler. */
export function compactDatabase() {
  const before = storageHealth();
  sqlite.pragma('wal_checkpoint(TRUNCATE)');
  sqlite.exec('VACUUM');
  sqlite.pragma('wal_checkpoint(TRUNCATE)');
  sqlite.pragma('optimize');
  const after = storageHealth();
  return { saved: Math.max(0, before.db + before.wal - (after.db + after.wal)), size: after.db };
}

// --- Sürüm ---

declare const __BUILD__: { version?: string; commit: string | null; at: string };

/** Derlemenin sürüm numarası, commit'i ve zamanı (astro.config'te yazılır) ile sürecin başlama zamanı. */
export function versionInfo() {
  const build = typeof __BUILD__ === 'undefined' ? { version: undefined, commit: null, at: null } : __BUILD__;
  const commit = build.commit || process.env.SOURCE_COMMIT?.trim() || null;
  return {
    /** package.json'daki sürüm numarası (0.1.0); derleme bilgisi yoksa null. */
    number: build.version || null,
    commit,
    short: commit ? commit.slice(0, 7) : null,
    url: commit ? `https://github.com/ahmetcigsar/ahmet-bio/commit/${commit}` : null,
    builtAt: build.at ? new Date(build.at) : null,
    startedAt: new Date(Date.now() - process.uptime() * 1000),
    node: process.versions.node,
  };
}
