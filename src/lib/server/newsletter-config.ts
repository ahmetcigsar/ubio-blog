// E-bülten modülünün ayarları ve özet takvimi. Aboneler, e-posta şablonu ve gönderim kuyruğu bunları kullanır.
import { pt } from '../pt';
import { fallbacks, isLocale, defaultLocale, path, type Locale } from '../i18n';
import { zoned, zonedParts } from '../time';
import { env } from './env';
import { UserError } from './http';
import { moduleOn, moduleState } from './modules';
import { mailReady } from './providers';

export class NewsletterError extends UserError {}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const cleanEmail = (raw: string) => raw.trim().toLowerCase().slice(0, 200);
export const validEmail = (email: string) => EMAIL.test(cleanEmail(email));

export const newsletterSettings = () => moduleState('newsletter').settings;

/** Abonelik açık mı: E-bülten modülü etkin ve e-posta gönderimi kurulu (geliştirmede günlüğe yazılır). */
export const newsletterOn = () => moduleOn('newsletter') && (mailReady() || env.dev);

/** Dile göre modül ayarı: o dilde yoksa yedek dillere düşer. */
export function localText(key: 'formTitle' | 'formIntro' | 'formNote' | 'signature', locale: Locale) {
  const all = newsletterSettings()[key];
  return fallbacks(locale).map((l) => all[l]).find((x) => x?.trim()) ?? '';
}

// --- Özet takvimi ---

export type Cadence = 'weekly' | 'monthly';
export type NewsletterMode = 'each' | Cadence;
/** Abonenin seçebileceği sıklıklar; `default` sitenin düzenidir. */
export const FREQUENCIES = ['default', 'each', 'weekly', 'monthly', 'letters'] as const;
export type Frequency = (typeof FREQUENCIES)[number];

/** Yeni yazılar nasıl duyurulur: her yazı ayrı ya da haftalık veya aylık özetle. */
export const newsletterMode = (): NewsletterMode => {
  const f = newsletterSettings().frequency;
  return f === 'weekly' || f === 'monthly' ? f : 'each';
};
const digestDay = () => Number(newsletterSettings().digestDay ?? 1) % 7;
const digestHour = () => newsletterSettings().digestHour;
const dayNames = () => [pt('Sunday'), pt('Monday'), pt('Tuesday'), pt('Wednesday'), pt('Thursday'), pt('Friday'), pt('Saturday')];
const two = (n: number) => String(n).padStart(2, '0');

/** `after`dan sonraki ilk haftalık özet anı (seçili gün ve saat, sitenin saat dilimiyle). Gün takvimde ilerletilir, sonra
 *  o günün saati ana çevrilir: yaz saatine geçilen haftada da özet yerel saatiyle gider. */
export function nextDigestAt(after: Date, day = digestDay(), hour = digestHour()): Date {
  const p = zonedParts(after);
  const today = Date.UTC(p.year, p.month - 1, p.day);
  const slotAt = (plus: number) => zoned(`${new Date(today + plus * 86_400_000).toISOString().slice(0, 10)}T${two(hour)}:00`);
  const ahead = (day - new Date(today).getUTCDay() + 7) % 7;
  const slot = slotAt(ahead);
  return slot.getTime() <= after.getTime() ? slotAt(ahead + 7) : slot;
}

/** `after`dan sonraki ilk aylık özet anı. Gün en çok 28 olduğundan her ayda vardır. */
export function nextMonthlyAt(after: Date, monthDay = newsletterSettings().digestMonthDay, hour = digestHour()): Date {
  const p = zonedParts(after);
  const slotAt = (plus: number) => zoned(`${new Date(Date.UTC(p.year, p.month - 1 + plus, monthDay)).toISOString().slice(0, 10)}T${two(hour)}:00`);
  const slot = slotAt(0);
  return slot.getTime() <= after.getTime() ? slotAt(1) : slot;
}
export const nextSlot = (cadence: Cadence, after: Date) => (cadence === 'monthly' ? nextMonthlyAt(after) : nextDigestAt(after));

/** "Pazartesi 09.00" · "ayın 1. günü 09.00" */
export function digestLabel(cadence: Cadence = newsletterMode() === 'monthly' ? 'monthly' : 'weekly') {
  const time = `${two(digestHour())}.00`;
  return cadence === 'monthly' ? pt('day {day} of the month, {time}', { day: newsletterSettings().digestMonthDay, time }) : `${dayNames()[digestDay()]} ${time}`;
}
export const cadenceLabel = (c: Cadence) => (c === 'monthly' ? pt('Monthly digest') : pt('Weekly digest'));

// --- Abonenin adresleri ---

/** Abonenin dili sonradan kapatılmış olabilir: bağlantılar ve metinler açık bir dile düşer. */
export const liveLocale = (locale: Locale) => fallbacks(locale).find((l) => isLocale(l)) ?? defaultLocale();
/** `onay`: aboneliği onayla, `cik`: abonelikten çık, `tercih`: tercihler, `adres`: yeni adresi onayla. */
export type ManageKey = 'onay' | 'cik' | 'tercih' | 'adres';
export const manageUrl = (locale: Locale, key: ManageKey, token: string, issueId?: number) =>
  `${env.siteUrl}${path(liveLocale(locale), 'subscribe')}?${key}=${token}${issueId ? `&b=${issueId}` : ''}`;
