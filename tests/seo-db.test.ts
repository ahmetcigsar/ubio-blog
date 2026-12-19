// SEO modülünün veritabanıyla birlikte çalışan kuralları: site haritası, noindex, yönlendirmeler, 404 izleyici,
// liste adresi değişimi, bağlantı düzeltme ve Search Console gün seçimi. Geçici veritabanında çalışır (bkz. setup.ts).
import { describe, expect, it, beforeAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { db, schema } from '../src/db';
import { env } from '../src/lib/server/env';

const { posts, postTranslations, mediaItems, notFoundLog, redirects } = schema;

function post(slug: string, opts: { noindex?: boolean; body?: string; status?: 'published' | 'draft' } = {}) {
  const id = db.insert(posts).values({ status: opts.status ?? 'published', publishedAt: new Date(Date.now() - 86_400_000), seoNoindex: opts.noindex ?? false }).returning({ id: posts.id }).get().id;
  db.insert(postTranslations).values({ postId: id, locale: 'tr', title: slug, slug, body: opts.body ?? 'Metin', tags: [] }).run();
  return id;
}

beforeAll(() => {
  // Göçler: veritabanı ilk kullanımda açılır.
  expect(db.select().from(schema.languages).all().length).toBeGreaterThan(0);
});

describe('site haritası ve noindex', () => {
  it('noindex yazıyı haritaya koymaz, diğerini koyar', async () => {
    post('gorunen-yazi');
    post('gizli-yazi', { noindex: true });
    post('taslak-yazi', { status: 'draft' });
    const { sitemapXml } = await import('../src/lib/server/sitemap');
    const xml = sitemapXml();
    expect(xml).toContain('/yazilar/gorunen-yazi');
    expect(xml).not.toContain('/yazilar/gizli-yazi');
    expect(xml).not.toContain('/yazilar/taslak-yazi');
  });

  it('kaydın "arama motorlarında gösterme" seçeneği her kuralın önündedir', async () => {
    const { mediaSeo } = await import('../src/lib/server/media');
    const base = { note: 'Notlu kayıt', i18n: {}, status: 'done' };
    expect(mediaSeo(base).indexable).toBe(true);
    expect(mediaSeo({ ...base, seo: { noindex: true } }).indexable).toBe(false);
    expect(mediaSeo({ ...base, status: 'planned' }).indexable).toBe(false);
  });
});

describe('yönlendirmeler', () => {
  it('önek yönlendirmesi adresin geri kalanını taşır', async () => {
    const { saveRedirect, manualRedirect } = await import('../src/lib/server/redirects');
    saveRedirect({ from: '/eski-blog/*', to: '/yazilar/*', code: 301 });
    expect(manualRedirect('/eski-blog/bir-yazi')).toMatchObject({ to: '/yazilar/bir-yazi', code: 301 });
    expect(manualRedirect('/eski-blog')).toMatchObject({ to: '/yazilar' });
    expect(manualRedirect('/eski-bloglar')).toBeNull();
  });

  it('zinciri, döngüyü ve bütün siteyi reddeder', async () => {
    const { saveRedirect, RedirectError } = await import('../src/lib/server/redirects');
    saveRedirect({ from: '/a', to: '/b', code: 301 });
    expect(() => saveRedirect({ from: '/c', to: '/a', code: 301 })).toThrow(RedirectError);
    expect(() => saveRedirect({ from: '/d/*', to: '/d/e', code: 301 })).toThrow(/döngü/);
    expect(() => saveRedirect({ from: '/*', to: '/x', code: 301 })).toThrow(/Bütün site/);
    expect(() => saveRedirect({ from: '/tek', to: '/x/*', code: 301 })).toThrow(/\*/);
  });

  it('yayındaki listenin adresi değişince eski adres yönlenir', async () => {
    const { saveList } = await import('../src/lib/server/lists');
    const id = saveList({ title: 'Liste', slug: 'eski-liste', published: true, items: [] }, null);
    saveList({ title: 'Liste', slug: 'yeni-liste', published: true, items: [] }, id);
    const row = db.select().from(redirects).where(eq(redirects.fromPath, '/listeler/eski-liste')).get();
    expect(row?.toPath).toBe('/listeler/yeni-liste');
  });
});

describe('404 izleyici', () => {
  it('betik isteklerini ve yok sayılan kalıpları kaydetmez', async () => {
    const { logNotFound } = await import('../src/lib/server/redirects');
    logNotFound('/wp-login.php', null, 'Mozilla/5.0');
    logNotFound('/yok-1', null, 'python-requests/2.31');
    logNotFound('/yok-2', null, '');
    logNotFound('/gercek-kirik', 'https://ornek.com/', 'Mozilla/5.0');
    logNotFound('/gercek-kirik', null, 'Googlebot/2.1');
    const rows = db.select().from(notFoundLog).all();
    expect(rows.map((r) => r.path)).toEqual(['/gercek-kirik']);
    expect(rows[0]!.hits).toBe(2);
  });
});

describe('bağlantı düzeltme', () => {
  it('yalnızca tam eşleşen bağlantıları çevirir ve sürüm saklar', async () => {
    const id = post('baglantili', { body: `[a](/eski) [b](${env.siteUrl}/eski#x) [c](/eskiler) <a href="/eski">d</a>` });
    const { rewriteLinks } = await import('../src/lib/server/seo-scan');
    expect(rewriteLinks('/eski', '/yeni')).toBe(1);
    const body = db.select().from(postTranslations).where(eq(postTranslations.postId, id)).get()!.body;
    expect(body).toBe('[a](/yeni) [b](/yeni#x) [c](/eskiler) <a href="/yeni">d</a>');
    expect(db.select().from(schema.postRevisions).where(eq(schema.postRevisions.postId, id)).all()).toHaveLength(1);
  });
});

describe('bağlantı düzeltme: kayıt notları ve liste girişleri', () => {
  it('her dildeki notu ve girişi çevirir, ilgisiz satırlara dokunmaz', async () => {
    const category = db.insert(schema.categories).values({ title: 'Notlular', slug: 'notlular-tarama' }).returning({ id: schema.categories.id }).get();
    const rec = db.insert(mediaItems).values({ kind: 'film', categoryId: category.id, title: 'Notlu', slug: 'notlu-kayit', note: 'Bkz. [yazı](/tasinan).', i18n: { en: { note: 'See [post](/tasinan).' } } }).returning({ id: mediaItems.id }).get().id;
    const other = db.insert(mediaItems).values({ kind: 'film', categoryId: category.id, title: 'Diğer', slug: 'diger-kayit', note: 'Bağlantısız.' }).returning({ id: mediaItems.id }).get().id;
    const list = db.insert(schema.lists).values({ slug: 'girisli', title: 'Girişli', intro: '[a](/tasinan)' }).returning({ id: schema.lists.id }).get().id;
    const { rewriteLinks } = await import('../src/lib/server/seo-scan');
    expect(rewriteLinks('/tasinan', '/yeni-yer')).toBe(2);
    const row = db.select().from(mediaItems).where(eq(mediaItems.id, rec)).get()!;
    expect(row.note).toBe('Bkz. [yazı](/yeni-yer).');
    expect(row.i18n.en?.note).toBe('See [post](/yeni-yer).');
    expect(db.select().from(mediaItems).where(eq(mediaItems.id, other)).get()!.updatedAt).toBeNull();
    expect(db.select().from(schema.lists).where(eq(schema.lists.id, list)).get()!.intro).toBe('[a](/yeni-yer)');
  });
});

describe('tarama: görsel hedefi', () => {
  it('kütüphane görselini kimliğiyle, sitedeki dosyayı adresiyle, dış görseli tam adresiyle ayırır', async () => {
    const { imageTarget } = await import('../src/lib/server/seo-scan');
    expect(imageTarget('/media/img/abcDEF123_-9/800.webp')).toEqual({ kind: 'library', id: 'abcDEF123_-9' });
    expect(imageTarget('https://cdn.ornek.com/originals/abcDEF123_-9-v2.jpg')).toEqual({ kind: 'library', id: 'abcDEF123_-9' });
    expect(imageTarget('/dosya/kapak.png#x')).toEqual({ kind: 'own', path: '/dosya/kapak.png' });
    expect(imageTarget(`${env.siteUrl}/a.png?v=2`)).toEqual({ kind: 'own', path: '/a.png?v=2' });
    expect(imageTarget('https://baska.example/k.jpg')).toEqual({ kind: 'external', url: 'https://baska.example/k.jpg' });
    expect(imageTarget('yukleniyor-abc123')).toBeNull();
    expect(imageTarget('data:image/png;base64,AAAA')).toBeNull();
  });
});

describe('tarama: yok sayılan sorunlar', () => {
  it('yok sayılan sorun listeden ayrılır, kayıtlı sonuç değişmez; bilinmeyen sorun yok sayılamaz', async () => {
    const { setSetting } = await import('../src/lib/server/content');
    const { lastScan, setIssueIgnored, issueKey } = await import('../src/lib/server/seo-scan');
    const issues = [
      { kind: 'broken', severity: 'bad', label: '/yok', detail: '404' },
      { kind: 'orphan', severity: 'ok', label: 'Yetim yazı', detail: '' },
    ];
    setSetting('seoScan', JSON.stringify({ at: new Date().toISOString(), ms: 1, links: 1, posts: 1, issues }));
    setIssueIgnored(issueKey({ kind: 'orphan', label: 'Yetim yazı' }), true);
    setIssueIgnored('broken:/baska', true);
    const scan = lastScan()!;
    expect(scan.issues.map((i) => i.label)).toEqual(['/yok']);
    expect(scan.ignored!.map((i) => i.label)).toEqual(['Yetim yazı']);
    setIssueIgnored('orphan:Yetim yazı', false);
    expect(lastScan()!.issues).toHaveLength(2);
    expect(lastScan()!.ignored).toEqual([]);
  });
});

describe('serbest sayfaların SEO alanları', () => {
  it('noindex sayfa haritadan çıkar; alanlar adres değişince taşınır, sayfa silinince silinir', async () => {
    const { saveCustomPage, deleteCustomPage } = await import('../src/lib/server/pages');
    const { customPageSeo, saveCustomPageSeo, savePageSeo, storedPageSeo } = await import('../src/lib/server/page-seo');
    const { sitemapEntries } = await import('../src/lib/server/sitemap');
    const inMap = (p: string) => sitemapEntries().some((e) => Object.values(e.loc).includes(p));
    saveCustomPage(null, 'kullandiklarim', { tr: { title: 'Kullandıklarım', body: 'Metin' } });
    expect(inMap('/kullandiklarim')).toBe(true);
    saveCustomPageSeo('kullandiklarim', { noindex: true, title: { tr: 'Araçlarım' } });
    expect(inMap('/kullandiklarim')).toBe(false);
    // Sabit sayfanın kaydı serbest sayfanınkini silmez (aynı ayar satırında dururlar).
    savePageSeo('about', { description: { tr: 'Hakkımda açıklaması' } });
    expect(customPageSeo('kullandiklarim')).toEqual({ noindex: true, title: { tr: 'Araçlarım' } });
    expect(storedPageSeo().about).toEqual({ description: { tr: 'Hakkımda açıklaması' } });
    saveCustomPage('kullandiklarim', 'araclar', { tr: { title: 'Kullandıklarım', body: 'Metin' } });
    expect(customPageSeo('kullandiklarim')).toEqual({});
    expect(customPageSeo('araclar').title).toEqual({ tr: 'Araçlarım' });
    deleteCustomPage('araclar');
    expect(customPageSeo('araclar')).toEqual({});
    savePageSeo('about', {});
  });
  it('toplu düzenlemede serbest sayfa satırı kaydedilir; olmayan sayfa atlanır', async () => {
    const { saveCustomPage } = await import('../src/lib/server/pages');
    const { customPageSeo } = await import('../src/lib/server/page-seo');
    const { pageRows, savePageBulk } = await import('../src/lib/server/seo-bulk');
    saveCustomPage(null, 'ozgecmis', { tr: { title: 'Özgeçmiş', body: 'Uzun bir **metin**.' } });
    const row = pageRows('tr').find((r) => r.key === 'free:ozgecmis')!;
    expect(row).toMatchObject({ title: 'Özgeçmiş', seoTitle: '', noindex: false });
    expect(row.autoDescription).toContain('Uzun bir metin');
    const form = new FormData();
    for (const key of ['free:ozgecmis', 'free:yok']) {
      form.append('row', key);
      form.append(`t:${key}`, 'Arama başlığı');
      form.append(`d:${key}`, '');
    }
    expect(savePageBulk('tr', form)).toBe(1);
    expect(customPageSeo('ozgecmis')).toEqual({ title: { tr: 'Arama başlığı' } });
    expect(customPageSeo('yok')).toEqual({});
  });
});

describe('IndexNow', () => {
  it('adresleri tekrarsız tam adrese çevirir ve protokolün sınırında böler', async () => {
    const { indexNowBatches } = await import('../src/lib/server/indexnow');
    expect(indexNowBatches(['/a', '/b', '/a', ''], 'https://x.test', 2)).toEqual([['https://x.test/a', 'https://x.test/b']]);
    expect(indexNowBatches(['/a', '/b', '/c'], 'https://x.test', 2)).toEqual([['https://x.test/a', 'https://x.test/b'], ['https://x.test/c']]);
    expect(indexNowBatches([], 'https://x.test')).toEqual([]);
  });
});

describe('genel bakış', () => {
  it('ikinci okumada veritabanına yazmaz ve aynı sonucu döndürür', async () => {
    const { dataStamp } = await import('../src/db');
    const { seoOverview } = await import('../src/lib/server/seo-audit');
    const first = seoOverview();
    // İlk okuma günün puanını yazmış olabilir: ikinci okuma yeniden hesaplar, üçüncüsü önbellekten gelir.
    const second = seoOverview();
    const stamp = dataStamp();
    expect(seoOverview()).toBe(second);
    expect(dataStamp()).toBe(stamp);
    expect(second.score).toBe(first.score);
  });
});

describe('Search Console gün seçimi', () => {
  const today = new Date('2026-12-12T09:00:00Z').getTime();
  it('ilk eşitleme en yeni 30 günü getirir', async () => {
    const { daysToFetch } = await import('../src/lib/server/search-console');
    const { days, fresh } = daysToFetch(null, today);
    expect(fresh).toBe(true);
    expect(days).toHaveLength(30);
    expect(days[0]).toBe('2026-12-11');
    expect(days[29]).toBe('2026-11-12');
  });
  it('sonra son günleri yeniler ve geçmişe doğru doldurur', async () => {
    const { daysToFetch } = await import('../src/lib/server/search-console');
    const { days, fresh } = daysToFetch({ from: '2026-11-12', to: '2026-12-11' }, today);
    expect(fresh).toBe(false);
    expect(days.slice(0, 3)).toEqual(['2026-12-11', '2026-12-10', '2026-12-09']);
    expect(days[3]).toBe('2026-11-11');
  });
  it('çok eski aralıkta baştan başlar (boşluk kalmasın)', async () => {
    const { daysToFetch } = await import('../src/lib/server/search-console');
    expect(daysToFetch({ from: '2026-08-01', to: '2026-09-01' }, today).fresh).toBe(true);
  });
});

describe('toplu düzenleme', () => {
  it('kayıtların SEO alanını yalnızca o dilde değiştirir', async () => {
    const id = db.insert(mediaItems).values({ categoryId: 1, kind: 'film', title: 'Film', slug: 'film-2000', seo: { title: { en: 'English' } } }).returning({ id: mediaItems.id }).get().id;
    const { saveItemBulk } = await import('../src/lib/server/seo-bulk');
    const form = new FormData();
    form.append('row', String(id));
    form.append(`t:${id}`, 'Türkçe başlık');
    form.append(`n:${id}`, 'on');
    expect(saveItemBulk('record', 'tr', form)).toBe(1);
    expect(db.select().from(mediaItems).where(eq(mediaItems.id, id)).get()!.seo).toEqual({ noindex: true, title: { en: 'English', tr: 'Türkçe başlık' } });
    expect(saveItemBulk('record', 'tr', form)).toBe(0);
  });
});

describe('değişikliğin etkisi', () => {
  it('toplu düzenlemede yayındaki yazının başlık değişikliğini kaydeder ve önce/sonra ölçer', async () => {
    const id = post('etki-yazisi');
    const { saveBulk } = await import('../src/lib/server/seo-bulk');
    const form = new FormData();
    form.append('row', `${id}:tr`);
    form.append(`t:${id}:tr`, 'Yeni arama başlığı');
    saveBulk(form);
    const rows = db.select().from(schema.seoChanges).where(eq(schema.seoChanges.postId, id)).all();
    expect(rows.map((r) => [r.field, r.before, r.after])).toEqual([['seoTitle', 'etki-yazisi', 'Yeni arama başlığı']]);

    // 20 gün önce değişmiş say; öncesi günde 1, sonrası günde 3 tıklama.
    const at = new Date(Date.now() - 20 * 86_400_000);
    db.update(schema.seoChanges).set({ changedAt: at }).where(eq(schema.seoChanges.postId, id)).run();
    const { toInputDate } = await import('../src/lib/format');
    for (let i = 2; i < 45; i++) {
      const day = toInputDate(new Date(Date.now() - i * 86_400_000));
      db.insert(schema.searchQueries).values({ day, page: '/yazilar/etki-yazisi', query: 'etki', clicks: i < 20 ? 3 : 1, impressions: 30, position: 5 }).run();
    }
    const { impactOf } = await import('../src/lib/server/seo-impact');
    const r = impactOf('/yazilar/etki-yazisi', at)!;
    expect(r.after).not.toBeNull();
    expect(r.before.clicks / r.before.days).toBeCloseTo(1);
    expect(r.after!.clicks / r.after!.days).toBeCloseTo(3);
  });
});

describe('yazının söz ettiği kayıtlar', () => {
  it('yalnızca bağlantı verilen kayıtları bulur (adres önekiyle karışmaz)', async () => {
    db.insert(mediaItems).values([
      { categoryId: 1, kind: 'film', title: 'Stalker', slug: 'stalker-1979' },
      { categoryId: 1, kind: 'film', title: 'Stalker 2', slug: 'stalker-1979-2' },
      { categoryId: 1, kind: 'film', title: 'Solaris', slug: 'solaris-1972' },
    ]).run();
    const { mediaMentionedIn } = await import('../src/lib/server/media');
    const { categoryPath, getCategory } = await import('../src/lib/server/categories');
    const base = categoryPath('tr', getCategory(1)!);
    const body = `[S](${base}/stalker-1979) ve [x](${env.siteUrl}${base}/solaris-1972#not) ama ${base}/stalker-1979-2 düz metin.`;
    expect(mediaMentionedIn(body, 'tr').map((r) => r.item.title).sort()).toEqual(['Solaris', 'Stalker']);
  });
});

describe('yeni görünen aramalar', () => {
  it('önceki dönemde görünmeyen sorguları bulur; Türkçe harf farkını yeni saymaz', async () => {
    db.delete(schema.searchQueries).run();
    const { toInputDate } = await import('../src/lib/format');
    const day = (n: number) => toInputDate(new Date(Date.now() - n * 86_400_000));
    const row = (n: number, query: string, impressions = 10) => db.insert(schema.searchQueries).values({ day: day(n), page: '/yazilar/x', query, clicks: 0, impressions, position: 5 }).run();
    row(30, 'eski sorgu');
    row(30, 'Işık');
    row(3, 'eski sorgu');
    row(3, 'ışık');
    row(2, 'yepyeni sorgu', 25);
    const { newQueries } = await import('../src/lib/server/search-console');
    expect(newQueries(7, 90).map((r) => r.query)).toEqual(['yepyeni sorgu']);
  });
  it('daha önceki veri yoksa boş döner', async () => {
    db.delete(schema.searchQueries).run();
    const { toInputDate } = await import('../src/lib/format');
    db.insert(schema.searchQueries).values({ day: toInputDate(new Date(Date.now() - 2 * 86_400_000)), page: '/a', query: 'q', clicks: 0, impressions: 5, position: 3 }).run();
    const { newQueries } = await import('../src/lib/server/search-console');
    expect(newQueries(7, 90)).toEqual([]);
  });
});
