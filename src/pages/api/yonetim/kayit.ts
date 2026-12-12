// Kayıt (film, dizi, kitap, müzik) düzenleyicisinin uç noktası: kaydet, hızlı güncelle, sil.
import type { APIRoute } from 'astro';
import { bulkDeleteMedia, bulkPatchMedia, deleteMedia, FormError, patchMedia, saveMedia } from '../../../lib/server/admin';
import { pingRecord } from '../../../lib/server/indexnow';

const idOf = (url: URL) => {
  const id = Number(url.searchParams.get('id'));
  return Number.isInteger(id) && id > 0 ? id : null;
};
const fail = (err: unknown, tag: string) => {
  if (err instanceof FormError) return Response.json({ error: err.message }, { status: 400 });
  console.error(`[kayıt ${tag}]`, err);
  return Response.json({ error: 'Kayıt kaydedilemedi. Görsel için depolama ayarlarını kontrol edin.' }, { status: 500 });
};

export const POST: APIRoute = async ({ request, url }) => {
  try {
    const id = await saveMedia(await request.formData(), idOf(url));
    pingRecord(id);
    return Response.json({ id });
  } catch (err) {
    return fail(err, 'kaydet');
  }
};

export const PATCH: APIRoute = async ({ request, url }) => {
  const id = idOf(url);
  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  try {
    // Kimlik adreste yoksa toplu işlem: { ids: [...], favorite | status | consumedAt }
    if (!id && Array.isArray(body.ids)) {
      const { ids, ...patch } = body;
      return Response.json({ changed: bulkPatchMedia(ids, patch) });
    }
    if (!id) return Response.json({ error: 'Kayıt bulunamadı.' }, { status: 404 });
    patchMedia(id, body);
    pingRecord(id);
    return new Response(null, { status: 204 });
  } catch (err) {
    return fail(err, 'güncelle');
  }
};

export const DELETE: APIRoute = async ({ request, url }) => {
  const id = idOf(url);
  if (!id) {
    // Toplu silme: { ids: [...] }
    const body = ((await request.json().catch(() => null)) ?? {}) as { ids?: unknown };
    try {
      return Response.json({ deleted: await bulkDeleteMedia(body.ids) });
    } catch (err) {
      return fail(err, 'toplu sil');
    }
  }
  await deleteMedia(id);
  return new Response(null, { status: 204 });
};
