// Yeniden doğrulama: önemli işlemlerden önce (passkey ekleme ya da silme, yedek ve abone indirme) panel kimliği
// parola, passkey ya da e-posta koduyla yeniden sorar. Başarılı doğrulama oturumu FRESH_MINUTES dakika "taze" yapar.
// Eylemler: durum, parola, passkey-secenek, passkey, kod-iste, kod.
import { pt } from '../../../lib/pt';
import type { APIRoute } from 'astro';
import { emailLoginEnabled, FRESH_MINUTES, isFresh, listPasskeys, markVerified, passkeyLoginOptions, passkeyLoginVerify, passwordLoginEnabled, requestOtp, verifyOtp, verifyOwnPassword } from '../../../lib/server/auth';
import { audit, auditFailedLogin } from '../../../lib/server/audit';
import { env } from '../../../lib/server/env';
import { loginLimitIp } from '../../../lib/server/auth-state';

export const POST: APIRoute = async ({ cookies, request, locals }) => {
  const ctx = { ip: locals.ip, userAgent: request.headers.get('user-agent'), country: locals.country };
  const body = (await request.json().catch(() => ({}))) as { action?: string; response?: unknown; code?: string; password?: string };
  const ok = (method: string) => {
    markVerified(cookies);
    audit('dogrula', method, ctx);
    return Response.json({ ok: true });
  };
  const fail = (method: string, message: string) => {
    auditFailedLogin(pt('Confirmed again · {method}', { method }), ctx);
    return Response.json({ error: message }, { status: 401 });
  };

  switch (body.action) {
    case 'durum':
      return Response.json({ fresh: isFresh(cookies), password: passwordLoginEnabled(), passkey: listPasskeys().length > 0, email: emailLoginEnabled(), minutes: FRESH_MINUTES });
    case 'parola':
      if (!loginLimitIp('dogrula', ctx.ip, 10, 10 * 60_000, 4)) return Response.json({ error: pt('Too many attempts. Try again shortly.') }, { status: 429 });
      if (verifyOwnPassword(String(body.password ?? ''), ctx.ip)) return ok(pt('Password'));
      return fail(pt('Password'), pt('The password is wrong.'));
    case 'passkey-secenek':
      if (!loginLimitIp('dogrula', ctx.ip, 10, 10 * 60_000, 4)) return Response.json({ error: pt('Too many attempts. Try again shortly.') }, { status: 429 });
      return Response.json(await passkeyLoginOptions(cookies));
    case 'passkey':
      try {
        if (await passkeyLoginVerify(cookies, body.response as Parameters<typeof passkeyLoginVerify>[1])) return ok('Passkey');
      } catch (err) {
        console.error('[verification] passkey error:', err);
      }
      return fail('Passkey', pt('The passkey could not be verified.'));
    case 'kod-iste':
      if (!emailLoginEnabled()) return Response.json({ error: pt('Verification with an email code is off.') }, { status: 400 });
      await requestOtp(cookies, env.adminEmail!, ctx.ip);
      return Response.json({ ok: true });
    case 'kod':
      if (!loginLimitIp('dogrula', ctx.ip, 10, 10 * 60_000, 4)) return Response.json({ error: pt('Too many attempts. Try again shortly.') }, { status: 429 });
      if (verifyOtp(cookies, String(body.code ?? ''))) return ok(pt('Email code'));
      return fail(pt('Email code'), pt('The code is wrong or has expired.'));
    default:
      return Response.json({ error: pt('Unknown action') }, { status: 400 });
  }
};
