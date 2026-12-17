// Ekleme kutusu: yazılan ad bölümlerin kaynaklarında birlikte aranır; bağlantı yalnızca kendi kaynağında. Dış istekler taklittir.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { db, schema } from '../src/db';

describe('ekleme kutusu', async () => {
  db.delete(schema.mediaItems).run();
  db.delete(schema.categories).run();
  const add = (title: string, source: 'tmdb' | 'openlibrary' | null) =>
    db.insert(schema.categories).values({ title, slug: title.toLowerCase(), source }).returning({ id: schema.categories.id }).get().id;
  const films = add('Filmler', 'tmdb');
  const books = add('Kitaplar', 'openlibrary');
  const read2 = add('Romanlar', 'openlibrary');
  add('Projeler', null);
  db.insert(schema.mediaItems).values({ categoryId: books, kind: 'book', title: 'Dune', source: 'openlibrary', sourceId: '/works/1', slug: 'dune-ekle', consumedAt: new Date() }).run();
  const { linkIn, lookup } = await import('../src/lib/server/add');
  const { forgetCategories } = await import('../src/lib/server/categories');
  forgetCategories();

  const asked: string[] = [];
  const mock = () =>
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      asked.push(new URL(String(input)).hostname);
      return Response.json({ docs: Array.from({ length: 9 }, (_, i) => ({ key: `/works/${i + 1}`, title: `Dune ${i}`, author_name: ['Frank Herbert'] })) });
    });
  afterEach(() => {
    vi.restoreAllMocks();
    asked.length = 0;
  });

  it('metindeki bağlantıyı bulur', () => {
    expect(linkIn('Şuna bak https://ornek.com/a')).toBe('https://ornek.com/a');
    expect(linkIn('imdb.com/title/tt0050976')).toBe('https://imdb.com/title/tt0050976');
    expect(linkIn('Dr. Strangelove / 1964')).toBeNull();
  });

  it('ad bütün kaynaklarda aranır; ekli olan işaretlenir, anahtarı olmayan kaynak ötekileri engellemez', async () => {
    mock();
    const r = await lookup('  Dune ');
    expect(r).toMatchObject({ title: 'Dune', link: null });
    const book = r.groups.find((g) => g.source === 'openlibrary')!;
    expect(book.sections).toEqual([books, read2]);
    expect(book.results).toHaveLength(5);
    expect(book.results.map((x) => Boolean(x.existingId))).toEqual([true, false, false, false, false]);
    const film = r.groups.find((g) => g.source === 'tmdb')!;
    expect(film.sections).toEqual([films]);
    expect(film.results).toEqual([]);
    expect(film.error).toContain('TMDB');
  });

  it('kitap bağlantısı yalnızca kitaplarda aranır; başka bağlantı ve uzun metin hiçbir yere gönderilmez', async () => {
    mock();
    const r = await lookup('https://www.goodreads.com/book/show/44767458-dune');
    expect(r.groups.map((g) => g.source)).toEqual(['openlibrary']);
    expect(new Set(asked)).toEqual(new Set(['openlibrary.org']));
    asked.length = 0;
    expect(await lookup('Güzel yazı https://ornek.com/makale')).toEqual({ title: 'Güzel yazı', link: 'https://ornek.com/makale', groups: [] });
    expect((await lookup('https://ornek.com/makale')).title).toBe('ornek.com');
    expect((await lookup('uzun '.repeat(40))).groups).toEqual([]);
    expect(asked).toEqual([]);
  });
});
