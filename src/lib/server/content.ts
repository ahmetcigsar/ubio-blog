import { and, desc, eq, inArray, lte, sql } from 'drizzle-orm';
import { db, schema } from '../../db';
import type { Locale, MediaKind } from '../../db/schema';

const { posts, postTranslations, images, comments, mediaItems, pages, links, settings } = schema;

const visible = () => and(eq(posts.status, 'published'), lte(posts.publishedAt, new Date()));

/** Bir dilde yayımlanmış yazılar (o dilde çevirisi olanlar). */
export function listPosts(locale: Locale, opts: { limit?: number; tag?: string } = {}) {
  let rows = db
    .select({ post: posts, tr: postTranslations, cover: images })
    .from(posts)
    .innerJoin(postTranslations, and(eq(postTranslations.postId, posts.id), eq(postTranslations.locale, locale)))
    .leftJoin(images, eq(images.id, posts.coverImageId))
    .where(visible())
    .orderBy(desc(posts.publishedAt))
    .all();
  if (opts.tag) rows = rows.filter((r) => r.tr.tags.includes(opts.tag!));
  return opts.limit ? rows.slice(0, opts.limit) : rows;
}

export function getPostBySlug(locale: Locale, slug: string, includeDrafts = false) {
  const row = db
    .select({ post: posts, tr: postTranslations, cover: images })
    .from(postTranslations)
    .innerJoin(posts, eq(posts.id, postTranslations.postId))
    .leftJoin(images, eq(images.id, posts.coverImageId))
    .where(and(eq(postTranslations.locale, locale), eq(postTranslations.slug, slug), includeDrafts ? undefined : visible()))
    .get();
  if (!row) return null;
  const otherLocale: Locale = locale === 'tr' ? 'en' : 'tr';
  const alt = db
    .select({ slug: postTranslations.slug })
    .from(postTranslations)
    .where(and(eq(postTranslations.postId, row.post.id), eq(postTranslations.locale, otherLocale)))
    .get();
  return { ...row, altSlug: alt?.slug ?? null };
}

export const approvedComments = (postId: number) =>
  db
    .select()
    .from(comments)
    .where(and(eq(comments.postId, postId), eq(comments.status, 'approved')))
    .orderBy(comments.createdAt)
    .all();

export function listMedia(kinds: MediaKind[], opts: { limit?: number; favorites?: boolean } = {}) {
  const q = db
    .select({ item: mediaItems, image: images })
    .from(mediaItems)
    .leftJoin(images, eq(images.id, mediaItems.imageId))
    .where(and(inArray(mediaItems.kind, kinds), opts.favorites ? eq(mediaItems.favorite, true) : undefined))
    .orderBy(desc(mediaItems.consumedAt), desc(mediaItems.id));
  return opts.limit ? q.limit(opts.limit).all() : q.all();
}
export type MediaRow = ReturnType<typeof listMedia>[number];

/** Yıllara göre kayıt sayısı (sayfa başındaki özet için). */
export const mediaYearCounts = (kinds: MediaKind[]) =>
  db
    .select({ year: sql<string>`strftime('%Y', ${mediaItems.consumedAt}, 'unixepoch')`, count: sql<number>`count(*)` })
    .from(mediaItems)
    .where(inArray(mediaItems.kind, kinds))
    .groupBy(sql`1`)
    .orderBy(sql`1 desc`)
    .all();

export function getPage(key: string, locale: Locale) {
  return db
    .select({ page: pages, image: images })
    .from(pages)
    .leftJoin(images, eq(images.id, pages.imageId))
    .where(and(eq(pages.key, key), eq(pages.locale, locale)))
    .get();
}

export const listLinks = () => db.select().from(links).orderBy(links.position, links.id).all();

export function getSettings() {
  return Object.fromEntries(db.select().from(settings).all().map((s) => [s.key, s.value])) as Record<string, string | undefined>;
}

export function setSetting(key: string, value: string) {
  db.insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value } }).run();
}
