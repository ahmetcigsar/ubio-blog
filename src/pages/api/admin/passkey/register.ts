import { pt } from '../../../../lib/pt';
import type { APIRoute } from 'astro';
import { firstPasskeyInSetup, setupPending } from '../../../../lib/server/setup';
import { passkeyRegisterVerify, reauthRequired } from '../../../../lib/server/auth';
import { audit } from '../../../../lib/server/audit';
import { notifySecurityChange } from '../../../../lib/server/security-mail';

export const POST: APIRoute = async ({ cookies, request, locals }) => {
  const denied = (firstPasskeyInSetup() ? null : reauthRequired(cookies));
  if (denied) return denied;
  try {
    const { response, name } = await request.json();
    if (await passkeyRegisterVerify(cookies, response, String(name ?? ''))) {
      const label = String(name ?? '').trim().slice(0, 60) || 'Passkey';
      const ctx = { ip: locals.ip, userAgent: request.headers.get('user-agent'), country: locals.country };
      audit('passkey-ekle', label, ctx);
      if (!setupPending()) notifySecurityChange(pt('A passkey was added: {name}', { name: label }), ctx);
      return Response.json({ ok: true });
    }
  } catch (err) {
    console.error('[passkey] registration error:', err);
  }
  return new Response(pt('The passkey could not be saved'), { status: 400 });
};
