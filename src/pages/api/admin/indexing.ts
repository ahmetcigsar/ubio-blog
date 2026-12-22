import type { APIRoute } from 'astro';
import { desc, eq, isNull } from 'drizzle-orm';
import { db, schema } from '../../../db';
import { defaultLocale } from '../../../lib/i18n';
import { downloadsOn } from '../../../lib/server/downloads';
import { activePages, pageState, pageTitle, sortByTitle } from '../../../lib/server/pages';

/** ⌘K paleti için yazıların, sayfaların ve indirme dosyalarının hafif dizini. Palet ilk açıldığında bir kez yüklenir, süzme tarayıcıda yapılır. */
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
    else if (p.locale === defaultLocale()) { e.alt.push(e.title, ...p.tags); e.title = p.title; }
    else e.alt.push(p.title, ...p.tags);
  }

  const { downloads, downloadVersions } = schema;
  const files = downloadsOn()
    ? db.select({ id: downloads.id, title: downloads.title, file: downloadVersions.fileName }).from(downloads).leftJoin(downloadVersions, eq(downloadVersions.id, downloads.versionId)).where(isNull(downloads.deletedAt)).orderBy(desc(downloads.updatedAt)).all()
    : [];

  return Response.json(
    { posts: [...seen.values()], files, pages: sortByTitle(activePages()).map((p) => ({ id: p.id, title: pageTitle(p), status: pageState(p), alt: p.texts.flatMap((x) => [x.title, x.slug]) })) },
    { headers: { 'Cache-Control': 'private, no-store' } },
  );
};
