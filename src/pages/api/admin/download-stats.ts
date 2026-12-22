// Bir dosyanın indirme istatistiği: ?id=12&days=30|90|365 (bkz. lib/server/download-stats).
import { pt } from '../../../lib/pt';
import { downloadStats, statDays } from '../../../lib/server/download-stats';
import { handler, idParam, jsonError } from '../../../lib/server/http';

export const GET = handler('download stats', ({ url }) => {
  const id = idParam(url);
  if (!id) return jsonError(pt('File not found.'), 404);
  return Response.json(downloadStats(id, statDays(url.searchParams.get('days'))), { headers: { 'Cache-Control': 'private, no-store' } });
});
