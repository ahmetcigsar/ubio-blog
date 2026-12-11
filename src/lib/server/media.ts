// Kategori kayıtlarının detay sayfaları ve adresleri.
import { and, desc, eq, isNull, like, ne } from 'drizzle-orm';
import { db, schema } from '../../db';
import { slugify } from '../format';
import { routes, type Locale } from '../i18n';
import { categoryPath, getCategory } from './categories';
import { listPosts } from './content';

const { mediaItems, images } = schema;

/** Kaydın detay sayfası; adres henüz yoksa kategori sayfasına düşer. */
export const mediaPath = (locale: Locale, item: { categoryId: number | null; slug: string | null }) => {
  const category = getCategory(item.categoryId);
  return category ? categoryPath(locale, category, item.slug) : routes.home[locale];
};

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

export function getMediaBySlug(categoryId: number, slug: string) {
  return db
    .select({ item: mediaItems, image: images })
    .from(mediaItems)
    .leftJoin(images, eq(images.id, mediaItems.imageId))
    .where(and(eq(mediaItems.slug, slug), eq(mediaItems.categoryId, categoryId)))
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

/** Aynı kategoriden, bu kayıt dışındaki son kayıtlar. */
export const relatedMedia = (categoryId: number, id: number, limit = 6) =>
  db
    .select({ item: mediaItems, image: images })
    .from(mediaItems)
    .leftJoin(images, eq(images.id, mediaItems.imageId))
    .where(and(eq(mediaItems.categoryId, categoryId), ne(mediaItems.id, id), eq(mediaItems.status, 'done')))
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
export function postsMentioning(locale: Locale, item: { categoryId: number | null; slug: string | null }) {
  const category = getCategory(item.categoryId);
  if (!item.slug || !category) return [];
  const targets = [categoryPath('tr', category, item.slug), categoryPath('en', category, item.slug)];
  // Adresin ardından başka bir harf gelmemeli: /izlediklerim/stalker, /izlediklerim/stalker-2 ile karışmasın.
  const hit = (body: string) => targets.some((t) => new RegExp(`${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`).test(body));
  return listPosts(locale).filter((r) => hit(r.tr.body));
}
