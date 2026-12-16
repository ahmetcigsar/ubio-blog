// Derlenmiş sitenin gerçek yanıtları: robots meta, canonical, paylaşım alanları, site haritası, robots.txt,
// yönlendirmeler (301, 302, 410, önek) ve 404 izleyici.
import Database from 'better-sqlite3';
import { describe, expect, inject, it } from 'vitest';

const url = inject('url');
const get = (p: string, ua = 'Mozilla/5.0 (e2e)') => fetch(url + p, { redirect: 'manual', headers: { 'user-agent': ua } });
const meta = (html: string, attr: string, name: string) => new RegExp(`<meta ${attr}="${name}" content="([^"]*)"`).exec(html)?.[1];

describe('sayfa çıktısı', () => {
  it('yayındaki yazı dizine açık, canonical ve paylaşım başlığı doğru', async () => {
    const res = await get('/yazilar/gorunen');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(meta(html, 'name', 'robots')).toMatch(/^index, follow/);
    expect(html).toContain(`<link rel="canonical" href="${url}/yazilar/gorunen"`);
    expect(meta(html, 'property', 'og:title')).toBe('Paylaşım başlığı');
    expect(html).toMatch(/<title>Görünen yazı — /);
  });

  it('noindex yazı noindex, follow alır ve site haritasına girmez', async () => {
    const html = await (await get('/yazilar/gizli')).text();
    expect(meta(html, 'name', 'robots')).toBe('noindex, follow');
    const map = await (await get('/sitemap.xml')).text();
    expect(map).toContain('/yazilar/gorunen');
    expect(map).not.toContain('/yazilar/gizli');
  });

  it('sabit sayfanın özel başlığı ve açıklaması uygulanır', async () => {
    const html = await (await get('/iletisim')).text();
    expect(html).toMatch(/<title>Bana yazın — /);
    expect(meta(html, 'name', 'description')).toBe('Özel açıklama.');
  });

  it('yazı kategorisinin sayfası, akışı ve site haritası; yazı kategorisini gösterir', async () => {
    const res = await get('/yazilar/kategori/teknoloji');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Bilgisayarlar ve yazılım.');
    expect(html).toContain('href="/yazilar/gorunen"');
    expect(html).not.toContain('href="/yazilar/baglantili"');
    expect(html).toContain(`<link rel="canonical" href="${url}/yazilar/kategori/teknoloji"`);
    expect(await (await get('/yazilar/kategori/teknoloji/rss.xml')).text()).toContain('Görünen yazı');
    expect((await get('/yazilar/kategori/yok')).status).toBe(404);
    expect(await (await get('/sitemap.xml')).text()).toContain('/yazilar/kategori/teknoloji');
    const post = await (await get('/yazilar/gorunen')).text();
    expect(post).toContain('href="/yazilar/kategori/teknoloji"');
    expect(post).toContain('"articleSection":"Teknoloji"');
  });

  it('robots.txt yönetimi kapatır ve site haritasını gösterir', async () => {
    const txt = await (await get('/robots.txt')).text();
    expect(txt).toContain('Disallow: /admin');
    expect(txt).toContain(`Sitemap: ${url}/sitemap.xml`);
  });
});

describe('yönlendirmeler', () => {
  it('301 sorguyu korur, 302 geçicidir, 410 kaldırılmış der', async () => {
    const a = await get('/eski?x=1');
    expect(a.status).toBe(301);
    expect(a.headers.get('location')).toBe('/yazilar/gorunen?x=1');
    expect((await get('/gecici')).status).toBe(302);
    expect((await get('/kaldirildi')).status).toBe(410);
  });

  it('önek yönlendirmesi adresin geri kalanını taşır', async () => {
    const r = await get('/arsiv/gorunen');
    expect(r.status).toBe(301);
    expect(r.headers.get('location')).toBe('/yazilar/gorunen');
  });
});

describe('404 izleyici', () => {
  it('tarayıcıdan gelen 404 kaydedilir; betik ve açık taraması kaydedilmez', async () => {
    expect((await get('/boyle-bir-sayfa-yok')).status).toBe(404);
    expect((await get('/betikten', 'curl/8.0')).status).toBe(404);
    expect((await get('/wp-login.php')).status).toBe(404);
    const db = new Database(inject('dbPath'), { readonly: true });
    const paths = (db.prepare('select path from not_found_log').all() as { path: string }[]).map((r) => r.path);
    db.close();
    expect(paths).toContain('/boyle-bir-sayfa-yok');
    expect(paths).not.toContain('/betikten');
    expect(paths).not.toContain('/wp-login.php');
  });
});
