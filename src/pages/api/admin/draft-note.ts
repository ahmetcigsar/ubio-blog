// Taslak notları (bkz. lib/server/draft-notes): ?post=<id> ya da ?page=<id> liste, ?id=<not> ile { resolved } ve silme.
import type { APIRoute } from 'astro';
import { pt } from '../../../lib/pt';
import { deleteDraftNote, listDraftNotes, resolveDraftNote } from '../../../lib/server/draft-notes';
import { handler, idParam, jsonError, readJson } from '../../../lib/server/http';

export const GET: APIRoute = handler('draft-note', ({ url }) => {
  const [postId, pageId] = [idParam(url, 'post'), idParam(url, 'page')];
  if (!postId && !pageId) return jsonError(pt('Post not found.'), 404);
  return Response.json({ items: listDraftNotes(postId ? { postId } : { pageId: pageId! }) });
});

export const PATCH: APIRoute = handler('draft-note', async ({ request, url }) => {
  const id = idParam(url);
  const b = await readJson<{ resolved?: unknown }>(request);
  if (!id || typeof b?.resolved !== 'boolean') return jsonError(pt('Invalid request.'));
  resolveDraftNote(id, b.resolved);
  return Response.json({ ok: true });
});

export const DELETE: APIRoute = handler('draft-note', ({ url }) => {
  const id = idParam(url);
  if (!id) return jsonError(pt('Note not found.'), 404);
  deleteDraftNote(id);
  return new Response(null, { status: 204 });
});
