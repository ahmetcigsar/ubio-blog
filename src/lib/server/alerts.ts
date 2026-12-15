// Panelin üst çubuğundaki bildirimler: şu an bakılması gereken, ucuz hesaplanan durumlar. Her panel sayfasında okunur;
// ağır hesaplar (yazıların SEO analizi gibi) burada değil, Özet'in Bakım kartındadır (dashboard.health).
import { adm } from '../admin-path';
import { and, count, eq, gte } from 'drizzle-orm';
import { db, schema } from '../../db';
import { backupStatus } from './backup';
import { errorsSince } from './error-log';
import { turnstileMode } from './security';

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
  const alerts: (AdminAlert | false)[] = [
    backup.stale && { key: 'backup', label: backup.lastError ? 'Veritabanı yedeği alınamıyor' : 'Son veritabanı yedeği 26 saatten eski', n: null, href: adm('/system?section=backup'), tone: 'destructive' },
    turnstileMode() === 'missing' && { key: 'turnstile', label: 'Bot koruması anahtarı yok: yorum, iletişim ve abonelik formları kapalı', n: null, href: adm('/system?section=integrations'), tone: 'destructive' },
    failedLogins > 0 && { key: 'login', label: 'Son 7 günde hatalı giriş denemesi', n: failedLogins, href: adm('/security'), tone: 'destructive' },
    errors > 0 && { key: 'errors', label: 'Son 24 saatte sunucu hatası', n: errors, href: adm('/system?section=status#hatalar'), tone: 'caution' },
    inbox > 0 && { key: 'inbox', label: 'Gelen kutusunda bekleyen yorum ve mesaj', n: inbox, href: adm('/inbox'), tone: 'info' },
  ];
  return alerts.filter((a): a is AdminAlert => Boolean(a));
}
