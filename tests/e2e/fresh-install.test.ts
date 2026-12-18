// Yeni kurulum: boş veritabanıyla açılan site İngilizcedir; varsayılan dil panelden değişince adresler taşınır ve eskileri
// yönlenir. Diğer testlerin sunucusundan ayrı, kendi veritabanıyla çalışan ikinci bir sunucu kullanılır.
import { createHash, randomBytes } from 'node:crypto';
import Database from 'better-sqlite3';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startFresh, type FreshServer } from './fresh-server';

const token = randomBytes(24).toString('base64url');
let site: FreshServer;
let url = '';
let dbPath = '';

const ua = { 'user-agent': 'Mozilla/5.0 (e2e)' };
const get = (p: string) => fetch(url + p, { redirect: 'manual', headers: ua });
const text = async (p: string) => (await get(p)).text();
const admin = (p: string, init: RequestInit = {}) => fetch(url + p, { redirect: 'manual', ...init, headers: { ...ua, cookie: `panel_oturum=${token}`, origin: url, ...init.headers } });
const makeDefault = (code: string) => admin('/api/admin/language', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ default: code }) });

beforeAll(async () => {
  site = await startFresh({ TURNSTILE_OFF: '1' });
  ({ url, dbPath } = site);
});
afterAll(() => site?.stop());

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
    expect(site.log()).toContain('/admin/setup?token=');
  });

  it('varsayılan dil değişince içerik ve adresler taşınır, eskileri yönlenir', async () => {
    const d = new Database(dbPath);
    const now = Math.floor(Date.now() / 1000);
    // Sihirbaz bitmiş sayılır (kendisi setup-wizard.test.ts'te denenir).
    d.prepare("update settings set value = '{\"done\":4}' where key = 'setup'").run();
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

// Burada durur: Cloudflare'in yerel ortamında bütün istekler tek adresten gelir ve yorum sınırı (10 dakikada 5) diğer
// yorum testleriyle birlikte dolardı. Bu sunucunun sayacı ayrıdır.
describe('listelere yorum', () => {
  it('kapalı listede form yoktur ve gönderim kaydedilmez; açılınca soru ve onaylanan yorum görünür', async () => {
    const json = { 'content-type': 'application/json' };
    const base = (await get('/lists')).status === 200 ? '/lists' : '/listeler';
    const save = async (extra: object, id?: number) =>
      (await (await admin(`/api/admin/list${id ? `?id=${id}` : ''}`, { method: 'POST', headers: json, body: JSON.stringify({ title: 'Best films', items: [], published: true, ...extra }) })).json()) as { id: number; slug: string };
    const { id, slug } = await save({});
    const page = `${base}/${slug}`;
    const send = (body: string) => {
      const form = new FormData();
      form.append('name', 'Reader');
      form.append('body', body);
      return fetch(url + page, { method: 'POST', body: form, redirect: 'manual', headers: { ...ua, origin: url } });
    };
    const saved = () => {
      const d = new Database(dbPath, { readonly: true });
      try {
        return d.prepare('select id, body, status from comments where list_id = ?').all(id) as { id: number; body: string; status: string }[];
      } finally {
        d.close();
      }
    };
    expect(await text(page)).not.toContain('id="yorum-yaz"');
    await send('While closed');
    expect(saved()).toEqual([]);
    await save({ commentsOpen: true, prompt: 'What would be on your list?' }, id);
    expect(await text(page)).toMatch(/What would be on your list\?[\s\S]*id="yorum-yaz"/);
    const res = await send('Stalker, surely.');
    expect([res.status, res.headers.get('location')]).toEqual([303, `${page}?yorum=ok#yorum-yaz`]);
    expect(saved()).toMatchObject([{ body: 'Stalker, surely.', status: 'pending' }]);
    expect(await text(page)).not.toContain('Stalker, surely.');
    expect(await (await admin('/admin/inbox')).text()).toContain('Best films');
    expect((await admin('/api/admin/inbox', { method: 'POST', headers: json, body: JSON.stringify({ type: 'comment', id: saved()[0]!.id, action: 'approve' }) })).ok).toBe(true);
    expect(await text(page)).toContain('Stalker, surely.');
    await admin(`/api/admin/list?id=${id}`, { method: 'DELETE' });
    expect(saved()).toEqual([]);
  });
});
