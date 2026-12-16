// Otomatik eşitleme: Letterboxd RSS'inin okunması, yalnızca yeni satırların eklenmesi, Last.fm eşiği.
import './setup';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { db, schema } from '../src/db';
import { saveSyncConfig, parseLetterboxd, syncConfig, syncNow, syncStatus } from '../src/lib/server/media-sync';

const item = (id: string, title: string, extra = '', desc = '<p><img src="https://a.ltrbxd.com/x.jpg"/></p> <p>Watched on Monday December 14, 2026.</p>') =>
  `<item><title>${title}, 1979 - ★★★★½</title><link>https://letterboxd.com/ben/film/x/</link><guid isPermaLink="false">${id}</guid><pubDate>Mon, 14 Dec 2026 10:00:00 +1300</pubDate><letterboxd:watchedDate>2026-12-13</letterboxd:watchedDate><letterboxd:rewatch>No</letterboxd:rewatch><letterboxd:filmTitle>${title}</letterboxd:filmTitle><letterboxd:filmYear>1979</letterboxd:filmYear>${extra}<description><![CDATA[${desc}]]></description></item>`;
const feed = (...items: string[]) => `<?xml version="1.0"?><rss><channel>${items.join('')}<item><title>Bir liste</title><guid>liste-1</guid></item></channel></rss>`;

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe('Letterboxd', () => {
  it('satırları okur, listeleri atlar', () => {
    const rows = parseLetterboxd(feed(
      item('1', 'Alien &amp; Co', '<letterboxd:memberRating>4.5</letterboxd:memberRating><tmdb:movieId>348</tmdb:movieId>'),
      item('2', 'Stalker', '', '<p><img src="https://a"/></p> <p>Ağır ama güzel.<br/>Yine izlerim.</p>'),
    ));
    expect(rows.map((r) => r.id)).toEqual(['1', '2']);
    expect(rows[0]!.draft).toMatchObject({ title: 'Alien & Co', year: 1979, rating: 9, sourceId: 'movie/348', note: null, times: 1 });
    expect(rows[1]!.draft).toMatchObject({ rating: null, sourceId: null, note: 'Ağır ama güzel.\nYine izlerim.' });
  });

  it('yalnızca yeni satırları ekler; silinen kayıt geri gelmez', async () => {
    saveSyncConfig({ letterboxd: 'https://letterboxd.com/Ben/' });
    expect(syncConfig().letterboxd).toBe('ben');
    vi.stubGlobal('fetch', vi.fn(async () => new Response(feed(item('1', 'Solaris')))));
    expect(await syncNow()).toMatchObject({ added: 1, errors: [] });
    db.delete(schema.mediaItems).where(eq(schema.mediaItems.title, 'Solaris')).run();
    expect(await syncNow()).toMatchObject({ added: 0 });
  });

  it('olmayan kullanıcı hata olarak saklanır', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 404 })));
    expect((await syncNow()).errors).toHaveLength(1);
    expect(syncStatus().error).toContain('ben');
    expect(() => saveSyncConfig({ letterboxd: 'iki kelime' })).toThrow();
  });
});

describe('Last.fm', () => {
  it('eşiği geçen albümleri ekler; aynı adlı albümde sanatçıya bakar', async () => {
    saveSyncConfig({ lastfm: 'ben', minPlays: '5' });
    vi.stubEnv('LASTFM_API_KEY', 'k');
    const album = (name: string, artist: string, playcount: string) => ({ name, playcount, artist: { name: artist }, url: 'https://www.last.fm/x', image: [] });
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ topalbums: { album: [album('Greatest Hits', 'Queen', '9'), album('Greatest Hits', 'ABBA', '7'), album('Az', 'Biri', '2')] } })));
    expect(await syncNow()).toMatchObject({ added: 2, errors: [] });
  });
});
