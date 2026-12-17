// "Ben de sevdim" (bkz. lib/server/likes): { list, media, on, token } → { n, token }. Yalnızca JSON kabul edilir:
// tarayıcı başka bir siteden JSON gönderemez (bkz. lib/server/origin).
import type { APIRoute } from 'astro';
import { react, type LikeInput } from '../../lib/server/likes';
import { looksLikeBot } from '../../lib/server/traffic';

const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export const POST: APIRoute = async ({ request, locals }) => {
  if (!request.headers.get('content-type')?.startsWith('application/json')) return reply({}, 415);
  const body = (await request.json().catch(() => null)) as LikeInput | null;
  const out = body && typeof body === 'object' ? react(body, locals.ip, !locals.admin && !looksLikeBot(request.headers.get('user-agent'))) : null;
  return out ? reply(out) : reply({}, 404);
};
