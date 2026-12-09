// İzlediklerim / okuduklarım / dinlediklerim kayıtlarının detay sayfaları ve adresleri.
import { and, desc, eq, inArray, isNull, ne } from 'drizzle-orm';
import { db, schema } from '../../db';
import type { MediaKind } from '../../db/schema';
import { slugify } from '../format';
import { path, type Locale } from '../i18n';

const { mediaItems, images } = schema;

export type Section = 'watched' | 'read' | 'listened';
export const SECTION_KINDS: Record<Section, MediaKind[]> = { watched: ['film', 'series'], read: ['book'], listened: ['music'] };
export const sectionOf = (kind: MediaKind): Section => (kind === 'book' ? 'read' : kind === 'music' ? 'listened' : 'watched');

/** Kaydın detay sayfası; adres henüz yoksa bölüm sayfasına düşer. */
export const mediaPath = (locale: Locale, item: { kind: MediaKind; slug: string | null }) =>
  item.slug ? path(locale, sectionOf(item.kind), item.slug) : path(locale, sectionOf(item.kind));

/** Başlık ve yıldan benzersiz bir adres üretir: "yedinci-muhur-1957", çakışırsa "-2", "-3"… */
export function uniqueMediaSlug(title: string, year: number | null, id: number | null) {
  const base = [slugify(title) || 'kayit', year].filter(Boolean).join('-').slice(0, 90);
  for (let i = 1; ; i++) {
    const slug = i === 1 ? base : `${base}-${i}`;
    const clash = db
      .select({ id: mediaItems.id })
      .from(mediaItems)
      .where(id ? and(eq(mediaItems.slug, slug), ne(mediaItems.id, id)) : eq(mediaItems.slug, slug))
      .get();
    if (!clash) return slug;
  }
}

/** Adresi olmayan eski kayıtlara adres verir (sunucu açılırken bir kez). */
export function backfillMediaSlugs() {
  const rows = db.select().from(mediaItems).where(isNull(mediaItems.slug)).orderBy(mediaItems.id).all();
  for (const r of rows) {
    db.update(mediaItems).set({ slug: uniqueMediaSlug(r.title, r.year, r.id) }).where(eq(mediaItems.id, r.id)).run();
  }
}

export function getMediaBySlug(section: Section, slug: string) {
  return db
    .select({ item: mediaItems, image: images })
    .from(mediaItems)
    .leftJoin(images, eq(images.id, mediaItems.imageId))
    .where(and(eq(mediaItems.slug, slug), inArray(mediaItems.kind, SECTION_KINDS[section])))
    .get();
}

export type MediaDetail = NonNullable<ReturnType<typeof getMediaBySlug>>;

/** Aynı bölümden, bu kayıt dışındaki son kayıtlar. */
export const relatedMedia = (section: Section, id: number, limit = 6) =>
  db
    .select({ item: mediaItems, image: images })
    .from(mediaItems)
    .leftJoin(images, eq(images.id, mediaItems.imageId))
    .where(and(inArray(mediaItems.kind, SECTION_KINDS[section]), ne(mediaItems.id, id)))
    .orderBy(desc(mediaItems.consumedAt), desc(mediaItems.id))
    .limit(limit)
    .all();
