// Gelen kutusunun günlük özeti: açıkken yeni yorum ve mesajlar için ayrı ayrı e-posta gitmez, seçilen saatte
// (sitenin saat dilimi) o güne kadar gelenler tek e-postada toplanır. Yeni bir şey yoksa e-posta gitmez.
import { zoned, zonedDay } from '../time';
import { getSettings, setSetting } from './content';
import { env } from './env';
import { digestItems } from './inbox-mail';
import { queueMail } from './outbox';
import { commentRules } from './site-settings';

const DAY = 86_400_000;

export interface InboxNotices { digest: boolean; hour: number; email: string | null }
export const inboxNotices = (): InboxNotices => ({ digest: commentRules().digest, hour: commentRules().digestHour, email: env.adminEmail || null });

export function saveInboxNotices(input: { digest?: unknown; hour?: unknown }, now = Date.now()) {
  const hour = Math.min(23, Math.max(0, Math.round(Number(input.hour)) || 0));
  // Yeni açıldıysa özet bu andan başlar: öncekiler zaten tek tek bildirilmiştir.
  if (input.digest === true && !commentRules().digest) setSetting('inboxDigestAt', String(now));
  setSetting('inboxDigest', input.digest === true ? 'on' : 'off');
  setSetting('inboxDigestHour', String(hour));
  return inboxNotices();
}

/** Özetin en son geçen zamanı: bugünkü saat gelmediyse dünkü. */
export function lastSlot(now: number, hour: number) {
  const at = (t: number) => zoned(`${zonedDay(new Date(t))}T${String(hour).padStart(2, '0')}:00`).getTime();
  const today = at(now);
  return today <= now ? today : at(now - DAY);
}

/** Zamanlanmış iş: günün özeti henüz yazılmadıysa kuyruğa koyar. */
export function digestTick(now = Date.now()) {
  const { digest, digestHour } = commentRules();
  if (!digest || !env.adminEmail) return false;
  const last = Number(getSettings().inboxDigestAt) || now - DAY;
  if (last >= lastSlot(now, digestHour)) return false;
  setSetting('inboxDigestAt', String(now));
  if (!digestItems(last, now).total) return false;
  queueMail({ mail: 'digest', since: last, until: now });
  return true;
}
