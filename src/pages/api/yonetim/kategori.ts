// Kategoriler: kaydet (JSON), sırala ve sil. Her yanıt güncel kategori listesini taşır.
import type { APIRoute } from 'astro';
import { audit } from '../../../lib/server/audit';
import { pingCategory } from '../../../lib/server/indexnow';
import { CategoryError, categoryRows, deleteCategory, reorderCategories, saveCategory, type CategoryInput } from '../../../lib/server/categories';

const idOf = (url: URL) => {
  const id = Number(url.searchParams.get('id'));
  return Number.isInteger(id) && id > 0 ? id : null;
};
const fail = (err: unknown) => {
  if (err instanceof CategoryError) return Response.json({ error: err.message }, { status: 400 });
  console.error('[kategori]', err);
  return Response.json({ error: 'Kategori kaydedilemedi.' }, { status: 500 });
};

export const POST: APIRoute = async ({ request, url, locals }) => {
  const body = (await request.json().catch(() => null)) as CategoryInput | null;
  if (!body) return Response.json({ error: 'Geçersiz istek.' }, { status: 400 });
  try {
    const id = saveCategory(body, idOf(url));
    pingCategory(id);
    audit('kategori-kaydet', String(body.title ?? '').slice(0, 80), { ip: locals.ip, userAgent: request.headers.get('user-agent') });
    return Response.json({ id, categories: categoryRows() });
  } catch (err) {
    return fail(err);
  }
};

/** Menü sırası: { order: [kimlikler] } */
export const PATCH: APIRoute = async ({ request }) => {
  const body = ((await request.json().catch(() => null)) ?? {}) as { order?: unknown };
  reorderCategories(body.order);
  return Response.json({ categories: categoryRows() });
};

export const DELETE: APIRoute = ({ url, request, locals }) => {
  const id = idOf(url);
  try {
    const row = id ? deleteCategory(id) : null;
    if (!row) return Response.json({ error: 'Kategori bulunamadı.' }, { status: 404 });
    audit('kategori-sil', row.title, { ip: locals.ip, userAgent: request.headers.get('user-agent') });
    return Response.json({ categories: categoryRows() });
  } catch (err) {
    return fail(err);
  }
};
