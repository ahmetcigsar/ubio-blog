// Kişisel veri saklama süreleri (Gizlilik sayfasıyla uyumlu): günde bir kez uygulanır.
// - İstenmeyen (spam) yorumlar ve mesajlar, spam'e alındıktan 30 gün sonra silinir.
// - Yorum, mesaj ve okuyucu puanlarıyla tutulan IP özetleri silinir (bir yıl; yorum ve puan kalır, engellenen kaynak
//   listesi etkilenmez).
// - Eski gönderimlerin abone başına teslim kayıtları silinir (bir yıl; gönderimin toplam sayıları kalır).
// Süreler Sistem → Veri saklama'dan değişir (bkz. site-settings → KEEP); parantezdekiler varsayılandır.
// Görüntüleme, tıklama, hareket kaydı ve 404 kayıtlarının kendi süreleri kendi modüllerindedir.
import { and, eq, inArray, isNotNull, lt, sql } from 'drizzle-orm';
import { db, schema } from '../../db';
import { getSettings, setSetting } from './content';
import { keepDays } from './site-settings';
import { purgeLocalTrash } from './storage';

const DAY = 86_400_000;

export function applyRetention(now = Date.now()) {
  const { comments, messages, reviewVotes: votes, newsletterIssues: issues, newsletterDeliveries: deliveries } = schema;
  const spamBefore = new Date(now - keepDays('spam') * DAY);
  // Süre spam'e alındığı andan sayılır: bugün spam işaretlenen eski bir mesaj yarın silinmesin.
  const since = (t: typeof comments | typeof messages) => sql`coalesce(${t.spamAt}, ${t.createdAt}) < ${Math.floor(spamBefore.getTime() / 1000)}`;
  const hashBefore = new Date(now - keepDays('ipHash') * DAY);
  const spam =
    db.delete(comments).where(and(eq(comments.status, 'spam'), since(comments))).returning({ id: comments.id }).all().length +
    db.delete(messages).where(and(eq(messages.spam, true), since(messages))).returning({ id: messages.id }).all().length;
  const hashes =
    db.update(comments).set({ ipHash: null }).where(and(isNotNull(comments.ipHash), lt(comments.createdAt, hashBefore))).returning({ id: comments.id }).all().length +
    db.update(messages).set({ ipHash: null }).where(and(isNotNull(messages.ipHash), lt(messages.createdAt, hashBefore))).returning({ id: messages.id }).all().length +
    db.update(votes).set({ voter: null }).where(and(isNotNull(votes.voter), lt(votes.createdAt, hashBefore))).returning({ id: votes.id }).all().length;
  const old = db.select({ id: issues.id }).from(issues).where(lt(issues.finishedAt, new Date(now - keepDays('deliveries') * DAY))).all().map((r) => r.id);
  db.delete(schema.newsletterStepSends).where(lt(schema.newsletterStepSends.sentAt, new Date(now - keepDays('deliveries') * DAY))).run();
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
