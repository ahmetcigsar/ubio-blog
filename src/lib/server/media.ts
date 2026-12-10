// İzlediklerim / okuduklarım / dinlediklerim kayıtlarının detay sayfaları ve adresleri.
import { and, desc, eq, inArray, isNull, like, ne } from 'drizzle-orm';
import { db, schema } from '../../db';
import type { MediaKind } from '../../db/schema';
import { slugify } from '../format';
import { path, type Locale } from '../i18n';
import { listPosts } from './content';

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

/** Kaydın arama motorlarındaki durumu.
 *  - Notu olmayan kayıt (yalnızca kapak, ad ve puan) dizine girmez: kendi cümlesi olmayan yüzlerce sayfa
 *    arama motorlarında "ince içerik" sayılır. Sayfa yine açılır ve bağlantıları izlenir.
 *  - Notu tek dilde olan kaydın diğer dildeki sayfası aynı içeriği gösterir: o sayfanın canonical'ı
 *    asıl dile gider, hreflang ve site haritasında yer almaz. */
export function mediaSeo(item: { rating: number | null; noteTr: string | null; noteEn: string | null; status: string }) {
  const hasTr = Boolean(item.noteTr?.trim());
  const hasEn = Boolean(item.noteEn?.trim());
  const indexable = item.status === 'done' && (hasTr || hasEn);
  const primary: Locale = hasTr || !hasEn ? 'tr' : 'en';
  const locales: Locale[] = hasTr && hasEn ? ['tr', 'en'] : [primary];
  return { indexable, primary, locales };
}

/** Aynı bölümden, bu kayıt dışındaki son kayıtlar. */
export const relatedMedia = (section: Section, id: number, limit = 6) =>
  db
    .select({ item: mediaItems, image: images })
    .from(mediaItems)
    .leftJoin(images, eq(images.id, mediaItems.imageId))
    .where(and(inArray(mediaItems.kind, SECTION_KINDS[section]), ne(mediaItems.id, id), eq(mediaItems.status, 'done')))
    .orderBy(desc(mediaItems.consumedAt), desc(mediaItems.id))
    .limit(limit)
    .all();

/** Aynı kişinin (yönetmen, yazar, sanatçı) diğer kayıtları. Birden çok ad varsa ilki esas alınır. */
export function sameCreatorMedia(item: { id: number; creator: string | null }, limit = 6) {
  const name = item.creator?.split(',')[0]?.trim();
  if (!name || name.length < 3) return { name: null, rows: [] };
  const rows = db
    .select({ item: mediaItems, image: images })
    .from(mediaItems)
    .leftJoin(images, eq(images.id, mediaItems.imageId))
    .where(and(like(mediaItems.creator, `%${name.replace(/[%_]/g, '')}%`), ne(mediaItems.id, item.id), eq(mediaItems.status, 'done')))
    .orderBy(desc(mediaItems.consumedAt), desc(mediaItems.id))
    .limit(limit)
    .all();
  return { name, rows };
}

/** Metninde bu kaydın sayfasına bağlantı veren yazılar. */
export function postsMentioning(locale: Locale, item: { kind: MediaKind; slug: string | null }) {
  if (!item.slug) return [];
  const section = sectionOf(item.kind);
  const targets = [path('tr', section, item.slug), path('en', section, item.slug)];
  // Adresin ardından başka bir harf gelmemeli: /izlediklerim/stalker, /izlediklerim/stalker-2 ile karışmasın.
  const hit = (body: string) => targets.some((t) => new RegExp(`${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`).test(body));
  return listPosts(locale).filter((r) => hit(r.tr.body));
}
