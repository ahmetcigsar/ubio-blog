// Sistem sayfası: entegrasyonların durumu ve tek tıkla denenmesi.
import { panelTag, pt } from '../pt';
import { zoned } from '../time';
import { deleteObjects, putObject } from './storage';
import { sendEmail } from './email';
import { env, siteHost } from './env';
import { keyOf } from './keys';
import { captchaConfig, imageEngine, mailConfig, storageConfig } from './providers';
import { pingLastfm, searchSource } from './sources';
import { backupMisconfigured, backupReady, backupStatus } from './backup';
import { desc } from 'drizzle-orm';
import * as database from '@platform/database';
import { db, schema, sqlite } from '../../db';
import { getSettings } from './content';
import { gscAccount } from './search-console';
import { lastScan } from './seo-scan';
import { lastRun, type JobRun } from './jobs';
import { turnstileMode } from './security';
import { activeProvider, configuredProviders, pingAi, PROVIDER_INFO, providerModel } from './ai';
import { moduleOn } from './modules';
import { networkReady, pingNetwork } from './syndicate';
import { syncOn, syncStatus } from './media-sync';
import { updateCheckedAt, updateCheckOn } from './updates';
import { errorsSince } from './error-log';
import { failedSends } from './outbox';

export type IntegrationKey = 'r2' | 'email' | 'turnstile' | 'backup' | 'tmdb' | 'igdb' | 'spotify' | 'youtube' | 'lastfm' | 'openlibrary' | 'ai' | 'gsc' | 'pagespeed' | 'bluesky' | 'mastodon' | 'analytics';

export interface Integration {
  key: IntegrationKey;
  label: string;
  purpose: string;
  ready: boolean;
  /** Eksikse ne gerektiği. */
  needs: string;
  testable: boolean;
  /** Sistem sayfasında ayrı listelenir: altyapı (sitenin çalışması için; eksikse uyarılır), içerik kaynakları (kayıt
   *  araması) ve isteğe bağlı hizmetler. */
  group: 'altyapi' | 'kaynak' | 'hizmet';
}

export function integrations(): Integration[] {
  return [
    { key: 'r2', label: pt('Image storage'), purpose: storagePurpose(), ready: storageConfig().ready, needs: pt('Endpoint, bucket, access keys and public address (below, or with the S3_* variables)'), testable: true, group: 'altyapi' },
    { key: 'email', label: pt('Email'), purpose: pt('Sign-in codes, comment notifications, newsletters and message replies.{v1}', { v1: mailConfig().config ? pt(' Server: {host}.', { host: mailConfig().config!.host }) : '' }), ready: mailConfig().ready, needs: pt('SMTP server and sender address (below, or with SMTP_* and EMAIL_FROM)'), testable: Boolean(env.adminEmail), group: 'altyapi' },
    { key: 'backup', label: pt('Database backup'), purpose: pt('Once a day, to a private S3 bucket or to the site’s own backup storage.'), ready: backupReady() && !backupMisconfigured(), needs: pt('Choose where backups go (below)'), testable: false, group: 'altyapi' },
    { key: 'turnstile', label: pt('Bot protection'), purpose: captchaConfig().mode === 'on' ? pt('Cloudflare Turnstile on the comment, contact and sign-up forms.') : captchaConfig().mode === 'off' ? pt('Forms are protected by a hidden field (honeypot) and rate limits; Turnstile is off.') : pt('Not chosen yet: in production the comment, contact and sign-up forms are closed.'), ready: captchaConfig().mode !== 'missing', needs: pt('Make a choice below'), testable: false, group: 'altyapi' },
    { key: 'tmdb', label: 'TMDB', purpose: pt('Film and series search, posters, directors.'), ready: Boolean(keyOf('TMDB_API_KEY')), needs: pt('An API key'), testable: true, group: 'kaynak' },
    { key: 'igdb', label: 'IGDB', purpose: pt('Game search, covers and developers. The client ID and secret come from a Twitch developer application.'), ready: Boolean(keyOf('IGDB_CLIENT_ID') && keyOf('IGDB_CLIENT_SECRET')), needs: pt('A client ID and secret'), testable: true, group: 'kaynak' },
    { key: 'spotify', label: 'Spotify', purpose: pt('Album and song search, artist followers.'), ready: Boolean(keyOf('SPOTIFY_CLIENT_ID') && keyOf('SPOTIFY_CLIENT_SECRET')), needs: pt('A client ID and secret'), testable: true, group: 'kaynak' },
    { key: 'youtube', label: 'YouTube', purpose: pt('Video search and channel subscriber counts.'), ready: Boolean(keyOf('YOUTUBE_API_KEY')), needs: pt('An API key'), testable: true, group: 'kaynak' },
    { key: 'lastfm', label: 'Last.fm', purpose: pt('Adds the albums you listen to on Last.fm by itself (Entries → Import from elsewhere).'), ready: Boolean(keyOf('LASTFM_API_KEY')), needs: pt('An API key'), testable: true, group: 'kaynak' },
    { key: 'openlibrary', label: 'Open Library', purpose: pt('Book search and covers. No key needed.'), ready: true, needs: '', testable: true, group: 'kaynak' },
    { key: 'ai', label: pt('AI assistance'), purpose: aiPurpose(), ready: configuredProviders().length > 0, needs: pt('A key for at least one provider'), testable: configuredProviders().length > 0, group: 'hizmet' },
    { key: 'gsc', label: 'Search Console', purpose: pt('Google search queries and index status (SEO → Search Console). The steps for creating the key are on that page.'), ready: Boolean(gscAccount()), needs: pt('A service account key'), testable: false, group: 'hizmet' },
    { key: 'pagespeed', label: 'PageSpeed', purpose: pt('Weekly page speed measurement. It also works without a key, with a lower quota.'), ready: Boolean(keyOf('PAGESPEED_API_KEY')), needs: pt('An API key (optional)'), testable: false, group: 'hizmet' },
    { key: 'bluesky', label: 'Bluesky', purpose: pt('Shares a post when you publish it, if you switch that on in the post. Create an app password under Settings → Privacy and security; do not use your account password.'), ready: networkReady('bluesky'), needs: pt('A handle and an app password'), testable: true, group: 'hizmet' },
    { key: 'mastodon', label: 'Mastodon', purpose: pt('Shares a post when you publish it, if you switch that on in the post. Create an application under Preferences → Development with the permissions read:accounts and write:statuses.'), ready: networkReady('mastodon'), needs: pt('A server address and an access token'), testable: true, group: 'hizmet' },
    { key: 'analytics', label: pt('Visit statistics'), purpose: pt('Cookieless Cloudflare Web Analytics.'), ready: Boolean(keyOf('CF_ANALYTICS_TOKEN')), needs: pt('A site token'), testable: false, group: 'hizmet' },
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
      case 'bluesky':
      case 'mastodon':
        return done(true, pt('Connected as {name}.', { name: await pingNetwork(key) }));
      case 'lastfm':
        await pingLastfm();
        return done(true, pt('The key works.'));
      case 'tmdb':
      case 'igdb':
      case 'spotify':
      case 'youtube':
      case 'openlibrary': {
        const q = { tmdb: 'Stalker', igdb: 'Journey', spotify: 'Kind of Blue', youtube: 'Miles Davis', openlibrary: 'Invisible Cities' }[key];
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
  { get group() { return pt('Image storage'); }, vars: [{ name: 'MEDIA_DIR' }, { name: 'S3_ENDPOINT' }, { name: 'S3_REGION' }, { name: 'S3_ACCESS_KEY_ID', secret: true }, { name: 'S3_SECRET_ACCESS_KEY', secret: true }, { name: 'S3_BUCKET' }, { name: 'S3_FORCE_PATH_STYLE' }, { name: 'MEDIA_BASE_URL' }, { name: 'S3_BACKUP_BUCKET' }, { name: 'BACKUP_KEEP' }, { name: 'IMAGE_ENGINE' }, { name: 'R2_ACCOUNT_ID' }, { name: 'R2_ACCESS_KEY_ID', secret: true }, { name: 'R2_SECRET_ACCESS_KEY', secret: true }, { name: 'R2_BUCKET' }, { name: 'R2_BACKUP_BUCKET' }] },
  { get group() { return pt('Email'); }, vars: [{ name: 'SMTP_HOST' }, { name: 'SMTP_PORT' }, { name: 'SMTP_SECURE' }, { name: 'SMTP_USER' }, { name: 'SMTP_PASS', secret: true }, { name: 'EMAIL_FROM' }, { name: 'CF_EMAIL_API_TOKEN', secret: true }] },
  { get group() { return pt('Bot protection'); }, vars: [{ name: 'TURNSTILE_SITE_KEY' }, { name: 'TURNSTILE_SECRET_KEY', secret: true }, { name: 'TURNSTILE_OFF' }] },
  { get group() { return pt('Content sources'); }, vars: [{ name: 'TMDB_API_KEY', secret: true }, { name: 'IGDB_CLIENT_ID' }, { name: 'IGDB_CLIENT_SECRET', secret: true }, { name: 'SPOTIFY_CLIENT_ID' }, { name: 'SPOTIFY_CLIENT_SECRET', secret: true }, { name: 'YOUTUBE_API_KEY', secret: true }, { name: 'LASTFM_API_KEY', secret: true }] },
  { get group() { return pt('AI'); }, vars: [{ name: 'ANTHROPIC_API_KEY', secret: true }, { name: 'ANTHROPIC_MODEL' }, { name: 'OPENAI_API_KEY', secret: true }, { name: 'OPENAI_MODEL' }, { name: 'GEMINI_API_KEY', secret: true }, { name: 'GEMINI_MODEL' }] },
  { get group() { return pt('SEO and statistics'); }, vars: [{ name: 'GSC_SERVICE_ACCOUNT', secret: true }, { name: 'PAGESPEED_API_KEY', secret: true }, { name: 'CF_ANALYTICS_TOKEN' }] },
  { get group() { return pt('Social networks'); }, vars: [{ name: 'BLUESKY_HANDLE' }, { name: 'BLUESKY_APP_PASSWORD', secret: true }, { name: 'MASTODON_URL' }, { name: 'MASTODON_TOKEN', secret: true }] },
  { get group() { return pt('Version'); }, vars: [{ name: 'SOURCE_COMMIT' }] },
];
/** Bu öneklerle başlayıp listede olmayan değişken büyük olasılıkla yanlış yazılmıştır ya da artık kullanılmıyordur. */
const OWN_PREFIX = /^(SITE_|APP_|ADMIN_|DATABASE_|R2_|S3_|SMTP_|IMAGE_|MEDIA_|CF_|EMAIL_|TURNSTILE_|TMDB_|IGDB_|SPOTIFY_|YOUTUBE_|LASTFM_|ANTHROPIC_|OPENAI_|GEMINI_|GSC_|PAGESPEED_|BLUESKY_|MASTODON_)/;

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
      on: !env.dev && backupReady() && !backupMisconfigured(), offWhy: env.dev ? pt('Does not run in development') : pt('Backups are not set up'),
      lastAt: backup.lastAt?.getTime() ?? null, error: backup.lastError },
    { key: 'bulten', label: pt('Newsletter queue'), purpose: pt('Announcements, scheduled newsletters and unfinished deliveries.'), everyMs: 5 * MIN, every: pt('Every 5 minutes'),
      on: true, ...mem(lastRun('bulten')) },
    { key: 'yayin', label: pt('Scheduled publishing'), purpose: pt('Reports posts whose time has come to search engines and to the sites they mention.'), everyMs: 5 * MIN, every: pt('Every 5 minutes'),
      on: true, ...mem(lastRun('yayin')) },
    { key: 'cop', label: pt('Trash and retention periods'), purpose: pt('Deletes expired trash and old records.'), everyMs: HOUR, every: pt('Every hour'),
      on: true, ...mem(lastRun('cop')) },
    { key: 'esitleme', label: pt('Entry sync'), purpose: pt('New entries from Letterboxd and Last.fm.'), everyMs: DAY_MS, every: pt('Once a day'),
      on: !env.dev && syncOn(), offWhy: env.dev ? pt('Does not run in development') : pt('Not connected'), lastAt: syncStatus().lastAt, error: syncStatus().error },
    { key: 'takipci', label: pt('Follower counts'), purpose: pt('Followers of the social accounts in Links.'), everyMs: DAY_MS, every: pt('Once a day'),
      on: !env.dev, offWhy: pt('Does not run in development'), lastAt: num(s.followersLastRun) },
    { key: 'surum', label: pt('New version check'), purpose: pt('Asks GitHub for the number of the latest release.'), everyMs: DAY_MS, every: pt('Once a day'),
      on: !env.dev && updateCheckOn(), offWhy: env.dev ? pt('Does not run in development') : pt('Turned off'), lastAt: updateCheckedAt() },
    { key: 'outbox', label: pt('Webhooks and sharing'), purpose: pt('Sends webhooks, social posts and webmentions.'), everyMs: 5 * 60_000, every: pt('Every 5 minutes'),
      on: true, ...mem(lastRun('giden')) },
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

export const storageHealth = () => database.storageHealth(sqlite);
export const checkIntegrity = () => database.checkIntegrity(sqlite);
export const compactDatabase = () => database.compactDatabase(sqlite);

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
    url: commit ? `https://github.com/ahmetcigsar/ubio-blog/commit/${commit}` : null,
    builtAt: build.at ? new Date(build.at) : null,
    startedAt: new Date(Date.now() - process.uptime() * 1000),
    node: process.versions.node,
  };
}

/** Sistem sayfasının sekmeleri (?section=). */
export type SystemSection = 'status' | 'integrations' | 'backup' | 'connections' | 'server';
export interface SystemIssue { section: SystemSection; anchor?: string; label: string; detail: string; serious: boolean }

/** Disk: %90'dan dolu ya da 1 GB'tan az boş yer kaldıysa uyarılır. */
export const diskLow = (disk: { free: number; total: number } | null | undefined) => Boolean(disk && (disk.free / disk.total < 0.1 || disk.free < 1024 ** 3));

/** Bakılması gereken konular: Durum sekmesi listeler, ilgili sekmenin yanında nokta görünür. */
export function systemIssues(): SystemIssue[] {
  const issues: SystemIssue[] = [];
  for (const i of integrations()) if (i.group === 'altyapi' && i.key !== 'backup' && !i.ready) issues.push({ section: 'integrations', anchor: `e-${i.key}`, label: i.label, detail: pt('Not set up'), serious: false });

  const backup = backupStatus();
  const trouble = backupMisconfigured() ? pt('The bucket is the same as the media bucket')
    : backup.lastError ? pt('The last attempt failed: {lastError}', { lastError: backup.lastError })
    : backup.stale && backup.lastAt ? pt('The last successful backup is older than 26 hours.') : null;
  if (trouble || !backupReady() || !backup.lastAt) issues.push({ section: 'backup', label: pt('Database backup'), detail: trouble ?? (backupReady() ? pt('No backup yet') : pt('Not set up')), serious: Boolean(trouble) });

  const errors = errorsSince(DAY_MS);
  if (errors) issues.push({ section: 'status', anchor: 'hatalar', label: pt('Server errors'), detail: pt('{n} {n|error|errors} in the last 24 hours', { n: errors }), serious: true });
  // Yedek işi yukarıda zaten sayıldı.
  for (const j of jobsOverview()) if (j.key !== 'yedek' && (j.state === 'error' || j.state === 'late')) issues.push({ section: 'status', anchor: 'isler', label: j.label, detail: j.state === 'late' ? pt('Running later than expected') : j.note ?? pt('Error'), serious: true });

  const unsent = failedSends();
  if (unsent) issues.push({ section: 'connections', label: pt('Webhooks and sharing'), detail: pt('{n} could not be sent in the last 7 days', { n: unsent }), serious: false });

  if (diskLow(storageHealth().disk)) issues.push({ section: 'server', anchor: 'sunucu', label: pt('Disk'), detail: pt('Almost full'), serious: true });
  const envs = envAudit();
  if (envs.missingRequired.length) issues.push({ section: 'server', anchor: 'ortam', label: pt('Environment variables'), detail: pt('Required but not set: {names}', { names: envs.missingRequired.join(', ') }), serious: true });
  if (envs.unknown.length) issues.push({ section: 'server', anchor: 'ortam', label: pt('Unknown variables'), detail: envs.unknown.join(', '), serious: false });
  return issues.sort((a, b) => Number(b.serious) - Number(a.serious));
}
