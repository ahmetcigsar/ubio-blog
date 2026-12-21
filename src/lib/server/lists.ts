// Elle sıralanan listeler: "En sevdiğim 10 film" gibi. Bir liste, herhangi bir kategoriden seçilen kayıtlardan oluşur.
import { pt } from '../pt';
import { UserError } from './http';
import { and, asc, count, desc, eq, gte, inArray, lt, max, min, ne, type SQL } from 'drizzle-orm';
import { db, schema } from '../../db';
import { slugify } from '../format';
import { allLanguages, cleanI18n, localized, own, path, type Locale } from '../i18n';
import { getCategory } from './categories';
import { imageUrl } from './images';
import { contains } from '../../db/contains';
import { or } from 'drizzle-orm';
import { addRedirect, dropRedirectsTo } from './redirects';
import { cleanItemSeo } from '../item-seo';
import { moduleOn } from './modules';

const { lists, listItems, listTrash, mediaItems, images, likes, comments } = schema;
export type ListRow = typeof lists.$inferSelect;
export type { ListRule } from '../../db/schema';
type ListRule = NonNullable<ListRow['rule']>;
/** Bir listenin alabileceği en çok kayıt. */
const MAX_ITEMS = 200;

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

/** Listenin kayıtları, sırasıyla; `entry`: listeye özel not, ara başlık ve çevirileri.
 *  Akıllı listede kayıtlar kuraldan gelir; elle yazılmış notlar (kayda bağlı) yine gösterilir. */
export function listEntries(listId: number, rule?: ListRule | null) {
  const own = rule === undefined ? db.select({ rule: lists.rule }).from(lists).where(eq(lists.id, listId)).get()?.rule ?? null : rule;
  if (own) return ruleEntries(listId, own);
  return db
    .select({ item: mediaItems, image: images, entry: { note: listItems.note, heading: listItems.heading, i18n: listItems.i18n } })
    .from(listItems)
    .innerJoin(mediaItems, eq(mediaItems.id, listItems.mediaId))
    .leftJoin(images, eq(images.id, mediaItems.imageId))
    .where(eq(listItems.listId, listId))
    .orderBy(asc(listItems.position), asc(listItems.mediaId))
    .all();
}

/** Akıllı listenin kuralını temizler: bilinmeyen alanlar atılır, sınır 1–200. Geçersizse null (elle liste). */
export function cleanRule(raw: unknown): ListRule | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const sorts = ['date', 'rating', 'title', 'year'] as const;
  const cats = Array.isArray(r.categoryIds) ? [...new Set(r.categoryIds.map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 50) : [];
  const status = ['done', 'current', 'planned'].includes(r.status as string) ? (r.status as ListRule['status']) : undefined;
  const minRating = Number(r.minRating);
  const year = Number(r.year);
  return {
    ...(cats.length ? { categoryIds: cats } : {}),
    ...(status ? { status } : {}),
    ...(Number.isInteger(minRating) && minRating >= 1 && minRating <= 10 ? { minRating } : {}),
    ...(r.favorite === true ? { favorite: true } : {}),
    ...(Number.isInteger(year) && year >= 1900 && year <= 2200 ? { year } : {}),
    sort: sorts.includes(r.sort as (typeof sorts)[number]) ? (r.sort as ListRule['sort']) : 'date',
    limit: Math.min(Math.max(Math.round(Number(r.limit)) || 10, 1), MAX_ITEMS),
  };
}

/** Kurala uyan kayıtlar (en çok `limit`). Not ve ara başlık, varsa listenin kendi satırlarından. */
function ruleEntries(listId: number, rule: ListRule) {
  const where: SQL[] = [];
  if (rule.categoryIds?.length) where.push(inArray(mediaItems.categoryId, rule.categoryIds));
  if (rule.status) where.push(eq(mediaItems.status, rule.status));
  if (rule.minRating) where.push(gte(mediaItems.rating, rule.minRating));
  if (rule.favorite) where.push(eq(mediaItems.favorite, true));
  if (rule.year) where.push(gte(mediaItems.consumedAt, new Date(Date.UTC(rule.year, 0, 1))), lt(mediaItems.consumedAt, new Date(Date.UTC(rule.year + 1, 0, 1))));
  const order =
    rule.sort === 'rating' ? [desc(mediaItems.rating), desc(mediaItems.favorite), desc(mediaItems.consumedAt)]
    : rule.sort === 'title' ? [asc(mediaItems.title)]
    : rule.sort === 'year' ? [desc(mediaItems.year), desc(mediaItems.consumedAt)]
    : [desc(mediaItems.consumedAt), desc(mediaItems.id)];
  return db
    .select({ item: mediaItems, image: images, entry: { note: listItems.note, heading: listItems.heading, i18n: listItems.i18n } })
    .from(mediaItems)
    .leftJoin(images, eq(images.id, mediaItems.imageId))
    .leftJoin(listItems, and(eq(listItems.listId, listId), eq(listItems.mediaId, mediaItems.id)))
    .where(where.length ? and(...where) : undefined)
    .orderBy(...order)
    .limit(rule.limit)
    .all()
    .map((r) => ({ ...r, entry: { note: r.entry?.note ?? null, heading: null, i18n: r.entry?.i18n ?? {} } }));
}

/** Listedeki bir kaydın listeye özel notu, dile göre (yedek dillere düşer). */
export const entryNote = (e: { note: string | null; i18n: Record<string, { note?: string }> }, locale: Locale) => localized(e, 'note', locale);
/** Kayıttan önceki ara başlık, dile göre. */
export const entryHeading = (e: { heading: string | null; i18n: Record<string, { heading?: string }> }, locale: Locale) => localized(e, 'heading', locale);

/** Kartta gösterilen kapaklar: seçilmişse onlar (sırasıyla), yoksa kapağı olan ilk kayıtlar. */
export function listCovers(list: Pick<ListRow, 'covers'>, entries: ReturnType<typeof listEntries>, n = 4) {
  const withImage = entries.filter((e) => e.image);
  const picked = (list.covers ?? []).map((id) => withImage.find((e) => e.item.id === id)).filter((e): e is (typeof withImage)[number] => Boolean(e));
  return [...picked, ...withImage.filter((e) => !picked.includes(e))].slice(0, n);
}

/** Listeler, panelde belirlenen sırayla; her biri kayıt sayısı ve ilk kapaklarıyla. `all`: taslaklar da (yönetim paneli). */
export function listLists(opts: { all?: boolean } = {}) {
  const rows = db
    .select()
    .from(lists)
    .where(opts.all ? undefined : eq(lists.published, true))
    .orderBy(asc(lists.position), desc(lists.updatedAt), desc(lists.id))
    .all();
  return rows.map((list) => {
    const entries = listEntries(list.id, list.rule);
    return {
      list,
      count: entries.length,
      covers: listCovers(list, entries).map((e) => e.image!),
      square: allSquare(entries),
      /** Kayıtların bölümleri, en kalabalıktan başlayarak (paneldeki kartın rengi). */
      categoryIds: [...entries.reduce((m, e) => (e.item.categoryId ? m.set(e.item.categoryId, (m.get(e.item.categoryId) ?? 0) + 1) : m), new Map<number, number>())].sort((a, b) => b[1] - a[1]).map(([id]) => id),
    };
  });
}

export function getListBySlug(slug: string, includeDrafts = false) {
  const list = db.select().from(lists).where(and(eq(lists.slug, slug), includeDrafts ? undefined : eq(lists.published, true))).get();
  return list ? { list, entries: listEntries(list.id, list.rule) } : null;
}

export const getList = (id: number) => {
  const list = db.select().from(lists).where(eq(lists.id, id)).get();
  return list ? { list, entries: listEntries(list.id, list.rule) } : null;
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

/** Liste düzenleyicisinde seçilebilecek bir kayıt (bkz. ListEditor'daki PickItem). */
export function pickItem({ item, image }: { item: typeof mediaItems.$inferSelect; image: typeof images.$inferSelect | null }) {
  const c = getCategory(item.categoryId);
  return {
    id: item.id,
    categoryId: item.categoryId ?? 0,
    category: c?.title ?? '',
    tone: c?.tone ?? 'signal',
    square: c?.square ?? false,
    title: item.title,
    creator: item.creator,
    year: item.year,
    rating: item.rating,
    favorite: item.favorite,
    status: item.status,
    consumedAt: item.consumedAt.toISOString(),
    image: image ? imageUrl(image, 240) : null,
  };
}
export type PickRow = ReturnType<typeof pickItem>;

/** Liste düzenleyicisinin kayıt seçicisi: başlıkta ya da kişide arama, bölüm, favori ve en düşük puan; en yeni önce.
 *  Bütün arşiv sayfaya gömülmez, seçici sayfa sayfa buradan okur. */
export function pickEntries(o: { q?: string; categoryId?: number; favorite?: boolean; minRating?: number; offset?: number; limit?: number }) {
  const limit = Math.min(Math.max(o.limit ?? 60, 1), 100);
  const where: SQL[] = [];
  const q = (o.q ?? '').trim().slice(0, 100);
  if (q) where.push(or(contains(mediaItems.title, q), contains(mediaItems.creator, q))!);
  if (o.categoryId) where.push(eq(mediaItems.categoryId, o.categoryId));
  if (o.favorite) where.push(eq(mediaItems.favorite, true));
  if (o.minRating) where.push(gte(mediaItems.rating, o.minRating));
  const rows = db
    .select({ item: mediaItems, image: images })
    .from(mediaItems)
    .leftJoin(images, eq(images.id, mediaItems.imageId))
    .where(where.length ? and(...where) : undefined)
    .orderBy(desc(mediaItems.consumedAt), desc(mediaItems.id))
    .limit(limit + 1)
    .offset(Math.max(o.offset ?? 0, 0))
    .all();
  return { items: rows.slice(0, limit).map(pickItem), more: rows.length > limit };
}

/** Akıllı listenin önizlemesi: kural kaydedilmeden hangi kayıtların geleceği. */
export const previewRule = (rule: unknown) => {
  const clean = cleanRule(rule);
  return clean ? ruleEntries(0, clean).map(pickItem) : [];
};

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
  /** Sırasıyla kayıtlar: kimlik ya da kimlik, listeye özel not ve ara başlık ({ id, note, heading, i18n: { en: { note, heading } } }). */
  items: (number | { id: number; note?: string; heading?: string; i18n?: Record<Locale, { note?: string; heading?: string }> })[];
  seo?: unknown;
  /** Akıllı listenin kuralı; null ya da boş: elle sıralanan liste. */
  rule?: unknown;
  /** Kartta öne çıkan kayıtlar (en çok 4). */
  covers?: unknown;
}

export function saveList(input: ListInput, id: number | null) {
  const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const title = clean(input.title, 120);
  if (!title) throw new ListError(pt('Give the list a name.'));
  const existing = id ? db.select().from(lists).where(eq(lists.id, id)).get() : null;
  if (id && !existing) throw new ListError(pt('List not found.'));

  // Kayıtlar: yinelenenler atılır; not ve çevirileri temizlenir (önceki kapalı dil notları korunur).
  const before = new Map(existing ? db.select().from(listItems).where(eq(listItems.listId, existing.id)).all().map((r) => [r.mediaId, r]) : []);
  const entries = new Map<number, { note: string | null; heading: string | null; i18n: Record<Locale, { note?: string; heading?: string }> }>();
  for (const raw of Array.isArray(input.items) ? input.items : []) {
    const entry = typeof raw === 'object' && raw ? raw : { id: raw };
    const mediaId = Number(entry.id);
    if (!Number.isInteger(mediaId) || mediaId <= 0 || entries.has(mediaId) || entries.size >= MAX_ITEMS) continue;
    const note = typeof entry.note === 'string' ? entry.note.trim().slice(0, 400) : '';
    const heading = typeof entry.heading === 'string' ? entry.heading.trim().slice(0, 120) : '';
    entries.set(mediaId, { note: note || null, heading: heading || null, i18n: cleanI18n(entry.i18n, { note: 400, heading: 120 }, before.get(mediaId)?.i18n) });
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
    rule: input.rule === undefined ? existing?.rule ?? null : cleanRule(input.rule),
    // Elle sıralanan listede kapak yalnızca listedeki kayıtlardan seçilir; akıllı listede kayıtlar kuraldan gelir.
    covers: input.covers === undefined ? existing?.covers ?? null : cleanCovers(input.covers, input.rule ? null : new Set(ordered)),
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

const cleanCovers = (v: unknown, allowed: Set<number> | null) => {
  const ids = Array.isArray(v) ? [...new Set(v.map(Number).filter((n) => Number.isInteger(n) && n > 0 && (!allowed || allowed.has(n))))].slice(0, 4) : [];
  return ids.length ? ids : null;
};

/** Listeler çöp kutusunda bu kadar gün kalır. */
export const LIST_TRASH_DAYS = 30;
type SavedList = { row: ListRow; items: (typeof listItems.$inferSelect)[]; likes: (typeof likes.$inferSelect)[]; comments: (typeof comments.$inferSelect)[] };

/** Listeyi çöpe taşır: kayıtları, tepkileri ve yorumlarıyla birlikte saklanır, 30 gün içinde geri alınabilir. */
export function deleteList(id: number) {
  const row = db.select().from(lists).where(eq(lists.id, id)).get();
  if (!row) return null;
  db.transaction((tx) => {
    const data: SavedList = {
      row,
      items: tx.select().from(listItems).where(eq(listItems.listId, id)).all(),
      likes: tx.select().from(likes).where(eq(likes.listId, id)).all(),
      // Yanıtlar ana yorumdan sonra gelsin: geri alırken üst yorum önce yazılır.
      comments: tx.select().from(comments).where(eq(comments.listId, id)).orderBy(asc(comments.id)).all(),
    };
    tx.insert(listTrash).values({ id, title: row.title, data: JSON.stringify(data) })
      .onConflictDoUpdate({ target: listTrash.id, set: { title: row.title, data: JSON.stringify(data), deletedAt: new Date() } }).run();
    tx.delete(lists).where(eq(lists.id, id)).run();
  });
  for (const { code } of allLanguages()) dropRedirectsTo(path(code, 'lists', row.slug));
  return row;
}

const revive = <T,>(o: T, fields: string[]) => {
  const r = { ...o } as Record<string, unknown>;
  for (const f of fields) if (r[f]) r[f] = new Date(r[f] as string);
  return r as T;
};

/** Çöpteki listeyi aynı kimlikle geri alır. Adresi bu arada başka liste aldıysa yeni bir adres verilir.
 *  Silinmiş kayıtların satırları atlanır. Geri alınan listeyi döndürür (yoksa null). */
export function restoreList(id: number) {
  const t = db.select().from(listTrash).where(eq(listTrash.id, id)).get();
  if (!t) return null;
  const saved = JSON.parse(t.data) as SavedList;
  const row = revive(saved.row, ['createdAt', 'updatedAt']);
  return db.transaction((tx) => {
    row.slug = uniqueSlug(row.slug, null);
    tx.insert(lists).values(row).run();
    const known = new Set<number>();
    const ids = [...new Set([...saved.items, ...saved.likes].map((r) => r.mediaId))];
    for (let i = 0; i < ids.length; i += 90) for (const r of tx.select({ id: mediaItems.id }).from(mediaItems).where(inArray(mediaItems.id, ids.slice(i, i + 90))).all()) known.add(r.id);
    const items = saved.items.filter((r) => known.has(r.mediaId));
    for (let i = 0; i < items.length; i += 20) tx.insert(listItems).values(items.slice(i, i + 20)).onConflictDoNothing().run();
    for (const l of saved.likes.filter((r) => known.has(r.mediaId))) tx.insert(likes).values(l).onConflictDoNothing().run();
    for (const c of saved.comments) tx.insert(comments).values(revive(c, ['createdAt', 'editedAt'])).onConflictDoNothing().run();
    tx.delete(listTrash).where(eq(listTrash.id, id)).run();
    return row;
  });
}

export const listListTrash = () => db.select({ id: listTrash.id, title: listTrash.title, deletedAt: listTrash.deletedAt }).from(listTrash).orderBy(desc(listTrash.deletedAt)).all();
export const listTrashCount = () => db.select({ n: count() }).from(listTrash).get()?.n ?? 0;

/** Süresi dolan (ya da `all` ile bütün) silinmiş listeleri kalıcı siler. */
export function purgeListTrash(opts: { all?: boolean; days?: number } = {}) {
  return db
    .delete(listTrash)
    .where(opts.all ? undefined : lt(listTrash.deletedAt, new Date(Date.now() - (opts.days ?? LIST_TRASH_DAYS) * 86_400_000)))
    .returning({ id: listTrash.id })
    .all().length;
}

/** Kayıtlar'daki çoklu seçimden: kayıtları verilen sırayla listenin sonuna ekler. Zaten listede olanlar yerinde ve
 *  notlarıyla kalır. Sorgular parçalıdır: Durable Object'te bir sorguya en çok 100 değer bağlanır.
 *  `restore`: listeden az önce çıkarılan tek kaydı eski sırasına ve notuyla geri koyar (bkz. removeFromList). */
export function addToList(id: number, mediaIds: number[], restore?: RemovedEntry) {
  const list = db.select().from(lists).where(eq(lists.id, id)).get();
  if (!list) throw new ListError(pt('List not found.'));
  if (list.rule) throw new ListError(pt('A smart list fills itself from its rule; entries cannot be added by hand.'));
  const wanted = [...new Set(mediaIds.filter((n) => Number.isInteger(n) && n > 0))].slice(0, MAX_ITEMS);
  const known = new Set<number>();
  for (let i = 0; i < wanted.length; i += 90) for (const r of db.select({ id: mediaItems.id }).from(mediaItems).where(inArray(mediaItems.id, wanted.slice(i, i + 90))).all()) known.add(r.id);
  const have = new Set(db.select({ mediaId: listItems.mediaId }).from(listItems).where(eq(listItems.listId, id)).all().map((r) => r.mediaId));
  const fresh = wanted.filter((x) => known.has(x) && !have.has(x));
  if (have.size + fresh.length > MAX_ITEMS) throw new ListError(pt('A list can hold at most {max} entries.', { max: MAX_ITEMS }));
  if (fresh.length)
    db.transaction((tx) => {
      const next = (tx.select({ n: max(listItems.position) }).from(listItems).where(eq(listItems.listId, id)).get()?.n ?? -1) + 1;
      const back = restore && fresh.length === 1
        ? { position: Number.isInteger(restore.position) ? restore.position : next, note: (typeof restore.note === 'string' && restore.note.trim().slice(0, 400)) || null, heading: (typeof restore.heading === 'string' && restore.heading.trim().slice(0, 120)) || null, i18n: cleanI18n(restore.i18n, { note: 400, heading: 120 }) }
        : null;
      const rows = fresh.map((mediaId, i) => ({ listId: id, mediaId, position: next + i, ...back }));
      for (let i = 0; i < rows.length; i += 20) tx.insert(listItems).values(rows.slice(i, i + 20)).run();
      tx.update(lists).set({ updatedAt: new Date() }).where(eq(lists.id, id)).run();
    });
  return { list, added: fresh.length, already: wanted.filter((x) => have.has(x)).length };
}

/** Listeden çıkarılan kaydın geri konabilmesi için saklananlar: sırası ve listeye özel notu. */
export interface RemovedEntry { position: number; note: string | null; heading?: string | null; i18n: Record<Locale, { note?: string; heading?: string }> }

/** Kayıt düzenleyicisinden: kaydı listeden çıkarır. Kalanların sırası değişmez, böylece geri alınınca eski yerine döner. */
export function removeFromList(id: number, mediaId: number) {
  const list = db.select().from(lists).where(eq(lists.id, id)).get();
  if (!list) throw new ListError(pt('List not found.'));
  const row = db.delete(listItems).where(and(eq(listItems.listId, id), eq(listItems.mediaId, mediaId))).returning().get();
  if (row) db.update(lists).set({ updatedAt: new Date() }).where(eq(lists.id, id)).run();
  const removed: RemovedEntry | null = row ? { position: row.position, note: row.note, heading: row.heading, i18n: row.i18n } : null;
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
      .values({ title, intro: list.intro, prompt: list.prompt, commentsOpen: list.commentsOpen, i18n: list.i18n, seo: {}, ranked: list.ranked, rule: list.rule, covers: list.covers, published: false, position: list.position, slug: uniqueSlug(slugify(title), null) })
      .returning({ id: lists.id })
      .get();
    const items = tx.select().from(listItems).where(eq(listItems.listId, id)).all();
    if (items.length) tx.insert(listItems).values(items.map((r) => ({ ...r, listId: copy.id }))).run();
    return copy.id;
  });
}
