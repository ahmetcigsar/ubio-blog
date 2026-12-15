// Kategoriler: kaydet (JSON), sırala ve sil. Her yanıt güncel kategori listesini taşır.
import { audit } from '../../../lib/server/audit';
import { pingCategory } from '../../../lib/server/indexnow';
import { categoryRows, deleteCategory, reorderCategories, saveCategory, type CategoryInput } from '../../../lib/server/categories';
import { handler, idParam, jsonError, readJson } from '../../../lib/server/http';

const ctxOf = (request: Request, ip: string) => ({ ip, userAgent: request.headers.get('user-agent') });

export const POST = handler('kategori', async ({ request, url, locals }) => {
  const body = await readJson<CategoryInput>(request);
  if (!body) return jsonError('Geçersiz istek.');
  const id = saveCategory(body, idParam(url));
  pingCategory(id);
  audit('kategori-kaydet', String(body.title ?? '').slice(0, 80), ctxOf(request, locals.ip));
  return Response.json({ id, categories: categoryRows() });
}, 'Kategori kaydedilemedi.');

/** Menü sırası: { order: [kimlikler] } */
export const PATCH = handler('kategori', async ({ request }) => {
  const body = (await readJson<{ order?: unknown }>(request)) ?? {};
  reorderCategories(body.order);
  return Response.json({ categories: categoryRows() });
});

export const DELETE = handler('kategori', ({ url, request, locals }) => {
  const id = idParam(url);
  const row = id ? deleteCategory(id) : null;
  if (!row) return jsonError('Kategori bulunamadı.', 404);
  audit('kategori-sil', row.title, ctxOf(request, locals.ip));
  return Response.json({ categories: categoryRows() });
});
