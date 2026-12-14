// Yeniden doğrulama: önemli işlemlerden önce (passkey ekleme ya da silme, yedek ve abone indirme) panel kimliği
// passkey ya da e-posta koduyla yeniden sorar. Başarılı doğrulama oturumu FRESH_MINUTES dakika "taze" yapar.
// Eylemler: durum, passkey-secenek, passkey, kod-iste, kod.
import type { APIRoute } from 'astro';
import { emailLoginEnabled, FRESH_MINUTES, isFresh, listPasskeys, markVerified, passkeyLoginOptions, passkeyLoginVerify, requestOtp, verifyOtp } from '../../../lib/server/auth';
import { audit, auditFailedLogin } from '../../../lib/server/audit';
import { env } from '../../../lib/server/env';
import { rateLimit } from '../../../lib/server/security';

export const POST: APIRoute = async ({ cookies, request, locals }) => {
  const ctx = { ip: locals.ip, userAgent: request.headers.get('user-agent'), country: locals.country };
  const body = (await request.json().catch(() => ({}))) as { action?: string; response?: unknown; code?: string };
  const ok = (method: string) => {
    markVerified(cookies);
    audit('dogrula', method, ctx);
    return Response.json({ ok: true });
  };
  const fail = (method: string, message: string) => {
    auditFailedLogin(`Yeniden doğrulama · ${method}`, ctx);
    return Response.json({ error: message }, { status: 401 });
  };

  switch (body.action) {
    case 'durum':
      return Response.json({ fresh: isFresh(cookies), passkey: listPasskeys().length > 0, email: emailLoginEnabled(), minutes: FRESH_MINUTES });
    case 'passkey-secenek':
      if (!rateLimit(`dogrula:${ctx.ip}`, 10, 10 * 60_000)) return Response.json({ error: 'Çok fazla deneme. Biraz sonra yeniden deneyin.' }, { status: 429 });
      return Response.json(await passkeyLoginOptions(cookies));
    case 'passkey':
      try {
        if (await passkeyLoginVerify(cookies, body.response as Parameters<typeof passkeyLoginVerify>[1])) return ok('Passkey');
      } catch (err) {
        console.error('[doğrulama] passkey hatası:', err);
      }
      return fail('Passkey', 'Passkey doğrulanamadı.');
    case 'kod-iste':
      if (!emailLoginEnabled()) return Response.json({ error: 'E-posta koduyla doğrulama kapalı.' }, { status: 400 });
      await requestOtp(cookies, env.adminEmail!, ctx.ip);
      return Response.json({ ok: true });
    case 'kod':
      if (!rateLimit(`dogrula:${ctx.ip}`, 10, 10 * 60_000)) return Response.json({ error: 'Çok fazla deneme. Biraz sonra yeniden deneyin.' }, { status: 429 });
      if (verifyOtp(cookies, String(body.code ?? ''))) return ok('E-posta kodu');
      return fail('E-posta kodu', 'Kod yanlış ya da süresi dolmuş.');
    default:
      return Response.json({ error: 'Bilinmeyen işlem' }, { status: 400 });
  }
};
