// Panelin üst çubuğundaki bildirimler: şu an bakılması gereken, ucuz hesaplanan durumlar. Her panel sayfasında okunur;
// ağır hesaplar (yazıların SEO analizi gibi) burada değil, Özet'in Bakım kartındadır (dashboard.health).
import { pt } from '../pt';
import { adm } from '../admin-path';
import { and, count, eq, gte } from 'drizzle-orm';
import { db, schema } from '../../db';
import { backupStatus } from './backup';
import { errorsSince } from './error-log';
import { failedSends } from './outbox';
import { turnstileMode } from './security';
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
  const now = Date.now();
  const backup = backupStatus();
  const errors = errorsSince(DAY);
  const failedLogins = db.select({ n: count() }).from(schema.auditLog)
    .where(and(eq(schema.auditLog.action, 'giris-hatali'), gte(schema.auditLog.createdAt, new Date(now - 7 * DAY)))).get()?.n ?? 0;
  const update = availableUpdate();
  const unsent = failedSends();
  const alerts: (AdminAlert | false | null)[] = [
    backup.stale && { key: 'backup', label: backup.lastError ? pt('The database cannot be backed up') : pt('The last database backup is older than 26 hours'), n: null, href: adm('/system?section=backup'), tone: 'destructive' },
    turnstileMode() === 'missing' && { key: 'turnstile', label: pt('No bot protection key: the comment, contact and sign-up forms are closed'), n: null, href: adm('/system?section=integrations#e-turnstile'), tone: 'destructive' },
    failedLogins > 0 && { key: 'login', label: pt('Failed sign-in attempts in the last 7 days'), n: failedLogins, href: adm('/security'), tone: 'destructive' },
    errors > 0 && { key: 'errors', label: pt('Server errors in the last 24 hours'), n: errors, href: adm('/system?section=status#hatalar'), tone: 'caution' },
    unsent > 0 && { key: 'outbox', label: pt('Webhooks or social posts that could not be sent in the last 7 days'), n: unsent, href: adm('/system?section=connections'), tone: 'caution' },
    inbox > 0 && { key: 'inbox', label: pt('Comments and messages waiting in the inbox'), n: inbox, href: adm('/inbox'), tone: 'info' },
    update && { key: 'update', label: pt('Version {version} is out', { version: update.version }), n: null, href: adm('/system?section=server'), tone: 'info' },
  ];
  return alerts.filter((a): a is AdminAlert => Boolean(a));
}
