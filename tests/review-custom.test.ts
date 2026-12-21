// İncelemelerin kişiselleştirilmesi: puanın ölçekleri ve yazılışı, rozetler ve düzey adları, ağırlıklı ortalama, türe özel
// bilgiler, bağlantılar, puan geçmişi ve güncelleme notları, kategori başına ölçek ve renk, okuyucuların ölçüt puanları,
// tema renkleri ve derlemeler.
import './setup';
import { beforeAll, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { db, schema } from '../src/db';
import { savePost } from '../src/lib/server/admin';
import { saveModule } from '../src/lib/server/modules';
import { resolveRedirect } from '../src/lib/server/redirects';
import {
  collectionBySlug, collectionPath, collectionReviews, deleteReviewCollection, getReviewCategory, readerStats, reviewCss, reviewView, saveReaderVote,
  saveReviewCategory, saveReviewCollection, storedReview,
} from '../src/lib/server/reviews';
import { hashIp } from '../src/lib/server/security';
import {
  averageRating, badgeFor, cleanFacts, cleanLinks, levelFor, parseBadges, parseLevels, ratingLabel, ratingText, ratingTone, schemaRating,
} from '../src/lib/reviews';

function form(title: string, review: Record<string, string>, extra: Record<string, string> = {}) {
  const f = new FormData();
  const fields = { status: 'published', publishedAt: '', title_tr: title, body_tr: `${title} hakkında uzun bir metin.`, excerpt_tr: '', tags_tr: '', ...extra };
  const r = { review: 'on', reviewCategoryId: '', reviewRating: '', reviewScores: '{}', reviewCreator: '', reviewUrl: '', reviewDisclosure: '', reviewItem_tr: '', reviewVerdict_tr: '', reviewPros_tr: '', reviewCons_tr: '', ...review };
  for (const [k, v] of Object.entries({ ...fields, ...r })) f.set(k, v);
  return f;
}
const view = (id: number, title = 'x') => reviewView('tr', { post: { id }, tr: { title, review: storedReviewText(id) } })!;
// Yazının Türkçe inceleme metni: görünüm testleri için çevirinin `review` alanı.
const storedReviewText = (id: number) => db.select().from(schema.postTranslations).where(and(eq(schema.postTranslations.postId, id), eq(schema.postTranslations.locale, 'tr'))).get()?.review ?? null;

describe('puanın yazılışı', () => {
  it('ölçekler aynı 1–10 puanı farklı yazar', () => {
    expect([ratingText(9, 'stars', 'tr'), ratingText(9, 'ten', 'tr'), ratingText(9, 'hundred', 'tr'), ratingText(9, 'percent', 'tr'), ratingText(9, 'letter', 'tr')]).toEqual(['4,5', '9', '90', '%90', 'A']);
    expect(ratingLabel(7, 'stars', 'en')).toBe('3.5 / 5');
    expect(ratingLabel(7, 'stars', 'en', true)).toBe('4 / 5');
    expect(ratingLabel(1, 'letter', 'en')).toBe('F');
    expect(ratingLabel(6, 'hundred', 'en')).toBe('60 / 100');
  });

  it('yapısal veri her zaman sayıdır', () => {
    expect(schemaRating(9, 'stars')).toEqual({ ratingValue: 4.5, bestRating: 5, worstRating: 0.5 });
    expect(schemaRating(9, 'stars', true).worstRating).toBe(1);
    expect(schemaRating(9, 'letter')).toMatchObject({ ratingValue: 9, bestRating: 10 });
    expect(schemaRating(9, 'percent')).toMatchObject({ ratingValue: 90, bestRating: 100 });
  });

  it('ton, rozet ve düzey', () => {
    expect([ratingTone(3), ratingTone(6), ratingTone(9)]).toEqual(['low', 'mid', 'high']);
    const badges = parseBadges('9: Başyapıt\n 7 – Tavsiye\nboş satır\n5: Karışık\n9: Yinelenen');
    expect(badges).toEqual([{ min: 9, label: 'Başyapıt' }, { min: 7, label: 'Tavsiye' }, { min: 5, label: 'Karışık' }]);
    expect([badgeFor(10, badges)?.label, badgeFor(8, badges)?.label, badgeFor(4, badges), badgeFor(null, badges)]).toEqual(['Başyapıt', 'Tavsiye', null, null]);
    const levels = parseLevels('Kötü\nZayıf\n\nİyi\nÇok iyi\nOlağanüstü');
    expect(levels).toHaveLength(5);
    expect([levelFor(1, levels), levelFor(2, levels), levelFor(5, levels), levelFor(10, levels), levelFor(null, levels)]).toEqual(['Kötü', 'Kötü', 'İyi', 'Olağanüstü', null]);
  });

  it('ağırlıklı ortalama yarım yıldıza yuvarlanır', () => {
    expect(averageRating([10, 6])).toBe(8);
    expect(averageRating([10, 6], [3, 1])).toBe(9);
    expect(averageRating([null, 4], [5, 1])).toBe(4);
    expect(averageRating([])).toBeNull();
  });

  it('bilgiler türe göre temizlenir; bağlantılar yalnızca http(s)', () => {
    expect(cleanFacts('Movie', { year: '2024', runtime: '166 dk', platform: ' Netflix ', pages: '300' })).toEqual({ year: '2024', platform: 'Netflix' });
    expect(cleanFacts('Product', { price: '1.299,90', currency: 'try' })).toEqual({ price: '1299.9', currency: 'TRY' });
    expect([cleanFacts('Thing', { price: '1,299.90' }).price, cleanFacts('Thing', { price: '₺ 1.299' }).price, cleanFacts('Thing', { price: 'bedava' }).price]).toEqual(['1299.9', '1299', undefined]);
    expect(cleanFacts('Event', { date: '2026-02-30' })).toEqual({});
    expect(cleanLinks([
      { label: 'Netflix', url: 'https://www.netflix.com/title/1', sponsored: true },
      { label: '', url: 'https://www.example.com/x' },
      { label: 'Kötü', url: 'javascript:alert(1)' },
      { label: 'Boş', url: '' },
    ])).toEqual([
      { label: 'Netflix', url: 'https://www.netflix.com/title/1', sponsored: true },
      { label: 'example.com', url: 'https://www.example.com/x', sponsored: false },
    ]);
  });
});

let film = 0;
let book = 0;
let dune = 0;
let novel = 0;

beforeAll(async () => {
  saveModule('reviews', { enabled: true });
  film = saveReviewCategory({ title: 'Film', kind: 'Movie', criteria: [{ names: { tr: 'Hikâye' }, weight: 3 }, { names: { tr: 'Müzik' } }] }, null);
  book = saveReviewCategory({ title: 'Kitap', kind: 'Book', scale: 'ten', color: '#3366CC', icon: '📚 fazlası' }, null);
  dune = await savePost(form('Dune', {
    reviewCategoryId: String(film), reviewRating: '8',
    reviewFacts: JSON.stringify({ year: '2024', runtime: '166', platform: 'Netflix', isbn: 'yok' }),
    reviewLinks: JSON.stringify([{ label: 'Netflix', url: 'https://netflix.com/x', sponsored: true }]),
    reviewUpdates_tr: JSON.stringify([{ date: '2025-01-05', text: 'Yeniden izledim.' }, { date: 'dün', text: 'Geçersiz tarih' }]),
  }, { publishedAt: '2025-01-01T10:00' }), null);
  novel = await savePost(form('Roman', { reviewCategoryId: String(book), reviewRating: '7' }, { publishedAt: '2024-06-01T10:00' }), null);
});

describe('kategori ve inceleme ayarları', () => {
  it('kategori kendi ölçeğini, rengini ve simgesini kullanır', () => {
    const c = getReviewCategory(book)!;
    expect([c.scale, c.color, c.icon]).toEqual(['ten', '#3366cc', '📚']);
    expect(getReviewCategory(film)!.criteria.map((x) => x.weight ?? 1)).toEqual([3, 1]);
    expect(view(novel)).toMatchObject({ ratingText: '7', suffix: ' / 10', scale: 'ten', color: '#3366cc', icon: '📚' });
    expect(view(dune)).toMatchObject({ ratingText: '4', suffix: ' / 5', scale: 'stars' });
  });

  it('bilgiler, bağlantılar ve güncelleme notları', () => {
    const stored = storedReview(dune)!;
    expect(stored.facts).toEqual({ year: '2024', runtime: '166', platform: 'Netflix' });
    const v = view(dune);
    expect(v.facts.map((f) => [f.label, f.value])).toEqual([['Yıl', '2024'], ['Süre', '166 dakika'], ['Nerede izlenir', 'Netflix']]);
    expect(v.links).toEqual([{ label: 'Netflix', url: 'https://netflix.com/x', sponsored: true }]);
    expect(v.updates.map((u) => u.text)).toEqual(['Yeniden izledim.']);
  });

  it('yayındaki incelemenin puanı değişince eski puan geçmişe yazılır', async () => {
    await savePost(form('Dune', { reviewCategoryId: String(film), reviewRating: '9' }), dune);
    expect(storedReview(dune)!.history).toEqual([{ rating: 8, until: new Date().toISOString().slice(0, 10) }]);
    expect(view(dune).history.map((h) => h.text)).toEqual(['4 / 5']);
    // Bilgiler formda gelmezse önceki değer kalır.
    expect(storedReview(dune)!.facts.year).toBe('2024');
  });

  it('rozet: puana göre, seçilen ya da hiç', async () => {
    saveModule('reviews', { enabled: true, settings: { badges: { tr: '9: Başyapıt\n6: İzlenir' } } });
    expect(view(dune).badge).toBe('Başyapıt');
    expect(view(novel).badge).toBe('İzlenir');
    await savePost(form('Dune', { reviewCategoryId: String(film), reviewRating: '9', reviewBadge: '6' }), dune);
    expect(view(dune).badge).toBe('İzlenir');
    await savePost(form('Dune', { reviewCategoryId: String(film), reviewRating: '9', reviewBadge: '0' }), dune);
    expect(view(dune).badge).toBeNull();
  });

  it('genel puan ölçütlerin ağırlıklı ortalaması olabilir', async () => {
    // Modül ayarları birleştirilerek kaydedilir: her test değiştirdiğini geri alır.
    saveModule('reviews', { enabled: true, settings: { overall: 'average' } });
    const [story, music] = getReviewCategory(film)!.criteria;
    await savePost(form('Dune', { reviewCategoryId: String(film), reviewRating: '2', reviewScores: JSON.stringify({ [story!.id]: 10, [music!.id]: 6 }) }), dune);
    expect(storedReview(dune)!.rating).toBe(9);
    saveModule('reviews', { enabled: true, settings: { overall: 'both' } });
  });

  it('yarım yıldız kapalıyken puan tam yıldızla yazılır', () => {
    saveModule('reviews', { enabled: true, settings: { half: false } });
    expect(view(dune)).toMatchObject({ ratingText: '5', whole: true });
    saveModule('reviews', { enabled: true, settings: { half: true } });
  });

  it('tema renkleri yalnızca geçerli onaltılık değerlerle yazılır', () => {
    saveModule('reviews', { enabled: true, settings: { accent: '#AA2200', starColor: 'red;}body{display:none' } });
    expect(reviewCss()).toBe('.c-reviews{--c:#aa2200}');
    saveModule('reviews', { enabled: true, settings: { accent: '', starColor: '' } });
    expect(reviewCss()).toBe('');
  });

  it('okuyucuların ölçüt puanları yalnızca açıkken saklanır', () => {
    const [story] = getReviewCategory(film)!.criteria;
    saveModule('reviews', { enabled: true, settings: { readers: true } });
    expect(saveReaderVote(dune, 8, hashIp('198.51.100.1'), { [story!.id]: 7 })).toMatchObject({ votes: 1, criteria: {} });
    saveModule('reviews', { enabled: true, settings: { readers: true, readerCriteria: true } });
    expect(saveReaderVote(dune, 8, hashIp('198.51.100.2'), { [story!.id]: 9, bilinmeyen: 4, [`${story!.id}x`]: 99 })).toMatchObject({ votes: 2, criteria: { [story!.id]: 9 } });
    expect(readerStats(dune).criteria).toEqual({ [story!.id]: 9 });
    expect(view(dune).criteria.find((c) => c.id === story!.id)?.readers).toBe(9);
    saveModule('reviews', { enabled: true, settings: { readers: false, readerCriteria: false } });
  });
});

describe('derlemeler', () => {
  it('kurala uyan incelemeler; adres kategorilerle çakışamaz; silinince yönlenir', () => {
    const best = saveReviewCollection({ title: '2025\'in en iyileri', rule: { min: 8, year: 2025, sort: 'rating', limit: 5 } }, null);
    const all = saveReviewCollection({ title: 'Bütün kitaplar', slug: 'kitaplar', rule: { category: book } }, null);
    const c = collectionBySlug('tr', '2025-in-en-iyileri')!;
    expect(c.id).toBe(best);
    expect(collectionReviews('tr', c).map((r) => r.post.id)).toEqual([dune]);
    expect(collectionReviews('tr', collectionBySlug('tr', 'kitaplar')!).map((r) => r.post.id)).toEqual([novel]);
    expect(collectionPath('tr', c)).toBe('/incelemeler/2025-in-en-iyileri');
    expect(() => saveReviewCollection({ title: 'Film', slug: 'film' }, null)).toThrow(/kategori|category/i);
    expect(() => saveReviewCategory({ title: 'Kitaplar', slug: 'kitaplar' }, null)).toThrow();
    deleteReviewCollection(all);
    expect(resolveRedirect('/incelemeler/kitaplar')?.to).toBe('/incelemeler');
  });
});
