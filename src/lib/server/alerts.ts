// Panelin üst çubuğundaki bildirimler: şu an bakılması gereken, ucuz hesaplanan durumlar. Her panel sayfasında okunur;
// ağır hesaplar (yazıların SEO analizi gibi) burada değil, Özet'in Bakım kartındadır (dashboard.health).
import { pt } from '../pt';
import { adm } from '../admin-path';
import { backupStatus } from './backup';
import { closingSoon } from './downloads';
import { errorsSince } from './error-log';
import { brokenIssues } from './newsletter';
import { failedSends } from './outbox';
import { passwordLeaked } from './password-leak';
import { turnstileMode } from './security';
import { loginAttempts } from './security-checks';
import { availableUpdate } from './updates';

export interface AdminAlert {
  key: string;
  label: string;
  /** Sayı (yoksa tek bir durum). */
  n: number | null;
  href: string;
  /** destructive: hemen bakılmalı; caution: bakılmalı; info: bekleyen iş. */
  tone: 'destructive' | 'caution' | 'info';
}

const DAY = 86_400_000;

/** Bekleyen işler ve sorunlar; olmayanlar listeye girmez. `inbox`: onay bekleyen yorum ve okunmamış mesaj sayısı
 *  (panel iskeleti zaten sayar, iki kez sorgulanmasın). */
export function adminAlerts(inbox: number): AdminAlert[] {
  const backup = backupStatus();
  const errors = errorsSince(DAY);
  // Tek tük yanlış parola bildirim olmaz (bkz. security-checks).
  const attempts = loginAttempts();
  const update = availableUpdate();
  const unsent = failedSends();
  const closing = closingSoon();
  const stuck = brokenIssues();
  const alerts: (AdminAlert | false | null)[] = [
    backup.stale && { key: 'backup', label: backup.lastError ? pt('The database cannot be backed up') : pt('The last database backup is older than 26 hours'), n: null, href: adm('/system?section=backup'), tone: 'destructive' },
    turnstileMode() === 'missing' && { key: 'turnstile', label: pt('No bot protection key: the comment, contact and sign-up forms are closed'), n: null, href: adm('/system?section=integrations#e-turnstile'), tone: 'destructive' },
    passwordLeaked() && { key: 'leak', label: pt('Your password appears in a known data leak'), n: null, href: adm('/security#yontem'), tone: 'destructive' },
    attempts.state !== 'ok' && { key: 'login', label: pt('Failed sign-in attempts in the last 7 days'), n: attempts.week, href: adm('/security#hatali'), tone: attempts.state === 'bad' ? 'destructive' : 'caution' },
    errors > 0 && { key: 'errors', label: pt('Server errors in the last 24 hours'), n: errors, href: adm('/system?section=status#hatalar'), tone: 'caution' },
    unsent > 0 && { key: 'outbox', label: pt('Webhooks or social posts that could not be sent in the last 7 days'), n: unsent, href: adm('/system?section=connections'), tone: 'caution' },
    closing > 0 && { key: 'downloads', label: pt('Downloads that expire within 7 days or are close to their download limit'), n: closing, href: adm('/downloads?filter=attention'), tone: 'caution' },
    stuck.length > 0 && { key: 'newsletter', label: pt('Newsletter sending is paused: the email provider keeps returning an error'), n: null, href: adm(`/newsletter/${stuck[0]!.id}`), tone: 'destructive' },
    inbox > 0 && { key: 'inbox', label: pt('Comments and messages waiting in the inbox'), n: inbox, href: adm('/inbox'), tone: 'info' },
    update && { key: 'update', label: update.security ? pt('Version {version} is out and fixes a security problem', { version: update.version }) : pt('Version {version} is out', { version: update.version }), n: null, href: adm('/system?section=server'), tone: update.security ? 'destructive' : 'info' },
  ];
  return alerts.filter((a): a is AdminAlert => Boolean(a));
}
