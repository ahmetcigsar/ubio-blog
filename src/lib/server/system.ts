// Sistem sayfası: entegrasyonların durumu ve tek tıkla denenmesi.
import { panelTag, pt } from '../pt';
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
    { key: 'r2', label: pt('Image storage'), purpose: storagePurpose(), ready: storageConfig().ready, needs: pt('Endpoint, bucket, access keys and public address (below, or with the S3_* variables)'), testable: true, group: 'altyapi' },
    { key: 'email', label: pt('Email'), purpose: pt('Sign-in codes, comment notifications, newsletters and message replies.{v1}', { v1: mailConfig().config ? pt(' Server: {host}.', { host: mailConfig().config!.host }) : '' }), ready: mailConfig().ready, needs: pt('SMTP server and sender address (below, or with SMTP_* and EMAIL_FROM)'), testable: Boolean(env.adminEmail), group: 'altyapi' },
    { key: 'backup', label: pt('Database backup'), purpose: pt('Once a day to a separate, private S3 bucket. Set only through environment variables.'), ready: backupReady && !backupMisconfigured, needs: pt('S3_ENDPOINT, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY and S3_BACKUP_BUCKET (different from the media bucket)'), testable: false, group: 'altyapi' },
    { key: 'turnstile', label: pt('Bot protection'), purpose: captchaConfig().mode === 'on' ? pt('Cloudflare Turnstile on the comment, contact and sign-up forms.') : captchaConfig().mode === 'off' ? pt('Forms are protected by a hidden field (honeypot) and rate limits; Turnstile is off.') : pt('Not chosen yet: in production the comment, contact and sign-up forms are closed.'), ready: captchaConfig().mode !== 'missing', needs: pt('Make a choice below'), testable: false, group: 'altyapi' },
    { key: 'tmdb', label: 'TMDB', purpose: pt('Film and series search, posters, directors.'), ready: Boolean(env.tmdbKey), needs: 'TMDB_API_KEY', testable: true, group: 'kaynak' },
    { key: 'spotify', label: 'Spotify', purpose: pt('Album and song search, artist followers.'), ready: Boolean(env.spotify.id && env.spotify.secret), needs: 'SPOTIFY_CLIENT_ID, SPOTIFY_CLIENT_SECRET', testable: true, group: 'kaynak' },
    { key: 'youtube', label: 'YouTube', purpose: pt('Video search and channel subscriber counts.'), ready: Boolean(env.youtubeKey), needs: 'YOUTUBE_API_KEY', testable: true, group: 'kaynak' },
    { key: 'openlibrary', label: 'Open Library', purpose: pt('Book search and covers. No key needed.'), ready: true, needs: '', testable: true, group: 'kaynak' },
    { key: 'analytics', label: pt('Visit statistics'), purpose: pt('Cookieless Cloudflare Web Analytics.'), ready: Boolean(env.analyticsToken), needs: 'CF_ANALYTICS_TOKEN', testable: false, group: 'altyapi' },
    { key: 'ai', label: pt('AI assistance'), purpose: aiPurpose(), ready: configuredProviders().length > 0, needs: pt('ANTHROPIC_API_KEY, OPENAI_API_KEY or GEMINI_API_KEY (at least one)'), testable: configuredProviders().length > 0, group: 'altyapi' },
  ];
}

/** Görsellerin nerede durduğu ve boyutların nasıl üretildiği. */
function storagePurpose() {
  const { config } = storageConfig();
  const where = config.kind === 'local' ? pt('On the server’s disk ({dir}).', { dir: config.dir }) : pt('In S3-compatible storage ({bucket}).', { bucket: config.bucket });
  return pt('Cover and post images. {where} Sizes are generated {v2}.', { where, v2: imageEngine().engine === 'cloudflare' ? pt('with Cloudflare image transformations') : pt('on the server') });
}

/** Çeviri, öneri ve alt metin; hangi sağlayıcının kullanıldığı ve anahtarı tanımlı olanlar. */
function aiPurpose() {
  const base = pt('Translation, excerpt and SEO suggestions, alt text, note translation (Claude, ChatGPT or Gemini). The provider is chosen under Modules.');
  const list = configuredProviders();
  if (!list.length) return base;
  const active = activeProvider()!;
  const others = list.filter((p) => p !== active).map((p) => PROVIDER_INFO[p].label);
  return pt('{base} In use: {label} ({active}){v4}.{v5}', { base, label: PROVIDER_INFO[active].label, active: providerModel(active), v4: others.length ? pt('; others with a key: {v1}', { v1: others.join(', ') }) : '', v5: moduleOn('ai') ? '' : pt(' The module is off right now.') });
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
        return done(true, storageConfig().config.kind === 's3' ? pt('Writing and deleting work.') : pt('Writing to and deleting from the local disk work.'));
      }
      case 'email': {
        if (!env.adminEmail) return done(false, pt('ADMIN_EMAIL is not set.'));
        await sendEmail({ to: env.adminEmail, subject: pt('Test email · {siteHost}', { siteHost }), text: pt('This is a test email sent from the admin panel. If you received it, the settings are correct.') });
        return done(true, env.dev && !mailConfig().ready ? pt('In development it was written to the server log.') : pt('Sent to {adminEmail}.', { adminEmail: env.adminEmail }));
      }
      case 'tmdb':
      case 'spotify':
      case 'youtube':
      case 'openlibrary': {
        const q = { tmdb: 'Stalker', spotify: 'Kind of Blue', youtube: 'Miles Davis', openlibrary: 'Invisible Cities' }[key];
        const r = await searchSource(key, q);
        return done(r.length > 0, r.length ? pt('The search “{q}” returned {r} {r|result|results}.', { q, r: r.length }) : pt('The search returned no results.'));
      }
      case 'ai': {
        // Anahtarı tanımlı her sağlayıcı ayrı ayrı denenir (Modüller'de kapalı olsa da).
        const results = await Promise.all(
          configuredProviders().map(async (p) => {
            const t = Date.now();
            try {
              const ok = await pingAi(p);
              return { ok, text: `${PROVIDER_INFO[p].label}: ${ok ? pt('responded ({v1} s)', { v1: ((Date.now() - t) / 1000).toLocaleString(panelTag(), { maximumFractionDigits: 1 }) }) : pt('unexpected answer')}` };
            } catch (err) {
              return { ok: false, text: `${PROVIDER_INFO[p].label}: ${(err as Error).message}` };
            }
          }),
        );
        return done(results.length > 0 && results.every((r) => r.ok), results.map((r) => r.text).join(' · ') || pt('No key is set.'));
      }
      default:
        return done(false, pt('This integration cannot be tested from here.'));
    }
  } catch (err) {
    return done(false, (err as Error).message || pt('Could not connect.'));
  }
}

// --- Ortam değişkenleri ---

export interface EnvVar { name: string; group: string; set: boolean; required?: boolean; secret?: boolean }

/** Uygulamanın okuduğu ortam değişkenleri (bkz. env.ts). Değerler hiçbir zaman gösterilmez; yalnızca tanımlı olup olmadığı. */
const ENV_VARS: { group: string; vars: { name: string; required?: boolean; secret?: boolean }[] }[] = [
  { get group() { return pt('Basics'); }, vars: [{ name: 'SITE_URL', required: true }, { name: 'APP_SECRET', required: true, secret: true }, { name: 'ADMIN_EMAIL' }, { name: 'DATABASE_PATH' }] },
  { get group() { return pt('Image storage'); }, vars: [{ name: 'MEDIA_DIR' }, { name: 'S3_ENDPOINT' }, { name: 'S3_REGION' }, { name: 'S3_ACCESS_KEY_ID', secret: true }, { name: 'S3_SECRET_ACCESS_KEY', secret: true }, { name: 'S3_BUCKET' }, { name: 'S3_FORCE_PATH_STYLE' }, { name: 'MEDIA_BASE_URL' }, { name: 'S3_BACKUP_BUCKET' }, { name: 'IMAGE_ENGINE' }, { name: 'R2_ACCOUNT_ID' }, { name: 'R2_ACCESS_KEY_ID', secret: true }, { name: 'R2_SECRET_ACCESS_KEY', secret: true }, { name: 'R2_BUCKET' }, { name: 'R2_BACKUP_BUCKET' }] },
  { get group() { return pt('Email'); }, vars: [{ name: 'SMTP_HOST' }, { name: 'SMTP_PORT' }, { name: 'SMTP_SECURE' }, { name: 'SMTP_USER' }, { name: 'SMTP_PASS', secret: true }, { name: 'EMAIL_FROM' }, { name: 'CF_EMAIL_API_TOKEN', secret: true }] },
  { get group() { return pt('Bot protection'); }, vars: [{ name: 'TURNSTILE_SITE_KEY' }, { name: 'TURNSTILE_SECRET_KEY', secret: true }, { name: 'TURNSTILE_OFF' }] },
  { get group() { return pt('Content sources'); }, vars: [{ name: 'TMDB_API_KEY', secret: true }, { name: 'SPOTIFY_CLIENT_ID' }, { name: 'SPOTIFY_CLIENT_SECRET', secret: true }, { name: 'YOUTUBE_API_KEY', secret: true }] },
  { get group() { return pt('AI'); }, vars: [{ name: 'ANTHROPIC_API_KEY', secret: true }, { name: 'ANTHROPIC_MODEL' }, { name: 'OPENAI_API_KEY', secret: true }, { name: 'OPENAI_MODEL' }, { name: 'GEMINI_API_KEY', secret: true }, { name: 'GEMINI_MODEL' }] },
  { get group() { return pt('SEO and statistics'); }, vars: [{ name: 'GSC_SERVICE_ACCOUNT', secret: true }, { name: 'PAGESPEED_API_KEY', secret: true }, { name: 'CF_ANALYTICS_TOKEN' }] },
  { get group() { return pt('Version'); }, vars: [{ name: 'SOURCE_COMMIT' }] },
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
  const mem = (r: JobRun | null) => ({ lastAt: r?.at ?? null, error: r && !r.ok ? r.error ?? pt('Error') : null });
  const backup = backupStatus();
  const scoreDay = db.select({ day: schema.seoScores.day }).from(schema.seoScores).orderBy(desc(schema.seoScores.day)).limit(1).get()?.day;
  const scan = lastScan();

  const defs: { key: string; label: string; purpose: string; everyMs: number; every: string; on: boolean; offWhy?: string; lastAt: number | null; error?: string | null }[] = [
    { key: 'yedek', label: pt('Database backup'), purpose: pt('Daily backup; an email warning after 26 hours without one.'), everyMs: DAY_MS, every: pt('Once a day'),
      on: !env.dev && backupReady && !backupMisconfigured, offWhy: env.dev ? pt('Does not run in development') : pt('Backups are not set up'),
      lastAt: backup.lastAt?.getTime() ?? null, error: backup.lastError },
    { key: 'bulten', label: pt('Newsletter queue'), purpose: pt('Announcements, scheduled newsletters and unfinished deliveries.'), everyMs: 5 * MIN, every: pt('Every 5 minutes'),
      on: true, ...mem(lastRun('bulten')) },
    { key: 'yayin', label: pt('Scheduled publishing'), purpose: pt('Reports posts whose time has come to search engines and to the sites they mention.'), everyMs: 5 * MIN, every: pt('Every 5 minutes'),
      on: true, ...mem(lastRun('yayin')) },
    { key: 'cop', label: pt('Trash and retention periods'), purpose: pt('Deletes expired trash and old records.'), everyMs: HOUR, every: pt('Every hour'),
      on: true, ...mem(lastRun('cop')) },
    { key: 'takipci', label: pt('Follower counts'), purpose: pt('Followers of the social accounts in Links.'), everyMs: DAY_MS, every: pt('Once a day'),
      on: !env.dev, offWhy: pt('Does not run in development'), lastAt: num(s.followersLastRun) },
    { key: 'gsc', label: 'Search Console', purpose: pt('Search queries and index status.'), everyMs: 12 * HOUR, every: pt('Every 12 hours'),
      on: !env.dev && Boolean(gscAccount()), offWhy: env.dev ? pt('Does not run in development') : pt('Not connected'), lastAt: num(s.gscLastRun), error: s.gscLastError || null },
    { key: 'seo-puan', label: pt('SEO score'), purpose: pt('Daily site score (for the SEO chart).'), everyMs: DAY_MS, every: pt('Once a day'),
      on: !env.dev, offWhy: pt('Does not run in development'), lastAt: scoreDay ? zoned(`${scoreDay}T00:00:00`).getTime() : null },
    { key: 'seo-tarama', label: pt('SEO scan and report'), purpose: pt('Weekly site scan, speed measurement and report email.'), everyMs: 7 * DAY_MS, every: pt('Once a week'),
      on: !env.dev && moduleOn('seo'), offWhy: env.dev ? pt('Does not run in development') : pt('The SEO module is off'), lastAt: scan ? new Date(scan.at).getTime() : null },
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
    /** package.json'daki sürüm numarası (1.0.0); derleme bilgisi yoksa null. */
    number: build.version || null,
    commit,
    short: commit ? commit.slice(0, 7) : null,
    url: commit ? `https://github.com/ahmetcigsar/ahmet-bio/commit/${commit}` : null,
    builtAt: build.at ? new Date(build.at) : null,
    startedAt: new Date(Date.now() - process.uptime() * 1000),
    node: process.versions.node,
  };
}
