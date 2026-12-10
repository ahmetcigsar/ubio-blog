// Yazı düzenleyicisinin kayıt ve silme uç noktası. Gövde eski formla aynı alanları taşır (title_tr, body_en …).
import type { APIRoute } from 'astro';
import { ConflictError, deletePost, duplicatePost, FormError, postSnapshot, savePost, setPreviewLink } from '../../../lib/server/admin';
import { ImageError } from '../../../lib/server/images';

const idOf = (url: URL) => {
  const id = Number(url.searchParams.get('id'));
  return Number.isInteger(id) && id > 0 ? id : null;
};

export const POST: APIRoute = async ({ request, url }) => {
  try {
    const id = await savePost(await request.formData(), idOf(url));
    return Response.json(postSnapshot(id));
  } catch (err) {
    if (err instanceof ConflictError) return Response.json({ error: err.message }, { status: 409 });
    if (err instanceof FormError || err instanceof ImageError) return Response.json({ error: err.message }, { status: 400 });
    console.error('[yazı]', err);
    return Response.json({ error: 'Yazı kaydedilemedi. Biraz sonra yeniden deneyin.' }, { status: 500 });
  }
};

/** Yazı üzerinde kayıt dışı işlemler: { action: 'preview', on } gizli önizleme bağlantısı, { action: 'duplicate' } taslak kopya. */
export const PATCH: APIRoute = async ({ request, url }) => {
  const id = idOf(url);
  const b = (await request.json().catch(() => null)) as { action?: unknown; on?: unknown } | null;
  if (!id) return Response.json({ error: 'Yazı bulunamadı.' }, { status: 404 });
  try {
    if (b?.action === 'preview') return Response.json({ previewToken: setPreviewLink(id, b.on === true) });
    if (b?.action === 'duplicate') return Response.json({ id: duplicatePost(id) });
    return Response.json({ error: 'Geçersiz istek.' }, { status: 400 });
  } catch (err) {
    if (err instanceof FormError) return Response.json({ error: err.message }, { status: 400 });
    console.error('[yazı]', err);
    return Response.json({ error: 'İşlem yapılamadı.' }, { status: 500 });
  }
};

export const DELETE: APIRoute = async ({ url }) => {
  const id = idOf(url);
  if (!id) return Response.json({ error: 'Yazı bulunamadı.' }, { status: 404 });
  await deletePost(id);
  return new Response(null, { status: 204 });
};
