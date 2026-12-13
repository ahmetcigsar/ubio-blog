// Kayıt (film, dizi, kitap, müzik) düzenleyicisinin uç noktası: kaydet, hızlı güncelle, çöpe taşı, geri al.
import { bulkDeleteMedia, bulkPatchMedia, deleteMedia, patchMedia, saveMedia } from '../../../lib/server/admin';
import { pingRecord } from '../../../lib/server/indexnow';
import { restoreMedia } from '../../../lib/server/media-trash';
import { handler, idParam, jsonError, readJson } from '../../../lib/server/http';

const ids = (v: unknown[]) => v.map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 500);

export const POST = handler('kayıt kaydet', async ({ request, url }) => {
  const form = await request.formData().catch(() => null);
  if (!form) return jsonError('Geçersiz istek.');
  const id = await saveMedia(form, idParam(url));
  pingRecord(id);
  return Response.json({ id });
}, 'Kayıt kaydedilemedi. Görsel için depolama ayarlarını kontrol edin.');

export const PATCH = handler('kayıt güncelle', async ({ request, url }) => {
  const id = idParam(url);
  const body = (await readJson(request)) ?? {};
  // Çöp kutusundan geri alma: { restore: [...] }
  if (!id && Array.isArray(body.restore)) return Response.json({ restored: restoreMedia(ids(body.restore)) });
  // Kimlik adreste yoksa toplu işlem: { ids: [...], favorite | status | consumedAt }
  if (!id && Array.isArray(body.ids)) {
    const { ids: list, ...patch } = body;
    return Response.json({ changed: bulkPatchMedia(list, patch) });
  }
  if (!id) return jsonError('Kayıt bulunamadı.', 404);
  patchMedia(id, body);
  pingRecord(id);
  return new Response(null, { status: 204 });
});

/** Çöp kutusuna taşır (30 gün geri alınabilir). Kimlik adreste yoksa toplu: { ids: [...] } */
export const DELETE = handler('kayıt sil', async ({ request, url }) => {
  const id = idParam(url);
  if (id) {
    deleteMedia(id);
    return Response.json({ deleted: 1, ids: [id] });
  }
  const body = (await readJson<{ ids?: unknown }>(request)) ?? {};
  const gone = bulkDeleteMedia(body.ids);
  return Response.json({ deleted: gone.length, ids: gone });
}, 'Kayıt silinemedi.');
