// Review modülünün veritabanıyla çalışan kuralları: durum değişince tarihin güncellenmesi ve
// Letterboxd / Goodreads aktarımında tekrar izlemelerin, rafların ve okuma sayısının işlenmesi. Geçici veritabanında çalışır.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { db, schema } from '../src/db';
import { statusMovesDate } from '../src/lib/modules';
import type { MediaStatus } from '../src/db/schema';

const { categories, mediaItems } = schema;
const OLD = new Date('2024-03-10T12:00:00+03:00');
let films = 0;
let books = 0;

// Aktarım arka planda kapak arar: testler ağa çıkmasın.
vi.stubGlobal('fetch', async () => new Response('', { status: 503 }));

beforeAll(() => {
  films = db.insert(categories).values({ title: 'İzlediklerim', slug: 'izlediklerim-test', source: 'tmdb', tone: 'watch' }).returning({ id: categories.id }).get().id;
  books = db.insert(categories).values({ title: 'Okuduklarım', slug: 'okuduklarim-test', source: 'openlibrary', tone: 'read' }).returning({ id: categories.id }).get().id;
});

function item(title: string, status: MediaStatus, consumedAt = OLD) {
  return db.insert(mediaItems).values({ categoryId: films, kind: 'film', title, slug: `${title}-${Math.random()}`, status, consumedAt }).returning({ id: mediaItems.id }).get().id;
}
const get = (id: number) => db.select().from(mediaItems).where(eq(mediaItems.id, id)).get()!;
const isToday = (d: Date) => Math.abs(d.getTime() - Date.now()) < 60_000;
const byTitle = (title: string) => db.select().from(mediaItems).where(sql`lower(${mediaItems.title}) = lower(${title})`).all();

describe('durum değişince tarih', () => {
  it('kural: Şu sıralar ve Bitti tarihi taşır, Listemde ve aynı durum taşımaz', () => {
    expect(statusMovesDate('planned', 'done')).toBe(true);
    expect(statusMovesDate('planned', 'current')).toBe(true);
    expect(statusMovesDate('current', 'done')).toBe(true);
    expect(statusMovesDate('done', 'done')).toBe(false);
    expect(statusMovesDate('done', 'planned')).toBe(false);
  });

  it('tekil değişiklik: Listemde → Bitti tarihi bugüne çeker', async () => {
    const { patchMedia } = await import('../src/lib/server/admin');
    const id = item('Tekil', 'planned');
    patchMedia(id, { status: 'done' });
    expect(get(id).status).toBe('done');
    expect(isToday(get(id).consumedAt)).toBe(true);
  });

  it('tekil değişiklik: aynı durum ya da Listemde tarihi korur', async () => {
    const { patchMedia } = await import('../src/lib/server/admin');
    const a = item('Ayni', 'done');
    patchMedia(a, { status: 'done' });
    expect(get(a).consumedAt).toEqual(OLD);
    const b = item('Listeye', 'done');
    patchMedia(b, { status: 'planned' });
    expect(get(b).consumedAt).toEqual(OLD);
  });

  it('toplu değişiklik: yalnızca durumu değişenlerin tarihi taşınır', async () => {
    const { bulkPatchMedia } = await import('../src/lib/server/admin');
    const planned = item('Toplu liste', 'planned');
    const done = item('Toplu bitmis', 'done');
    expect(bulkPatchMedia([planned, done], { status: 'done' })).toBe(2);
    expect(isToday(get(planned).consumedAt)).toBe(true);
    expect(get(done).consumedAt).toEqual(OLD);
  });

  it('toplu değişiklik: elle seçilen tarih kazanır', async () => {
    const { bulkPatchMedia } = await import('../src/lib/server/admin');
    const id = item('Elle tarih', 'planned');
    bulkPatchMedia([id], { status: 'done', consumedAt: '2025-01-05' });
    expect(get(id).consumedAt).toEqual(new Date('2025-01-05T12:00:00+03:00'));
  });
});

const DIARY = [
  'Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date',
  '2025-02-01,Paris Texas,1984,https://boxd.it/a1,4,,,2025-02-01',
  '2025-06-09,Paris Texas,1984,https://boxd.it/a2,4.5,Yes,,2025-06-08',
  '2025-06-10,Stalker,1979,https://boxd.it/b1,5,,,2025-06-10',
].join('\n');

describe('Letterboxd aktarımı', () => {
  it('tekrar izlemeler tek kayıt olur: kaç kez artar, tarih ve puan en yeni izlemeden', async () => {
    const { importCsv } = await import('../src/lib/server/importer');
    const r = importCsv(DIARY);
    expect(r).toMatchObject({ added: 2, updated: 0, duplicates: 0 });
    const [paris] = byTitle('Paris Texas');
    expect(byTitle('Paris Texas')).toHaveLength(1);
    expect(paris!.times).toBe(2);
    expect(paris!.rating).toBe(9);
    expect(paris!.consumedAt).toEqual(new Date('2025-06-08T12:00:00+03:00'));
  });

  it('aynı dosyayı yeniden yüklemek bir şey değiştirmez', async () => {
    const { importCsv } = await import('../src/lib/server/importer');
    expect(importCsv(DIARY)).toMatchObject({ added: 0, updated: 0, duplicates: 2 });
    expect(byTitle('Paris Texas')[0]!.times).toBe(2);
  });

  it('sonraki bir tekrar izleme var olan kaydı günceller', async () => {
    const { importCsv } = await import('../src/lib/server/importer');
    const more = `${DIARY}\n2025-11-02,Paris Texas,1984,https://boxd.it/a3,5,Yes,,2025-11-01`;
    expect(importCsv(more)).toMatchObject({ added: 0, updated: 1 });
    const [paris] = byTitle('Paris Texas');
    expect(paris!.times).toBe(3);
    expect(paris!.consumedAt).toEqual(new Date('2025-11-01T12:00:00+03:00'));
    // Elle verilmiş puan aktarımla ezilmez.
    expect(paris!.rating).toBe(9);
  });
});

const GOODREADS = (rows: string[]) =>
  ['Book Id,Title,Author,My Rating,Year Published,Original Publication Year,Date Read,Date Added,Exclusive Shelf,My Review,Read Count,ISBN,ISBN13', ...rows].join('\n');

describe('Goodreads aktarımı', () => {
  it('raflar duruma, okuma sayısı "kaç kez"e dönüşür; özel raflar alınmaz', async () => {
    const { importCsv } = await import('../src/lib/server/importer');
    const r = importCsv(
      GOODREADS([
        '1,Tutunamayanlar,Oğuz Atay,5,1972,1972,2024/05/01,2024/01/01,read,,3,,',
        '2,Kürk Mantolu Madonna,Sabahattin Ali,0,1943,1943,,2025/09/01,currently-reading,,0,,',
        '3,Saatleri Ayarlama Enstitüsü,Ahmet Hamdi Tanpınar,0,1961,1961,,2025/10/01,to-read,,0,,',
        '4,Yarım Kalan,Biri,0,2000,2000,,2025/10/02,did-not-finish,,0,,',
      ]),
    );
    expect(r.added).toBe(3);
    const [t] = byTitle('Tutunamayanlar');
    expect(t).toMatchObject({ status: 'done', times: 3, rating: 10, categoryId: books });
    expect(byTitle('Kürk Mantolu Madonna')[0]).toMatchObject({ status: 'current', times: 1 });
    expect(byTitle('Saatleri Ayarlama Enstitüsü')[0]!.status).toBe('planned');
    expect(byTitle('Yarım Kalan')).toHaveLength(0);
  });

  it('listedeki kitap okununca durum ve tarih güncellenir', async () => {
    const { importCsv } = await import('../src/lib/server/importer');
    const r = importCsv(GOODREADS(['3,Saatleri Ayarlama Enstitüsü,Ahmet Hamdi Tanpınar,4,1961,1961,2026/11/20,2025/10/01,read,,1,,']));
    expect(r).toMatchObject({ added: 0, updated: 1 });
    const [book] = byTitle('Saatleri Ayarlama Enstitüsü');
    expect(book).toMatchObject({ status: 'done', rating: 8 });
    expect(book!.consumedAt).toEqual(new Date('2026-11-20T12:00:00+03:00'));
  });
});

describe('istatistik', () => {
  it('ortalama puan kategori başına ayrı hesaplanır', async () => {
    const add = (categoryId: number, kind: 'film' | 'book', title: string, rating: number) =>
      db.insert(mediaItems).values({ categoryId, kind, title, slug: `${title}-${Math.random()}`, status: 'done', consumedAt: OLD, rating }).run();
    add(films, 'film', 'Puan film', 2);
    add(books, 'book', 'Puan kitap', 10);
    db.insert(mediaItems).values({ categoryId: books, kind: 'book', title: 'Puan liste', slug: `liste-${Math.random()}`, status: 'planned', consumedAt: OLD, rating: 1 }).run();

    // Beklenen: her kategorinin biten, puanlı kayıtlarının ortalaması (5 üzerinden).
    const expected = (categoryId: number) => {
      const rows = db.select().from(mediaItems).where(eq(mediaItems.categoryId, categoryId)).all().filter((r) => r.status === 'done' && r.rating);
      return { rated: rows.length, average: rows.reduce((a, r) => a + r.rating! / 2, 0) / rows.length };
    };
    const { archiveStats } = await import('../src/lib/server/statistics');
    const s = archiveStats('tr');
    for (const id of [films, books]) {
      const row = s.averages.find((a) => a.id === id)!;
      const want = expected(id);
      expect(row.rated).toBe(want.rated);
      expect(row.average).toBeCloseTo(want.average, 5);
    }
    expect(s.averages.find((a) => a.id === films)!.average).not.toBeCloseTo(s.averages.find((a) => a.id === books)!.average, 1);
  });
});
