// Listeler: kaydet (JSON) ve sil.
import type { APIRoute } from 'astro';
import { audit } from '../../../lib/server/audit';
import { deleteList, ListError, saveList, type ListInput } from '../../../lib/server/lists';

const idOf = (url: URL) => {
  const id = Number(url.searchParams.get('id'));
  return Number.isInteger(id) && id > 0 ? id : null;
};

export const POST: APIRoute = async ({ request, url }) => {
  const body = (await request.json().catch(() => null)) as ListInput | null;
  if (!body) return Response.json({ error: 'Geçersiz istek.' }, { status: 400 });
  try {
    return Response.json({ id: saveList(body, idOf(url)) });
  } catch (err) {
    if (err instanceof ListError) return Response.json({ error: err.message }, { status: 400 });
    console.error('[liste]', err);
    return Response.json({ error: 'Liste kaydedilemedi.' }, { status: 500 });
  }
};

export const DELETE: APIRoute = ({ url, request, locals }) => {
  const id = idOf(url);
  const row = id ? deleteList(id) : null;
  if (!row) return Response.json({ error: 'Liste bulunamadı.' }, { status: 404 });
  audit('liste-sil', row.titleTr, { ip: locals.ip, userAgent: request.headers.get('user-agent') });
  return new Response(null, { status: 204 });
};
