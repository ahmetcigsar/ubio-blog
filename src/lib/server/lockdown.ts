// "Biri girdi" (Güvenlik → en alttaki bölüm): ele geçirilmiş olabilecek her erişimi tek seferde kapatır. Passkey'ler,
// doğrulama uygulaması ve webhook'lar silinmez (hangisinin yabancı olduğunu yalnızca yönetici bilir); son haftanın
// değişiklikleriyle birlikte gösterilirler.
import type { AstroCookies } from 'astro';
import { and, desc, gte, inArray } from 'drizzle-orm';
import { db, schema } from '../../db';
import { deleteAllApiKeys } from './api-keys';
import { SECURITY_ACTIONS } from './audit';
import { generateRecoveryCodes, revokeOtherSessions } from './auth';
import { dropAll } from './auth-state';

/** Parola bundan önce değiştirilmiş olmalıdır (bkz. changeCredentials). */
export function lockDown(cookies: AstroCookies) {
  const sessions = revokeOtherSessions(cookies);
  const keys = deleteAllApiKeys();
  for (const kind of ['trusted', 'second', 'challenge'] as const) dropAll(kind);
  db.delete(schema.otpCodes).run();
  return { sessions, keys, codes: generateRecoveryCodes() };
}

/** Son bir haftada girişi ve anahtarları ilgilendiren olaylar, en yenisi önce (hatalı denemeler hariç). */
export const recentSecurityEvents = (now = Date.now()) =>
  db.select().from(schema.auditLog)
    .where(and(inArray(schema.auditLog.action, SECURITY_ACTIONS.filter((a) => a !== 'giris-hatali' && a !== 'giris-kotasi')), gte(schema.auditLog.createdAt, new Date(now - 7 * 86_400_000))))
    .orderBy(desc(schema.auditLog.createdAt), desc(schema.auditLog.id)).limit(50).all();
