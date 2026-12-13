// Kayıt çöp kutusu: silinen kayıt sitede görünmez, aynı kimlik ve liste üyeliğiyle geri gelir; süre dolunca kalıcı silinir.
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { db, schema } from '../src/db';

describe('kayıt çöp kutusu', () => {
  it('silinen kayıt geri alınınca kimliği, alanları ve listedeki yeri korunur', async () => {
    const { trashMedia, restoreMedia, listMediaTrash, purgeMediaTrash } = await import('../src/lib/server/media-trash');
    const { listMedia } = await import('../src/lib/server/content');
    const cat = db.select().from(schema.categories).get()!;
    const consumedAt = new Date('2026-03-04T10:00:00Z');
    const id = db.insert(schema.mediaItems).values({ categoryId: cat.id, kind: 'film', title: 'Çöp denemesi', slug: 'cop-denemesi', status: 'done', note: 'Not', consumedAt }).returning({ id: schema.mediaItems.id }).get().id;
    const listId = db.insert(schema.lists).values({ slug: 'cop-listesi', title: 'Liste' }).returning({ id: schema.lists.id }).get().id;
    db.insert(schema.listItems).values({ listId, mediaId: id, position: 3 }).run();

    expect(trashMedia([id]).map((r) => r.id)).toEqual([id]);
    expect(listMedia(cat.id).some((r) => r.item.id === id)).toBe(false);
    expect(listMediaTrash().some((r) => r.id === id)).toBe(true);
    expect(db.select().from(schema.listItems).where(eq(schema.listItems.mediaId, id)).all()).toHaveLength(0);

    expect(restoreMedia([id])).toBe(1);
    const back = db.select().from(schema.mediaItems).where(eq(schema.mediaItems.id, id)).get()!;
    expect(back.title).toBe('Çöp denemesi');
    expect(back.slug).toBe('cop-denemesi');
    expect(back.consumedAt.getTime()).toBe(consumedAt.getTime());
    expect(db.select().from(schema.listItems).where(eq(schema.listItems.mediaId, id)).get()?.position).toBe(3);
    expect(listMediaTrash().some((r) => r.id === id)).toBe(false);

    trashMedia([id]);
    expect(await purgeMediaTrash({ days: -1 })).toBe(1);
    expect(restoreMedia([id])).toBe(0);
  });
});

describe('saklama süreleri', () => {
  it('eski spam ve IP özetleri silinir; yeni olanlar kalır', async () => {
    const { applyRetention } = await import('../src/lib/server/retention');
    const postId = db.insert(schema.posts).values({ status: 'published', publishedAt: new Date() }).returning({ id: schema.posts.id }).get().id;
    const old = new Date(Date.now() - 400 * 86_400_000);
    db.insert(schema.comments).values([
      { postId, name: 'Eski spam', body: 'x', status: 'spam', createdAt: old },
      { postId, name: 'Yeni spam', body: 'x', status: 'spam' },
      { postId, name: 'Eski yorum', body: 'x', status: 'approved', ipHash: 'abc', createdAt: old },
    ]).run();
    const out = applyRetention();
    expect(out.spam).toBe(1);
    expect(out.hashes).toBe(1);
    const names = db.select({ name: schema.comments.name, ip: schema.comments.ipHash }).from(schema.comments).where(eq(schema.comments.postId, postId)).all();
    expect(names.map((n) => n.name).sort()).toEqual(['Eski yorum', 'Yeni spam']);
    expect(names.find((n) => n.name === 'Eski yorum')!.ip).toBeNull();
  });
});
