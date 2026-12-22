// E-bülten yazma ekranı ve hoş geldin dizisi. POST { action, … }:
// preview { letter, locale } → { subject, html } · check { letter } → { checks } · test { letter, locale, to } → { message }
// step-save { id, step } → { step } · step-delete { id } · step-test { id, locale, to } → { message }
import { pt } from '../../../lib/pt';
import { defaultLocale, language } from '../../../lib/i18n';
import { audit } from '../../../lib/server/audit';
import { env } from '../../../lib/server/env';
import { handler, jsonError, readJson, UserError } from '../../../lib/server/http';
import { draftPreview, sendTestDraft, type LetterInput } from '../../../lib/server/newsletter';
import { letterChecks } from '../../../lib/server/newsletter-setup';
import { deleteStep, saveStep, sendTestStep } from '../../../lib/server/newsletter-steps';
import { mailReady } from '../../../lib/server/providers';

interface Body { action?: string; letter?: LetterInput; locale?: unknown; to?: unknown; id?: unknown; step?: Record<string, unknown> }

export const POST = handler('newsletter', async ({ request, locals }) => {
  const b = (await readJson<Body>(request)) ?? {};
  const meta = { ip: locals.ip, userAgent: request.headers.get('user-agent') };
  const locale = typeof b.locale === 'string' && language(b.locale) ? b.locale : defaultLocale();
  const letter = b.letter && typeof b.letter === 'object' ? b.letter : {};
  const to = typeof b.to === 'string' ? b.to : '';
  const id = Number(b.id);
  const known = Number.isInteger(id) && id > 0;
  /** Deneme gönderimi: sağlayıcının hatası olduğu gibi gösterilir (ayar sorunu çözülsün diye). */
  const test = async (send: () => Promise<string>) => {
    try {
      const email = await send();
      // Geliştirmede e-posta kurulu değilse ileti sunucu günlüğüne yazılır.
      return Response.json({ message: env.dev && !mailReady() ? pt('In development it was written to the server log') : pt('Test email sent to {to}', { to: email }) });
    } catch (err) {
      if (err instanceof UserError) throw err;
      console.error('[test email]', err);
      return jsonError((err as Error).message || pt('The test email could not be sent.'), 502);
    }
  };
  switch (b.action) {
    case 'preview': {
      const mail = draftPreview(letter, locale);
      return Response.json({ subject: mail.subject, html: mail.html });
    }
    case 'check':
      return Response.json({ checks: await letterChecks(letter) });
    case 'test':
      return test(() => sendTestDraft(letter, locale, to));
    case 'step-save': {
      const step = saveStep(known ? id : null, b.step ?? {});
      audit('dizi-kaydet', step.subject.slice(0, 80) || null, meta);
      return Response.json({ step });
    }
    case 'step-delete': {
      const gone = known ? deleteStep(id) : null;
      if (gone) audit('dizi-sil', gone.subject.slice(0, 80) || null, meta);
      return Response.json({ ok: true });
    }
    case 'step-test':
      return test(() => sendTestStep(id, locale, to));
  }
  return jsonError(pt('Invalid request.'));
});
