// Elle sıralanan listeler: "En sevdiğim 10 film" gibi. Bir liste, herhangi bir kategoriden seçilen kayıtlardan oluşur.
import { UserError } from './http';
import { and, asc, count, desc, eq, inArray, ne } from 'drizzle-orm';
import { db, schema } from '../../db';
import { slugify } from '../format';
import { allLanguages, cleanI18n, localized, own, path, type Locale } from '../i18n';
import { getCategory } from './categories';
import { addRedirect, dropRedirectsTo } from './redirects';
import { cleanItemSeo } from '../item-seo';

const { lists, listItems, mediaItems, images } = schema;
export type ListRow = typeof lists.$inferSelect;

export const countLists = () => db.select({ n: count() }).from(lists).where(eq(lists.published, true)).get()?.n ?? 0;

export const listTitle = (l: Pick<ListRow, 'title' | 'i18n'>, locale: Locale) => localized(l, 'title', locale);
export const listIntro = (l: Pick<ListRow, 'intro' | 'i18n'>, locale: Locale) => localized(l, 'intro', locale);
/** Liste bu dile çevrilmiş mi (o dilde kendi başlığı var mı). Çevrilmemiş dilde sayfa Türkçe sürümü canonical gösterir. */
export const listTranslated = (l: Pick<ListRow, 'title' | 'i18n'>, locale: Locale) => Boolean(own(l, 'title', locale));

/** Kayıtların hepsi kare kapaklı kategorilerden mi (albüm listesi): kapaklar kare çizilir. */
export const allSquare = (entries: { item: { categoryId: number | null } }[]) => entries.length > 0 && entries.every((e) => getCategory(e.item.categoryId)?.square);

/** Listenin kayıtları, sırasıyla. */
export function listEntries(listId: number) {
  return db
    .select({ item: mediaItems, image: images })
    .from(listItems)
    .innerJoin(mediaItems, eq(mediaItems.id, listItems.mediaId))
    .leftJoin(images, eq(images.id, mediaItems.imageId))
    .where(eq(listItems.listId, listId))
    .orderBy(asc(listItems.position), asc(listItems.mediaId))
    .all();
}

/** Listeler, her biri kayıt sayısı ve ilk kapaklarıyla. `all`: taslaklar da (yönetim paneli). */
export function listLists(opts: { all?: boolean } = {}) {
  const rows = db
    .select()
    .from(lists)
    .where(opts.all ? undefined : eq(lists.published, true))
    .orderBy(desc(lists.updatedAt), desc(lists.id))
    .all();
  return rows.map((list) => {
    const entries = listEntries(list.id);
    return { list, count: entries.length, covers: entries.filter((e) => e.image).slice(0, 4).map((e) => e.image!), square: allSquare(entries) };
  });
}

export function getListBySlug(slug: string, includeDrafts = false) {
  const list = db.select().from(lists).where(and(eq(lists.slug, slug), includeDrafts ? undefined : eq(lists.published, true))).get();
  return list ? { list, entries: listEntries(list.id) } : null;
}

export const getList = (id: number) => {
  const list = db.select().from(lists).where(eq(lists.id, id)).get();
  return list ? { list, entries: listEntries(list.id) } : null;
};

/** Bir kaydın yer aldığı yayımlanmış listeler (kayıt sayfasında gösterilir). */
export function listsContaining(mediaId: number) {
  return db
    .select({ list: lists, position: listItems.position })
    .from(listItems)
    .innerJoin(lists, eq(lists.id, listItems.listId))
    .where(and(eq(listItems.mediaId, mediaId), eq(lists.published, true)))
    .all();
}

// --- Yönetim ---

export class ListError extends UserError {}

function uniqueSlug(wanted: string, id: number | null) {
  const base = wanted || 'liste';
  for (let i = 1; ; i++) {
    const slug = i === 1 ? base : `${base}-${i}`;
    const clash = db.select({ id: lists.id }).from(lists).where(id ? and(eq(lists.slug, slug), ne(lists.id, id)) : eq(lists.slug, slug)).get();
    if (!clash) return slug;
  }
}

export interface ListInput {
  title: string;
  intro?: string;
  /** Diğer dillerin başlık ve girişi: { en: { title, intro } } */
  i18n?: Record<Locale, { title?: string; intro?: string }>;
  slug?: string;
  ranked?: boolean;
  published?: boolean;
  /** Sırasıyla kayıt kimlikleri. */
  items: number[];
  seo?: unknown;
}

export function saveList(input: ListInput, id: number | null) {
  const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const title = clean(input.title, 120);
  if (!title) throw new ListError('Listeye bir ad verin.');
  const existing = id ? db.select().from(lists).where(eq(lists.id, id)).get() : null;
  if (id && !existing) throw new ListError('Liste bulunamadı.');

  const ids = [...new Set((Array.isArray(input.items) ? input.items : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 200);
  const valid = ids.length ? new Set(db.select({ id: mediaItems.id }).from(mediaItems).where(inArray(mediaItems.id, ids)).all().map((r) => r.id)) : new Set<number>();
  const ordered = ids.filter((x) => valid.has(x));

  const values = {
    title,
    intro: clean(input.intro, 600) || null,
    i18n: cleanI18n(input.i18n, { title: 120, intro: 600 }, existing?.i18n),
    // Yayımlanmış bir listenin adresi başlık düzeltilse de değişmez; elle değiştirilebilir.
    slug: uniqueSlug(slugify(clean(input.slug, 90)) || (existing?.published ? existing.slug : slugify(title)), id),
    ranked: input.ranked !== false,
    seo: input.seo === undefined ? existing?.seo ?? {} : cleanItemSeo(input.seo, allLanguages().map((l) => l.code)),
    published: input.published === true,
    updatedAt: new Date(),
  };
  return db.transaction((tx) => {
    const listId = existing
      ? (tx.update(lists).set(values).where(eq(lists.id, existing.id)).run(), existing.id)
      : tx.insert(lists).values(values).returning({ id: lists.id }).get().id;
    tx.delete(listItems).where(eq(listItems.listId, listId)).run();
    if (ordered.length) tx.insert(listItems).values(ordered.map((mediaId, position) => ({ listId, mediaId, position }))).run();
    // Yayımlanmış bir listenin adresi değiştiyse eski adres (bütün dillerde) yenisine yönlendirilir.
    if (existing?.published && existing.slug !== values.slug) {
      for (const { code } of allLanguages()) addRedirect(path(code, 'lists', existing.slug), path(code, 'lists', values.slug));
    }
    return listId;
  });
}

export function deleteList(id: number) {
  const row = db.select().from(lists).where(eq(lists.id, id)).get();
  if (!row) return null;
  db.delete(lists).where(eq(lists.id, id)).run();
  for (const { code } of allLanguages()) dropRedirectsTo(path(code, 'lists', row.slug));
  return row;
}
