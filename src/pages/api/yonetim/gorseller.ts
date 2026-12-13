// Medya kütüphanesi ekranının uç noktası: görselleri listeler, alt metni değiştirir, kullanılmayanları siler.
// Yükleme ortak uçtan yapılır (/api/yonetim/gorsel); yüklenen görsel buradan ?id= ile alınır.
import { deleteUnusedImages, listMediaAssets, MEDIA_FILTERS, mediaAsset, setImageAlt, type MediaFilter } from '../../../lib/server/images';
import { audit } from '../../../lib/server/audit';
import { clearRenderCache } from '../../../lib/server/markdown';
import { handler, jsonError, readJson } from '../../../lib/server/http';

/** ?q=<alt metinde ara>&f=<content|covers|unused|all>&offset=<kaçıncıdan> ya da tek görsel: ?id= */
export const GET = handler('medya kütüphanesi', ({ url }) => {
  const id = url.searchParams.get('id');
  if (id) {
    const item = mediaAsset(id);
    return item ? Response.json(item) : jsonError('Görsel bulunamadı.', 404);
  }
  const f = url.searchParams.get('f') as MediaFilter;
  return Response.json(
    listMediaAssets({
      q: url.searchParams.get('q') ?? '',
      filter: MEDIA_FILTERS.includes(f) ? f : 'content',
      offset: Number(url.searchParams.get('offset')) || 0,
    }),
  );
});

/** Alt metin: ?id= ve { alt } */
export const PATCH = handler('görsel alt metni', async ({ request, url }) => {
  const id = url.searchParams.get('id');
  const body = await readJson<{ alt?: unknown }>(request);
  if (!id || typeof body?.alt !== 'string') return jsonError('Geçersiz istek.');
  const alt = setImageAlt(id, body.alt);
  // Yazı metnindeki boş alt metinler bu metne düşer (bkz. markdown.ts): önbellekteki sayfalar yenilensin.
  clearRenderCache();
  return Response.json({ alt });
}, 'Alt metin kaydedilemedi.');

/** { ids: [...] }: kullanılmayanlar silinir, kullanılanlar `blocked` olarak döner. */
export const DELETE = handler('görsel sil', async ({ request, locals }) => {
  const body = await readJson<{ ids?: unknown }>(request);
  const ids = Array.isArray(body?.ids) ? body.ids.filter((v): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{12}$/.test(v)) : [];
  if (!ids.length) return jsonError('Görsel seçin.');
  const result = await deleteUnusedImages(ids);
  if (result.deleted.length) audit('gorsel-sil', `${result.deleted.length} görsel`, { ip: locals.ip, userAgent: request.headers.get('user-agent') });
  return Response.json(result);
}, 'Görsel silinemedi. Depolama ayarlarını kontrol edin.');
