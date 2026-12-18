import { pt } from '../../../../lib/pt';
import type { APIRoute } from 'astro';
import { passkeyLoginOptions } from '../../../../lib/server/auth';
import { limitIp } from '../../../../lib/server/security';

export const POST: APIRoute = async ({ cookies, locals }) => {
  if (!limitIp('giris', locals.ip, 10, 10 * 60_000, 4)) return new Response(pt('Too many attempts'), { status: 429 });
  return Response.json(await passkeyLoginOptions(cookies));
};
