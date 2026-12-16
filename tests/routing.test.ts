// Dil adresleri ve Markdown güvenliği.
import { describe, expect, it } from 'vitest';
import { db, schema } from '../src/db';
import { eq } from 'drizzle-orm';

describe('dil adresleri', () => {
  const load = async () => {
    db.update(schema.languages).set({ enabled: true }).where(eq(schema.languages.code, 'en')).run();
    const i18n = await import('../src/lib/i18n');
    i18n.refreshLanguages();
    return i18n;
  };

  it('her dilin adresi İngilizce adlı sayfa dosyasına çevrilir; varsayılan dil de', async () => {
    const { resolveLocalePath: r } = await load();
    expect(r('/')).toEqual({ locale: 'tr', internal: '/' });
    expect(r('/yazilar/x')).toEqual({ locale: 'tr', internal: '/posts/x' });
    expect(r('/yazilar/etiket/sinema/rss.xml')).toEqual({ locale: 'tr', internal: '/posts/tag/sinema/rss.xml' });
    expect(r('/yazilar/etiketler')).toEqual({ locale: 'tr', internal: '/posts/tags' });
    expect(r('/hakkimda')).toEqual({ locale: 'tr', internal: '/about' });
    expect(r('/kayitlar.xml')).toEqual({ locale: 'tr', internal: '/log.xml' });
    expect(r('/rss.xml')).toEqual({ locale: 'tr', internal: '/rss.xml' });
    expect(r('/en')).toEqual({ locale: 'en', internal: '/' });
    expect(r('/en/posts/hello')).toEqual({ locale: 'en', internal: '/posts/hello' });
    expect(r('/en/posts/tags')).toEqual({ locale: 'en', internal: '/posts/tags' });
    expect(r('/en/posts/series')).toEqual({ locale: 'en', internal: '/posts/series' });
    expect(r('/en/newsletter/3')).toEqual({ locale: 'en', internal: '/newsletter/3' });
    expect(r('/en/log.xml')).toEqual({ locale: 'en', internal: '/log.xml' });
    // Yazı kategorileri yazıların altındadır: koleksiyon adresleriyle çakışmaz.
    expect(r('/yazilar/kategori/teknoloji')).toEqual({ locale: 'tr', internal: '/posts/category/teknoloji' });
    expect(r('/yazilar/kategori/teknoloji/rss.xml')).toEqual({ locale: 'tr', internal: '/posts/category/teknoloji/rss.xml' });
    expect(r('/en/posts/category/tech')).toEqual({ locale: 'en', internal: '/posts/category/tech' });
    // Tek başına "kategori" bir yazının adresi olabilir.
    expect(r('/yazilar/kategori')).toEqual({ locale: 'tr', internal: '/posts/kategori' });
  });

  it('dilin sözcüğü olmayan adres kategori ya da sayfa sayılır; dosya adlarıyla çakışmaz', async () => {
    const i18n = await load();
    const r = i18n.resolveLocalePath;
    expect(r('/izlediklerim/stalker-1979')).toEqual({ locale: 'tr', internal: '/category/izlediklerim/stalker-1979' });
    expect(r('/en/uses')).toEqual({ locale: 'en', internal: '/category/uses' });
    // Türkçe sitede /posts bir sayfa dosyasının adıdır ama adres değildir; İngilizcede /en/yazilar da öyle.
    expect(r('/posts')).toEqual({ locale: 'tr', internal: '/category/posts' });
    expect(r('/log.xml')).toEqual({ locale: 'tr', internal: null });
    expect(r('/en/yazilar')).toEqual({ locale: 'en', internal: '/category/yazilar' });
    expect(i18n.seriesIndexPath('en')).toBe('/en/posts/series');
  });

  it('dilden bağımsız adresler olduğu gibi işlenir', async () => {
    const { resolveLocalePath: r } = await load();
    for (const p of ['/api/olay', '/og/index.png', '/media/a.webp', '/saglik', '/robots.txt', '/llms.txt', '/sitemap.xml', '/_astro/x.js', '/admin/posts', '/favicon.svg', '/.well-known/security.txt', '/@vite/client'])
      expect(r(p), p).toEqual({ locale: 'tr' });
    expect(r('/en/robots.txt')).toEqual({ locale: 'en', internal: null });
  });

  it('Latin harfli olmayan adres sözcüğü yüzde kodlamasıyla gelse de tanınır', async () => {
    const i18n = await load();
    db.update(schema.languages).set({ enabled: true, messages: { 'routes.posts': '記事' } }).where(eq(schema.languages.code, 'ja')).run();
    i18n.refreshLanguages();
    expect(i18n.resolveLocalePath(`/ja/${encodeURIComponent('記事')}/x`)).toEqual({ locale: 'ja', internal: '/posts/x' });
    // Üretilen adres de aynı biçimdedir: istekle gelenle karşılaştırılabilir.
    expect(i18n.path('ja', 'posts', '映画-1')).toBe(`/ja/${encodeURIComponent('記事')}/${encodeURIComponent('映画-1')}`);
    db.update(schema.languages).set({ enabled: false, messages: {} }).where(eq(schema.languages.code, 'ja')).run();
    i18n.refreshLanguages();
  });

  it('sayfa dosyalarının her adının bir dosyası vardır', async () => {
    const { FILE_WORDS } = await import('../src/lib/site-paths');
    const { existsSync } = await import('node:fs');
    const { tag, tags, seriesIndex, category, log, ...pages } = FILE_WORDS;
    for (const f of Object.values(pages)) expect(existsSync(`src/pages/${f}.astro`) || existsSync(`src/pages/${f}/index.astro`), f).toBe(true);
    for (const f of [`posts/${tags}.astro`, `posts/${seriesIndex}.astro`, `posts/${tag}`, `posts/${category}`, `${log}.xml.ts`, 'category/[category]']) expect(existsSync(`src/pages/${f}`), f).toBe(true);
  });
});

describe('Markdown güvenliği', () => {
  it('betik, olay öznitelikleri ve javascript: bağlantıları temizlenir', async () => {
    const { renderMarkdown } = await import('../src/lib/server/markdown');
    const html = renderMarkdown('<script>alert(1)</script>\n\n<img src="x" onerror="alert(1)">\n\n[tıkla](javascript:alert(1)) <a href="https://ornek.com" onclick="x()">dış</a>\n\n<iframe src="https://kotu.example"></iframe>');
    expect(html).not.toMatch(/<script|onerror|onclick|javascript:|<iframe/i);
    expect(html).toContain('https://ornek.com');
  });
});
