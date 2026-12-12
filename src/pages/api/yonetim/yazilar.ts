// Yazılar listesindeki toplu işlemler ve çöp kutusunu boşaltma.
import type { APIRoute } from 'astro';
import { FormError } from '../../../lib/server/admin';
import { bulkPosts, emptyTrash } from '../../../lib/server/posts';

export const POST: APIRoute = async ({ request }) => {
  const b = (await request.json().catch(() => null)) as { ids?: unknown; action?: unknown; tag?: unknown } | null;
  try {
    if (b?.action === 'empty-trash') return Response.json({ changed: await emptyTrash() });
    return Response.json({ changed: await bulkPosts(b?.ids, b?.action, b?.tag) });
  } catch (err) {
    if (err instanceof FormError) return Response.json({ error: err.message }, { status: 400 });
    console.error('[yazılar]', err);
    return Response.json({ error: 'İşlem yapılamadı.' }, { status: 500 });
  }
};
