// Kayıtların çöp kutusu: silinen kayıt `media_trash` tablosuna taşınır (satırın kendisi ve bulunduğu listeler),
// 30 gün içinde aynı kimlikle geri alınabilir. Kayıt sorguları çöpü hiç görmez; süre dolunca kalıcı silinir ve
// başka yerde kullanılmayan kapak görseli o zaman temizlenir.
import { pt } from '../pt';
import { eq, inArray, lt } from 'drizzle-orm';
import { db, schema } from '../../db';
import { audit } from './audit';
import { releaseImages } from './images';
import { pingRecord } from './indexnow';

const { mediaItems, mediaTrash, listItems, likes } = schema;
type MediaRow = typeof mediaItems.$inferSelect;
type Saved = { row: MediaRow; lists: (typeof listItems.$inferSelect)[]; /** Listelerdeki tepki sayıları; eski kayıtlarda yok. */ likes?: (typeof likes.$inferSelect)[] };

export const MEDIA_TRASH_DAYS = 30;
const DATE_FIELDS = ['consumedAt', 'createdAt', 'updatedAt'] as const;

/** Kayıtları çöpe taşır; taşınan satırları döndürür (görsel silinmez, kayıt geri alınabilir). */
export function trashMedia(ids: number[]): MediaRow[] {
  if (!ids.length) return [];
  return db.transaction((tx) => {
    const rows = tx.select().from(mediaItems).where(inArray(mediaItems.id, ids)).all();
    for (const row of rows) {
      const lists = tx.select().from(listItems).where(eq(listItems.mediaId, row.id)).all();
      const data: Saved = { row, lists, likes: tx.select().from(likes).where(eq(likes.mediaId, row.id)).all() };
      tx.insert(mediaTrash).values({ id: row.id, title: row.title, categoryId: row.categoryId, imageId: row.imageId, data: JSON.stringify(data) })
        .onConflictDoUpdate({ target: mediaTrash.id, set: { title: row.title, data: JSON.stringify(data), deletedAt: new Date() } }).run();
    }
    tx.delete(mediaItems).where(inArray(mediaItems.id, rows.map((r) => r.id))).run();
    return rows;
  });
}

/** Çöpteki kayıtları geri alır: aynı kimlik, alanlar ve liste sıraları. Adresi bu arada başka bir kayıt aldıysa
 *  adres boş bırakılır (açılışta yeniden üretilir). Geri alınan kayıt sayısını döndürür. */
export function restoreMedia(ids: number[]) {
  if (!ids.length) return 0;
  const items = db.select().from(mediaTrash).where(inArray(mediaTrash.id, ids)).all();
  let n = 0;
  for (const t of items) {
    const saved = JSON.parse(t.data) as Saved;
    const row = { ...saved.row } as Record<string, unknown>;
    for (const f of DATE_FIELDS) if (row[f]) row[f] = new Date(row[f] as string);
    db.transaction((tx) => {
      const slugTaken = row.slug && tx.select({ id: mediaItems.id }).from(mediaItems).where(eq(mediaItems.slug, row.slug as string)).get();
      if (slugTaken) row.slug = null;
      tx.insert(mediaItems).values(row as MediaRow).run();
      for (const l of saved.lists) {
        const listExists = tx.select({ id: schema.lists.id }).from(schema.lists).where(eq(schema.lists.id, l.listId)).get();
        if (listExists) tx.insert(listItems).values(l).onConflictDoNothing().run();
      }
      for (const l of saved.likes ?? []) {
        if (tx.select({ id: schema.lists.id }).from(schema.lists).where(eq(schema.lists.id, l.listId)).get()) tx.insert(likes).values(l).onConflictDoNothing().run();
      }
      tx.delete(mediaTrash).where(eq(mediaTrash.id, t.id)).run();
    });
    pingRecord(t.id);
    n++;
  }
  if (n) audit('kayit-geri-al', n === 1 ? items[0]!.title : pt('{n} {n|entry|entries}', { n }));
  return n;
}

export const listMediaTrash = () =>
  db.select({ id: mediaTrash.id, title: mediaTrash.title, categoryId: mediaTrash.categoryId, deletedAt: mediaTrash.deletedAt }).from(mediaTrash).orderBy(mediaTrash.deletedAt).all().reverse();

export const mediaTrashCount = () => db.select({ id: mediaTrash.id }).from(mediaTrash).all().length;

/** Süresi dolan (ya da `all` ile bütün) çöpü kalıcı siler; kullanılmayan kapakları temizler. */
export async function purgeMediaTrash(opts: { all?: boolean; days?: number } = {}) {
  const old = db
    .select({ id: mediaTrash.id, imageId: mediaTrash.imageId })
    .from(mediaTrash)
    .where(opts.all ? undefined : lt(mediaTrash.deletedAt, new Date(Date.now() - (opts.days ?? MEDIA_TRASH_DAYS) * 86_400_000)))
    .all();
  if (!old.length) return 0;
  db.delete(mediaTrash).where(inArray(mediaTrash.id, old.map((r) => r.id))).run();
  await releaseImages(old.map((r) => r.imageId));
  return old.length;
}
