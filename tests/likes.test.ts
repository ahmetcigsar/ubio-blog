// "Ben de sevdim": sayı, geri alma belirteci, sınırlar; taslak liste, kapalı modül ve çöp kutusu.
import { describe, expect, it } from 'vitest';
import { db, schema } from '../src/db';

describe('listelerde tepki', async () => {
  const { likesOf, likeTotals, react } = await import('../src/lib/server/likes');
  const { saveList, setListPublished } = await import('../src/lib/server/lists');
  const { restoreMedia, trashMedia } = await import('../src/lib/server/media-trash');
  const { saveModule } = await import('../src/lib/server/modules');

  const cat = db.insert(schema.categories).values({ title: 'Filmler', slug: 'filmler-tepki' }).returning({ id: schema.categories.id }).get().id;
  const film = (title: string) => db.insert(schema.mediaItems).values({ categoryId: cat, kind: 'film', title, slug: title.toLowerCase(), consumedAt: new Date() }).returning({ id: schema.mediaItems.id }).get().id;
  const [a, b, other] = [film('Bir'), film('Iki'), film('Uc')];
  const list = saveList({ title: 'En iyiler', items: [a, b], published: true }, null);

  it('işaretler ve belirteçle geri alır; belirteç bir kez geçer', () => {
    const one = react({ list, media: a, on: true }, '1.1.1.1')!;
    expect(one).toMatchObject({ n: 1, token: expect.any(String) });
    expect(react({ list, media: a, on: true }, '2.2.2.2')!.n).toBe(2);
    // Belirteçsiz, uydurma ya da başka kaydın belirteciyle geri alınamaz.
    expect(react({ list, media: a, on: false }, '3.3.3.3')!.n).toBe(2);
    expect(react({ list, media: a, on: false, token: 'x.y' }, '3.3.3.3')!.n).toBe(2);
    expect(react({ list, media: b, on: false, token: one.token }, '1.1.1.1')!.n).toBe(0);
    expect(react({ list, media: a, on: false, token: one.token }, '1.1.1.1')!.n).toBe(1);
    expect(react({ list, media: a, on: false, token: one.token }, '1.1.1.1')!.n).toBe(1);
  });

  it('aynı bağlantıdan günde en çok üç tepki sayılır; site sahibi sayılmaz', () => {
    for (let i = 0; i < 5; i++) react({ list, media: b, on: true }, '4.4.4.4');
    expect(likesOf(list).get(b)).toBe(3);
    expect(react({ list, media: b, on: true }, '5.5.5.5', false)).toEqual({ n: 3, token: null });
    expect(likeTotals().get(list)).toBe(4);
  });

  it('listede olmayan kayıt, taslak liste ve kapalı modül kabul edilmez', () => {
    expect(react({ list, media: other, on: true }, '6.6.6.6')).toBeNull();
    expect(react({ list: 'x', media: a }, '6.6.6.6')).toBeNull();
    setListPublished(list, false);
    expect(react({ list, media: a, on: true }, '6.6.6.6')).toBeNull();
    setListPublished(list, true);
    saveModule('likes', { enabled: false });
    expect(react({ list, media: a, on: true }, '6.6.6.6')).toBeNull();
    saveModule('likes', { enabled: true });
  });

  it('sayılar listenin yeniden kaydedilmesinde ve çöpten geri almada korunur', () => {
    saveList({ title: 'En iyiler', items: [b, a], published: true }, list);
    expect([...likesOf(list)].sort()).toEqual([[a, 1], [b, 3]].sort());
    trashMedia([b]);
    expect(likesOf(list).has(b)).toBe(false);
    restoreMedia([b]);
    expect(likesOf(list).get(b)).toBe(3);
  });
});
