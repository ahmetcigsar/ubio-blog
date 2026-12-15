// Yeni kurulum: boş veritabanıyla açılan site İngilizcedir; varsayılan dil panelden değişince adresler taşınır ve eskileri
// yönlenir. Diğer testlerin sunucusundan ayrı, kendi veritabanıyla çalışan ikinci bir sunucu kullanılır.
import { type ChildProcess, spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const dir = mkdtempSync(join(tmpdir(), 'ahmet-bio-fresh-'));
const dbPath = join(dir, 'site.db');
const token = randomBytes(24).toString('base64url');
let url = '';
let server: ChildProcess;
let log = '';

const ua = { 'user-agent': 'Mozilla/5.0 (e2e)' };
const get = (p: string) => fetch(url + p, { redirect: 'manual', headers: ua });
const text = async (p: string) => (await get(p)).text();
const admin = (p: string, init: RequestInit = {}) => fetch(url + p, { redirect: 'manual', ...init, headers: { ...ua, cookie: `panel_oturum=${token}`, origin: url, ...init.headers } });
const makeDefault = (code: string) => admin('/api/admin/language', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ default: code }) });

beforeAll(async () => {
  const port = await new Promise<number>((done) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const { port: p } = s.address() as { port: number };
      s.close(() => done(p));
    });
  });
  url = `http://127.0.0.1:${port}`;
  server = spawn('node', ['dist/server/entry.mjs'], { env: { ...process.env, NODE_ENV: 'production', HOST: '127.0.0.1', PORT: String(port), DATABASE_PATH: dbPath, SITE_URL: url, APP_SECRET: 'fresh-secret' } });
  server.stdout?.on('data', (d) => (log += d));
  for (let i = 0; i < 100 && !(await fetch(`${url}/saglik`).then((r) => r.ok, () => false)); i++) await new Promise((r) => setTimeout(r, 100));
});
afterAll(() => {
  server?.kill();
  rmSync(dir, { recursive: true, force: true });
});

describe('yeni kurulum', () => {
  it('site İngilizce açılır, adresler ön eksiz ve İngilizcedir', async () => {
    const home = await text('/');
    expect(home).toContain('<html lang="en"');
    expect(home).toContain('href="/posts"');
    expect(home).not.toMatch(/href="\/(en|tr|yazilar)["/]/);
    for (const p of ['/posts', '/about', '/contact', '/search', '/privacy', '/watched', '/rss.xml', '/log.xml', '/robots.txt', '/sitemap.xml']) expect((await get(p)).status, p).toBe(200);
    // Türkçe kapalıdır; Türkçe adres yoktur.
    for (const p of ['/yazilar', '/tr', '/tr/yazilar', '/izlediklerim', '/kayitlar.xml']) expect((await get(p)).status, p).toBe(404);
    // Varsayılan dilin ön ekiyle yazılmış adres ön eksizine gider.
    expect((await get('/en/about')).headers.get('location')).toBe('/about');
    expect((await get('/en')).headers.get('location')).toBe('/');
    expect(log).toContain('/admin/login?setup=');
  });

  it('varsayılan dil değişince içerik ve adresler taşınır, eskileri yönlenir', async () => {
    const d = new Database(dbPath);
    const now = Math.floor(Date.now() / 1000);
    d.prepare('insert into sessions (token_hash, user_agent, expires_at) values (?, ?, ?)').run(createHash('sha256').update(token).digest('hex'), 'e2e', now + 86400);
    const id = d.prepare("insert into posts (status, published_at) values ('published', ?)").run(now - 60).lastInsertRowid;
    const tr = d.prepare("insert into post_translations (post_id, locale, title, slug, body, tags) values (?, ?, ?, ?, 'Text.', '[]')");
    tr.run(id, 'en', 'Hello world', 'hello');
    tr.run(id, 'tr', 'Merhaba dünya', 'merhaba');
    d.prepare("insert into media_items (category_id, kind, title, slug, note, status, consumed_at) values (1, 'film', 'Stalker', 'stalker-1979', 'Only in English.', 'done', ?)").run(now);
    d.close();
    expect((await get('/posts/hello')).status).toBe(200);
    expect((await get('/watched/stalker-1979')).status).toBe(200);
    // Uç noktalar yeniden yazılan adreste de kendi parametrelerini görür.
    expect(await text('/watched/rss.xml')).toContain('Stalker');
    expect(await text('/posts/hello.md')).toContain('# Hello world');

    expect((await makeDefault('xx')).status).toBe(400);
    const res = await makeDefault('tr');
    expect(res.status).toBe(200);
    expect((await res.json()).languages.map((l: { code: string; isDefault: boolean }) => [l.code, l.isDefault]).slice(0, 2)).toEqual([['tr', true], ['en', false]]);

    const home = await text('/');
    expect(home).toContain('<html lang="tr"');
    expect(home).toContain('href="/yazilar"');
    expect((await get('/yazilar/merhaba')).status).toBe(200);
    expect((await get('/en/posts/hello')).status).toBe(200);
    expect(await text('/en')).toContain('<html lang="en"');
    expect(await text('/en/posts/hello.md')).toContain('# Hello world');
    expect(await text('/en/watched/rss.xml')).toContain('Stalker');
    expect(await text('/izlediklerim/rss.xml')).toContain('Stalker');
    // Yalnızca eski varsayılan dilde yazılmış not, yeni varsayılan dilin sayfasında da görünür.
    expect(await text('/izlediklerim/stalker-1979')).toContain('Only in English.');

    const moved: Record<string, string> = { '/posts/hello': '/en/posts/hello', '/posts': '/en/posts', '/about': '/en/about', '/watched': '/en/watched', '/watched/stalker-1979': '/en/watched/stalker-1979', '/log.xml': '/en/log.xml', '/tr/yazilar/merhaba': '/yazilar/merhaba' };
    for (const [from, to] of Object.entries(moved)) {
      const r = await get(from);
      expect([r.status, r.headers.get('location')], from).toEqual([301, to]);
      expect((await get(to)).status, to).toBe(200);
    }
    expect((await get('/posts/hello?x=1')).headers.get('location')).toBe('/en/posts/hello?x=1');
    const sitemap = await text('/sitemap.xml');
    expect(sitemap).toContain(`<loc>${url}/yazilar/merhaba</loc>`);
    expect(sitemap).toContain(`hreflang="x-default" href="${url}/yazilar/merhaba"`);
  });

  it('geri değiştirilince adresler eski hâline döner', async () => {
    expect((await makeDefault('en')).status).toBe(200);
    expect(await text('/')).toContain('<html lang="en"');
    expect((await get('/posts/hello')).status).toBe(200);
    expect((await get('/en/posts/hello')).headers.get('location')).toBe('/posts/hello');
    expect((await get('/yazilar/merhaba')).headers.get('location')).toBe('/tr/yazilar/merhaba');
    const page = await (await admin('/admin/languages')).text();
    expect(page).toContain('data-locales="en tr"');
  });

  it('siteyle gelen diller açılınca sayfaları, adresleri ve akışları çalışır', async () => {
    const d = new Database(dbPath);
    // Yazı tipi indirmesi başlamasın diye Latin dışı diller panelden değil veritabanından açılır; İspanyolcayı panel açar
    // ve dil listesini tazeler.
    d.prepare("update languages set enabled = 1 where code in ('ar', 'ja', 'ko', 'th', 'zh-Hans')").run();
    const id = (d.prepare('select id from posts limit 1').get() as { id: number }).id;
    const tr = d.prepare("insert into post_translations (post_id, locale, title, slug, body, tags) values (?, ?, ?, ?, ?, ?)");
    tr.run(id, 'ja', '映画の夜', '映画の夜', '本文です。', '["映画"]');
    tr.run(id, 'ar', 'ليلة سينما', 'ليلة-سينما', 'نص.', '["سينما"]');
    d.close();
    expect((await admin('/api/admin/language', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: 'es', enabled: true }) })).status).toBe(200);

    for (const l of ['ar', 'ja', 'ko', 'th', 'zh-Hans']) {
      const home = await text(`/${l}`);
      expect(home, l).toContain(`<html lang="${l}" dir="${l === 'ar' ? 'rtl' : 'ltr'}"`);
      for (const p of ['posts', 'about', 'search', 'now', 'rss.xml', 'log.xml', 'watched']) expect((await get(`/${l}/${p}`)).status, `${l}/${p}`).toBe(200);
    }
    for (const p of ['articulos', 'sobre-mi', 'buscar', 'registro.xml', 'articulos/etiquetas']) expect((await get(`/es/${p}`)).status, p).toBe(200);
    expect((await get('/es/posts')).status).toBe(404);

    // Latin dışı adres: sayfası, etiketi, Markdown sürümü, dil karşılıkları ve site haritası aynı biçimde yazılır.
    const ja = `/ja/posts/${encodeURIComponent('映画の夜')}`;
    const html = await text(ja);
    expect(html).toContain('<h1');
    expect(html).toContain('映画の夜');
    expect(html).toContain(`<link rel="canonical" href="${url}${ja}"`);
    expect(html).toContain(`hreflang="ar" href="${url}/ar/posts/${encodeURIComponent('ليلة-سينما')}"`);
    expect(html).toContain(`href="/ja/posts/tag/${encodeURIComponent('映画')}"`);
    expect((await get(`/ja/posts/tag/${encodeURIComponent('映画')}`)).status).toBe(200);
    expect(await text(`/ja/posts/tag/${encodeURIComponent('映画')}/rss.xml`)).toContain('映画の夜');
    expect(await text(`${ja}.md`)).toContain('# 映画の夜');
    expect(await text('/sitemap.xml')).toContain(`<loc>${url}${ja}</loc>`);
  });
});
