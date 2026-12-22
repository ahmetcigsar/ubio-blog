// Abone listesi CSV olarak (E-bülten → Aboneler → CSV indir).
import { pt } from '../../../lib/pt';
import type { APIRoute } from 'astro';
import { audit } from '../../../lib/server/audit';
import { filterOf, findSubscribers, subscribersCsv } from '../../../lib/server/newsletter';
import { reauthRequired } from '../../../lib/server/auth';

export const GET: APIRoute = ({ request, locals, cookies, url }) => {
  const denied = reauthRequired(cookies);
  if (denied) return denied;
  // Listedeki süzgeç dosyaya da uygulanır.
  const filter = filterOf(url.searchParams);
  audit('abone-disa-aktar', pt('{n} {n|subscriber|subscribers}', { n: findSubscribers(filter).total }), { ip: locals.ip, userAgent: request.headers.get('user-agent') });
  const day = new Date().toISOString().slice(0, 10);
  return new Response(subscribersCsv(filter), {
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="subscribers-${day}.csv"`, 'Cache-Control': 'no-store' },
  });
};
