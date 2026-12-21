// İncelemeler (Reviews modülü): kategoriler ve alt kategoriler, yazının inceleme bilgisi, sitedeki listeler, yapısal veri,
// akışlar, dışa ve içe aktarma. Modül kapalıyken hiçbiri görünmez ama kayıtlar yerinde kalır.
import './setup';
import { beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db, schema } from '../src/db';
import { path } from '../src/lib/i18n';
import { averageRating, noteLines, ratingText } from '../src/lib/reviews';
import { postSnapshot, savePost, duplicatePost } from '../src/lib/server/admin';
import { addPost as apiAddPost } from '../src/lib/server/api-v1';
import { countPosts, listPosts } from '../src/lib/server/content';
import { buildExport } from '../src/lib/server/export';
import { placeBlocks } from '../src/lib/server/home';
import { moduleHiddenPages, saveModule } from '../src/lib/server/modules';
import { fromMarkdown, importPosts } from '../src/lib/server/post-importer';
import { resolveRedirect } from '../src/lib/server/redirects';
import {
  deleteReviewCategory, ensureReviewCategory, getReviewCategory, listReviews, reorderReviewCategories, reviewCategoryBySlugs, reviewCategoryOptions, reviewCategoryPath,
  reviewCategoryRows, reviewCounts, ReviewError, reviewOf, reviewStars, reviewSubcategories, reviewView, saveReviewCategory, storedReview, topReviewCategories,
} from '../src/lib/server/reviews';
import { reviewsRssResponse, rssResponse } from '../src/lib/server/rss';
import { postLd } from '../src/lib/server/seo';
import { sitemapEntries } from '../src/lib/server/sitemap';
import { pageRows } from '../src/lib/server/seo-bulk';

const { postReviews, postTranslations } = schema;

/** Düzenleyicinin gönderdiği form: Türkçe metin ve verilen inceleme alanları. */
function form(title: string, review: Record<string, string> | null, extra: Record<string, string> = {}) {
  const f = new FormData();
  const fields = { status: 'published', publishedAt: '', title_tr: title, body_tr: `${title} hakkında uzun bir metin.`, excerpt_tr: '', tags_tr: '', ...extra, ...(review ?? {}) };
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
}
const on = (o: Record<string, string> = {}) => ({ review: 'on', reviewCategoryId: '', reviewRating: '', reviewScores: '{}', reviewCreator: '', reviewUrl: '', reviewDisclosure: '', reviewItem_tr: '', reviewVerdict_tr: '', reviewPros_tr: '', reviewCons_tr: '', ...o });
const rowOf = (id: number) => listPosts('tr').find((r) => r.post.id === id)!;
const graph = (ld: unknown) => (ld as { '@graph': Record<string, unknown>[] })['@graph'];

let film = 0;
let scifi = 0;
let book = 0;
let dune = 0;
let plain = 0;

describe('modül kapalıyken', () => {
  it('kapalı başlar: sayfası yayında değildir, düzenleyiciye inceleme alanı gitmez', async () => {
    expect(moduleHiddenPages()).toContain('reviews');
    expect(postSnapshot(null)!.review).toBeNull();
    // Kapalıyken gelen inceleme alanları yok sayılır (eski bir sekmeden gelen kayıt incelemeye dönüşmesin).
    const id = await savePost(form('Kapalıyken yazılan', on({ reviewRating: '8' })), null);
    expect(storedReview(id)).toBeNull();
    expect(listReviews('tr')).toEqual([]);
    expect(reviewsRssResponse('tr')).toBeNull();
  });
});

describe('inceleme kategorileri', () => {
  beforeAll(() => void saveModule('reviews', { enabled: true }));

  it('üst ve alt kategori kaydedilir; adresleri iç içedir', () => {
    film = saveReviewCategory({ title: 'Film', kind: 'Movie', criteria: [{ names: { tr: 'Senaryo', en: 'Writing' } }, { names: { tr: 'Oyunculuk' } }, { names: {} }], i18n: { en: { title: 'Films', slug: 'films' } } }, null);
    scifi = saveReviewCategory({ title: 'Bilim kurgu', parentId: film, i18n: { en: { title: 'Science fiction', slug: 'sci-fi' } } }, null);
    book = saveReviewCategory({ title: 'Kitap', kind: 'Book' }, null);
    expect(reviewCategoryPath('tr', getReviewCategory(film)!)).toBe('/incelemeler/film');
    expect(reviewCategoryPath('tr', getReviewCategory(scifi)!)).toBe('/incelemeler/film/bilim-kurgu');
    expect(reviewCategoryPath('en', getReviewCategory(scifi)!)).toBe('/en/reviews/films/sci-fi');
    expect(reviewCategoryBySlugs('tr', ['film', 'bilim-kurgu'])?.id).toBe(scifi);
    expect(reviewCategoryBySlugs('en', ['films'])?.id).toBe(film);
    expect(reviewCategoryBySlugs('tr', ['bilim-kurgu'])).toBeNull();
    expect(topReviewCategories().map((c) => c.id)).toEqual([film, book]);
    expect(reviewSubcategories(film).map((c) => c.id)).toEqual([scifi]);
  });

  it('tür ve ölçütler üst kategorinindir; adı olmayan ölçüt atılır, kimlikler kalıcıdır', () => {
    const top = getReviewCategory(film)!;
    expect(top.criteria.map((c) => c.names.tr)).toEqual(['Senaryo', 'Oyunculuk']);
    const [first] = top.criteria;
    saveReviewCategory({ title: 'Film', kind: 'Movie', criteria: [{ id: first!.id, names: { tr: 'Hikâye' } }, { names: { tr: 'Müzik' } }] }, film);
    const after = getReviewCategory(film)!.criteria;
    expect(after[0]).toEqual({ id: first!.id, names: { tr: 'Hikâye' } });
    expect(after[1]!.id).not.toBe(first!.id);
    // Alt kategori türü ve ölçütleri üstünden alır.
    const option = reviewCategoryOptions().find((c) => c.id === scifi)!;
    expect(option.kind).toBe('Movie');
    expect(option.criteria.map((c) => c.name)).toEqual(['Hikâye', 'Müzik']);
    expect(getReviewCategory(scifi)!.criteria).toEqual([]);
  });

  it('adres kardeşler arasında benzersizdir; başka bir üst kategoride yinelenebilir', () => {
    expect(() => saveReviewCategory({ title: 'Sinema', slug: 'film' }, null)).toThrow(ReviewError);
    expect(() => saveReviewCategory({ title: 'BK', slug: 'bilim-kurgu', parentId: film }, null)).toThrow(ReviewError);
    const same = saveReviewCategory({ title: 'Bilim kurgu', parentId: book }, null);
    expect(reviewCategoryPath('tr', getReviewCategory(same)!)).toBe('/incelemeler/kitap/bilim-kurgu');
    expect(() => saveReviewCategory({ title: '  ' }, null)).toThrow(ReviewError);
  });

  it('iki seviyeyle sınırlıdır', () => {
    expect(() => saveReviewCategory({ title: 'Uzay operası', parentId: scifi }, null)).toThrow(ReviewError);
    // Alt kategorileri olan kategori başka bir kategorinin altına alınamaz.
    expect(() => saveReviewCategory({ title: 'Film', parentId: book }, film)).toThrow(ReviewError);
    expect(() => saveReviewCategory({ title: 'Film', parentId: film }, film)).toThrow(ReviewError);
  });

  it('üst kategorinin adresi değişince alt kategorilerin eski adresleri de yönlenir', () => {
    saveReviewCategory({ title: 'Film', slug: 'filmler' }, film);
    expect(resolveRedirect('/incelemeler/film')?.to).toBe('/incelemeler/filmler');
    expect(resolveRedirect('/incelemeler/film/bilim-kurgu')?.to).toBe('/incelemeler/filmler/bilim-kurgu');
    saveReviewCategory({ title: 'Film', slug: 'film' }, film);
    expect(reviewCategoryPath('tr', getReviewCategory(scifi)!)).toBe('/incelemeler/film/bilim-kurgu');
    expect(resolveRedirect('/incelemeler/film')).toBeNull();
  });

  it('kardeşler sıralanır; içe aktarmada adlarıyla bulunur ya da açılır', () => {
    reorderReviewCategories([book, film]);
    expect(topReviewCategories().map((c) => c.id)).toEqual([book, film]);
    reorderReviewCategories([film, book]);
    expect(ensureReviewCategory(['Film', 'Bilim kurgu'])).toBe(scifi);
    const made = ensureReviewCategory(['Oyun', 'Bulmaca'])!;
    expect(reviewCategoryPath('tr', getReviewCategory(made)!)).toBe('/incelemeler/oyun/bulmaca');
    expect(ensureReviewCategory([])).toBeNull();
  });
});

describe('yazının inceleme bilgisi', () => {
  it('düzenleyiciden kaydedilir: puan, kategori, ölçüt puanları ve dile göre metinler', async () => {
    const [story, music] = getReviewCategory(film)!.criteria;
    dune = await savePost(form('Çöle dönüş', on({
      reviewCategoryId: String(scifi), reviewRating: '9', reviewScores: JSON.stringify({ [story!.id]: 10, [music!.id]: 8, yabanci: 7, [`${story!.id}x`]: 3 }),
      reviewCreator: 'Denis Villeneuve', reviewUrl: 'https://example.com/dune', reviewDisclosure: 'own',
      reviewItem_tr: 'Dune: Çöl Gezegeni Bölüm İki', reviewVerdict_tr: 'Sinemada görülmeli.', reviewPros_tr: '- Görüntüler\n\n* Müzik', reviewCons_tr: 'Uzun',
    })), null);
    const r = storedReview(dune)!;
    expect(r).toMatchObject({ categoryId: scifi, rating: 9, creator: 'Denis Villeneuve', url: 'https://example.com/dune', disclosure: 'own' });
    // Yalnızca kategorinin ölçütlerine ait puanlar kalır.
    expect(r.scores).toEqual({ [story!.id]: 10, [music!.id]: 8 });
    expect(rowOf(dune).tr.review).toEqual({ item: 'Dune: Çöl Gezegeni Bölüm İki', verdict: 'Sinemada görülmeli.', pros: ['Görüntüler', 'Müzik'], cons: ['Uzun'] });
    const snap = postSnapshot(dune)!;
    expect(snap.review).toMatchObject({ on: true, rating: 9, categoryId: scifi });
    expect(snap.drafts.tr).toMatchObject({ reviewItem: 'Dune: Çöl Gezegeni Bölüm İki', reviewPros: 'Görüntüler\nMüzik' });
  });

  it('geçersiz puan boş sayılır; geçersiz bağlantı ve olmayan kategori reddedilir', async () => {
    const id = await savePost(form('Puansız inceleme', on({ reviewRating: '11', reviewCategoryId: String(book) })), null);
    expect(storedReview(id)).toMatchObject({ rating: null, categoryId: book });
    await expect(savePost(form('Bozuk bağlantı', on({ reviewUrl: 'javascript:alert(1)' })), null)).rejects.toThrow();
    await expect(savePost(form('Olmayan kategori', on({ reviewCategoryId: '99999' })), null)).rejects.toThrow();
  });

  it('inceleme alanı gelmeyen kayıt bilgiye dokunmaz; anahtar kapatılınca satır silinir, metinler kalır', async () => {
    const base = () => postSnapshot(dune)!.updatedAt!;
    await savePost(form('Çöle dönüş', null, { base: base() }), dune);
    expect(storedReview(dune)?.rating).toBe(9);
    expect(rowOf(dune).tr.review?.item).toBe('Dune: Çöl Gezegeni Bölüm İki');
    const texts = { reviewItem_tr: 'Dune: Çöl Gezegeni Bölüm İki', reviewVerdict_tr: 'Sinemada görülmeli.', reviewPros_tr: 'Görüntüler\nMüzik', reviewCons_tr: 'Uzun' };
    await savePost(form('Çöle dönüş', { ...on(texts), review: 'off' }, { base: base() }), dune);
    expect(storedReview(dune)).toBeNull();
    expect(reviewOf(dune)).toBeNull();
    expect(rowOf(dune).tr.review?.verdict).toBe('Sinemada görülmeli.');
    const [story, music] = getReviewCategory(film)!.criteria;
    await savePost(form('Çöle dönüş', on({ ...texts, reviewCategoryId: String(scifi), reviewRating: '9', reviewScores: JSON.stringify({ [story!.id]: 10, [music!.id]: 8 }), reviewCreator: 'Denis Villeneuve', reviewUrl: 'https://example.com/dune', reviewDisclosure: 'own' }), { base: base() }), dune);
    expect(storedReview(dune)?.rating).toBe(9);
  });

  it('kopyalanan yazı inceleme bilgisini de taşır', () => {
    const copy = duplicatePost(dune);
    expect(storedReview(copy)).toMatchObject({ rating: 9, categoryId: scifi });
    expect(db.select().from(postTranslations).where(eq(postTranslations.postId, copy)).get()?.review?.item).toBe('Dune: Çöl Gezegeni Bölüm İki');
  });
});

describe('sitede', () => {
  it('liste kategoriye göre süzülür (üst kategori alt kategorilerini kapsar) ve puana göre sıralanır', async () => {
    plain = await savePost(form('Sıradan yazı', on({ review: 'off' })), null);
    const low = await savePost(form('Vasat bir film', on({ reviewCategoryId: String(film), reviewRating: '4' })), null);
    expect(listReviews('tr').map((r) => r.post.id)).not.toContain(plain);
    expect(listReviews('tr', { category: film }).map((r) => r.post.id).sort()).toEqual([dune, low].sort());
    expect(listReviews('tr', { category: scifi }).map((r) => r.post.id)).toEqual([dune]);
    expect(listReviews('tr', { category: film, sort: 'rating' }).map((r) => r.post.id)).toEqual([dune, low]);
    expect(listReviews('en')).toEqual([]);
    const counts = reviewCounts('tr');
    expect([counts.get(film), counts.get(scifi)]).toEqual([2, 1]);
    // Paneldeki sayılar taslakları da sayar (yukarıdaki kopya bilim kurguda bir taslaktır).
    expect(reviewCategoryRows().find((c) => c.id === film)).toMatchObject({ count: 1, total: 3 });
  });

  it('gösterim: ölçek, kategori yolu, ölçütler ve yedek ad', () => {
    const v = reviewView('tr', rowOf(dune))!;
    expect(v).toMatchObject({ rating: 9, ratingText: '4,5', suffix: ' / 5', max: 5, scale: 'stars', whole: false, item: 'Dune: Çöl Gezegeni Bölüm İki', verdict: 'Sinemada görülmeli.', kind: 'Movie', creator: 'Denis Villeneuve', disclosure: 'own' });
    expect(v.categories).toEqual([{ name: 'Film', path: '/incelemeler/film' }, { name: 'Bilim kurgu', path: '/incelemeler/film/bilim-kurgu' }]);
    expect(v.criteria).toMatchObject([{ name: 'Hikâye', score: 10, text: '5', readers: null }, { name: 'Müzik', score: 8, text: '4', readers: null }]);
    expect(reviewStars('tr', dune)).toEqual({ rating: 9, text: '4,5', suffix: ' / 5', whole: false, tone: null });
    expect(reviewView('tr', rowOf(plain))).toBeNull();
    expect(reviewStars('tr', plain)).toBeNull();
    // Çeviride ad yazılmamışsa varsayılan dildeki ad kullanılır; o da yoksa yazının başlığı.
    expect(reviewView('en', { post: { id: dune }, tr: { title: 'Back to the desert', review: null } })!.item).toBe('Dune: Çöl Gezegeni Bölüm İki');
    saveModule('reviews', { settings: { scale: 'ten' } });
    expect(reviewView('tr', rowOf(dune))).toMatchObject({ ratingText: '9', max: 10 });
    saveModule('reviews', { settings: { scale: 'stars' } });
  });

  it('yapısal veri: puanlı incelemede Review düğümü, türüne göre "kim" alanı', () => {
    const row = rowOf(dune);
    const base = { title: row.tr.title, slug: row.tr.slug, description: 'x', publishedAt: row.post.publishedAt!, updatedAt: row.post.publishedAt!, tags: [], cover: null, words: 10, comments: 0 };
    const review = graph(postLd('tr', { ...base, review: reviewView('tr', row) })).find((n) => n['@type'] === 'Review')!;
    expect(review.itemReviewed).toMatchObject({ '@type': 'Movie', name: 'Dune: Çöl Gezegeni Bölüm İki', director: { '@type': 'Person', name: 'Denis Villeneuve' }, sameAs: 'https://example.com/dune' });
    expect(review.reviewRating).toEqual({ '@type': 'Rating', ratingValue: 4.5, bestRating: 5, worstRating: 0.5 });
    expect(review.positiveNotes).toMatchObject({ '@type': 'ItemList', itemListElement: [{ position: 1, name: 'Görüntüler' }, { position: 2, name: 'Müzik' }] });
    expect(graph(postLd('tr', base)).some((n) => n['@type'] === 'Review')).toBe(false);
    // Puansız incelemede düğüm yazılmaz.
    expect(graph(postLd('tr', { ...base, review: { ...reviewView('tr', row)!, rating: null } })).some((n) => n['@type'] === 'Review')).toBe(false);
  });

  it('akışlar, site haritası ve SEO listesi incelemeleri taşır', async () => {
    const all = await reviewsRssResponse('tr')!.text();
    expect(all).toContain('<title>Çöle dönüş</title>');
    expect(all).toContain('4,5 / 5 · Sinemada görülmeli.');
    expect(all).toContain('<category>Bilim kurgu</category>');
    expect(all).not.toContain('Sıradan yazı');
    expect(await reviewsRssResponse('tr', 'kitap')!.text()).not.toContain('Çöle dönüş');
    expect(reviewsRssResponse('tr', 'yok')).toBeNull();
    const urls = sitemapEntries().map((e) => e.loc.tr);
    expect(urls).toEqual(expect.arrayContaining(['/incelemeler', '/incelemeler/film', '/incelemeler/film/bilim-kurgu']));
    expect(pageRows('tr').map((r) => r.key)).toEqual(expect.arrayContaining(['page:reviews', `rcat:${film}`, `rcat:${scifi}`]));
  });

  it('"yazıların arasında gösterme" seçilince incelemeler ana akıştan çıkar, kendi adresleri kalır', async () => {
    const before = countPosts('tr');
    expect(listPosts('tr', { stream: true }).map((r) => r.post.id)).toContain(dune);
    saveModule('reviews', { settings: { inPosts: false } });
    const stream = listPosts('tr', { stream: true }).map((r) => r.post.id);
    expect(stream).not.toContain(dune);
    expect(stream).toContain(plain);
    expect(listPosts('tr').map((r) => r.post.id)).toContain(dune);
    expect(countPosts('tr')).toBe(before - listReviews('tr').length);
    expect(await rssResponse('tr')!.text()).not.toContain('Çöle dönüş');
    saveModule('reviews', { settings: { inPosts: true } });
    expect(await rssResponse('tr')!.text()).toContain('Çöle dönüş');
  });

  it('ana sayfa: inceleme bloğu yukarıda gösterilen yazıyı yinelemez', () => {
    const posts = listPosts('tr');
    const reviews = listReviews('tr');
    const blocks = placeBlocks([{ block: 'lead', size: 'full', style: 'list', count: 4 }, { block: 'reviews', size: 'full', style: 'cards', count: 2 }], { posts, tags: [], topics: [], reviews });
    const lead = blocks[0]!.rows[0]!.post.id;
    expect(blocks[1]!.block).toBe('reviews');
    expect(blocks[1]!.reviews!.map((r) => r.post.id)).not.toContain(lead);
    expect(blocks[1]!.reviews!.length).toBeLessThanOrEqual(2);
    // İnceleme yoksa blok çizilmez.
    expect(placeBlocks([{ block: 'reviews', size: 'full', style: 'cards', count: 2 }], { posts, tags: [], topics: [], reviews: [] })).toEqual([]);
  });
});

describe('aktarma ve API', () => {
  it('dışa aktarılan inceleme içe aktarılınca aynı bilgiyi taşır', async () => {
    const md = fromMarkdown('posts/tr/kopya.md', '---\ntitle: "İçe aktarılan"\nslug: "ice-aktarilan"\nlocale: "tr"\nreview: true\nreviewRating: 7\nreviewCategory: ["Film", "Belgesel"]\nreviewItem: "Bir belgesel"\nreviewPros: ["Kısa", "Dürüst"]\nreviewUrl: "nope"\n---\n\nMetin.\n')!;
    expect(md.review).toMatchObject({ rating: 7, category: ['Film', 'Belgesel'], text: { item: 'Bir belgesel', pros: ['Kısa', 'Dürüst'] } });
    expect(fromMarkdown('a.md', '---\ntitle: "Düz"\n---\n\nMetin.\n')!.review).toBeNull();
    const out = await importPosts('kopya.md', new TextEncoder().encode('---\ntitle: "İçe aktarılan"\nslug: "ice-aktarilan"\nlocale: "tr"\nreview: true\nreviewRating: 7\nreviewCategory: ["Film", "Belgesel"]\nreviewItem: "Bir belgesel"\nreviewUrl: "nope"\n---\n\nMetin.\n'), { locale: 'tr', drafts: false, images: false });
    expect(out.added).toBe(1);
    const tr = db.select().from(postTranslations).where(eq(postTranslations.slug, 'ice-aktarilan')).get()!;
    const review = storedReview(tr.postId)!;
    // Geçersiz bağlantı yüzünden yazı reddedilmez: bağlantı atılır.
    expect(review).toMatchObject({ rating: 7, url: null });
    expect(reviewCategoryPath('tr', getReviewCategory(review.categoryId)!)).toBe('/incelemeler/film/belgesel');
    expect(tr.review).toEqual({ item: 'Bir belgesel' });
    // Dışa aktarım aynı alanları yazar.
    const zip = buildExport().zip.toString('latin1');
    expect(zip).toContain('posts/tr/ice-aktarilan.md');
  });

  it('API: review nesnesiyle inceleme eklenir; modül kapalıyken reddedilir', async () => {
    const out = await apiAddPost({ title: 'API incelemesi', body: 'Metin', status: 'published', review: { rating: 8, category: 'film/bilim-kurgu', item: 'Arrival', verdict: 'Sakin ve akıllı.', pros: ['Müzik'], creator: 'Denis Villeneuve', disclosure: 'sample' } });
    const id = out.id as number;
    expect(storedReview(id)).toMatchObject({ rating: 8, categoryId: scifi, disclosure: 'sample' });
    expect(rowOf(id).tr.review).toEqual({ item: 'Arrival', verdict: 'Sakin ve akıllı.', pros: ['Müzik'] });
    await expect(apiAddPost({ title: 'Yanlış puan', body: 'x', review: { rating: 4.5 } })).rejects.toThrow(/1 to 10/);
    await expect(apiAddPost({ title: 'Yanlış kategori', body: 'x', review: { category: 'yok' } })).rejects.toThrow(/review.category/);
    saveModule('reviews', { enabled: false });
    await expect(apiAddPost({ title: 'Kapalı', body: 'x', review: { rating: 8 } })).rejects.toThrow(/switched off/);
    saveModule('reviews', { enabled: true });
  });
});

describe('silme ve kapatma', () => {
  it('alt kategori silinince incelemeleri üst kategoriye geçer; üst kategori silinince kategorisiz kalır', () => {
    deleteReviewCategory(scifi);
    expect(storedReview(dune)?.categoryId).toBe(film);
    expect(resolveRedirect('/incelemeler/film/bilim-kurgu')?.to).toBe('/incelemeler/film');
    const doc = reviewCategoryBySlugs('tr', ['film', 'belgesel'])!.id;
    deleteReviewCategory(film);
    expect(getReviewCategory(doc)).toBeNull();
    expect(storedReview(dune)?.categoryId).toBeNull();
    expect(resolveRedirect('/incelemeler/film')?.to).toBe('/incelemeler');
    expect(resolveRedirect('/incelemeler/film/belgesel')?.to).toBe('/incelemeler');
    expect(deleteReviewCategory(99_999)).toBeNull();
    // Kategorisiz inceleme listede kalır.
    expect(listReviews('tr').map((r) => r.post.id)).toContain(dune);
  });

  it('modül kapatılınca incelemeler sıradan yazıya döner; kayıtlar silinmez', () => {
    saveModule('reviews', { enabled: false });
    expect(reviewOf(dune)).toBeNull();
    expect(listReviews('tr')).toEqual([]);
    expect(reviewView('tr', rowOf(dune))).toBeNull();
    expect(sitemapEntries().some((e) => e.loc.tr === '/incelemeler')).toBe(false);
    expect(listPosts('tr', { stream: true }).map((r) => r.post.id)).toContain(dune);
    expect(db.select().from(postReviews).where(eq(postReviews.postId, dune)).get()?.rating).toBe(9);
    expect(path('tr', 'reviews')).toBe('/incelemeler');
  });
});

describe('yardımcılar', () => {
  it('ortalama, satırlar ve puanın yazılışı', () => {
    expect(averageRating([10, 8, null, undefined])).toBe(9);
    expect(averageRating([7, 8])).toBe(8);
    expect(averageRating([])).toBeNull();
    expect(noteLines('- Bir\n\n• İki\n   \n3. Üç')).toEqual(['Bir', 'İki', '3. Üç']);
    expect(noteLines(Array.from({ length: 12 }, (_, i) => `madde ${i}`).join('\n'))).toHaveLength(8);
    expect([ratingText(9, 'stars', 'tr-TR'), ratingText(9, 'ten', 'tr-TR'), ratingText(10, 'stars', 'en-GB')]).toEqual(['4,5', '9', '5']);
  });
});
