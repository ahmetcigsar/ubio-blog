// E-bülten bağlantısı: tıklama sayılır (kimin tıkladığı tutulmaz) ve asıl adrese yönlendirilir.
// Hedef yalnızca gönderim sırasında kaydedilmiş adreslerden biri olabilir: başka bir adrese yönlendirmek için kullanılamaz.
import type { APIRoute } from 'astro';
import { followLink } from '../../../lib/server/newsletter';
import { env } from '../../../lib/server/env';
import { hashIp } from '../../../lib/server/security';

export const GET: APIRoute = ({ params, locals }) => {
  const id = Number(params.id);
  const to = Number.isInteger(id) && id > 0 ? followLink(id, hashIp(locals.ip)) : null;
  return new Response(null, { status: 302, headers: { Location: to ?? env.siteUrl, 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });
};
