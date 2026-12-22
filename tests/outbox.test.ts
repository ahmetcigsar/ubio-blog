// Yayın olayları: webhook, Bluesky ve Mastodon paylaşımı, giden webmention; API anahtarları. Gerçek istek gönderilmez.
import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.hoisted(() => (process.env.SITE_URL = 'https://blog.example'));
import './setup';
import { createHmac } from 'node:crypto';
import { eq } from 'drizzle-orm';

const pages = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('../src/lib/server/safe-fetch', async (real) => ({ ...(await real<object>()), safeGet: pages.get, safePost: pages.post }));

import { db, schema } from '../src/db';
import { createApiKey, deleteApiKey, hasApiKey, listApiKeys, requireApiKey } from '../src/lib/server/api-keys';
import { postSnapshot, savePost } from '../src/lib/server/admin';
import { getSettings } from '../src/lib/server/content';
import { saveKeys } from '../src/lib/server/keys';
import { saveModule } from '../src/lib/server/modules';
import { detectPublished, emit, failedSends, outboxTick, outgoingLinks, webmentionEndpointOf } from '../src/lib/server/outbox';
import { htmlTags } from '../src/lib/server/html-tags';
import { readSource, targetPost, verify } from '../src/lib/server/webmention';
import { clip } from '../src/lib/server/syndicate';
import { addWebhook, listWebhooks, removeWebhook } from '../src/lib/server/webhooks';

const { outbox, posts } = schema;
const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};
const publish = (title: string, more: Record<string, string> = {}) => savePost(form({ title_tr: title, body_tr: 'Metin', status: 'published', ...more }), null);
const rows = () => db.select().from(outbox).all();
/** Bekleyenlerin vaktini getirir. */
const due = () => db.update(outbox).set({ dueAt: new Date(0) }).where(eq(outbox.status, 'pending')).run();

let calls: { url: string; init: RequestInit; json: any }[] = [];
let answer: (url: string) => Response = () => new Response('{}');
beforeEach(() => {
  db.delete(outbox).run();
  for (const w of listWebhooks()) removeWebhook(w.id);
  calls = [];
  answer = () => new Response('{}');
  pages.get.mockReset();
  pages.post.mockReset();
  vi.stubGlobal('fetch', async (url: string | URL, init: RequestInit = {}) => {
    calls.push({ url: String(url), init, json: typeof init.body === 'string' ? JSON.parse(init.body) : null });
    return answer(String(url));
  });
});

describe('webhook', () => {
  it('yazı yayımlanınca imzalı olay bir kez gider; yeniden yayımlanınca gitmez', async () => {
    const { secret } = addWebhook({ url: 'http://n8n:5678/hook', events: ['post.published'] });
    const id = await publish('Webhook yazısı', { excerpt_tr: 'Özet', title_en: 'Hook post', body_en: 'Text' });
    await outboxTick();
    const [call] = calls.filter((c) => c.url === 'http://n8n:5678/hook');
    expect(call!.json).toMatchObject({ event: 'post.published', data: { id, title: 'Webhook yazısı', excerpt: 'Özet', url: 'https://blog.example/yazilar/webhook-yazisi', translations: { en: { title: 'Hook post' } } } });
    expect((call!.init.headers as Record<string, string>)['X-Webhook-Signature']).toBe(`sha256=${createHmac('sha256', secret).update(call!.init.body as string).digest('hex')}`);
    expect(getSettings().webhooks).not.toContain(secret);
    db.update(posts).set({ status: 'draft' }).where(eq(posts.id, id)).run();
    await outboxTick();
    db.update(posts).set({ status: 'published' }).where(eq(posts.id, id)).run();
    await outboxTick();
    expect(calls).toHaveLength(1);
  });

  it('taslak ve günü gelmemiş yazı olay üretmez', async () => {
    addWebhook({ url: 'https://h.example/', events: ['post.published'] });
    await savePost(form({ title_tr: 'Taslak', status: 'draft' }), null);
    const later = await publish('Yarın', { publishedAt: '2099-01-01T09:00' });
    await outboxTick();
    expect(calls).toHaveLength(0);
    expect(detectPublished(new Date('2099-01-02'))).toEqual([later]);
  });

  it('ulaşılamayan adres artan aralıklarla beş kez denenir; biten kayıtta kişisel bilgi kalmaz', async () => {
    const { id } = addWebhook({ url: 'https://h.example/', events: ['subscriber.confirmed'] });
    answer = () => new Response('', { status: 500 });
    emit('comment.created', { name: 'kimse dinlemiyor' });
    emit('subscriber.confirmed', { email: 'a@b.example' });
    const before = Date.now();
    await outboxTick();
    expect(rows()).toMatchObject([{ status: 'pending', attempts: 1 }]);
    expect(rows()[0]!.dueAt.getTime()).toBeGreaterThan(before + 4 * 60_000);
    for (let i = 0; i < 6; i++) {
      due();
      await outboxTick();
    }
    expect(calls).toHaveLength(5);
    expect(rows()).toMatchObject([{ status: 'failed', attempts: 5, payload: { hook: id, event: 'subscriber.confirmed' } }]);
    expect(JSON.stringify(rows())).not.toContain('a@b.example');
    expect(failedSends()).toBe(1);
  });

  it('eksik bilgi kabul edilmez', () => {
    expect(() => addWebhook({ url: 'ftp://a', events: ['post.published'] })).toThrow();
    expect(() => addWebhook({ url: 'https://a.example', events: ['yok'] })).toThrow();
  });
});

describe('paylaşım', () => {
  it('yalnızca istenen yazı, on dakika sonra her ağda bir kez paylaşılır', async () => {
    saveKeys('bluesky', { BLUESKY_HANDLE: '@ben.bsky.social', BLUESKY_APP_PASSWORD: 'abcd-efgh' });
    saveKeys('mastodon', { MASTODON_URL: 'https://m.example/', MASTODON_TOKEN: 'belirtec' });
    answer = (url) => Response.json(url.includes('createSession') ? { accessJwt: 'jwt', did: 'did:plc:1', handle: 'ben.bsky.social' } : url.includes('createRecord') ? { uri: 'at://did:plc:1/app.bsky.feed.post/abc' } : { url: 'https://m.example/@ben/1' });
    await publish('Paylaşılmayan');
    const id = await publish('Paylaşılan', { excerpt_tr: 'Kısa özet', syndicate: 'on' });
    await outboxTick();
    expect(calls).toHaveLength(0);
    expect(postSnapshot(id)!.shares.map((s) => [s.network, s.state])).toEqual([['Bluesky', 'pending'], ['Mastodon', 'pending']]);
    due();
    await outboxTick();
    await outboxTick();
    expect(calls.map((c) => new URL(c.url).pathname)).toEqual(['/xrpc/com.atproto.server.createSession', '/xrpc/com.atproto.repo.createRecord', '/api/v1/statuses']);
    expect(calls[0]!.json.identifier).toBe('ben.bsky.social');
    expect(calls[1]!.json.record).toMatchObject({ text: 'Kısa özet', embed: { external: { uri: 'https://blog.example/yazilar/paylasilan', title: 'Paylaşılan' } } });
    expect(calls[2]!.json).toMatchObject({ status: 'Paylaşılan\n\nKısa özet\n\nhttps://blog.example/yazilar/paylasilan', language: 'tr' });
    expect(postSnapshot(id)!.shares.map((s) => s.url)).toEqual(['https://bsky.app/profile/ben.bsky.social/post/abc', 'https://m.example/@ben/1']);
  });

  it('bekleme sırasında taslağa alınan ya da paylaşımı kapatılan yazı paylaşılmaz; sonradan açılan paylaşılır', async () => {
    const a = await publish('Vazgeçilen', { syndicate: 'on' });
    const b = await publish('Kapatılan', { syndicate: 'on' });
    await outboxTick();
    db.update(posts).set({ status: 'draft' }).where(eq(posts.id, a)).run();
    db.update(posts).set({ syndicate: false }).where(eq(posts.id, b)).run();
    due();
    await outboxTick();
    expect(calls).toHaveLength(0);
    db.delete(outbox).run();
    await savePost(form({ title_tr: 'Kapatılan', body_tr: 'Metin', status: 'published', syndicate: 'on' }), b);
    expect(rows().map((r) => r.kind)).toEqual(['bluesky', 'mastodon']);
  });

  it('metin harf harf kısaltılır, sunucu adresi denetlenir', () => {
    expect(clip('👩‍👩‍👧 aile', 3)).toBe('👩‍👩‍👧…');
    expect(() => saveKeys('mastodon', { MASTODON_URL: 'm.example' })).toThrow();
  });
});

describe('giden webmention', () => {
  it('metindeki dış bağlantılar bulunur; kod ve kendi sitemiz sayılmaz', () => {
    expect(outgoingLinks('[a](https://a.example/x_(y)), https://b.example/z. ve [biz](https://blog.example/k) `https://kod.example` (https://c.example)\n```\nhttps://d.example\n```')).toEqual(['https://a.example/x_(y)', 'https://b.example/z', 'https://c.example/']);
  });

  it('adres önce başlıkta, sonra sayfada aranır', () => {
    const at = (link: string | null, body: string) => webmentionEndpointOf({ url: 'https://a.example/p/1', link, body });
    expect(at('<https://x.example>; rel="preload", </wm>; rel="webmention other"', '')).toBe('https://a.example/wm');
    expect(at(null, '<!-- <link rel="webmention" href="/yorum"> --><a href=/a rel="nofollow webmention">x</a><link rel="webmention" href="/b">')).toBe('https://a.example/a');
    expect(at(null, '<link rel="webmention" href="">')).toBe('https://a.example/p/1');
    expect(at(null, '<link rel="not-webmention" href="/c">')).toBeNull();
  });

  it('yayımlanınca bağlantı verilen site bilgilendirilir', async () => {
    saveModule('webmention', { enabled: true });
    pages.get.mockImplementation(async (url: string) => ({ url, status: 200, contentType: 'text/html', link: url.includes('a.example') ? '</wm>; rel=webmention' : null, body: '' }));
    pages.post.mockResolvedValue(202);
    const id = await publish('Bahseden', { body_tr: 'Bkz. https://a.example/yazi ve https://b.example' });
    await outboxTick();
    expect(pages.get).not.toHaveBeenCalled();
    due();
    await outboxTick();
    expect(pages.post.mock.calls.map((c) => c.slice(0, 2))).toEqual([['https://a.example/wm', { source: 'https://blog.example/yazilar/bahseden', target: 'https://a.example/yazi' }]]);
    expect(rows().filter((r) => r.kind === 'webmention').map((r) => r.status)).toEqual(['done', 'done']);
    // Gelen bahsetmenin hedefi sitenin kendi dilindeki adresiyle bulunur.
    expect(targetPost('https://blog.example/yazilar/bahseden')).toEqual({ postId: id, locale: 'tr' });
    expect(targetPost('https://blog.example/hakkimda')).toBeNull();
    for (const bad of ['50%', '%ZZ', '%25ZZ', '%E0%A4']) expect(targetPost(`https://blog.example/yazilar/${bad}`)).toBeNull();
  });

  it('onaylanmış bir bahsetmenin metni değişirse yeniden onay bekler', async () => {
    saveModule('webmention', { enabled: true });
    await publish('Bahsedilen');
    const target = 'https://blog.example/yazilar/bahsedilen';
    const post = targetPost(target)!;
    const source = 'https://kaynak.example/yazi';
    const page = (title: string) => ({ url: source, status: 200, contentType: 'text/html', link: null, body: `<title>${title}</title><a href="${target}">bağlantı</a>` });
    const mention = () => db.select().from(schema.comments).where(eq(schema.comments.source, source)).get()!;
    pages.get.mockResolvedValue(page('İlk başlık'));
    await verify(source, target, post, '203.0.113.7');
    db.update(schema.comments).set({ status: 'approved' }).where(eq(schema.comments.id, mention().id)).run();
    // Aynı metinle yeniden gönderim onayı bozmaz.
    await verify(source, target, post, '203.0.113.7');
    expect(mention().status).toBe('approved');
    pages.get.mockResolvedValue(page('Bambaşka bir metin'));
    await verify(source, target, post, '203.0.113.7');
    expect([mention().status, mention().body]).toEqual(['pending', 'Bambaşka bir metin —']);
  });
});

describe('başka sitelerin HTML’i', () => {
  const target = 'https://blog.example/yazilar/x';
  const read = (html: string) => readSource(html, new Set([target]), 'https://kaynak.example/yazi');

  it('bağlantı, yazan, başlık ve özet okunur', () => {
    const h = `<!doctype html><title>Başlık</title><META content="Özet &amp; daha" name=description><meta property='og:site_name' content='Site'>
      <a class="p-author h-card" href="/"><img alt=">"><span class="p-name">Ayşe</span></a><h1 class="p-name">Yazı</h1><a rel=x HREF = '${target}'>b</a>`;
    expect(read(h)).toEqual({ linked: true, author: 'Ayşe', title: 'Başlık', summary: 'Özet &amp; daha' });
    expect(read('<h1 class="entry p-name">Yazı</h1><div class="e-content">Bir <b>iki</b></div>')).toEqual({ linked: false, author: 'Yazı', title: undefined, summary: 'Bir <b>iki</b>' });
    expect(read('<meta property="og:site_name" content="Site">').author).toBe('Site');
  });

  it('yorumdaki ve betikteki bağlantı sayılmaz; bozuk adres ve yarım etiket hata vermez', () => {
    expect(read(`<!-- <a href="${target}">x</a> --><script>"<a href='${target}'>"</script>`).linked).toBe(false);
    expect(read(`<a href="http://[">x</a> 1 < 2 <a href=${target}>x</a><a href="yarım`).linked).toBe(true);
    expect([...htmlTags('</P><br/><a =b c=d c=e>')].map((x) => [x.name, x.close, [...x.attrs]])).toEqual([['p', true, []], ['br', false, []], ['a', false, [['=b', ''], ['c', 'd']]]]);
  });

  it('1 MB’lık kötü niyetli sayfalar sunucuyu kilitlemez', () => {
    const link = `<a href="${target}">x</a>`;
    const parts = ['<a ', '<a<', '<', '<!--', '<!-->', '<title', '<title>', '<meta property="og:site_name" ', '<meta property="og:site_name">', 'class="p-name" ', '<b class="p-author">', '<b class="p-name">', '<b class="e-content">', '<script>', '<script></script>', '<a href="', "<a b='c'", '<a b ', ' ', '</', '<i></u>'];
    for (const part of parts) {
      const body = link + part.repeat(Math.ceil(1_000_000 / part.length));
      const at = performance.now();
      read(body);
      webmentionEndpointOf({ url: 'https://a.example/', link: null, body });
      expect(performance.now() - at, part).toBeLessThan(2000);
    }
    const spaces = `<a${' '.repeat(1_000_000)}`;
    const at = performance.now();
    read(spaces + 'b' + spaces);
    expect(performance.now() - at).toBeLessThan(2000);
  });
});

describe('API anahtarı', () => {
  const request = (key?: string) => new Request('https://blog.example/api/v1/posts', { method: 'POST', headers: key ? { authorization: `Bearer ${key}` } : {} });
  it('yalnızca özeti saklanır; silinen anahtar geçmez', () => {
    const key = createApiKey(' Telefon ');
    expect(getSettings().apiKeys).not.toContain(key);
    expect(hasApiKey(request(key))).toBe(true);
    expect(requireApiKey(request(key), { ip: '1.1.1.1' }, 'posts').name).toBe('Telefon');
    expect(listApiKeys()[0]!.lastUsedAt).not.toBeNull();
    expect(() => requireApiKey(request('key_yanlis'), { ip: '1.1.1.1' }, 'posts')).toThrow(/API key/);
    expect(() => requireApiKey(request(), { ip: '1.1.1.1' }, 'posts')).toThrow();
    deleteApiKey(listApiKeys()[0]!.id);
    expect(hasApiKey(request(key))).toBe(false);
    expect(() => createApiKey('')).toThrow();
  });
});
