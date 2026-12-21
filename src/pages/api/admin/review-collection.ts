// İnceleme derlemeleri (Reviews modülü): kaydet (JSON), sırala ve sil. Derleme, kuralına uyan incelemeleri (bir kategori,
// en az bir puan, bir yıl; puana ya da tarihe göre, en çok bir sayı) kendi sayfasında listeler: /incelemeler/<adres>.
// Her yanıt güncel derleme listesini taşır.
import { pt } from '../../../lib/pt';
import { audit } from '../../../lib/server/audit';
import { pingReviewCollection } from '../../../lib/server/indexnow';
import { deleteReviewCollection, reorderReviewCollections, reviewCollectionRows, saveReviewCollection, type ReviewCollectionInput } from '../../../lib/server/reviews';
import { handler, idParam, jsonError, readJson } from '../../../lib/server/http';

const ctxOf = (request: Request, ip: string) => ({ ip, userAgent: request.headers.get('user-agent') });

export const POST = handler('review-collection', async ({ request, url, locals }) => {
  const body = await readJson<ReviewCollectionInput>(request);
  if (!body) return jsonError(pt('Invalid request.'));
  const id = saveReviewCollection(body, idParam(url));
  pingReviewCollection(id);
  audit('inceleme-derleme-kaydet', String(body.title ?? '').slice(0, 80), ctxOf(request, locals.ip));
  return Response.json({ id, collections: reviewCollectionRows() });
}, () => pt('The collection could not be saved.'));

/** Sıra: { order: [derlemelerin kimlikleri] } */
export const PATCH = handler('review-collection', async ({ request }) => {
  const body = (await readJson<{ order?: unknown }>(request)) ?? {};
  reorderReviewCollections(body.order);
  return Response.json({ collections: reviewCollectionRows() });
});

export const DELETE = handler('review-collection', ({ url, request, locals }) => {
  const id = idParam(url);
  const row = id ? deleteReviewCollection(id) : null;
  if (!row) return jsonError(pt('Collection not found.'), 404);
  audit('inceleme-derleme-sil', row.title, ctxOf(request, locals.ip));
  return Response.json({ collections: reviewCollectionRows() });
});
