// Yazı kategorileri: kaydet (JSON), sırala ve sil. Her yanıt güncel kategori listesini taşır.
// Kayıtların bölümleri (Kayıtlar → Bölümler) /api/admin/category'dedir.
import { pt } from '../../../lib/pt';
import { audit } from '../../../lib/server/audit';
import { pingPostCategory } from '../../../lib/server/indexnow';
import { deletePostCategory, postCategoryRows, reorderPostCategories, savePostCategory, type PostCategoryInput } from '../../../lib/server/post-categories';
import { handler, idParam, jsonError, readJson } from '../../../lib/server/http';

const ctxOf = (request: Request, ip: string) => ({ ip, userAgent: request.headers.get('user-agent') });

export const POST = handler('post-category', async ({ request, url, locals }) => {
  const body = await readJson<PostCategoryInput>(request);
  if (!body) return jsonError(pt('Invalid request.'));
  const id = savePostCategory(body, idParam(url));
  pingPostCategory(id);
  audit('yazi-kategori-kaydet', String(body.title ?? '').slice(0, 80), ctxOf(request, locals.ip));
  return Response.json({ id, categories: postCategoryRows() });
}, () => pt('The category could not be saved.'));

/** Sıra: { order: [kimlikler] } */
export const PATCH = handler('post-category', async ({ request }) => {
  const body = (await readJson<{ order?: unknown }>(request)) ?? {};
  reorderPostCategories(body.order);
  return Response.json({ categories: postCategoryRows() });
});

export const DELETE = handler('post-category', ({ url, request, locals }) => {
  const id = idParam(url);
  const row = id ? deletePostCategory(id) : null;
  if (!row) return jsonError(pt('Category not found.'), 404);
  audit('yazi-kategori-sil', row.title, ctxOf(request, locals.ip));
  return Response.json({ categories: postCategoryRows() });
});
