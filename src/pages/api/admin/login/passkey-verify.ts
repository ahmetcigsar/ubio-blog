import { pt } from '../../../../lib/pt';
import type { APIRoute } from 'astro';
import { passkeyLoginVerify, signIn, takeNext } from '../../../../lib/server/auth';
import { auditFailedLogin } from '../../../../lib/server/audit';
import { loginLimitIp } from '../../../../lib/server/auth-state';
import { endSecondStep } from '../../../../lib/server/second-step';

export const POST: APIRoute = async ({ cookies, request, locals }) => {
  const ctx = { ip: locals.ip, userAgent: request.headers.get('user-agent'), country: locals.country };
  // Giriş sayfasıyla aynı sınır: oturumsuz açık bir uç olduğu için döngüyle çağrılamasın.
  if (!loginLimitIp('giris', ctx.ip, 10, 10 * 60_000, 4)) return new Response(pt('Too many attempts. Try again in ten minutes.'), { status: 429 });
  try {
    const { response, remember } = await request.json();
    if (await passkeyLoginVerify(cookies, response)) {
      signIn(cookies, 'Passkey', ctx);
      // Paroladan sonraki ikinci adım bekliyorsa burada tamamlanır.
      endSecondStep(cookies, remember === true);
      return Response.json({ ok: true, next: takeNext(cookies) });
    }
  } catch (err) {
    console.error('[sign-in] passkey verification error:', err);
  }
  auditFailedLogin('Passkey', ctx);
  return new Response(pt('Could not be verified'), { status: 401 });
};
