// Kayıt (film, dizi, kitap, müzik) düzenleyicisinin uç noktası: kaydet, hızlı güncelle, sil.
import type { APIRoute } from 'astro';
import { deleteMedia, FormError, patchMedia, saveMedia } from '../../../lib/server/admin';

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
    return Response.json({ id: await saveMedia(await request.formData(), idOf(url)) });
  } catch (err) {
    return fail(err, 'kaydet');
  }
};

export const PATCH: APIRoute = async ({ request, url }) => {
  const id = idOf(url);
  if (!id) return Response.json({ error: 'Kayıt bulunamadı.' }, { status: 404 });
  try {
    patchMedia(id, (await request.json().catch(() => null)) ?? {});
    return new Response(null, { status: 204 });
  } catch (err) {
    return fail(err, 'güncelle');
  }
};

export const DELETE: APIRoute = async ({ url }) => {
  const id = idOf(url);
  if (!id) return Response.json({ error: 'Kayıt bulunamadı.' }, { status: 404 });
  await deleteMedia(id);
  return new Response(null, { status: 204 });
};
