// İncelemeler (Reviews modülü) uçtan uca: modül açılır, kategori ve alt kategori kurulur, bir yazı inceleme olarak
// yayımlanır; sayfalar, akışlar, site haritası ve yapısal veri iki hedefte de (sunucu, Cloudflare) aynı çalışmalıdır.
// Sonunda her şey geri alınır: diğer test dosyaları aynı sunucuyu ve veritabanını kullanır.
import { afterAll, describe, expect, inject, it } from 'vitest';

const url = inject('url');
const headers = { cookie: `panel_oturum=${inject('token')}`, origin: url };
const json = async (path: string, method: string, body?: unknown) => {
  const res = await fetch(`${url}${path}`, { method, headers: { ...headers, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  expect(res.status, `${method} ${path}`).toBeLessThan(300);
  return res.status === 204 ? {} : ((await res.json()) as Record<string, unknown>);
};
const moduleSet = (body: Record<string, unknown>) => json('/api/admin/module', 'POST', { key: 'reviews', ...body });
const text = async (path: string) => {
  const res = await fetch(`${url}${path}`);
  return { status: res.status, body: await res.text() };
};

let film = 0;
let post = 0;

afterAll(async () => {
  if (post) {
    await json(`/api/admin/post?id=${post}`, 'PATCH', { action: 'trash' });
    await fetch(`${url}/api/admin/post?id=${post}`, { method: 'DELETE', headers });
  }
  if (film) await fetch(`${url}/api/admin/review-category?id=${film}`, { method: 'DELETE', headers });
  await moduleSet({ enabled: false });
});

describe('incelemeler', () => {
  it('modül kapalıyken sayfası yoktur', async () => {
    expect((await text('/incelemeler')).status).toBe(404);
    expect((await text('/incelemeler/rss.xml')).status).toBe(404);
  });

  it('kategori ve alt kategori kurulur; inceleme yayımlanır', async () => {
    await moduleSet({ enabled: true });
    film = (await json('/api/admin/review-category', 'POST', { title: 'Film', kind: 'Movie', criteria: [{ names: { tr: 'Senaryo' } }] })).id as number;
    const saved = await json('/api/admin/review-category', 'POST', { title: 'Bilim kurgu', parentId: film });
    const rows = saved.categories as { id: number; parentId: number | null; path: string; criteria: { id: string }[] }[];
    const sub = rows.find((c) => c.parentId === film)!;
    expect(sub.path).toBe('/incelemeler/film/bilim-kurgu');
    const criterion = rows.find((c) => c.id === film)!.criteria[0]!.id;

    const form = new FormData();
    const fields = {
      status: 'published', publishedAt: '', commentsOpen: 'on', title_tr: 'Uçtan uca inceleme', body_tr: 'İnceleme metni.', excerpt_tr: '', tags_tr: '',
      review: 'on', reviewCategoryId: String(sub.id), reviewRating: '9', reviewScores: JSON.stringify({ [criterion]: 8 }), reviewCreator: 'Bir Yönetmen', reviewUrl: 'https://example.com/film', reviewDisclosure: 'sponsored',
      reviewItem_tr: 'Deneme Filmi', reviewVerdict_tr: 'Görülmeye değer.', reviewPros_tr: 'Kısa\nAkıcı', reviewCons_tr: 'Sonu aceleye gelmiş',
    };
    for (const [k, v] of Object.entries(fields)) form.set(k, v);
    const res = await fetch(`${url}/api/admin/post`, { method: 'POST', headers, body: form });
    expect(res.status).toBe(200);
    const snap = (await res.json()) as { id: number; review: { on: boolean; rating: number; scores: Record<string, number> } };
    post = snap.id;
    expect(snap.review).toMatchObject({ on: true, rating: 9, scores: { [criterion]: 8 } });
  });

  it('yazıda inceleme kutusu ve yapısal veri vardır', async () => {
    const page = await text('/yazilar/uctan-uca-inceleme');
    expect(page.status).toBe(200);
    expect(page.body).toContain('class="tile review-box');
    expect(page.body).toContain('Deneme Filmi');
    expect(page.body).toContain('Görülmeye değer.');
    expect(page.body).toContain('rel="sponsored noopener"');
    const ld = JSON.parse(page.body.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)![1]!) as { '@graph': Record<string, any>[] };
    const review = ld['@graph'].find((n) => n['@type'] === 'Review')!;
    expect(review.itemReviewed).toMatchObject({ '@type': 'Movie', name: 'Deneme Filmi', director: { '@type': 'Person', name: 'Bir Yönetmen' } });
    expect(review.reviewRating).toMatchObject({ ratingValue: 4.5, bestRating: 5 });
  });

  it('İncelemeler sayfası, kategori sayfaları, akışlar ve site haritası', async () => {
    const index = await text('/incelemeler');
    expect(index.status).toBe(200);
    expect(index.body).toContain('Uçtan uca inceleme');
    expect(index.body).toContain('href="/incelemeler/film"');
    for (const path of ['/incelemeler/film', '/incelemeler/film/bilim-kurgu']) {
      const page = await text(path);
      expect(page.status, path).toBe(200);
      expect(page.body, path).toContain('Uçtan uca inceleme');
    }
    expect((await text('/incelemeler/yok')).status).toBe(404);
    expect((await text('/incelemeler/film/yok')).status).toBe(404);
    expect((await text('/incelemeler?sirala=puan')).body).toMatch(/<meta name="robots" content="noindex/);
    for (const path of ['/incelemeler/rss.xml', '/incelemeler/film/rss.xml']) {
      const feed = await text(path);
      expect(feed.status, path).toBe(200);
      expect(feed.body, path).toContain('4,5 / 5 · Görülmeye değer.');
    }
    expect((await text('/incelemeler/yok/rss.xml')).status).toBe(404);
    const map = (await text('/sitemap.xml')).body;
    expect(map).toContain('/incelemeler/film/bilim-kurgu</loc>');
    // Menüde ikinci bölüm olarak görünür.
    expect((await text('/')).body).toContain('href="/incelemeler"');
    expect((await fetch(`${url}/og/yazilar/uctan-uca-inceleme.png`)).headers.get('content-type')).toBe('image/png');
  });

  it('yazıların arasında gösterilmeyince ana akıştan çıkar; modül kapanınca sıradan yazıya döner', async () => {
    await moduleSet({ settings: { inPosts: false } });
    expect((await text('/rss.xml')).body).not.toContain('Uçtan uca inceleme');
    expect((await text('/incelemeler/rss.xml')).body).toContain('Uçtan uca inceleme');
    await moduleSet({ settings: { inPosts: true } });
    expect((await text('/rss.xml')).body).toContain('Uçtan uca inceleme');

    await moduleSet({ enabled: false });
    expect((await text('/incelemeler')).status).toBe(404);
    const page = await text('/yazilar/uctan-uca-inceleme');
    expect(page.status).toBe(200);
    expect(page.body).not.toContain('review-box');
    expect(page.body).not.toContain('"@type":"Review"');
    await moduleSet({ enabled: true });
    expect((await text('/yazilar/uctan-uca-inceleme')).body).toContain('review-box');
  });
});
