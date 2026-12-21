// İnceleme kategorileri (Reviews modülü): kaydet (JSON), sırala ve sil. Her yanıt güncel kategori listesini taşır; kayıt
// yanıtı yazı düzenleyicisinin seçim listesini de (`options`): kategori düzenleyiciden de oluşturulabilir.
import { pt } from '../../../lib/pt';
import { audit } from '../../../lib/server/audit';
import { pingReviewCategory } from '../../../lib/server/indexnow';
import { deleteReviewCategory, reorderReviewCategories, reviewCategoryOptions, reviewCategoryRows, saveReviewCategory, type ReviewCategoryInput } from '../../../lib/server/reviews';
import { handler, idParam, jsonError, readJson } from '../../../lib/server/http';

const ctxOf = (request: Request, ip: string) => ({ ip, userAgent: request.headers.get('user-agent') });

export const POST = handler('review-category', async ({ request, url, locals }) => {
  const body = await readJson<ReviewCategoryInput>(request);
  if (!body) return jsonError(pt('Invalid request.'));
  const id = saveReviewCategory(body, idParam(url));
  pingReviewCategory(id);
  audit('inceleme-kategori-kaydet', String(body.title ?? '').slice(0, 80), ctxOf(request, locals.ip));
  return Response.json({ id, categories: reviewCategoryRows(), options: reviewCategoryOptions() });
}, () => pt('The category could not be saved.'));

/** Sıra: { order: [kardeş kategorilerin kimlikleri] } */
export const PATCH = handler('review-category', async ({ request }) => {
  const body = (await readJson<{ order?: unknown }>(request)) ?? {};
  reorderReviewCategories(body.order);
  return Response.json({ categories: reviewCategoryRows() });
});

export const DELETE = handler('review-category', ({ url, request, locals }) => {
  const id = idParam(url);
  const row = id ? deleteReviewCategory(id) : null;
  if (!row) return jsonError(pt('Category not found.'), 404);
  audit('inceleme-kategori-sil', row.title, ctxOf(request, locals.ip));
  return Response.json({ categories: reviewCategoryRows() });
});
