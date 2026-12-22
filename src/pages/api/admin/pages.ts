// Sayfa listesindeki toplu işlemler ve çöp kutusunu boşaltma; yanıt listenin yeni hâlini de taşır. GET ?q= metinde arar.
import type { APIRoute } from 'astro';
import { handler, readJson } from '../../../lib/server/http';
import { bulkPages, emptyPageTrash } from '../../../lib/server/page-admin';
import { pageListRows, searchPageBodies } from '../../../lib/server/page-list';

export const GET: APIRoute = handler('pages', ({ url }) => Response.json({ hits: searchPageBodies(url.searchParams.get('q') ?? '') }));

export const POST: APIRoute = handler('pages', async ({ request, locals }) => {
  const b = await readJson(request);
  const ctx = { ip: locals.ip, userAgent: request.headers.get('user-agent') };
  const changed = b?.action === 'empty-trash' ? await emptyPageTrash(ctx) : await bulkPages(b?.ids, b?.action, b?.restore, ctx);
  return Response.json({ changed, rows: pageListRows() });
});
