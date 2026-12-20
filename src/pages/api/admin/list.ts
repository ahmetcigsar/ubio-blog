// Listeler: kaydet (POST, JSON), sırala, yayınla, kopyala ya da kayıt ekle (PATCH) ve sil (DELETE).
import { pt } from '../../../lib/pt';
import type { APIRoute } from 'astro';
import { audit } from '../../../lib/server/audit';
import { eq } from 'drizzle-orm';
import { db, schema } from '../../../db';
import { addToList, removeFromList, deleteList, duplicateList, ListError, reorderLists, saveList, setListPublished, type ListInput, type RemovedEntry } from '../../../lib/server/lists';
import { pingList, pingListGone } from '../../../lib/server/indexnow';

const idOf = (url: URL) => {
  const id = Number(url.searchParams.get('id'));
  return Number.isInteger(id) && id > 0 ? id : null;
};

export const POST: APIRoute = async ({ request, url }) => {
  const body = (await request.json().catch(() => null)) as ListInput | null;
  if (!body) return Response.json({ error: pt('Invalid request.') }, { status: 400 });
  try {
    const id = saveList(body, idOf(url));
    pingList(id);
    // Düzenleyicideki "Sitede gör" bağlantısı kaydedilen adresi kullansın.
    const row = db.select({ slug: schema.lists.slug, published: schema.lists.published }).from(schema.lists).where(eq(schema.lists.id, id)).get();
    return Response.json({ id, slug: row?.slug, published: row?.published });
  } catch (err) {
    if (err instanceof ListError) return Response.json({ error: err.message }, { status: 400 });
    console.error('[lists]', err);
    return Response.json({ error: pt('The list could not be saved.') }, { status: 500 });
  }
};

/** Listeler sayfasının işlemleri: { action: 'reorder', ids } | { action: 'publish', id, published } | { action: 'duplicate', id }.
 *  Kayıtlar'daki çoklu seçim: { action: 'add', id, ids } kayıtları listenin sonuna ekler.
 *  Kayıt düzenleyicisi: { action: 'remove', id, ids: [kayıt] } listeden çıkarır ve çıkarılan satırı döndürür;
 *  aynı satır { action: 'add', id, ids: [kayıt], restore } ile eski yerine konur. */
export const PATCH: APIRoute = async ({ request }) => {
  const b = (await request.json().catch(() => null)) as { action?: unknown; id?: unknown; ids?: unknown; published?: unknown; restore?: RemovedEntry } | null;
  const id = Number(b?.id);
  try {
    if (b?.action === 'reorder' && Array.isArray(b.ids)) {
      reorderLists(b.ids.map(Number).filter((n) => Number.isInteger(n) && n > 0));
      return new Response(null, { status: 204 });
    }
    if (b?.action === 'publish' && Number.isInteger(id) && typeof b.published === 'boolean') {
      const row = setListPublished(id, b.published);
      if (b.published) pingList(id);
      else pingListGone(row);
      return Response.json({ published: b.published });
    }
    if (b?.action === 'add' && Number.isInteger(id) && Array.isArray(b.ids)) {
      const { list, added, already } = addToList(id, b.ids.map(Number), b.restore && typeof b.restore === 'object' ? b.restore : undefined);
      if (added && list.published) pingList(id);
      return Response.json({ added, already });
    }
    if (b?.action === 'remove' && Number.isInteger(id) && Array.isArray(b.ids) && Number.isInteger(Number(b.ids[0]))) {
      const { list, removed } = removeFromList(id, Number(b.ids[0]));
      if (removed && list.published) pingList(id);
      return Response.json({ removed });
    }
    if (b?.action === 'duplicate' && Number.isInteger(id)) return Response.json({ id: duplicateList(id) });
    return Response.json({ error: pt('Invalid request.') }, { status: 400 });
  } catch (err) {
    if (err instanceof ListError) return Response.json({ error: err.message }, { status: 400 });
    console.error('[lists]', err);
    return Response.json({ error: pt('The action could not be completed.') }, { status: 500 });
  }
};

export const DELETE: APIRoute = ({ url, request, locals }) => {
  const id = idOf(url);
  const row = id ? deleteList(id) : null;
  if (!row) return Response.json({ error: pt('List not found.') }, { status: 404 });
  pingListGone(row);
  audit('liste-sil', row.title, { ip: locals.ip, userAgent: request.headers.get('user-agent') });
  return new Response(null, { status: 204 });
};
