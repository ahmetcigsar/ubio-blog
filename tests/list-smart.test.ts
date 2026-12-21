// Akıllı listeler, ara başlıklar, kart kapakları ve liste çöp kutusu.
import { describe, expect, it } from 'vitest';
import { db, schema } from '../src/db';

describe('akıllı listeler ve liste çöpü', async () => {
  const { addToList, deleteList, getList, ListError, listListTrash, listTrashCount, pickEntries, previewRule, purgeListTrash, restoreList, saveList } = await import('../src/lib/server/lists');
  const entry = (title: string, values: Partial<typeof schema.mediaItems.$inferInsert> = {}) =>
    db.insert(schema.mediaItems).values({ kind: 'film', title, consumedAt: new Date(), ...values }).returning({ id: schema.mediaItems.id }).get().id;
  const good = entry('Akilli iyi', { status: 'done', rating: 9, favorite: true, consumedAt: new Date('2024-05-01') });
  const better = entry('Akilli daha iyi', { status: 'done', rating: 10, consumedAt: new Date('2024-06-01') });
  const weak = entry('Akilli zayif', { status: 'done', rating: 4, consumedAt: new Date('2024-07-01') });
  const planned = entry('Akilli plan', { status: 'planned', rating: 10, consumedAt: new Date('2024-08-01') });
  const ids = (id: number) => getList(id)!.entries.map((e) => e.item.id);

  it('kural kayıtları seçer, sıralar ve sınırlar; notlar korunur', () => {
    const rule = { status: 'done' as const, minRating: 8, year: 2024, sort: 'rating' as const, limit: 5 };
    expect(previewRule(rule).map((r) => r.id)).toEqual([better, good]);
    const id = saveList({ title: 'Akilli', rule, items: [{ id: good, note: 'Favori' }] }, null);
    expect(ids(id)).toEqual([better, good]);
    expect(getList(id)!.entries[1]!.entry.note).toBe('Favori');
    expect(ids(id)).not.toContain(weak);
    expect(ids(id)).not.toContain(planned);
    // Akıllı listeye elle kayıt eklenmez.
    expect(() => addToList(id, [weak])).toThrow(ListError);
    // Yalnızca favoriler, en fazla bir kayıt.
    expect(previewRule({ favorite: true, sort: 'date', limit: 1 }).map((r) => r.id)).toEqual([good]);
    // Bozuk kural boş önizleme verir.
    expect(previewRule('bozuk')).toEqual([]);
  });

  it('ara başlıklar ve kart kapakları saklanır', () => {
    const id = saveList({ title: 'Basliklar', items: [{ id: good, heading: 'Zirve', i18n: { en: { heading: 'Top' } } }, weak], covers: [weak, 999_999] }, null);
    const list = getList(id)!;
    expect(list.entries[0]!.entry).toMatchObject({ heading: 'Zirve', i18n: { en: { heading: 'Top' } } });
    expect(list.list.covers).toEqual([weak]);
  });

  it('kayıt seçici arar ve sayfalar', () => {
    const found = pickEntries({ q: 'akilli', minRating: 9 });
    expect(found.items.map((r) => r.id).sort()).toEqual([good, better, planned].sort());
    const page = pickEntries({ q: 'akilli', limit: 2 });
    expect(page.items).toHaveLength(2);
    expect(page.more).toBe(true);
    expect(pickEntries({ q: 'akilli', limit: 2, offset: 2 }).more).toBe(false);
  });

  it('silinen liste çöpe gider ve kayıtlarıyla geri alınır', () => {
    const id = saveList({ title: 'Cop', items: [good, { id: weak, note: 'Not' }] }, null);
    const slug = getList(id)!.list.slug;
    expect(deleteList(id)).toMatchObject({ id });
    expect(getList(id)).toBeNull();
    expect(listListTrash().map((t) => t.id)).toContain(id);
    expect(listTrashCount()).toBeGreaterThan(0);
    // Adres bu arada başka listeye verilirse geri alınan liste yeni adres alır.
    const other = saveList({ title: 'Cop', items: [] }, null);
    expect(getList(other)!.list.slug).toBe(slug);
    expect(restoreList(id)).toMatchObject({ id });
    expect(getList(id)!.list.slug).not.toBe(slug);
    expect(ids(id)).toEqual([good, weak]);
    expect(getList(id)!.entries[1]!.entry.note).toBe('Not');
    expect(restoreList(id)).toBeNull();
  });

  it('süresi dolan listeler çöpten kalıcı silinir', () => {
    const id = saveList({ title: 'Eski', items: [good] }, null);
    deleteList(id);
    db.update(schema.listTrash).set({ deletedAt: new Date(Date.now() - 40 * 86_400_000) }).run();
    expect(purgeListTrash()).toBeGreaterThan(0);
    expect(listListTrash().map((t) => t.id)).not.toContain(id);
  });
});
