// Yazılar listesindeki toplu işlemler ve çöp kutusunu boşaltma. Yanıt listenin yeni hâlini de taşır:
// liste sayfayı yenilemeden güncellenir (kaydırma ve seçim yerinde kalır).
import type { APIRoute } from 'astro';
import { FormError } from '../../../lib/server/admin';
import { postListRows } from '../../../lib/server/post-list';
import { bulkPosts, emptyTrash } from '../../../lib/server/posts';

export const POST: APIRoute = async ({ request }) => {
  const b = (await request.json().catch(() => null)) as { ids?: unknown; action?: unknown; tag?: unknown; date?: unknown; restore?: unknown } | null;
  try {
    const changed = b?.action === 'empty-trash' ? await emptyTrash() : await bulkPosts(b?.ids, b?.action, b?.tag, { date: b?.date, restore: b?.restore });
    return Response.json({ changed, rows: postListRows() });
  } catch (err) {
    if (err instanceof FormError) return Response.json({ error: err.message }, { status: 400 });
    console.error('[yazılar]', err);
    return Response.json({ error: 'İşlem yapılamadı.' }, { status: 500 });
  }
};
