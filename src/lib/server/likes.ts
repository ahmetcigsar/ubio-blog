// "Ben de sevdim": ziyaretçi yayındaki bir listedeki kaydı tek dokunuşla işaretler (Modüller → Tepkiler). Yalnızca sayı
// saklanır; kimin işaretlediği saklanmaz. IP yalnızca bellekte, hız sınırı için kullanılır. Geri almak için sunucunun
// verdiği imzalı belirteç gerekir (ziyaretçinin tarayıcısında durur): başkasının tepkisi silinemez.
import { randomBytes } from 'node:crypto';
import { and, eq, sql, sum } from 'drizzle-orm';
import { db, schema } from '../../db';
import { moduleOn } from './modules';
import { hmac, limitIp, rateLimit, safeEqual } from './security';

const { likes, listItems, lists } = schema;
const DAY = 86_400_000;

/** Listedeki kayıtların tepki sayıları: kayıt → sayı. */
export const likesOf = (listId: number) => new Map(db.select({ id: likes.mediaId, n: likes.n }).from(likes).where(eq(likes.listId, listId)).all().map((r) => [r.id, r.n]));

/** Bütün listelerin toplamları (panel): yalnızca şu anda listede olan kayıtlar sayılır. */
export const likeTotals = () =>
  new Map(
    db.select({ id: likes.listId, n: sum(likes.n) }).from(likes)
      .innerJoin(listItems, and(eq(listItems.listId, likes.listId), eq(listItems.mediaId, likes.mediaId)))
      .groupBy(likes.listId).all().map((r) => [r.id, Number(r.n)]),
  );

const countOf = (listId: number, mediaId: number) => db.select({ n: likes.n }).from(likes).where(and(eq(likes.listId, listId), eq(likes.mediaId, mediaId))).get()?.n ?? 0;
const sign = (listId: number, mediaId: number, nonce: string) => `${nonce}.${hmac(`begeni:${listId}:${mediaId}:${nonce}`).slice(0, 32)}`;

export interface LikeInput { list?: unknown; media?: unknown; on?: unknown; token?: unknown }

/** Tepkiyi ekler ya da geri alır; güncel sayıyı döndürür. Kayıt yayındaki bir listede değilse null.
 *  `counts` false ise (site sahibi, bot) sayı değişmez. Sınıra takılan tepki de sayılmaz ama ziyaretçiye hata gösterilmez. */
export function react(input: LikeInput, ip: string, counts = true): { n: number; token: string | null } | null {
  const listId = Number(input.list);
  const mediaId = Number(input.media);
  if (!moduleOn('likes') || !Number.isInteger(listId) || !Number.isInteger(mediaId)) return null;
  const listed = db.select({ id: lists.id }).from(listItems).innerJoin(lists, eq(lists.id, listItems.listId))
    .where(and(eq(listItems.listId, listId), eq(listItems.mediaId, mediaId), eq(lists.published, true))).get();
  if (!listed) return null;
  const same = () => ({ n: countOf(listId, mediaId), token: null });
  if (!counts) return same();

  if (input.on === false) {
    const token = typeof input.token === 'string' ? input.token.slice(0, 100) : '';
    const nonce = token.split('.')[0]!;
    // Her belirteç bir kez geçer.
    if (!nonce || !safeEqual(token, sign(listId, mediaId, nonce)) || !rateLimit(`begeni-geri:${nonce}`, 1, DAY)) return same();
    const n = db.update(likes).set({ n: sql`max(${likes.n} - 1, 0)` }).where(and(eq(likes.listId, listId), eq(likes.mediaId, mediaId))).returning({ n: likes.n }).get()?.n ?? 0;
    return { n, token: null };
  }
  // Aynı bağlantıdan aynı kayda günde en çok üç tepki: aynı evdekiler ve vazgeçip yeniden işaretleyenler için yeter.
  if (!limitIp('begeni', ip, 60, 10 * 60_000) || !limitIp(`begeni:${listId}:${mediaId}`, ip, 3, DAY)) return same();
  const { n } = db.insert(likes).values({ listId, mediaId, n: 1 }).onConflictDoUpdate({ target: [likes.listId, likes.mediaId], set: { n: sql`${likes.n} + 1` } }).returning({ n: likes.n }).get();
  return { n, token: sign(listId, mediaId, randomBytes(12).toString('base64url')) };
}
