// Görsel ve dosya yüklemesi (yazı editörü ve medya kütüphanesi): çok parçalı gövdede `file` (ve isteğe bağlı `alt`; videoda
// `poster`, `duration`, `width`, `height`) ya da
// JSON gövdede `{ url }` ile başka bir adresteki görsel. Markdown'a konacak adresi ve kütüphane kaydını döndürür.
import { pt } from '../../../lib/pt';
import { addImage, addImageFromSite, mediaAsset, mediaTypeOf } from '../../../lib/server/images';
import { videoInfo } from '../../../lib/server/media-query';
import { handler, jsonError, readJson } from '../../../lib/server/http';

export const POST = handler('image', async ({ request }) => {
  let made: { id: string; duplicate: boolean };
  let alt = '';
  if (request.headers.get('content-type')?.includes('application/json')) {
    const body = await readJson<{ url?: unknown; alt?: unknown }>(request);
    if (typeof body?.url !== 'string' || !/^https?:\/\//.test(body.url)) return jsonError(pt('Enter the address of an image (https://…).'));
    alt = typeof body.alt === 'string' ? body.alt.trim().slice(0, 200) : '';
    made = await addImageFromSite(body.url.trim(), alt || undefined);
  } else {
    const form = await request.formData().catch(() => null);
    const file = form?.get('file');
    alt = String(form?.get('alt') ?? '').trim().slice(0, 200);
    if (!(file instanceof File) || !file.size) return jsonError(pt('Choose a file.'));
    made = await addImage(new Uint8Array(await file.arrayBuffer()), file.type || mediaTypeOf(file.name) || '', alt || undefined, { name: file.name, files: true, video: await videoInfo(form!) });
  }
  const asset = mediaAsset(made.id)!;
  // `duplicate`: aynı dosya kütüphanede vardı; yeniden saklanmadı, var olan kayıt döndü.
  return Response.json({ id: asset.id, url: asset.url, preview: asset.preview, alt: asset.alt || alt, kind: asset.kind, name: asset.name, duplicate: made.duplicate, asset });
}, () => pt('The image could not be uploaded. Check the storage settings.'));
