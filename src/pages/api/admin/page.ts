// Sayfa düzenleyicisinin uç noktası (Panel → Sayfalar). Kayıt JSON'dur: verilmeyen alanlar olduğu gibi kalır (bkz. PageInput).
import { pt } from '../../../lib/pt';
import type { APIRoute } from 'astro';
import { allLanguages } from '../../../lib/i18n';
import { handler, idParam, jsonError, readJson } from '../../../lib/server/http';
import { PAGE_KINDS, PAGE_LAYOUTS } from '../../../db/schema';
import { addToMenu, deletePage, dropPageAutosave, duplicatePage, getPageRevision, labelPageRevision, listPageRevisions, markPageTranslationFresh, namePageVersion, pageSnapshot, removeFromMenu, restorePage, savePage, savePageAutosave, setPagePreview, snapshotPage, trashPage, type PageInput, type PageTextInput } from '../../../lib/server/page-admin';
import { pageById } from '../../../lib/server/pages';
import { versionText } from '../../../lib/server/admin';

const missing = () => jsonError(pt('Page not found.'), 404);
const str = (v: unknown) => (typeof v === 'string' ? v : undefined);
const flag = (v: unknown) => (typeof v === 'boolean' ? v : undefined);

function input(b: Record<string, unknown>): PageInput {
  const texts: Record<string, PageTextInput> = {};
  if (b.texts && typeof b.texts === 'object')
    for (const [l, raw] of Object.entries(b.texts as Record<string, Record<string, unknown> | null>)) {
      const x = raw ?? {};
      texts[l] = { title: str(x.title), slug: str(x.slug), excerpt: str(x.excerpt), body: str(x.body), seoTitle: str(x.seoTitle), seoDescription: str(x.seoDescription), focusKeyword: str(x.focusKeyword) };
    }
  return {
    base: str(b.base),
    status: b.status === 'published' ? 'published' : b.status === 'draft' ? 'draft' : undefined,
    publishedAt: str(b.publishedAt),
    parentId: b.parentId === null ? null : Number.isInteger(b.parentId) ? Number(b.parentId) : undefined,
    kind: PAGE_KINDS.find((k) => k === b.kind),
    layout: PAGE_LAYOUTS.find((k) => k === b.layout),
    toc: flag(b.toc), showDate: flag(b.showDate), showChildren: flag(b.showChildren), seoNoindex: flag(b.seoNoindex),
    coverId: b.coverId === null ? null : str(b.coverId),
    coverAlt: str(b.coverAlt),
    password: b.password === null ? null : str(b.password),
    texts,
  };
}

/** Sürümler: ?id=<sayfa> liste, ?revision=<sürüm> tek sürümün tamamı. */
export const GET: APIRoute = handler('page', ({ url }) => {
  const revision = idParam(url, 'revision');
  if (revision) {
    const r = getPageRevision(revision);
    return r ? Response.json({ id: r.id, locale: r.locale, title: r.title, body: r.body, meta: r.meta ?? null, published: r.published, label: r.label, createdAt: r.createdAt.toISOString() }) : jsonError(pt('Version not found.'), 404);
  }
  const id = idParam(url);
  return id && pageById(id) ? Response.json({ items: listPageRevisions(id) }) : missing();
});

export const POST: APIRoute = handler('page', async ({ request, url, locals }) => {
  const b = await readJson(request);
  if (!b) return jsonError(pt('Invalid request.'));
  const { id, warnings } = await savePage(input(b), idParam(url), { ip: locals.ip, userAgent: request.headers.get('user-agent') });
  return Response.json({ ...pageSnapshot(id), warnings });
}, () => pt('The page could not be saved. Try again shortly.'));

/** Kayıt dışı işlemler: preview (gizli bağlantı), menu, duplicate, trash, restore, autosave, drop-autosave, snapshot,
 *  name-version (düzenleyicideki metni adıyla saklar), label-revision (sürümün adı), translation-fresh. */
export const PATCH: APIRoute = handler('page', async ({ request, url, locals }) => {
  const id = idParam(url);
  const page = pageById(id);
  if (!id || !page) return missing();
  const b = await readJson<{ action?: unknown; on?: unknown; locale?: unknown; data?: unknown; name?: unknown; text?: unknown; revision?: unknown }>(request);
  const ctx = { ip: locals.ip, userAgent: request.headers.get('user-agent') };
  const locale = allLanguages().find((l) => l.code === b?.locale)?.code;
  switch (b?.action) {
    case 'preview': return Response.json({ previewToken: setPagePreview(id, b.on === true) });
    case 'menu':
      if (b.on === true) addToMenu(id);
      else removeFromMenu(page);
      return Response.json({ inMenu: b.on === true });
    case 'duplicate': return Response.json({ id: await duplicatePage(id) });
    case 'trash': return (trashPage(id, ctx), Response.json({ ok: true }));
    case 'restore': return (restorePage(id, ctx), Response.json({ ok: true }));
    case 'autosave': return Response.json({ at: savePageAutosave(id, b.data) });
    case 'drop-autosave': return (dropPageAutosave(id), Response.json({ ok: true }));
    case 'snapshot': if (locale) return (snapshotPage(id, locale), Response.json({ ok: true })); break;
    case 'name-version': if (locale) return (namePageVersion(id, locale, str(b.name) ?? '', versionText(b.text)), Response.json({ ok: true })); break;
    case 'label-revision': return Response.json({ label: labelPageRevision(Number(b.revision) || 0, str(b.name) ?? '') });
    case 'translation-fresh': if (locale) return (markPageTranslationFresh(id, locale), Response.json({ stale: pageSnapshot(id)?.stale ?? [] })); break;
  }
  return jsonError(pt('Invalid request.'));
});

/** Kalıcı silme: yalnızca çöp kutusundaki sayfa. */
export const DELETE: APIRoute = handler('page', async ({ request, url, locals }) => {
  const page = pageById(idParam(url));
  if (!page) return missing();
  if (!page.deletedAt) return jsonError(pt('Move it to the trash first.'), 409);
  await deletePage(page.id, { ip: locals.ip, userAgent: request.headers.get('user-agent') });
  return new Response(null, { status: 204 });
});
