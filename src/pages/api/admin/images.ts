// Medya kütüphanesi ekranının uç noktası: görselleri listeler, alt metni, etiketleri, odak noktasını ve dosyasını
// değiştirir, kırpar, siler, çöpten geri alır, dosyaların sağlığını denetler.
// Yükleme ortak uçtan yapılır (/api/admin/image).
import { pt } from '../../../lib/pt';
import { isLocale } from '../../../lib/i18n';
import {
  deleteOrphanImages, deleteUnusedImages, detachAndDelete, editImageFile, findOrphanImages, listImageTrash, listMediaAssets, MEDIA_FILTERS, MEDIA_SORTS, mediaAsset, mediaHealth,
  mediaTypeOf, purgeImageTrash, regenerateImage, replaceImage, restoreImages, setImageAlt, setImageFocus, startHealthCheck, tagImages, trashedPreview, type MediaFilter, type MediaSort,
} from '../../../lib/server/images';
import { audit } from '../../../lib/server/audit';
import { clearRenderCache } from '../../../lib/server/markdown';
import { clearOgCache } from '../../../lib/server/og';
import { handler, jsonError, readJson } from '../../../lib/server/http';

const ID = /^[A-Za-z0-9_-]{12}$/;
const idList = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && ID.test(x)) : []);

/** Liste: ?q=<ara>&f=<süzgeç>&sort=<sıra>&tag=<etiket>&offset=<kaçıncıdan>&limit=&pictures=1
 *  Tek görsel: ?id= · Çöp kutusu: ?f=trash · Çöpteki görselin önizlemesi: ?trashed=<kimlik> · Sağlık denetimi: ?health=1 */
export const GET = handler('media library', async ({ url }) => {
  const p = url.searchParams;
  const id = p.get('id');
  if (id) {
    const item = mediaAsset(id);
    return item ? Response.json(item) : jsonError(pt('Image not found.'), 404);
  }
  const trashed = p.get('trashed');
  if (trashed) {
    const file = ID.test(trashed) ? await trashedPreview(trashed) : null;
    return file ? new Response(file.body as BodyInit, { headers: { 'Content-Type': file.type, 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox" } }) : new Response(null, { status: 404 });
  }
  if (p.get('health')) return Response.json(mediaHealth());
  if (p.get('f') === 'trash') return Response.json({ items: listImageTrash() });
  const f = p.get('f') as MediaFilter;
  const sort = p.get('sort') as MediaSort;
  return Response.json(
    listMediaAssets({
      q: p.get('q') ?? '',
      filter: MEDIA_FILTERS.includes(f) ? f : 'content',
      sort: MEDIA_SORTS.includes(sort) ? sort : 'new',
      tag: p.get('tag') || undefined,
      pictures: p.get('pictures') === '1',
      offset: Number(p.get('offset')) || 0,
      limit: Number(p.get('limit')) || undefined,
    }),
  );
});

/** Görseli değiştir: ?id= ve çok parçalı gövdede `file`. Kimlik aynı kalır, kullanıldığı her yerde yenisi görünür. */
export const POST = handler('replace image', async ({ request, url, locals }) => {
  const id = url.searchParams.get('id');
  const form = await request.formData().catch(() => null);
  const file = form?.get('file');
  if (!id) return jsonError(pt('Image not found.'), 404);
  if (!(file instanceof File) || !file.size) return jsonError(pt('Choose a file.'));
  const { keptOld } = await replaceImage(id, new Uint8Array(await file.arrayBuffer()), file.type || mediaTypeOf(file.name) || '', file.name);
  // Kimlik aynı kaldığından önbellek anahtarları değişmez: sayfalar ve paylaşım kartları yenilensin.
  clearRenderCache();
  clearOgCache();
  audit('gorsel-degistir', id, { ip: locals.ip, userAgent: request.headers.get('user-agent') });
  return Response.json({ asset: mediaAsset(id), keptOld });
}, () => pt('The image could not be replaced. Check the storage settings.'));

interface Patch {
  alt?: unknown; locale?: unknown; focus?: unknown; tags?: unknown; edit?: unknown; regenerate?: unknown;
  ids?: unknown; addTag?: unknown; removeTag?: unknown; restore?: unknown; health?: unknown;
}

/** Tek görsel (?id=): { alt, locale? } · { focus: [x, y] | null } · { tags: [...] } · { edit: { rotate?, crop?: { x, y, width, height } (kesir) } } · { regenerate: true }
 *  Seçili görseller: { ids, addTag | removeTag } · Çöpten geri al: { restore: [...] } · Sağlık denetimini başlat: { health: true } */
export const PATCH = handler('image', async ({ request, url, locals }) => {
  const id = url.searchParams.get('id');
  const body = await readJson<Patch>(request);
  if (!body) return jsonError(pt('Invalid request.'));
  const who = { ip: locals.ip, userAgent: request.headers.get('user-agent') };

  if (body.health === true) {
    startHealthCheck();
    return Response.json(mediaHealth());
  }
  if (body.restore) {
    const result = await restoreImages(idList(body.restore));
    if (result.restored.length) clearRenderCache();
    return Response.json({ ...result, items: result.restored.map((r) => mediaAsset(r)).filter(Boolean) });
  }
  if (body.ids) {
    const ids = idList(body.ids);
    const add = typeof body.addTag === 'string' ? body.addTag : undefined;
    const remove = typeof body.removeTag === 'string' ? body.removeTag : undefined;
    if (!ids.length || (!add && !remove)) return jsonError(pt('Invalid request.'));
    tagImages(ids, { add, remove });
    return Response.json({ items: ids.map((i) => mediaAsset(i)).filter(Boolean) });
  }

  if (!id || !ID.test(id)) return jsonError(pt('Invalid request.'));
  if (typeof body.alt === 'string') {
    const locale = typeof body.locale === 'string' && isLocale(body.locale) ? body.locale : undefined;
    const alt = setImageAlt(id, body.alt, locale);
    // Yazı metnindeki boş alt metinler bu metne düşer (bkz. markdown.ts): önbellekteki sayfalar yenilensin.
    clearRenderCache();
    return Response.json({ alt, asset: mediaAsset(id) });
  }
  if (body.focus !== undefined) {
    const f = Array.isArray(body.focus) && body.focus.length === 2 && body.focus.every((n) => typeof n === 'number' && Number.isFinite(n)) ? (body.focus as [number, number]) : null;
    setImageFocus(id, f);
    clearOgCache();
    return Response.json({ asset: mediaAsset(id) });
  }
  if (Array.isArray(body.tags)) {
    tagImages([id], { set: body.tags.filter((t): t is string => typeof t === 'string') });
    return Response.json({ asset: mediaAsset(id) });
  }
  if (body.edit && typeof body.edit === 'object') {
    const e = body.edit as { rotate?: unknown; crop?: { x?: unknown; y?: unknown; width?: unknown; height?: unknown } | null };
    const rotate = [90, 180, 270].includes(e.rotate as number) ? (e.rotate as 90 | 180 | 270) : 0;
    const c = e.crop;
    // Kırpma alanı görselin kesri olarak gelir (0–1): ölçü sunucuda dosyadan okunur.
    const unit = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1;
    const crop = c && unit(c.x) && unit(c.y) && unit(c.width) && unit(c.height) && c.width > 0.005 && c.height > 0.005 && c.x + c.width <= 1.001 && c.y + c.height <= 1.001
      ? { x: c.x, y: c.y, width: c.width, height: c.height }
      : undefined;
    if (!rotate && !crop) return jsonError(pt('Invalid request.'));
    const { keptOld } = await editImageFile(id, { rotate, crop });
    clearRenderCache();
    clearOgCache();
    audit('gorsel-degistir', id, who);
    return Response.json({ asset: mediaAsset(id), keptOld });
  }
  if (body.regenerate === true) {
    await regenerateImage(id);
    clearRenderCache();
    clearOgCache();
    return Response.json({ asset: mediaAsset(id) });
  }
  return jsonError(pt('Invalid request.'));
}, () => pt('The image could not be saved. Check the storage settings.'));

/** { ids: [...] }: kullanılmayanlar çöp kutusuna gider, kullanılanlar `blocked` olarak döner.
 *  { ids: [tek kimlik], detach: true }: kullanıldığı yerlerden çıkarılıp silinir.
 *  { orphans: true }: bir günden eski ve hiçbir yerde kullanılmayan görsellerin hepsi çöp kutusuna gider (toplu temizlik).
 *  { purge: [...] | 'all' }: çöp kutusundakiler kalıcı silinir. */
export const DELETE = handler('delete image', async ({ request, locals }) => {
  const body = await readJson<{ ids?: unknown; orphans?: unknown; detach?: unknown; purge?: unknown }>(request);
  const who = { ip: locals.ip, userAgent: request.headers.get('user-agent') };
  if (body?.purge) {
    const n = await purgeImageTrash(body.purge === 'all' ? { all: true } : { ids: idList(body.purge) });
    if (n) audit('gorsel-temizle', pt('{n} {n|image|images}', { n }), who);
    return Response.json({ purged: n, items: listImageTrash() });
  }
  if (body?.orphans === true) {
    const n = await deleteOrphanImages();
    if (n) audit('gorsel-temizle', pt('{n} {n|image|images}', { n }), who);
    return Response.json({ deleted: n, orphans: findOrphanImages().length });
  }
  const ids = idList(body?.ids);
  if (!ids.length) return jsonError(pt('Select images.'));
  if (body?.detach === true) {
    await detachAndDelete(ids[0]!);
    clearRenderCache();
    clearOgCache();
    audit('gorsel-sil', ids[0]!, who);
    return Response.json({ deleted: [ids[0]!], blocked: [], orphans: findOrphanImages().length });
  }
  const result = await deleteUnusedImages(ids);
  if (result.deleted.length) audit('gorsel-sil', pt('{deleted} {deleted|image|images}', { deleted: result.deleted.length }), who);
  return Response.json({ ...result, orphans: findOrphanImages().length });
}, () => pt('The image could not be deleted. Check the storage settings.'));
