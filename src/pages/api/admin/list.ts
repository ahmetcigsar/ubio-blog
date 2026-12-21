// Listeler: seçenekler (GET), kaydet (POST, JSON), sırala, yayınla, kopyala, kayıt ekle ya da geri al (PATCH) ve çöpe taşı (DELETE).
import { pt } from '../../../lib/pt';
import type { APIRoute } from 'astro';
import { audit } from '../../../lib/server/audit';
import { eq } from 'drizzle-orm';
import { db, schema } from '../../../db';
import { addToList, removeFromList, deleteList, duplicateList, ListError, listLists, pickEntries, previewRule, reorderLists, restoreList, saveList, setListPublished, type ListInput, type RemovedEntry } from '../../../lib/server/lists';
import { pingList, pingListGone } from '../../../lib/server/indexnow';

const idOf = (url: URL) => {
  const id = Number(url.searchParams.get('id'));
  return Number.isInteger(id) && id > 0 ? id : null;
};

/** Ekleme kutusundaki "Listeye ekle" seçenekleri (elle sıralanan listeler, Listeler sayfasındaki sırayla);
 *  ?pick=1&q=&category=&favorite=1&min=&offset= liste düzenleyicisinin kayıt seçicisi; ?rule=<json> akıllı liste önizlemesi. */
export const GET: APIRoute = ({ url }) => {
  const p = url.searchParams;
  if (p.has('rule')) {
    let rule: unknown = null;
    try {
      rule = JSON.parse(p.get('rule') ?? '');
    } catch {}
    return Response.json({ items: previewRule(rule) });
  }
  if (p.has('pick')) {
    return Response.json(pickEntries({ q: p.get('q') ?? '', categoryId: Number(p.get('category')) || undefined, favorite: p.get('favorite') === '1', minRating: Number(p.get('min')) || undefined, offset: Number(p.get('offset')) || 0 }));
  }
  return Response.json(listLists({ all: true }).filter(({ list }) => !list.rule).map(({ list, count }) => ({ id: list.id, title: list.title, count, published: list.published })));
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
 *  Kayıt düzenleyicisi: { action: 'remove', id, ids: [kayıt] } listeden çıkarır ve çıkarılan satırı döndürür (çok kayıtta sayıyı);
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
      // Tek kayıt (kayıt düzenleyicisi): çıkarılan satır geri alınabilsin diye döner. Çok kayıt (Kayıtlar'daki seçim): sayı.
      const ids = [...new Set(b.ids.map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 200);
      const results = ids.map((x) => removeFromList(id, x));
      const count = results.filter((r) => r.removed).length;
      if (count && results[0]!.list.published) pingList(id);
      return Response.json(ids.length === 1 ? { removed: results[0]!.removed, count } : { count });
    }
    if (b?.action === 'duplicate' && Number.isInteger(id)) return Response.json({ id: duplicateList(id) });
    // Çöpten geri alma (Listeler → Silinenler ya da silme bildirimindeki "Geri al").
    if (b?.action === 'restore' && Number.isInteger(id)) {
      const row = restoreList(id);
      if (!row) return Response.json({ error: pt('List not found.') }, { status: 404 });
      if (row.published) pingList(id);
      return Response.json({ id });
    }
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
  return Response.json({ id: row.id, title: row.title });
};
