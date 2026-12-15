import type { APIRoute } from 'astro';
import { desc, eq, isNull } from 'drizzle-orm';
import { db, schema } from '../../../db';
import { getCategory } from '../../../lib/server/categories';
import { DEFAULT_LOCALE } from '../../../lib/i18n';

/** ⌘K paleti için yazı ve kayıtların hafif dizini. Palet ilk açıldığında bir kez yüklenir, süzme tarayıcıda yapılır. */
export const GET: APIRoute = () => {
  const posts = db
    .select({ id: schema.posts.id, status: schema.posts.status, publishedAt: schema.posts.publishedAt, locale: schema.postTranslations.locale, title: schema.postTranslations.title, tags: schema.postTranslations.tags })
    .from(schema.posts)
    .innerJoin(schema.postTranslations, eq(schema.postTranslations.postId, schema.posts.id))
    .where(isNull(schema.posts.deletedAt))
    .orderBy(desc(schema.posts.updatedAt))
    .all();
  const seen = new Map<number, { id: number; title: string; status: string; alt: string[] }>();
  for (const p of posts) {
    const e = seen.get(p.id);
    // Varsayılan dildeki (Türkçe) başlık öne çıkar; diğer dillerdeki başlık ve etiketler aramada eşleşsin diye eklenir.
    // Saati gelmemiş yazı "zamanlandı" olarak görünür.
    const status = p.status === 'published' && p.publishedAt && p.publishedAt.getTime() > Date.now() ? 'scheduled' : p.status;
    if (!e) seen.set(p.id, { id: p.id, title: p.title, status, alt: [...p.tags] });
    else if (p.locale === DEFAULT_LOCALE) { e.alt.push(e.title, ...p.tags); e.title = p.title; }
    else e.alt.push(p.title, ...p.tags);
  }

  const media = db
    .select({ id: schema.mediaItems.id, categoryId: schema.mediaItems.categoryId, title: schema.mediaItems.title, creator: schema.mediaItems.creator, year: schema.mediaItems.year })
    .from(schema.mediaItems)
    .orderBy(desc(schema.mediaItems.consumedAt))
    .all()
    .map(({ categoryId, ...m }) => {
      const c = getCategory(categoryId);
      return { ...m, category: c?.title ?? '', tone: c?.tone ?? 'signal' };
    });

  return Response.json(
    { posts: [...seen.values()], media },
    { headers: { 'Cache-Control': 'private, no-store' } },
  );
};
