// Abone listesi CSV olarak (E-bülten → Aboneler → CSV indir).
import type { APIRoute } from 'astro';
import { audit } from '../../../lib/server/audit';
import { listSubscribers, subscribersCsv } from '../../../lib/server/newsletter';
import { reauthRequired } from '../../../lib/server/auth';

export const GET: APIRoute = ({ request, locals, cookies }) => {
  const denied = reauthRequired(cookies);
  if (denied) return denied;
  audit('abone-disa-aktar', `${listSubscribers().length} abone`, { ip: locals.ip, userAgent: request.headers.get('user-agent') });
  const day = new Date().toISOString().slice(0, 10);
  return new Response(subscribersCsv(), {
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="aboneler-${day}.csv"`, 'Cache-Control': 'no-store' },
  });
};
