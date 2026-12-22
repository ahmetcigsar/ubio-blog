// Hoş geldin dizisi: abonelik onaylandıktan birkaç gün sonra giden e-postalar. İlk e-posta (onaydan hemen sonra) modülün
// ayarındadır; buradakiler onu izler. Yalnızca e-posta açıldıktan sonra kendisi onaylayan abonelere gider.
import { and, asc, eq, gte, isNotNull, isNull, lte, ne, or, sql } from 'drizzle-orm';
import { pt } from '../pt';
import { db, schema } from '../../db';
import { cleanI18n, defaultLocale, fallbacks, type Locale } from '../i18n';
import { sendEmail } from './email';
import { env } from './env';
import { shuttingDown } from './lifecycle';
import { cleanEmail, liveLocale, NewsletterError, newsletterOn, validEmail } from './newsletter-config';
import { buildLetterMail, sampleUrls, senderOptions, subscriberUrls } from './newsletter-mail';
import { rateLimit } from './security';
import { noteBounce, SEND_GAP_MS, sendErrorKind, sleep } from './subscribers';

const { subscribers, newsletterSteps: steps, newsletterStepSends: sends } = schema;
export type WelcomeStep = typeof steps.$inferSelect;

const DAY = 86_400_000;
export const MAX_STEPS = 10;
export const MAX_DELAY = 90;
const MAX_TRIES = 3;
/** Vakti bundan uzun süre önce geçmiş e-posta artık gitmez (modül uzun süre kapalı kalmış). */
const LATE_DAYS = 14;
const BATCH = 200;

export const listSteps = () => db.select().from(steps).orderBy(asc(steps.delayDays), asc(steps.id)).all();
const getStep = (id: number) => db.select().from(steps).where(eq(steps.id, id)).get() ?? null;
export const stepSentCounts = () => new Map(db.select({ id: sends.stepId, n: sql<number>`count(*)` }).from(sends).where(eq(sends.status, 'sent')).groupBy(sends.stepId).all().map((r) => [r.id, r.n]));

const LIMITS = { subject: 200, body: 20_000 };
export function saveStep(id: number | null, input: { delayDays?: unknown; subject?: unknown; body?: unknown; i18n?: unknown; enabled?: unknown }) {
  const before = id === null ? null : getStep(id);
  if (id !== null && !before) throw new NewsletterError(pt('This email was not found.'));
  if (!before && listSteps().length >= MAX_STEPS) throw new NewsletterError(pt('You can add at most {n} emails.', { n: MAX_STEPS }));
  const text = (v: unknown, n: number) => String(v ?? '').replace(/\r\n?/g, '\n').trim().slice(0, n);
  const delay = Math.round(Number(input.delayDays));
  const values = {
    delayDays: Number.isFinite(delay) ? Math.min(Math.max(delay, 1), MAX_DELAY) : 1,
    subject: text(input.subject, LIMITS.subject),
    body: text(input.body, LIMITS.body),
    i18n: cleanI18n(input.i18n, LIMITS, before?.i18n),
    enabled: input.enabled === true,
  };
  if (values.enabled && (!values.subject || !values.body)) throw new NewsletterError(pt('Write the subject and the text before you switch this email on.'));
  // Yeni açılan e-posta geriye dönük gitmez: yalnızca bundan sonra onaylayanlara.
  const activeSince = values.enabled ? (before?.enabled ? before.activeSince : new Date()) : null;
  return before
    ? db.update(steps).set({ ...values, activeSince }).where(eq(steps.id, before.id)).returning().get()!
    : db.insert(steps).values({ ...values, activeSince }).returning().get();
}
export const deleteStep = (id: number) => db.delete(steps).where(eq(steps.id, id)).returning().get() ?? null;

function textFor(step: Pick<WelcomeStep, 'subject' | 'body' | 'i18n'>, locale: Locale) {
  for (const l of fallbacks(locale)) {
    const tr = l === defaultLocale() ? step : step.i18n[l];
    if (tr?.subject?.trim() && tr.body?.trim()) return { subject: tr.subject, body: tr.body, locale: l };
  }
  return { subject: step.subject, body: step.body, locale: defaultLocale() };
}

/** Kaydedilmiş e-postanın bir örneğini yalnızca verilen adrese (yoksa yöneticiye) gönderir. */
export async function sendTestStep(id: number, locale: Locale, to?: string) {
  const step = getStep(id);
  if (!step?.subject || !step.body) throw new NewsletterError(pt('There is nothing to send.'));
  const email = to?.trim() ? cleanEmail(to) : env.adminEmail;
  if (!email) throw new NewsletterError(pt('ADMIN_EMAIL is not set.'));
  if (!validEmail(email)) throw new NewsletterError(pt('Enter a valid email address.'));
  if (!rateLimit('bulten-deneme', 30, 3600_000)) throw new NewsletterError(pt('Too many test emails in the last hour. Try again later.'));
  const mail = buildLetterMail(textFor(step, locale), sampleUrls(liveLocale(locale)));
  await sendEmail({ to: email, ...mail, ...senderOptions(), subject: `${pt('[Test]')} ${mail.subject}` });
  return email;
}

/** Vakti gelen e-postaları gönderir. Her e-posta gönderilmeden önce kaydedilir: yarıda kalan bir tur iki kez göndermez. */
export async function runWelcomeSteps(now = new Date()) {
  if (!newsletterOn()) return 0;
  let n = 0;
  let failures = 0;
  for (const step of listSteps()) {
    if (!step.enabled || !step.activeSince) continue;
    const due = new Date(now.getTime() - step.delayDays * DAY);
    const from = new Date(Math.max(step.activeSince.getTime(), due.getTime() - LATE_DAYS * DAY));
    const list = db
      .select({ sub: subscribers, attempts: sends.attempts })
      .from(subscribers)
      .leftJoin(sends, and(eq(sends.subscriberId, subscribers.id), eq(sends.stepId, step.id)))
      .where(and(isNotNull(subscribers.confirmedAt), isNull(subscribers.stoppedAt), gte(subscribers.confirmedAt, from), lte(subscribers.confirmedAt, due), or(isNull(subscribers.source), ne(subscribers.source, 'import')), or(isNull(sends.status), eq(sends.status, 'pending'))))
      .orderBy(asc(subscribers.confirmedAt))
      .limit(BATCH)
      .all();
    for (const { sub, attempts } of list) {
      if (shuttingDown() || !newsletterOn()) return n;
      const key = and(eq(sends.stepId, step.id), eq(sends.subscriberId, sub.id));
      db.insert(sends).values({ stepId: step.id, subscriberId: sub.id }).onConflictDoNothing().run();
      if (!db.update(sends).set({ status: 'sending' }).where(and(key, eq(sends.status, 'pending'))).returning({ id: sends.stepId }).get()) continue;
      try {
        await sendEmail({ to: sub.email, ...buildLetterMail(textFor(step, sub.locale), subscriberUrls(sub)), ...senderOptions(), headers: { 'List-Unsubscribe': `<${subscriberUrls(sub).out}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } });
        db.update(sends).set({ status: 'sent', sentAt: new Date(), attempts: (attempts ?? 0) + 1 }).where(key).run();
        n++;
        failures = 0;
      } catch (err) {
        console.error('[newsletter] welcome email could not be sent:', err);
        const gone = sendErrorKind(err) === 'address';
        if (gone) noteBounce(sub.id);
        // Sağlayıcı yanıt vermiyorsa deneme hakkı harcanmaz; sonraki turda sürer.
        else if (++failures >= 3) {
          db.update(sends).set({ status: 'pending' }).where(key).run();
          return n;
        }
        db.update(sends).set({ status: gone || (attempts ?? 0) + 1 >= MAX_TRIES ? 'failed' : 'pending', attempts: (attempts ?? 0) + 1 }).where(key).run();
      }
      await sleep(SEND_GAP_MS);
    }
  }
  return n;
}
