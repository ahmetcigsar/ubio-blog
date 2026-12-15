import { pt } from '../../../../lib/pt';
import type { APIRoute } from 'astro';
import { firstPasskeyInSetup } from '../../../../lib/server/setup';
import { passkeyRegisterVerify, reauthRequired } from '../../../../lib/server/auth';
import { audit } from '../../../../lib/server/audit';

export const POST: APIRoute = async ({ cookies, request, locals }) => {
  const denied = (firstPasskeyInSetup() ? null : reauthRequired(cookies));
  if (denied) return denied;
  try {
    const { response, name } = await request.json();
    if (await passkeyRegisterVerify(cookies, response, String(name ?? ''))) {
      audit('passkey-ekle', String(name ?? '') || 'Passkey', { ip: locals.ip, userAgent: request.headers.get('user-agent') });
      return Response.json({ ok: true });
    }
  } catch (err) {
    console.error('[passkey] registration error:', err);
  }
  return new Response(pt('The passkey could not be saved'), { status: 400 });
};
