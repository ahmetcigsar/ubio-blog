import type { APIRoute } from 'astro';
import { createSession, passkeyLoginVerify, takeNext } from '../../../../lib/server/auth';

export const POST: APIRoute = async ({ cookies, request }) => {
  try {
    if (await passkeyLoginVerify(cookies, await request.json())) {
      createSession(cookies, request.headers.get('user-agent'));
      return Response.json({ ok: true, next: takeNext(cookies) });
    }
  } catch (err) {
    console.error('[giriş] passkey doğrulama hatası:', err);
  }
  return new Response('Doğrulanamadı', { status: 401 });
};
