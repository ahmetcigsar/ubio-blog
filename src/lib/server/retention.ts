// Kişisel veri saklama süreleri (Gizlilik sayfasıyla uyumlu): günde bir kez uygulanır.
// - İstenmeyen (spam) yorumlar 30 gün sonra silinir.
// - Yorumlarla tutulan IP özetleri bir yıl sonra silinir (yorum kalır; engellenen kaynak listesi etkilenmez).
// - Bir yıldan eski gönderimlerin abone başına teslim kayıtları silinir (gönderimin toplam sayıları kalır).
// Görüntüleme, tıklama, hareket kaydı ve 404 kayıtlarının kendi süreleri kendi modüllerindedir.
import { and, eq, inArray, isNotNull, lt } from 'drizzle-orm';
import { db, schema } from '../../db';
import { getSettings, setSetting } from './content';
import { purgeLocalTrash } from './storage';

const DAY = 86_400_000;
export const SPAM_DAYS = 30;
export const IP_HASH_DAYS = 365;
export const DELIVERY_DAYS = 365;

export function applyRetention(now = Date.now()) {
  const { comments, newsletterIssues: issues, newsletterDeliveries: deliveries } = schema;
  const spam = db.delete(comments).where(and(eq(comments.status, 'spam'), lt(comments.createdAt, new Date(now - SPAM_DAYS * DAY)))).returning({ id: comments.id }).all().length;
  const hashes = db.update(comments).set({ ipHash: null }).where(and(isNotNull(comments.ipHash), lt(comments.createdAt, new Date(now - IP_HASH_DAYS * DAY)))).returning({ id: comments.id }).all().length;
  const old = db.select({ id: issues.id }).from(issues).where(lt(issues.finishedAt, new Date(now - DELIVERY_DAYS * DAY))).all().map((r) => r.id);
  const delivered = old.length ? db.delete(deliveries).where(inArray(deliveries.issueId, old)).returning({ id: deliveries.issueId }).all().length : 0;
  return { spam, hashes, delivered };
}

/** Saatlik turdan çağrılır; günde bir kez çalışır (son çalışma zamanı veritabanında). */
export function retentionTick(now = Date.now()) {
  const last = Number(getSettings().retentionAt) || 0;
  if (now - last < DAY) return null;
  setSetting('retentionAt', String(now));
  // Yerel depoda silinen görseller 45 gün çöpte bekler (S3'te bunu yaşam döngüsü kuralı yapar).
  void purgeLocalTrash(now).catch((err) => console.warn('[storage] trash could not be cleaned:', (err as Error).message));
  return applyRetention(now);
}
