// İncelemelerin yan özellikleri: benzer incelemeler, panelin özeti, okuyucu puanları (açılıp kapanır, ziyaretçi başına bir
// puan, saklama süresi) ve otomatik doldurmanın ayrıştırıcıları (ağsız: kaynakların yanıt örnekleriyle).
import './setup';
import { beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db, schema } from '../src/db';
import { savePost } from '../src/lib/server/admin';
import { saveModule } from '../src/lib/server/modules';
import { defaultPrivacy } from '../src/lib/server/privacy';
import { applyRetention } from '../src/lib/server/retention';
import { lookupSources, mergeHits, parseItunes, parseOpenLibrary, parseWikidata, wikidataPeople } from '../src/lib/server/review-lookup';
import {
  getReviewCategory, readerRatingsOn, readerStats, readerSummary, readerTotals, relatedReviews, reviewOverview, saveReaderVote, saveReviewCategory,
} from '../src/lib/server/reviews';
import { hashIp } from '../src/lib/server/security';

const { reviewVotes } = schema;

function form(title: string, review: Record<string, string>, extra: Record<string, string> = {}) {
  const f = new FormData();
  const fields = { status: 'published', publishedAt: '', title_tr: title, body_tr: `${title} hakkında uzun bir metin.`, excerpt_tr: '', tags_tr: '', ...extra };
  const r = { review: 'on', reviewCategoryId: '', reviewRating: '', reviewScores: '{}', reviewCreator: '', reviewUrl: '', reviewDisclosure: '', reviewItem_tr: '', reviewVerdict_tr: '', reviewPros_tr: '', reviewCons_tr: '', ...review };
  for (const [k, v] of Object.entries({ ...fields, ...r })) f.set(k, v);
  return f;
}

let film = 0;
let scifi = 0;
let drama = 0;
let a = 0;
let b = 0;
let c = 0;
let draft = 0;
let bare = 0;

beforeAll(async () => {
  saveModule('reviews', { enabled: true });
  film = saveReviewCategory({ title: 'Film', kind: 'Movie', criteria: [{ names: { tr: 'Senaryo' } }, { names: { tr: 'Müzik' } }] }, null);
  scifi = saveReviewCategory({ title: 'Bilim kurgu', parentId: film }, null);
  drama = saveReviewCategory({ title: 'Dram', parentId: film }, null);
  const [story] = getReviewCategory(film)!.criteria;
  a = await savePost(form('Birinci', { reviewCategoryId: String(scifi), reviewRating: '9', reviewScores: JSON.stringify({ [story!.id]: 9 }), reviewVerdict_tr: 'İyi.' }, { publishedAt: '2025-03-01T10:00' }), null);
  b = await savePost(form('İkinci', { reviewCategoryId: String(drama), reviewRating: '6', reviewVerdict_tr: 'Fena değil.' }), null);
  c = await savePost(form('Üçüncü', { reviewCategoryId: String(scifi), reviewRating: '8' }), null);
  draft = await savePost(form('Taslak', { reviewCategoryId: String(scifi) }, { status: 'draft' }), null);
  bare = await savePost(form('Kategorisiz', { reviewRating: '4', reviewVerdict_tr: 'Olmamış.' }), null);
});

describe('benzer incelemeler', () => {
  it('önce aynı alt kategori, sonra aynı daldaki diğerleri; taslak ve kendisi yok', () => {
    expect(relatedReviews('tr', a).map((r) => r.post.id)).toEqual([c, b]);
    expect(relatedReviews('tr', b).map((r) => r.post.id)).toEqual([c, a]);
    expect(relatedReviews('tr', a, 1).map((r) => r.post.id)).toEqual([c]);
    expect(relatedReviews('tr', bare)).toEqual([]);
  });
});

describe('panelin özeti', () => {
  it('sayılar, ortalama, dağılım ve eksikler', () => {
    const o = reviewOverview();
    expect(o).toMatchObject({ total: 5, published: 4, drafts: 1 });
    // Yayındaki puanlılar: 9, 6, 8, 4 → ortalama 6,75; dilimler (1–2, 3–4, 5–6, 7–8, 9–10).
    expect(o.average).toBe(6.75);
    expect(o.buckets).toEqual([0, 1, 1, 1, 1]);
    const missing = Object.fromEntries(o.missing.map((x) => [x.id, x.missing]));
    expect(missing[a]).toEqual(['criteria']);
    expect(missing[c]).toEqual(['verdict', 'criteria']);
    expect(missing[draft]).toEqual(['rating', 'verdict', 'criteria']);
    expect(missing[bare]).toEqual(['category']);
    expect(o.recent.map((x) => x.id)).toContain(draft);
    expect(o.recent.find((x) => x.id === b)?.category).toBe('Film › Dram');
  });
});

describe('okuyucu puanları', () => {
  it('kapalı başlar: puan kaydedilmez, gösterimde yer almaz', () => {
    expect(readerRatingsOn()).toBe(false);
    expect(saveReaderVote(a, 8, hashIp('203.0.113.1'))).toBeNull();
    expect(readerTotals()).toEqual({ votes: 0, posts: 0 });
    expect(defaultPrivacy('tr')).not.toContain('İnceleme puanları');
  });

  it('açılınca ziyaretçi başına bir puan: yeniden puan verirse değişir, ikinci kez sayılmaz', () => {
    saveModule('reviews', { enabled: true, settings: { readers: true } });
    expect(readerRatingsOn()).toBe(true);
    const one = hashIp('203.0.113.1');
    const two = hashIp('203.0.113.2');
    expect(saveReaderVote(a, 8, one)).toEqual({ average: 8, votes: 1, criteria: {} });
    expect(saveReaderVote(a, 10, two)).toEqual({ average: 9, votes: 2, criteria: {} });
    expect(saveReaderVote(a, 4, one)).toEqual({ average: 7, votes: 2, criteria: {} });
    expect(readerStats(a)).toEqual({ average: 7, votes: 2, criteria: {} });
    expect(readerTotals()).toEqual({ votes: 2, posts: 1 });
    expect(readerSummary('tr', readerStats(a))).toBe('3,5 / 5 · 2 okuyucu puanı');
    expect(readerSummary('en', { average: 9, votes: 1 })).toBe('4.5 / 5 · 1 reader rating');
    expect(readerSummary('tr', readerStats(b))).toBe('Henüz okuyucu puanı yok.');
    // Aynı IPv6 bağlantısının (/64) adresleri tek okuyucudur.
    for (let i = 1; i <= 5; i++) saveReaderVote(b, 6, hashIp(`2001:db8:1:2::${i}`));
    expect(readerStats(b).votes).toBe(1);
    // Gizlilik metni okuyucu puanından ve IP özetinden söz eder.
    expect(defaultPrivacy('tr')).toContain('İnceleme puanları');
    expect(defaultPrivacy('en')).toContain('Review ratings');
  });

  it('geçersiz puan, taslak, inceleme olmayan ya da olmayan yazı reddedilir', async () => {
    const v = hashIp('203.0.113.9');
    expect(saveReaderVote(a, 11, v)).toBeNull();
    expect(saveReaderVote(a, 2.5, v)).toBeNull();
    expect(saveReaderVote(a, '8', v)).toBeNull();
    expect(saveReaderVote(draft, 8, v)).toBeNull();
    expect(saveReaderVote(99_999, 8, v)).toBeNull();
    const f = new FormData();
    for (const [k, val] of Object.entries({ status: 'published', publishedAt: '', title_tr: 'Sıradan yazı', body_tr: 'Metin.', excerpt_tr: '', tags_tr: '' })) f.set(k, val);
    expect(saveReaderVote(await savePost(f, null), 8, v)).toBeNull();
  });

  it('saklama süresi dolunca IP özeti silinir, puan sayılmaya devam eder', () => {
    db.update(reviewVotes).set({ createdAt: new Date(Date.now() - 400 * 86_400_000) }).where(eq(reviewVotes.postId, a)).run();
    expect(applyRetention().hashes).toBeGreaterThanOrEqual(2);
    expect(db.select().from(reviewVotes).where(eq(reviewVotes.postId, a)).all().every((r) => r.voter === null)).toBe(true);
    expect(readerStats(a)).toEqual({ average: 7, votes: 2, criteria: {} });
  });
});

describe('otomatik doldurma', () => {
  it('türe göre kaynaklar', () => {
    expect(lookupSources('Book')).toEqual(['openlibrary', 'wikidata']);
    expect(lookupSources('MusicAlbum')).toEqual(['itunes', 'wikidata']);
    expect(lookupSources('Movie')).toEqual(['wikidata']);
    expect(lookupSources('SoftwareApplication')).toEqual(['itunes', 'wikidata']);
    expect(lookupSources('Restaurant')).toEqual(['wikidata']);
  });

  it('Open Library: yazar, yıl, sayfa ve kapak', () => {
    const hits = parseOpenLibrary({ docs: [
      { key: '/works/OL893415W', title: 'Dune', author_name: ['Frank Herbert'], first_publish_year: 1965, cover_i: 11481354 },
      { key: '/works/OL1W', title: '' },
      { title: 'Anahtarsız' },
    ] });
    expect(hits).toEqual([{ id: 'ol:/works/OL893415W', title: 'Dune', creator: 'Frank Herbert', year: 1965, note: null, url: 'https://openlibrary.org/works/OL893415W', image: 'https://covers.openlibrary.org/b/id/11481354-L.jpg', source: 'openlibrary' }]);
    expect(parseOpenLibrary({})).toEqual([]);
  });

  it('iTunes: büyük kapak, sanatçı ve yıl; yalnızca https', () => {
    const [album, app] = parseItunes({ results: [
      { collectionId: 1, collectionName: 'In Rainbows', artistName: 'Radiohead', releaseDate: '2007-10-10T07:00:00Z', primaryGenreName: 'Alternative', artworkUrl100: 'https://is1.mzstatic.com/x/100x100bb.jpg', collectionViewUrl: 'https://music.apple.com/x' },
      { trackId: 2, trackName: 'Notlar', artistName: 'Biri', artworkUrl512: 'http://insecure/512x512bb.png', trackViewUrl: 'https://apps.apple.com/x' },
    ] });
    expect(album).toMatchObject({ id: 'it:1', title: 'In Rainbows', creator: 'Radiohead', year: 2007, note: 'Alternative', image: 'https://is1.mzstatic.com/x/1000x1000bb.jpg', url: 'https://music.apple.com/x' });
    expect(app).toMatchObject({ id: 'it:2', image: null, url: 'https://apps.apple.com/x' });
  });

  it('Wikidata: türe göre "kim", yıl, görsel ve resmî site; dil yedeği', () => {
    const json = { entities: {
      Q1: {
        id: 'Q1', labels: { tr: { value: 'Çöl Gezegeni' }, en: { value: 'Dune' } }, descriptions: { en: { value: '2021 film' } },
        claims: {
          P57: [{ mainsnak: { datavalue: { value: { id: 'Q10' } } } }],
          P50: [{ mainsnak: { datavalue: { value: { id: 'Q11' } } } }],
          P577: [{ mainsnak: { datavalue: { value: { time: '+2021-09-03T00:00:00Z' } } } }],
          P18: [{ mainsnak: { datavalue: { value: 'Dune poster.jpg' } } }],
          P856: [{ mainsnak: { datavalue: { value: 'https://dune.example' } } }],
        },
        sitelinks: { enwiki: { url: 'https://en.wikipedia.org/wiki/Dune' } },
      },
      Q2: { id: 'Q2', labels: { de: { value: 'Nur Deutsch' } } },
    } };
    expect(wikidataPeople(json, 'Movie')).toEqual(['Q10']);
    expect(wikidataPeople(json, 'Book')).toEqual(['Q11']);
    const [hit] = parseWikidata(json, 'Movie', 'tr', new Map([['Q10', 'Denis Villeneuve']]));
    expect(hit).toEqual({
      id: 'wd:Q1', title: 'Çöl Gezegeni', creator: 'Denis Villeneuve', year: 2021, note: '2021 film', url: 'https://dune.example',
      image: 'https://commons.wikimedia.org/wiki/Special:FilePath/Dune_poster.jpg?width=1200', source: 'wikidata',
    });
    expect(parseWikidata(json, 'Movie', 'en')[0]).toMatchObject({ title: 'Dune', creator: null });
    expect(parseWikidata(json, 'Movie', 'tr')).toHaveLength(1);
  });

  it('aynı şeyi bulan kaynaklar birleşir; eksikler tamamlanır', () => {
    const base = { note: null, url: null, source: 'itunes' as const };
    const merged = mergeHits([
      [{ ...base, id: 'it:1', title: 'Dune', year: 2021, creator: null, image: 'https://a/1.jpg' }],
      [{ ...base, id: 'wd:Q1', title: 'dune', year: 2021, creator: 'Denis Villeneuve', image: null, source: 'wikidata' }, { ...base, id: 'wd:Q2', title: 'Dune', year: 1984, creator: 'David Lynch', image: null }],
    ]);
    expect(merged.map((h) => [h.id, h.creator, h.image])).toEqual([['it:1', 'Denis Villeneuve', 'https://a/1.jpg'], ['wd:Q2', 'David Lynch', null]]);
  });
});
