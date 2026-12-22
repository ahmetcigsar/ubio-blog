// Güvenlik sayfasındaki kontroller. Her biri tamam (ok), öneri (warn) ya da sorundur (bad) ve düzeltileceği yere bağlanır.
// Hiçbir şey kanıtlamayan durum (kapalı e-posta kodu, hiç anahtar olmaması) listeye girmez; kırmızı yalnızca gerçekten
// bakılması gerekene kalır, yoksa uyarılar kısa sürede okunmaz olur.
import { pt } from '../pt';
import { adm } from '../admin-path';
import { countryLabel } from '../device';
import { panelTag } from '../pt';
import { timeZone } from '../time';
import { and, desc, gte, inArray } from 'drizzle-orm';
import type { AstroCookies } from 'astro';
import { db, schema } from '../../db';
import { bypassed } from './access-path';
import { keyUnused, listApiKeys, UNUSED_DAYS } from './api-keys';
import { adminUsername, emailCodeReady, emailLoginEnabled, emailLoginSetting, listPasskeys, listSessions, passkeyOnlySetting, passwordLoginEnabled, passwordSet, recoveryStatus } from './auth';
import { backupEncrypted, backupForm, backupMisconfigured, backupReady, backupStatus } from './backup';
import { env } from './env';
import { passwordLeaked } from './password-leak';
import { secondStepActive } from './second-step';
import { secretChangedAt } from './secret-rotation';
import { turnstileMode } from './security';
import { availableUpdate } from './updates';

const DAY = 86_400_000;
export type CheckState = 'ok' | 'warn' | 'bad';
export interface Check { key: 'password' | 'passkey' | 'email' | 'recovery' | 'sessions' | 'api' | 'attempts' | 'bots' | 'backup' | 'secret' | 'direct' | 'update'; label: string; hint: string; state: CheckState; href: string }

/** Bir günde bu kadar hatalı deneme öneri, bu kadar farklı ağdan gelirse sorundur. */
export const ATTEMPTS_A_DAY = 5;
export const ATTEMPT_NETWORKS = 3;
export const APP_SECRET_MIN = 32;
const MANY_SESSIONS = 5;

/** Son yedi günün hatalı denemeleri. Tek tük yanlış parola olağandır; çok denemenin birkaç ağdan gelmesi ya da ardından
 *  tanınmayan bir cihazın giriş yapması değildir. */
export function loginAttempts(now = Date.now()) {
  const rows = db.select({ action: schema.auditLog.action, at: schema.auditLog.createdAt, ip: schema.auditLog.ipHash, newDevice: schema.auditLog.newDevice }).from(schema.auditLog)
    .where(and(inArray(schema.auditLog.action, ['giris', 'giris-hatali', 'giris-kotasi']), gte(schema.auditLog.createdAt, new Date(now - 7 * DAY)))).orderBy(desc(schema.auditLog.createdAt)).all();
  const failed = rows.filter((r) => r.action !== 'giris');
  const perDay = new Map<number, number>();
  for (const r of failed) {
    const day = Math.floor((now - r.at.getTime()) / DAY);
    perDay.set(day, (perDay.get(day) ?? 0) + 1);
  }
  const busiest = Math.max(0, ...perDay.values());
  const networks = new Set(failed.map((r) => r.ip).filter(Boolean)).size;
  /** Denemelerin ardından gelen yeni cihaz girişi. */
  const suspect = rows.find((r) => r.action === 'giris' && r.newDevice && failed.filter((f) => f.at <= r.at && r.at.getTime() - f.at.getTime() < DAY).length >= ATTEMPTS_A_DAY)?.at ?? null;
  const state: CheckState = suspect || (busiest >= ATTEMPTS_A_DAY && networks >= ATTEMPT_NETWORKS) ? 'bad' : busiest >= ATTEMPTS_A_DAY ? 'warn' : 'ok';
  return { week: failed.length, networks, suspect, state };
}

const when = (d: Date) => new Intl.DateTimeFormat(panelTag(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: timeZone() }).format(d);

export function securityChecks(cookies: AstroCookies, now = Date.now()): Check[] {
  const keys = listPasskeys().length;
  const passkeyOnly = passkeyOnlySetting() && keys > 0;
  const recovery = recoveryStatus();
  const sessions = listSessions(cookies);
  const here = sessions.find((s) => s.current)?.country;
  const abroad = here ? sessions.find((s) => s.country && s.country !== here) : undefined;
  const attempts = loginAttempts(now);
  const idleKeys = listApiKeys().filter(keyUnused).length;
  const backup = backupStatus();
  const bots = turnstileMode();
  const update = availableUpdate();
  const changed = secretChangedAt();
  const oldCodes = Boolean(changed && recovery.createdAt && recovery.left && recovery.createdAt.getTime() < changed);

  const s = (state: CheckState, hint: string) => ({ state, hint });
  const checks: (Check | false | null | undefined)[] = [
    {
      key: 'password', label: pt('Password'), href: '#yontem',
      ...(!passwordSet() ? s('warn', pt('Not set: choose a username and a password'))
        : !passwordLoginEnabled() ? s('ok', pt('Off: sign-in is by passkey only'))
        : passwordLeaked() ? s('bad', pt('It appears in a known data leak: change it now'))
        : !secondStepActive() ? s('warn', pt('It opens the panel on its own: turn on the second step'))
        : s('ok', pt('You sign in as {username}, with a second step', { username: adminUsername() }))),
    },
    {
      key: 'passkey', label: pt('Passkey'), href: '#yontem',
      ...(keys === 0 ? s('warn', pt('Not set up: a faster way to sign in, without typing'))
        : keys === 1 ? s('warn', pt('Only one: add another, in case you lose this device'))
        : s('ok', pt('{keys} {keys|passkey|passkeys} set up', { keys }))),
    },
    emailLoginSetting() && !passkeyOnly && {
      key: 'email', label: pt('Email code'), href: emailCodeReady() ? '#yontem' : adm('/system?section=integrations#e-email'),
      ...(emailLoginEnabled() ? s('ok', pt('On: whoever can read your mailbox can open the panel'))
        : s('bad', env.adminEmail ? pt('Email sending is not set up') : pt('ADMIN_EMAIL is not set'))),
    },
    {
      key: 'recovery', label: pt('Recovery codes'), href: '#kurtarma',
      ...(recovery.total === 0 ? s('warn', pt('Not created: the last resort if your devices are lost'))
        : oldCodes ? s('bad', pt('Made with the old APP_SECRET: renew them, or they will stop working'))
        : recovery.left < 3 ? s('warn', pt('Only {left} {left|code|codes} left: renew them', { left: recovery.left }))
        : now - recovery.createdAt!.getTime() > 365 * DAY ? s('warn', pt('More than a year old: make sure you still have them, or renew them'))
        : s('ok', pt('{left} {left|code|codes} ready', { left: recovery.left }))),
    },
    {
      key: 'sessions', label: pt('Open sessions'), href: '#oturum',
      ...(abroad ? s('warn', pt('One was opened from another country: {country}', { country: countryLabel(abroad.country) }))
        : sessions.length > MANY_SESSIONS ? s('warn', pt('{n} {n|session is|sessions are} open: end the ones you do not use', { n: sessions.length }))
        : s('ok', pt('{n} {n|session is|sessions are} open', { n: sessions.length }))),
    },
    {
      key: 'attempts', label: pt('Sign-in attempts'), href: attempts.week ? '#hatali' : '#hareket',
      ...(attempts.suspect ? s('bad', pt('After many failed attempts, a new device signed in on {date}: make sure it was you', { date: when(attempts.suspect) }))
        : attempts.state === 'bad' ? s('bad', pt('{n} failed {n|attempt|attempts} from {networks} {networks|network|networks} in the last 7 days', { n: attempts.week, networks: attempts.networks }))
        : attempts.week ? s(attempts.state, pt('{failedWeek} failed {failedWeek|attempt|attempts} in the last 7 days', { failedWeek: attempts.week }))
        : s('ok', pt('No failed attempts in the last 7 days'))),
    },
    listApiKeys().length > 0 && {
      key: 'api', label: pt('API keys'), href: adm('/system?section=connections#anahtarlar'),
      ...(idleKeys ? s('warn', pt('{n} {n|key has|keys have} not been used for {days} days: delete what you do not need', { n: idleKeys, days: UNUSED_DAYS })) : s('ok', pt('All of them are in use'))),
    },
    {
      key: 'bots', label: pt('Bot protection'), href: adm('/system?section=integrations#e-turnstile'),
      ...(bots === 'on' ? s('ok', pt('Forms are protected by Turnstile'))
        : bots === 'missing' ? s('bad', pt('No key: forms are closed'))
        : s('warn', env.dev ? pt('Off in development') : pt('Turned off on purpose'))),
    },
    {
      key: 'backup', label: pt('Backup'), href: adm('/system?section=backup'),
      ...(!backupReady() ? s('warn', pt('Automatic backups are not set up'))
        : backupMisconfigured() ? s('bad', pt('The backup bucket is the same as the media bucket'))
        : backup.stale ? s('bad', backup.lastError ? pt('The last backup failed') : pt('The last backup is older than 26 hours'))
        : backup.testError ? s('bad', pt('The last backup could not be read back'))
        // Aynı sunucudaki klasörde şifreleme bir şey katmaz: veritabanının kendisi de oradadır.
        : backupForm().kind === 's3' && !backupEncrypted() ? s('warn', pt('Not encrypted: set a backup password'))
        : s('ok', pt('Last backup {lastAt}', { lastAt: when(backup.lastAt!) }))),
    },
    !env.dev && env.appSecret.length < APP_SECRET_MIN && {
      key: 'secret', label: pt('Server secret'), href: adm('/system?section=server'),
      ...s('bad', pt('APP_SECRET is shorter than {n} characters: replace it with a long random value', { n: APP_SECRET_MIN })),
    },
    bypassed(now) && {
      key: 'direct', label: pt('Direct access'), href: adm('/system?section=server'),
      ...s('warn', pt('The server can also be reached without Cloudflare: allow only Cloudflare’s addresses in its firewall')),
    },
    update?.security && { key: 'update', label: pt('Update'), href: adm('/system?section=server'), ...s('bad', pt('Version {version} is out and fixes a security problem', { version: update.version })) },
  ];
  return checks.filter((c): c is Check => Boolean(c));
}
