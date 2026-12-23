// Panelden kurulan bağlantılar ve ayarlar, derlenmiş sitede: API anahtarıyla yazı ve kayıt ekleme, webhook, yedekten dönme
// koşulu, özel CSS, yorum modülü, saklama ve oturum süreleri, bağlantı günleri, istatistik, yazı içe aktarma.
import Database from 'better-sqlite3';
import { createHmac } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, describe, expect, inject, it } from 'vitest';

const url = inject('url');
const cookie = `panel_oturum=${inject('token')}`;
const ua = { 'user-agent': 'Mozilla/5.0 (e2e)' };
const admin = (p: string, init: RequestInit = {}) => fetch(url + p, { redirect: 'manual', ...init, headers: { cookie, origin: url, ...ua, ...init.headers } });
const post = (p: string, fields: Record<string, string | Blob>) => {
  const body = new FormData();
  for (const [k, v] of Object.entries(fields)) body.append(k, v);
  return admin(p, { method: 'POST', body });
};
const json = (p: string, body: unknown, headers: Record<string, string> = {}) => admin(p, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
const visitor = (p: string, init: RequestInit = {}) => fetch(url + p, { redirect: 'manual', ...init, headers: { ...ua, 'x-forwarded-for': '203.0.113.77', ...init.headers } });
/** Dışarıdaki araç: çerez ve köken göndermez. */
const api = (p: string, key: string, body: unknown) => fetch(url + p, { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: typeof body === 'string' ? body : JSON.stringify(body) });
const sql = (text: string, ...args: unknown[]) => {
  const d = new Database(inject('dbPath'));
  try {
    const q = d.prepare(text);
    return q.reader ? (q.all(...args) as any[]) : (q.run(...args), []);
  } finally {
    d.close();
  }
};
const verify = (fresh = true) => sql('update sessions set verified_at = ?', fresh ? Math.floor(Date.now() / 1000) : null);

const got: { headers: Record<string, unknown>; body: string }[] = [];
const receiver = createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c)).on('end', () => {
    got.push({ headers: req.headers, body });
    res.end('ok');
  });
}).listen(0, '127.0.0.1');
afterAll(() => {
  receiver.close();
  verify(false);
});

describe('Webhook ve API', () => {
  it('kimlik taze değilken anahtar verilmez', async () => {
    verify(false);
    expect((await json('/api/admin/connections', { action: 'key-add', name: 'x' })).status).toBe(403);
  });

  it('API ile indirme dosyasına yeni sürüm yüklenir: güncel olur, bağlantı aynı kalır; yeni dosya açılamaz', async () => {
    verify();
    const { secret: key } = await (await json('/api/admin/connections', { action: 'key-add', name: 'Derleme' })).json();
    const put = await admin('/api/admin/download-file?name=arac.txt&visibility=public', { method: 'PUT', headers: { 'content-type': 'application/octet-stream' }, body: 'bir' });
    const { id } = (await put.json()) as { id: number };
    // 1 MB'lık API gövde sınırından büyük: yükleme ucunun kendi sınırı vardır.
    const body = new Uint8Array(1_500_000).fill(7);
    const send = (file: string, token: string, q = '?name=arac-2.bin&label=2.0&note=Yeni') => fetch(`${url}/api/v1/downloads/${file}/versions${q}`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/octet-stream' }, body });
    // Geçerli anahtarı olmayan isteğin büyük gövdesi, içeriğine bakılmadan reddedilir.
    expect((await send('arac', 'yanlis')).status).toBe(413);
    expect((await api('/api/v1/downloads/arac/versions?name=a.txt', 'yanlis', {})).status).toBe(401);
    expect((await send('olmayan', key)).status).toBe(404);
    expect((await send('arac', key, '')).status).toBe(400);
    const res = await send('arac', key);
    expect(res.status).toBe(201);
    const made = await res.json();
    expect(made).toMatchObject({ id, label: '2.0', fileName: 'arac-2.bin', size: body.length });
    expect(made.url).toContain('/indirilenler/arac');
    const page = await (await visitor('/indirilenler/arac')).text();
    expect(page).toContain(`/api/download/arac/${made.version}`);
    expect(page).toContain('arac-2.bin');
  });

  it('API yazı ekler; webhook imzalı gelir; silinen anahtar geçmez', async () => {
    verify();
    const { secret } = await (await json('/api/admin/connections', { action: 'webhook-add', url: `http://127.0.0.1:${(receiver.address() as AddressInfo).port}/`, events: ['post.published'] })).json();
    const { secret: key } = await (await json('/api/admin/connections', { action: 'key-add', name: 'Betik' })).json();

    expect((await api('/api/v1/posts', 'yanlis', { title: 'x' })).status).toBe(401);
    const bad = await api('/api/v1/posts', key, { title: 'x', status: 'yayında' });
    expect([bad.status, (await bad.json()).error]).toEqual([400, '"status" must be one of: draft, published.']);
    // Form gövdesinden büyük (64 KB üstü) metin de geçer.
    const made = await api('/api/v1/posts', key, { title: 'Betikten gelen', body: 'Uzun metin. '.repeat(12_000), status: 'published', tags: ['betik'] });
    expect(made.status).toBe(201);
    const out = await made.json();
    expect(out).toMatchObject({ status: 'published', urls: { tr: `${url}/yazilar/betikten-gelen` } });
    expect((await visitor('/yazilar/betikten-gelen')).status).toBe(200);

    // Örnek yazılar da (göçten sonra eklendikleri için) ilk kez yayında görülür ve bildirilir; bizimki bir kez gelmeli.
    const mine = () => got.filter((g) => JSON.parse(g.body).data.id === out.id);
    await expect.poll(() => mine().length, { timeout: 15_000 }).toBe(1);
    const [hit] = mine();
    expect(JSON.parse(hit!.body)).toMatchObject({ event: 'post.published', data: { title: 'Betikten gelen' } });
    expect(hit!.headers['x-webhook-signature']).toBe(`sha256=${createHmac('sha256', secret).update(hit!.body).digest('hex')}`);

    const page = await (await admin('/admin/system?section=connections')).text();
    expect(page).toContain('Betik');
    expect(page).not.toContain(key);
    for (const [name, action] of [['webhooks', 'webhook-remove'], ['apiKeys', 'key-remove']] as const)
      for (const x of JSON.parse(sql('select value from settings where key = ?', name)[0].value)) await json('/api/admin/connections', { action, id: x.id });
    expect((await api('/api/v1/posts', key, { title: 'x' })).status).toBe(401);
  });
});

describe('ayarlar', () => {
  it('özel CSS ziyaretçi sayfasına girer, panele girmez', async () => {
    expect((await post('/admin/appearance?section=theme', { intent: 'gorunum', accent: 'custom', accentColor: '#0a7d5c', customCss: '.prose { letter-spacing: 1px }' })).status).toBe(303);
    const html = await (await visitor('/')).text();
    const href = html.match(/href="(\/custom\.css\?v=[^"]+)"/)![1]!;
    const css = await visitor(href);
    expect([css.headers.get('content-type'), await css.text()]).toEqual(['text/css; charset=utf-8', '.prose { letter-spacing: 1px }']);
    expect(await (await admin('/admin/site')).text()).not.toContain('/custom.css');
    await post('/admin/appearance?section=theme', { intent: 'gorunum', customCss: '' });
    expect(await (await visitor('/')).text()).not.toContain('/custom.css');
  });

  it('yorum modülü kapanınca yorumlar ve form kalkar', async () => {
    expect(await (await visitor('/yazilar/gorunen')).text()).toContain('İlk yorum.');
    await json('/api/admin/module', { key: 'comments', enabled: false });
    expect(await (await visitor('/yazilar/gorunen')).text()).not.toContain('İlk yorum.');
    await json('/api/admin/module', { key: 'comments', enabled: true });
    expect(await (await visitor('/yazilar/gorunen')).text()).toContain('İlk yorum.');
  });

  it('saklama ve oturum süreleri kaydedilir', async () => {
    verify();
    expect((await json('/api/admin/system', { action: 'retention', data: { spam: '12' } })).status).toBe(200);
    expect((await post('/admin/security', { intent: 'oturum-suresi', gun: '90', bos: '30' })).status).toBe(303);
    expect(sql("select key, value from settings where key in ('keep_spam', 'sessionDays', 'sessionIdleDays') order by key").map((r) => r.value)).toEqual(['12', '90', '30']);
    expect((await admin('/admin/system?section=backup')).status).toBe(200);
  });

  it('yönlendiren site ve aramalar istatistikte görünür', async () => {
    const beacon = (body: unknown) => visitor('/api/olay', { method: 'POST', headers: { origin: url }, body: JSON.stringify(body) });
    await beacon({ t: 'v', p: '/yazilar/gorunen', r: 'haber.ornek.com' });
    await beacon({ t: 's', p: '/ara', q: 'bulunmayan sozcuk' });
    const html = await (await admin('/admin/stats?section=sources')).text();
    expect(html).toContain('haber.ornek.com');
    expect(html).toContain('bulunmayan sozcuk');
  });

  it('şu anda sitede olanlar: aynı kişi bir sayılır, ayrılan düşer, yönetici ve bot sayılmaz', async () => {
    const phone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) Mobile/15E148';
    const beacon = (t: string, p: string, ip: string, agent = ua['user-agent']) =>
      visitor('/api/olay', { method: 'POST', headers: { origin: url, 'x-forwarded-for': ip, 'user-agent': agent }, body: JSON.stringify({ t, p }) });
    const live = async () => (await admin('/api/admin/live')).json();
    expect((await visitor('/api/admin/live')).status).toBe(401);
    expect(await live()).toMatchObject({ total: 0, phones: 0, pages: [], more: 0 });
    // Aynı kişi iki sekmede: bir kişi, son açtığı sayfada.
    await beacon('l', '/', '203.0.113.81');
    await beacon('l', '/yazilar/gorunen', '203.0.113.81');
    await beacon('l', '/yazilar/gorunen', '203.0.113.82', phone);
    await beacon('l', '/uydurma-adres', '203.0.113.83');
    await beacon('l', '/', '203.0.113.84', 'Googlebot/2.1');
    await admin('/api/olay', { method: 'POST', body: JSON.stringify({ t: 'l', p: '/' }) });
    const now = await live();
    expect(now).toMatchObject({ total: 2, phones: 1, more: 0 });
    expect(now.pages).toHaveLength(1);
    expect(now.pages[0]).toMatchObject({ path: '/yazilar/gorunen', n: 2 });
    // Önceki sayfadan geç gelen "ayrıldı" yeni sayfadaki ziyaretçiyi düşürmez.
    await beacon('x', '/', '203.0.113.81');
    expect((await live()).total).toBe(2);
    await beacon('x', '/yazilar/gorunen', '203.0.113.81');
    await beacon('x', '/yazilar/gorunen', '203.0.113.82', phone);
    expect((await live()).total).toBe(0);
    expect(await (await admin('/admin/stats')).text()).toContain('id="h-anlik"');
  });

  it('yazı içe aktarılır, eski adresi yeni yazıya gider', async () => {
    const file = new File(['---\ntitle: Taşınan yazı\ndate: 2020-05-01\naliases: ["/2020/05/eski-yazi/"]\n---\nMerhaba.'], 'tasinan.md', { type: 'text/markdown' });
    const done = await post('/admin/posts/import', { file });
    expect([200, 303]).toContain(done.status);
    expect((await visitor('/yazilar/tasinan')).status).toBe(200);
    const old = await visitor('/2020/05/eski-yazi');
    expect([old.status, old.headers.get('location')]).toEqual([301, '/yazilar/tasinan']);
  });

  it('geri yükleme taze kimlik ister ve bozuk dosyayı geri çevirir', async () => {
    verify(false);
    expect((await admin('/api/admin/backup', { method: 'POST', body: 'x' })).status).toBe(403);
    verify();
    expect((await admin('/api/admin/backup', { method: 'POST', headers: { 'content-type': 'application/gzip' }, body: 'bu bir yedek değil' })).status).toBe(400);
    expect((await visitor('/yazilar/gorunen')).status).toBe(200);
  });
});
