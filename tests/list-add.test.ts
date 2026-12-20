// Kayıtlar'daki çoklu seçimden var olan listeye ekleme: sona eklenir, listedekiler ve notları yerinde kalır.
import { describe, expect, it } from 'vitest';
import { db, schema } from '../src/db';

describe('listeye ekleme', async () => {
  const { addToList, getList, listIdsOf, ListError, removeFromList, saveList } = await import('../src/lib/server/lists');
  const entry = (title: string) => db.insert(schema.mediaItems).values({ kind: 'film', title, consumedAt: new Date() }).returning({ id: schema.mediaItems.id }).get().id;
  const [a, b, c] = [entry('A'), entry('B'), entry('C')];
  const order = (id: number) => getList(id)!.entries.map((e) => e.item.id);

  it('yeni kayıtlar verilen sırayla sona gelir; listedekiler notuyla kalır', () => {
    const id = saveList({ title: 'Ekleme', items: [{ id: b, note: 'Neden' }] }, null);
    expect(addToList(id, [c, b, a, c, 999_999, -1])).toMatchObject({ added: 2, already: 1 });
    expect(order(id)).toEqual([b, c, a]);
    expect(getList(id)!.entries[0]!.entry.note).toBe('Neden');
    // İkinci kez eklemek bir şey değiştirmez.
    expect(addToList(id, [a, b, c])).toMatchObject({ added: 0, already: 3 });
    expect(order(id)).toEqual([b, c, a]);
  });

  it('olmayan liste ve dolu liste reddedilir', () => {
    expect(() => addToList(999_999, [a])).toThrow(ListError);
    const many = Array.from({ length: 200 }, (_, i) => entry(`K${i}`));
    const id = saveList({ title: 'Dolu', items: many }, null);
    expect(() => addToList(id, [a])).toThrow(ListError);
    expect(order(id)).toHaveLength(200);
    // Listede olan kayıt yer açmaz ama hata da vermez.
    expect(addToList(id, [many[0]!])).toMatchObject({ added: 0, already: 1 });
  });

  it('listeden çıkarılan kayıt geri alınınca eski sırasına ve notuyla döner', () => {
    const id = saveList({ title: 'Geri alma', items: [a, { id: b, note: 'Not', i18n: { en: { note: 'Note' } } }, c] }, null);
    const { removed } = removeFromList(id, b);
    expect(removed).toMatchObject({ position: 1, note: 'Not' });
    expect(order(id)).toEqual([a, c]);
    expect(listIdsOf(b)).not.toContain(id);
    // Listede olmayan kayıt: bir şey çıkarılmaz.
    expect(removeFromList(id, b).removed).toBeNull();
    expect(addToList(id, [b], removed!)).toMatchObject({ added: 1 });
    expect(order(id)).toEqual([a, b, c]);
    expect(getList(id)!.entries[1]!.entry).toMatchObject({ note: 'Not', i18n: { en: { note: 'Note' } } });
    expect(listIdsOf(b)).toContain(id);
    expect(() => removeFromList(999_999, a)).toThrow(ListError);
  });
});
