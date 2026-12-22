// İndirme sayıları CSV olarak: ?days=30|90|365, tek dosya için ayrıca ?id=12.
import { downloadsCsv, statDays } from '../../../lib/server/download-stats';
import { handler, idParam } from '../../../lib/server/http';

export const GET = handler('download csv', ({ url }) => new Response(downloadsCsv(statDays(url.searchParams.get('days')), idParam(url)), {
  headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="downloads-${new Date().toISOString().slice(0, 10)}.csv"`, 'Cache-Control': 'no-store' },
}));
