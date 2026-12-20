// Elle sıralanan listeler: "En sevdiğim 10 film" gibi. Bir liste, herhangi bir kategoriden seçilen kayıtlardan oluşur.
import { pt } from '../pt';
import { UserError } from './http';
import { and, asc, count, desc, eq, inArray, max, min, ne } from 'drizzle-orm';
import { db, schema } from '../../db';
import { slugify } from '../format';
import { allLanguages, cleanI18n, localized, own, path, type Locale } from '../i18n';
import { getCategory } from './categories';
import { addRedirect, dropRedirectsTo } from './redirects';
import { cleanItemSeo } from '../item-seo';
import { moduleOn } from './modules';

const { lists, listItems, mediaItems, images } = schema;
export type ListRow = typeof lists.$inferSelect;

export const countLists = () => db.select({ n: count() }).from(lists).where(eq(lists.published, true)).get()?.n ?? 0;

export const listTitle = (l: Pick<ListRow, 'title' | 'i18n'>, locale: Locale) => localized(l, 'title', locale);
export const listIntro = (l: Pick<ListRow, 'intro' | 'i18n'>, locale: Locale) => localized(l, 'intro', locale);
/** Yorumların başlığındaki soru; yoksa boş. */
export const listPrompt = (l: Pick<ListRow, 'prompt' | 'i18n'>, locale: Locale) => localized(l, 'prompt', locale);
/** Liste yoruma açık mı. Yazılardaki "şu kadar gün sonra kapat" kuralı listelere uygulanmaz: liste eskimez, güncellenir. */
export const listCommentsOpen = (l: Pick<ListRow, 'commentsOpen'>) => l.commentsOpen && moduleOn('comments');
/** Liste bu dile çevrilmiş mi (o dilde kendi başlığı var mı). Çevrilmemiş dilde sayfa Türkçe sürümü canonical gösterir. */
export const listTranslated = (l: Pick<ListRow, 'title' | 'i18n'>, locale: Locale) => Boolean(own(l, 'title', locale));

/** Kayıtların hepsi kare kapaklı kategorilerden mi (albüm listesi): kapaklar kare çizilir. */
export const allSquare = (entries: { item: { categoryId: number | null } }[]) => entries.length > 0 && entries.every((e) => getCategory(e.item.categoryId)?.square);

/** Listenin kayıtları, sırasıyla; `entry`: listeye özel not ve çevirileri. */
export function listEntries(listId: number) {
  return db
    .select({ item: mediaItems, image: images, entry: { note: listItems.note, i18n: listItems.i18n } })
    .from(listItems)
    .innerJoin(mediaItems, eq(mediaItems.id, listItems.mediaId))
    .leftJoin(images, eq(images.id, mediaItems.imageId))
    .where(eq(listItems.listId, listId))
    .orderBy(asc(listItems.position), asc(listItems.mediaId))
    .all();
}

/** Listedeki bir kaydın listeye özel notu, dile göre (yedek dillere düşer). */
export const entryNote = (e: { note: string | null; i18n: Record<string, { note?: string }> }, locale: Locale) => localized(e, 'note', locale);

/** Listeler, panelde belirlenen sırayla; her biri kayıt sayısı ve ilk kapaklarıyla. `all`: taslaklar da (yönetim paneli). */
export function listLists(opts: { all?: boolean } = {}) {
  const rows = db
    .select()
    .from(lists)
    .where(opts.all ? undefined : eq(lists.published, true))
    .orderBy(asc(lists.position), desc(lists.updatedAt), desc(lists.id))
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
  const base = wanted || 'list';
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
  i18n?: Record<Locale, { title?: string; intro?: string; prompt?: string }>;
  /** Yorumlara açık mı ve yorumların başlığındaki soru; verilmezse kayıtlı değer korunur. */
  commentsOpen?: boolean;
  prompt?: string;
  slug?: string;
  ranked?: boolean;
  published?: boolean;
  /** Sırasıyla kayıtlar: kimlik ya da kimlik ve listeye özel not ({ id, note, i18n: { en: { note } } }). */
  items: (number | { id: number; note?: string; i18n?: Record<Locale, { note?: string }> })[];
  seo?: unknown;
}

export function saveList(input: ListInput, id: number | null) {
  const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const title = clean(input.title, 120);
  if (!title) throw new ListError(pt('Give the list a name.'));
  const existing = id ? db.select().from(lists).where(eq(lists.id, id)).get() : null;
  if (id && !existing) throw new ListError(pt('List not found.'));

  // Kayıtlar: yinelenenler atılır; not ve çevirileri temizlenir (önceki kapalı dil notları korunur).
  const before = new Map(existing ? db.select().from(listItems).where(eq(listItems.listId, existing.id)).all().map((r) => [r.mediaId, r]) : []);
  const entries = new Map<number, { note: string | null; i18n: Record<Locale, { note?: string }> }>();
  for (const raw of Array.isArray(input.items) ? input.items : []) {
    const entry = typeof raw === 'object' && raw ? raw : { id: raw };
    const mediaId = Number(entry.id);
    if (!Number.isInteger(mediaId) || mediaId <= 0 || entries.has(mediaId) || entries.size >= 200) continue;
    const note = typeof entry.note === 'string' ? entry.note.trim().slice(0, 400) : '';
    entries.set(mediaId, { note: note || null, i18n: cleanI18n(entry.i18n, { note: 400 }, before.get(mediaId)?.i18n) });
  }
  const ids = [...entries.keys()];
  const valid = ids.length ? new Set(db.select({ id: mediaItems.id }).from(mediaItems).where(inArray(mediaItems.id, ids)).all().map((r) => r.id)) : new Set<number>();
  const ordered = ids.filter((x) => valid.has(x));

  const values = {
    title,
    intro: clean(input.intro, 600) || null,
    i18n: cleanI18n(input.i18n, { title: 120, intro: 600, prompt: 160 }, existing?.i18n),
    // Yayımlanmış bir listenin adresi başlık düzeltilse de değişmez; elle değiştirilebilir.
    slug: uniqueSlug(slugify(clean(input.slug, 90)) || (existing?.published ? existing.slug : slugify(title)), id),
    commentsOpen: typeof input.commentsOpen === 'boolean' ? input.commentsOpen : existing?.commentsOpen ?? false,
    prompt: input.prompt === undefined ? existing?.prompt ?? null : clean(input.prompt, 160) || null,
    ranked: input.ranked !== false,
    seo: input.seo === undefined ? existing?.seo ?? {} : cleanItemSeo(input.seo, allLanguages().map((l) => l.code)),
    published: input.published === true,
    updatedAt: new Date(),
  };
  return db.transaction((tx) => {
    // Yeni liste, listeler sayfasında en başa gelir.
    const top = (tx.select({ n: min(lists.position) }).from(lists).get()?.n ?? 0) - 1;
    const listId = existing
      ? (tx.update(lists).set(values).where(eq(lists.id, existing.id)).run(), existing.id)
      : tx.insert(lists).values({ ...values, position: top }).returning({ id: lists.id }).get().id;
    tx.delete(listItems).where(eq(listItems.listId, listId)).run();
    if (ordered.length) tx.insert(listItems).values(ordered.map((mediaId, position) => ({ listId, mediaId, position, ...entries.get(mediaId)! }))).run();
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

/** Bir listenin alabileceği en çok kayıt. */
const MAX_ITEMS = 200;

/** Kayıtlar'daki çoklu seçimden: kayıtları verilen sırayla listenin sonuna ekler. Zaten listede olanlar yerinde ve
 *  notlarıyla kalır. Sorgular parçalıdır: Durable Object'te bir sorguya en çok 100 değer bağlanır.
 *  `restore`: listeden az önce çıkarılan tek kaydı eski sırasına ve notuyla geri koyar (bkz. removeFromList). */
export function addToList(id: number, mediaIds: number[], restore?: RemovedEntry) {
  const list = db.select().from(lists).where(eq(lists.id, id)).get();
  if (!list) throw new ListError(pt('List not found.'));
  const wanted = [...new Set(mediaIds.filter((n) => Number.isInteger(n) && n > 0))].slice(0, MAX_ITEMS);
  const known = new Set<number>();
  for (let i = 0; i < wanted.length; i += 90) for (const r of db.select({ id: mediaItems.id }).from(mediaItems).where(inArray(mediaItems.id, wanted.slice(i, i + 90))).all()) known.add(r.id);
  const have = new Set(db.select({ mediaId: listItems.mediaId }).from(listItems).where(eq(listItems.listId, id)).all().map((r) => r.mediaId));
  const fresh = wanted.filter((x) => known.has(x) && !have.has(x));
  if (have.size + fresh.length > MAX_ITEMS) throw new ListError(pt('A list can hold at most {max} entries.', { max: MAX_ITEMS }));
  if (fresh.length)
    db.transaction((tx) => {
      const next = (tx.select({ n: max(listItems.position) }).from(listItems).where(eq(listItems.listId, id)).get()?.n ?? -1) + 1;
      const back = restore && fresh.length === 1 ? { position: Number.isInteger(restore.position) ? restore.position : next, note: (typeof restore.note === 'string' && restore.note.trim().slice(0, 400)) || null, i18n: cleanI18n(restore.i18n, { note: 400 }) } : null;
      const rows = fresh.map((mediaId, i) => ({ listId: id, mediaId, position: next + i, ...back }));
      for (let i = 0; i < rows.length; i += 20) tx.insert(listItems).values(rows.slice(i, i + 20)).run();
      tx.update(lists).set({ updatedAt: new Date() }).where(eq(lists.id, id)).run();
    });
  return { list, added: fresh.length, already: wanted.filter((x) => have.has(x)).length };
}

/** Listeden çıkarılan kaydın geri konabilmesi için saklananlar: sırası ve listeye özel notu. */
export interface RemovedEntry { position: number; note: string | null; i18n: Record<Locale, { note?: string }> }

/** Kayıt düzenleyicisinden: kaydı listeden çıkarır. Kalanların sırası değişmez, böylece geri alınınca eski yerine döner. */
export function removeFromList(id: number, mediaId: number) {
  const list = db.select().from(lists).where(eq(lists.id, id)).get();
  if (!list) throw new ListError(pt('List not found.'));
  const row = db.delete(listItems).where(and(eq(listItems.listId, id), eq(listItems.mediaId, mediaId))).returning().get();
  if (row) db.update(lists).set({ updatedAt: new Date() }).where(eq(lists.id, id)).run();
  const removed: RemovedEntry | null = row ? { position: row.position, note: row.note, i18n: row.i18n } : null;
  return { list, removed };
}

/** Bir kaydın bulunduğu bütün listeler, taslaklar dahil (panel). */
export const listIdsOf = (mediaId: number) => db.select({ id: listItems.listId }).from(listItems).where(eq(listItems.mediaId, mediaId)).all().map((r) => r.id);

/** Listeler sayfasındaki sıra: verilen sırayla 0, 1, 2… (listede olmayanlar sona). */
export function reorderLists(ids: number[]) {
  const all = db.select({ id: lists.id }).from(lists).orderBy(asc(lists.position), desc(lists.updatedAt)).all().map((r) => r.id);
  const wanted = ids.filter((id) => all.includes(id));
  const order = [...new Set([...wanted, ...all])];
  db.transaction((tx) => order.forEach((id, position) => tx.update(lists).set({ position }).where(eq(lists.id, id)).run()));
}

/** Yayın durumunu değiştirir (panelde listeler sayfasından); düzenlenme tarihi değişmez. */
export function setListPublished(id: number, published: boolean) {
  const row = db.update(lists).set({ published }).where(eq(lists.id, id)).returning().get();
  if (!row) throw new ListError(pt('List not found.'));
  return row;
}

/** Listenin taslak kopyası: aynı kayıtlar ve notlar, "(kopya)" ekli başlık, hemen ardında. */
export function duplicateList(id: number) {
  const src = getList(id);
  if (!src) throw new ListError(pt('List not found.'));
  const { list } = src;
  const title = pt('{title} (copy)', { title: list.title }).slice(0, 120);
  return db.transaction((tx) => {
    const copy = tx
      .insert(lists)
      .values({ title, intro: list.intro, prompt: list.prompt, commentsOpen: list.commentsOpen, i18n: list.i18n, seo: {}, ranked: list.ranked, published: false, position: list.position, slug: uniqueSlug(slugify(title), null) })
      .returning({ id: lists.id })
      .get();
    const items = tx.select().from(listItems).where(eq(listItems.listId, id)).all();
    if (items.length) tx.insert(listItems).values(items.map((r) => ({ ...r, listId: copy.id }))).run();
    return copy.id;
  });
}
