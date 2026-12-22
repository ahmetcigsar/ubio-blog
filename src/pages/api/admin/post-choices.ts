// Medya kütüphanesindeki "Yazıya ekle" penceresi: taslaklar ve yayındaki yazılar, son düzenlenen önce; ?q= adında arar.
import { and, desc, eq, exists, isNull, sql } from 'drizzle-orm';
import { db, schema } from '../../../db';
import { contains } from '../../../db/contains';
import { pt } from '../../../lib/pt';
import { defaultLocale } from '../../../lib/i18n';
import { handler } from '../../../lib/server/http';

const { posts, postTranslations: tr } = schema;

export const GET = handler('post choices', ({ url }) => {
  const q = (url.searchParams.get('q') ?? '').trim().slice(0, 80);
  // Başlık varsayılan dilde, yoksa yazılı olan ilk dildedir.
  const title = sql<string | null>`(select title from post_translations where post_id = ${posts.id} and title <> '' order by locale = ${defaultLocale()} desc, locale limit 1)`;
  const rows = db
    .select({ id: posts.id, status: posts.status, title })
    .from(posts)
    .where(and(isNull(posts.deletedAt), q ? exists(db.select({ id: tr.postId }).from(tr).where(and(eq(tr.postId, posts.id), contains(tr.title, q)))) : undefined))
    .orderBy(desc(posts.updatedAt), desc(posts.id))
    .limit(20)
    .all();
  return Response.json({ items: rows.map((r) => ({ ...r, title: r.title || pt('Untitled') })) });
});
