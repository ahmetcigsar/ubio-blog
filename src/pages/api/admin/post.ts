// Yazı düzenleyicisinin kayıt ve silme uç noktası. Gövde dil başına alanlar taşır (title_tr, body_en, title_de …).
import { pt } from '../../../lib/pt';
import type { APIRoute } from 'astro';
import { ConflictError, deletePost, duplicatePost, FormError, labelRevision, markTranslationFresh, nameVersion, postSnapshot, savePost, setPreviewLink, snapshotRevision, versionText } from '../../../lib/server/admin';
import { ImageError } from '../../../lib/server/images';
import { pingPost } from '../../../lib/server/indexnow';
import { kickOutbox } from '../../../lib/server/outbox';
import { language } from '../../../lib/i18n';
import { cancelAnnouncement, dropAutosave, restorePost, saveAutosave, trashPost } from '../../../lib/server/posts';

const idOf = (url: URL) => {
  const id = Number(url.searchParams.get('id'));
  return Number.isInteger(id) && id > 0 ? id : null;
};

export const POST: APIRoute = async ({ request, url }) => {
  try {
    const id = await savePost(await request.formData(), idOf(url));
    const snap = postSnapshot(id);
    // Yayındaki yazı elle kaydedildiğinde arama motorlarına bildirilir (taslak otomatik kaydı yayında olmaz).
    if (snap?.status === 'published') {
      pingPost(id);
      kickOutbox();
    }
    return Response.json(snap);
  } catch (err) {
    if (err instanceof ConflictError) return Response.json({ error: err.message }, { status: 409 });
    if (err instanceof FormError || err instanceof ImageError) return Response.json({ error: err.message }, { status: 400 });
    console.error('[post]', err);
    return Response.json({ error: pt('The post could not be saved. Try again shortly.') }, { status: 500 });
  }
};

/** Yazı üzerinde kayıt dışı işlemler: { action: 'preview', on } gizli önizleme bağlantısı, { action: 'duplicate' } taslak kopya,
 *  { action: 'snapshot', locale } geri yüklemeden önce o anki metni sürüm olarak saklama, 'trash' / 'restore' çöp kutusu,
 *  { action: 'autosave', data } yayındaki yazının bekleyen değişiklikleri, 'drop-autosave', 'cancel-announce' duyuru iptali,
 *  { action: 'name-version', locale, name, text } düzenleyicideki metni adıyla saklama, { action: 'label-revision', revision, name },
 *  { action: 'translation-fresh', locale } eski görünen çeviriyi gözden geçirildi sayma. */
export const PATCH: APIRoute = async ({ request, url }) => {
  const id = idOf(url);
  const b = (await request.json().catch(() => null)) as { action?: unknown; on?: unknown; locale?: unknown; data?: unknown; name?: unknown; text?: unknown; revision?: unknown } | null;
  if (!id) return Response.json({ error: pt('Post not found.') }, { status: 404 });
  try {
    if (b?.action === 'preview') return Response.json({ previewToken: setPreviewLink(id, b.on === true) });
    if (b?.action === 'duplicate') return Response.json({ id: duplicatePost(id) });
    if (b?.action === 'trash') return (trashPost(id), Response.json({ ok: true }));
    if (b?.action === 'restore') return (restorePost(id), Response.json({ ok: true }));
    if (b?.action === 'autosave') return Response.json({ at: saveAutosave(id, b.data) });
    if (b?.action === 'drop-autosave') return (dropAutosave(id), Response.json({ ok: true }));
    if (b?.action === 'cancel-announce') return (cancelAnnouncement(id), Response.json({ ok: true }));
    if (b?.action === 'translation-fresh' && typeof b.locale === 'string' && language(b.locale)) {
      markTranslationFresh(id, b.locale);
      return Response.json({ stale: postSnapshot(id)?.stale ?? [] });
    }
    if (b?.action === 'name-version' && typeof b.locale === 'string' && language(b.locale)) {
      nameVersion(id, b.locale, typeof b.name === 'string' ? b.name : '', versionText(b.text));
      return Response.json({ ok: true });
    }
    if (b?.action === 'label-revision') return Response.json({ label: labelRevision(Number(b.revision) || 0, typeof b.name === 'string' ? b.name : '') });
    if (b?.action === 'snapshot' && typeof b.locale === 'string' && language(b.locale)) {
      snapshotRevision(id, b.locale);
      return Response.json({ ok: true });
    }
    return Response.json({ error: pt('Invalid request.') }, { status: 400 });
  } catch (err) {
    if (err instanceof FormError) return Response.json({ error: err.message }, { status: 400 });
    console.error('[post]', err);
    return Response.json({ error: pt('The action could not be completed.') }, { status: 500 });
  }
};

/** Kalıcı silme: yalnızca çöp kutusundaki yazı (önce PATCH { action: 'trash' }). */
export const DELETE: APIRoute = async ({ url }) => {
  const id = idOf(url);
  if (!id) return Response.json({ error: pt('Post not found.') }, { status: 404 });
  const snap = postSnapshot(id);
  if (!snap) return Response.json({ error: pt('Post not found.') }, { status: 404 });
  if (!snap.deletedAt) return Response.json({ error: pt('Move it to the trash first.') }, { status: 409 });
  await deletePost(id);
  return new Response(null, { status: 204 });
};
