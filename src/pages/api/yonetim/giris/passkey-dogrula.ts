import type { APIRoute } from 'astro';
import { createSession, passkeyLoginVerify, takeNext } from '../../../../lib/server/auth';
import { audit } from '../../../../lib/server/audit';

export const POST: APIRoute = async ({ cookies, request, locals }) => {
  const ctx = { ip: locals.ip, userAgent: request.headers.get('user-agent') };
  try {
    if (await passkeyLoginVerify(cookies, await request.json())) {
      createSession(cookies, ctx.userAgent);
      audit('giris', 'Passkey', ctx);
      return Response.json({ ok: true, next: takeNext(cookies) });
    }
  } catch (err) {
    console.error('[giriş] passkey doğrulama hatası:', err);
  }
  audit('giris-hatali', 'Passkey', ctx);
  return new Response('Doğrulanamadı', { status: 401 });
};
