// Yazı sürümleri: ?yazi=<id> liste, ?id=<sürüm> tek sürümün tamamı.
import { pt } from '../../../lib/pt';
import type { APIRoute } from 'astro';
import { getRevision, listRevisions } from '../../../lib/server/admin';

const int = (v: string | null) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
};

export const GET: APIRoute = ({ url }) => {
  const id = int(url.searchParams.get('id'));
  if (id) {
    const r = getRevision(id);
    return r ? Response.json({ id: r.id, locale: r.locale, title: r.title, body: r.body, meta: r.meta ?? null, published: r.published, label: r.label, createdAt: r.createdAt.toISOString() }) : Response.json({ error: pt('Version not found.') }, { status: 404 });
  }
  const post = int(url.searchParams.get('yazi'));
  if (!post) return Response.json({ error: pt('Post not found.') }, { status: 404 });
  return Response.json({ items: listRevisions(post) });
};
