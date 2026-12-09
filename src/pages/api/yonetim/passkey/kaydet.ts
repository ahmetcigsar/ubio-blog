import type { APIRoute } from 'astro';
import { passkeyRegisterVerify } from '../../../../lib/server/auth';

export const POST: APIRoute = async ({ cookies, request }) => {
  try {
    const { response, name } = await request.json();
    if (await passkeyRegisterVerify(cookies, response, String(name ?? ''))) return Response.json({ ok: true });
  } catch (err) {
    console.error('[passkey] kayıt hatası:', err);
  }
  return new Response('Passkey kaydedilemedi', { status: 400 });
};
