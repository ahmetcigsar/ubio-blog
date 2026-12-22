// Aboneleri dışarıdan yönetme (POST/GET/DELETE /api/v1/subscribers, POST /api/v1/bounces). Panelin kullandığı aynı işlevlerden
// geçer: izinsiz eklenen adres önce onaylar, çıkmış kişi onaylı olarak geri eklenemez. Yanıtlar İngilizcedir.
import type { APIContext, APIRoute } from 'astro';
import { defaultLocale, language } from '../i18n';
import { requireApiKey } from './api-keys';
import { audit } from './audit';
import { UserError } from './http';
import {
  cleanEmail, importSubscribers, newsletterOn, statusOfSubscriber, stopSubscriber, subscribe, subscriberByEmail, subscriberCounts, suppressionOf, unsubscribeEmail, validEmail, type Subscriber,
} from './newsletter';

type Body = Record<string, unknown>;
type Answer = { status: number; body: Body; /** Hareket kaydına yazılacak alan adı. */ log?: string };
const headers = { 'Cache-Control': 'no-store' };

export const subscriberEndpoint = (fn: (body: Body, ctx: APIContext) => Answer | Promise<Answer>): APIRoute => async (ctx) => {
  const { request, locals } = ctx;
  try {
    const key = requireApiKey(request, locals, 'subscribers');
    let body: Body = {};
    if (request.method !== 'GET') {
      const raw = (await request.json().catch(() => null)) as Body | null;
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new UserError('Send a JSON object.');
      body = raw;
    }
    const out = await fn(body, ctx);
    // Hareket kaydına adresin kendisi değil, yalnızca alan adı yazılır.
    if (out.log) audit('api-ekle', `${key.name} · ${request.method} ${out.log}`, { ip: locals.ip, userAgent: request.headers.get('user-agent') });
    return Response.json(out.body, { status: out.status, headers });
  } catch (err) {
    if (err instanceof UserError) return Response.json({ error: err.message }, { status: err.status, headers });
    console.error('[api]', err);
    return Response.json({ error: 'Something went wrong on the server.' }, { status: 500, headers });
  }
};

const emailOf = (v: unknown) => {
  if (typeof v !== 'string' || !validEmail(v)) throw new UserError('"email" must be an email address.');
  return cleanEmail(v);
};
const domain = (email: string) => email.replace(/^.*@/, '…@');
const view = (s: Subscriber): Body => ({
  email: s.email, status: statusOfSubscriber(s), language: s.locale, frequency: s.frequency, requestedAt: s.createdAt.toISOString(), confirmedAt: s.confirmedAt?.toISOString() ?? null,
});

export async function addSubscriber(b: Body): Promise<Answer> {
  const email = emailOf(b.email);
  if (b.language !== undefined && !(typeof b.language === 'string' && language(b.language))) throw new UserError('"language" must be one of the languages of the site.');
  if (b.confirmed !== undefined && typeof b.confirmed !== 'boolean') throw new UserError('"confirmed" must be true or false.');
  if (!newsletterOn()) throw new UserError('The Newsletter module is switched off or email is not set up on this site.', 409);
  const locale = (b.language as string | undefined) ?? defaultLocale();
  const before = subscriberByEmail(email);
  if (b.confirmed === true && !before) {
    if (suppressionOf(email)) throw new UserError('This person unsubscribed or their address does not accept email. Leave out "confirmed" so that they can confirm themselves.', 409);
    importSubscribers(`${email},${locale}`, { consent: true, locale, source: 'api' });
  } else {
    try {
      await subscribe(email, locale, { source: 'api' });
    } catch (err) {
      console.error('[api] the confirmation email could not be sent:', err);
      throw new UserError('The confirmation email could not be sent. It is tried again by itself.', 502);
    }
  }
  return { status: before ? 200 : 201, body: view(subscriberByEmail(email)!), log: domain(email) };
}

export function readSubscriber(_b: Body, { url }: APIContext): Answer {
  const raw = url.searchParams.get('email');
  if (raw === null) {
    const { confirmed, pending, stopped } = subscriberCounts();
    return { status: 200, body: { confirmed, pending, stopped } };
  }
  const s = subscriberByEmail(emailOf(raw));
  if (!s) throw new UserError('There is no subscriber with this address.', 404);
  return { status: 200, body: view(s) };
}

export function removeSubscriber(b: Body): Answer {
  const email = emailOf(b.email);
  if (!unsubscribeEmail(email)) throw new UserError('There is no subscriber with this address.', 404);
  return { status: 200, body: { email, status: 'unsubscribed' }, log: domain(email) };
}

export function reportBounce(b: Body): Answer {
  const email = emailOf(b.email);
  if (b.type !== 'bounce' && b.type !== 'complaint') throw new UserError('"type" must be "bounce" (a permanent failure) or "complaint" (marked as spam).');
  const s = subscriberByEmail(email);
  if (!s) throw new UserError('There is no subscriber with this address.', 404);
  stopSubscriber(s, b.type === 'bounce' ? 'bounced' : 'complaint');
  return { status: 200, body: view(subscriberByEmail(email)!), log: domain(email) };
}
