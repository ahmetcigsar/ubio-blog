import { pt } from '../../../../lib/pt';
import type { APIRoute } from 'astro';
import { createSession, passkeyLoginVerify, takeNext } from '../../../../lib/server/auth';
import { audit, auditFailedLogin } from '../../../../lib/server/audit';
import { rateLimit } from '../../../../lib/server/security';

export const POST: APIRoute = async ({ cookies, request, locals }) => {
  const ctx = { ip: locals.ip, userAgent: request.headers.get('user-agent'), country: locals.country };
  // Giriş sayfasıyla aynı sınır: oturumsuz açık bir uç olduğu için döngüyle çağrılamasın.
  if (!rateLimit(`giris:${ctx.ip}`, 10, 10 * 60_000)) return new Response(pt('Too many attempts. Try again in ten minutes.'), { status: 429 });
  try {
    if (await passkeyLoginVerify(cookies, await request.json())) {
      const { newDevice } = createSession(cookies, ctx.userAgent, 'Passkey', ctx.country);
      audit('giris', newDevice ? pt('Passkey · new device') : 'Passkey', ctx);
      return Response.json({ ok: true, next: takeNext(cookies) });
    }
  } catch (err) {
    console.error('[sign-in] passkey verification error:', err);
  }
  auditFailedLogin('Passkey', ctx);
  return new Response(pt('Could not be verified'), { status: 401 });
};
