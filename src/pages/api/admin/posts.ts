// Yazılar listesindeki toplu işlemler, hızlı fikir kaydı ve çöp kutusunu boşaltma. Yanıt listenin yeni hâlini de taşır:
// liste sayfayı yenilemeden güncellenir (kaydırma ve seçim yerinde kalır).
import { pt } from '../../../lib/pt';
import type { APIRoute } from 'astro';
import { createIdea, FormError, quickEditPost } from '../../../lib/server/admin';
import { postListRows } from '../../../lib/server/post-list';
import { bulkPosts, emptyTrash } from '../../../lib/server/posts';

export const POST: APIRoute = async ({ request }) => {
  const b = (await request.json().catch(() => null)) as { ids?: unknown; id?: unknown; action?: unknown; tag?: unknown; date?: unknown; restore?: unknown; title?: unknown; titles?: unknown; body?: unknown; category?: unknown } | null;
  try {
    // Hızlı düzenleme: tek yazının başlıkları ve kategorisi (satırdan, düzenleyiciyi açmadan).
    if (b?.action === 'quick-edit') {
      const id = Number(b.id);
      if (!Number.isInteger(id) || id <= 0) throw new FormError(pt('Invalid request.'));
      const changed = quickEditPost(id, { titles: b.titles, categoryId: b.category });
      return Response.json({ changed, rows: postListRows() });
    }
    // Hızlı fikir: yalnızca başlıklı yeni bir taslak; ekleme kutusundaki bağlantı metne yazılır.
    if (b?.action === 'idea') {
      const id = createIdea(b.title, typeof b.body === 'string' ? b.body : '');
      return Response.json({ changed: 1, id, rows: postListRows() });
    }
    const changed = b?.action === 'empty-trash' ? await emptyTrash() : await bulkPosts(b?.ids, b?.action, b?.tag, { date: b?.date, restore: b?.restore, category: b?.category });
    return Response.json({ changed, rows: postListRows() });
  } catch (err) {
    if (err instanceof FormError) return Response.json({ error: err.message }, { status: 400 });
    console.error('[posts]', err);
    return Response.json({ error: pt('The action could not be completed.') }, { status: 500 });
  }
};
