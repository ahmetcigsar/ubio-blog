// Panelden eklenen sayfalar: kayıt ve çakışma, adres değişikliği, taslak önizlemesi, parola, alt sayfa, dil adresleri, liste
// işlemleri, çöp kutusu ve anahtarla ekleme (POST /api/v1/pages).
import Database from 'better-sqlite3';
import { afterAll, describe, expect, inject, it } from 'vitest';

const url = inject('url');
const cookie = `panel_oturum=${inject('token')}`;
const ua = { 'user-agent': 'Mozilla/5.0 (e2e)' };
const get = (p: string, init: RequestInit = {}) => fetch(url + p, { redirect: 'manual', ...init, headers: { ...ua, ...init.headers } });
const admin = (p: string, init: RequestInit = {}) => get(p, { ...init, headers: { cookie, origin: url, ...init.headers } });
const send = (method: string, p: string, body: unknown) => admin(p, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const save = async (body: Record<string, unknown>, id?: number) => {
  const res = await send('POST', `/api/admin/page${id ? `?id=${id}` : ''}`, body);
  return { status: res.status, json: await res.json() };
};
const query = <T>(sql: string, ...args: unknown[]) => {
  const d = new Database(inject('dbPath'), { readonly: true });
  try {
    return d.prepare(sql).all(...args) as T[];
  } finally {
    d.close();
  }
};
/** Anahtar oluşturmak kimliğin yeni doğrulanmış olmasını ister. */
const verify = (fresh: boolean) => {
  const d = new Database(inject('dbPath'));
  d.prepare('update sessions set verified_at = ?').run(fresh ? Math.floor(Date.now() / 1000) : null);
  d.close();
};
afterAll(() => verify(false));

describe('sayfalar', () => {
  it('panelden açılır, sitede görünür; adres değişince eski adres yönlenir', async () => {
    const made = await save({ status: 'published', texts: { tr: { slug: 'kullandiklarim', title: 'Kullandıklarım', body: '## Donanım\r\n\r\nBir **dizüstü**.' } } });
    expect(made.status).toBe(200);
    const id: number = made.json.id;
    const page = await get('/kullandiklarim');
    expect(page.status).toBe(200);
    const html = await page.text();
    expect(html).toContain('<strong>dizüstü</strong>');
    expect(html).toContain('"@type":"WebPage"');
    expect(query<{ body: string }>("select body from site_page_translations where page_id = ? and locale = 'tr'", id)[0]!.body).not.toContain('\r');
    expect(await (await get('/sitemap.xml')).text()).toContain('/kullandiklarim</loc>');
    expect(await (await get('/ara?q=dizüstü')).text()).toContain('/kullandiklarim');
    // Sitenin kendi adresi kabul edilmez.
    const clash = await save({ status: 'published', texts: { tr: { slug: 'yazilar', title: 'X' } } });
    expect([clash.status, clash.json.error]).toEqual([400, expect.stringContaining('sitenin kendi sayfalarından birinin adresi')]);
    const renamed = await save({ texts: { tr: { slug: 'araclar', title: 'Araçlar', body: 'Metin' } } }, id);
    expect(renamed.json.paths.tr).toBe('/araclar');
    const old = await get('/kullandiklarim');
    expect([old.status, old.headers.get('location')]).toEqual([301, '/araclar']);
    // Eski düzenleme adresi numaralı adrese gider; düzenleyici açılır.
    expect((await admin('/admin/pages/araclar')).headers.get('location')).toBe(`/admin/pages/${id}`);
    expect(await (await admin(`/admin/pages/${id}`)).text()).toContain('Araçlar');
  });

  it('arada değişen sayfanın üzerine yazılmaz', async () => {
    const { json } = await save({ texts: { tr: { title: 'Çakışma' } } });
    expect((await save({ base: '2020-01-01T00:00:00.000Z', texts: { tr: { title: 'Eski sekme' } } }, json.id)).status).toBe(409);
    expect((await save({ base: json.updatedAt, texts: { tr: { title: 'Aynı sekme' } } }, json.id)).status).toBe(200);
  });

  it('taslak yalnızca gizli bağlantıyla ve panelden görülür', async () => {
    const { json } = await save({ texts: { tr: { title: 'Gizli taslak', slug: 'gizli-taslak', body: 'Henüz bitmedi.' } } });
    expect((await get('/gizli-taslak')).status).toBe(404);
    expect((await admin('/gizli-taslak')).status).toBe(200);
    const { previewToken } = await (await send('PATCH', `/api/admin/page?id=${json.id}`, { action: 'preview', on: true })).json();
    const seen = await get(`/gizli-taslak?onizleme=${previewToken}`);
    expect(seen.status).toBe(200);
    expect(seen.headers.get('cache-control')).toContain('no-store');
    expect(await seen.text()).toContain('noindex');
    expect((await get('/gizli-taslak?onizleme=yanlis')).status).toBe(404);
    expect(await (await get('/sitemap.xml')).text()).not.toContain('gizli-taslak');
    await send('PATCH', `/api/admin/page?id=${json.id}`, { action: 'preview', on: false });
    expect((await get(`/gizli-taslak?onizleme=${previewToken}`)).status).toBe(404);
  });

  it('önizleme bağlantısından not bırakılır; bağlantısız ya da kapanınca bırakılamaz', async () => {
    const { json } = await save({ texts: { tr: { title: 'Notlu taslak', slug: 'notlu-taslak', body: 'Meşe tabla ve çelik ayaklar.\n\n- [x] Kesildi\n\n> [!DETAILS] Aletler\n> Testere.' } } });
    const { previewToken } = await (await send('PATCH', `/api/admin/page?id=${json.id}`, { action: 'preview', on: true })).json();
    const address = `/notlu-taslak?onizleme=${previewToken}`;
    const html = await (await get(address)).text();
    expect(html).toContain('class="task task-done"');
    expect(html).toMatch(/<details[^>]*><summary>Aletler/);
    const field = { ...Object.fromEntries([...html.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)"/g)].map((m) => [m[1]!, m[2]!])), quote: 'Meşe tabla', body: 'Ceviz de olur.', name: 'Ekin' };
    const post = (to: string) => get(to, { method: 'POST', headers: { origin: url, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(field).toString() });
    expect((await post(address)).status).toBeLessThan(400);
    await post('/notlu-taslak?onizleme=yanlis');
    const list = async () => (await (await admin(`/api/admin/draft-note?page=${json.id}`)).json()).items as { id: number; quote: string; name: string; resolved: boolean }[];
    const [note, ...rest] = await list();
    expect(rest).toEqual([]);
    expect(note).toMatchObject({ quote: 'Meşe tabla', body: 'Ceviz de olur.', name: 'Ekin', resolved: false });
    // Bağlantıyı bilenler birbirinin notunu görür; çözülen not sayfadan kalkar, panelde durur.
    expect((await get(`/api/admin/draft-note?page=${json.id}`)).status).not.toBe(200);
    expect(await (await get(address)).text()).toContain('Ceviz de olur.');
    await send('PATCH', `/api/admin/draft-note?id=${note!.id}`, { resolved: true });
    expect((await list())[0]!.resolved).toBe(true);
    expect(await (await get(address)).text()).not.toContain('Ceviz de olur.');
    await send('PATCH', `/api/admin/page?id=${json.id}`, { action: 'preview', on: false });
    await post(address);
    expect(await list()).toHaveLength(1);
    expect((await admin(`/api/admin/draft-note?id=${note!.id}`, { method: 'DELETE' })).status).toBe(204);
    expect(await list()).toEqual([]);
  });

  it('adı olan sürüm saklanır', async () => {
    const { json } = await save({ texts: { tr: { title: 'Sürümlü', slug: 'surumlu', body: 'İlk metin.' } } });
    const named = await send('PATCH', `/api/admin/page?id=${json.id}`, { action: 'name-version', locale: 'tr', name: 'İlk hâli', text: { title: 'Sürümlü', body: 'İlk metin.' } });
    expect(named.status).toBe(200);
    expect(query<{ label: string; body: string }>('select label, body from site_page_revisions where page_id = ?', json.id)).toContainEqual({ label: 'İlk hâli', body: 'İlk metin.' });
  });

  it('parolalı sayfanın metni parola girilmeden gönderilmez', async () => {
    const { json } = await save({ status: 'published', password: 'acil susam', texts: { tr: { title: 'Aile', slug: 'aile', body: 'Yalnızca bize.', excerpt: 'Gizli giriş.' } } });
    expect(JSON.stringify(json)).not.toContain('acil susam');
    const locked = await (await get('/aile')).text();
    expect(locked).not.toContain('Yalnızca bize.');
    expect(locked).not.toContain('Gizli giriş.');
    expect(locked).toContain('type="password"');
    expect(await (await get('/sitemap.xml')).text()).not.toContain('/aile<');
    expect(await (await get('/ara?q=Yalnızca bize')).text()).not.toContain('/aile"');
    const open = (password: string) => get('/aile', { method: 'POST', headers: { origin: url, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ password }).toString() });
    expect(await (await open('yanlis')).text()).not.toContain('Yalnızca bize.');
    const ok = await open('acil susam');
    const jar = ok.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
    expect(jar).not.toBe('');
    const page = await get('/aile', { headers: { cookie: jar } });
    expect(await page.text()).toContain('Yalnızca bize.');
    expect(page.headers.get('cache-control')).toMatch(/no-store|private/);
  });

  it('alt sayfa üst sayfanın altında açılır', async () => {
    const parent = await save({ status: 'published', texts: { tr: { title: 'Projeler', slug: 'projelerim', body: 'Liste.' } } });
    const child = await save({ status: 'published', parentId: parent.json.id, texts: { tr: { title: 'Pusula', slug: 'pusula', body: 'Bir uygulama.' } } });
    expect(child.json.paths.tr).toBe('/projelerim/pusula');
    expect(await (await get('/projelerim/pusula')).text()).toContain('Bir uygulama.');
    expect(await (await get('/projelerim')).text()).toContain('/projelerim/pusula');
    expect((await get('/pusula')).status).toBe(404);
    // Alt sayfası olan sayfa silinemez.
    expect((await send('PATCH', `/api/admin/page?id=${parent.json.id}`, { action: 'trash' })).status).toBe(400);
  });

  it('listeden topluca yayından kaldırılır, çöpe taşınır ve geri alınır', async () => {
    const { json } = await save({ status: 'published', texts: { tr: { title: 'Toplu', slug: 'toplu-sayfa', body: 'Metin.' } } });
    const bulk = async (action: string, restore: number[] = []) => (await (await send('POST', '/api/admin/pages', { action, ids: [json.id], restore })).json()) as { changed: number; rows: { id: number; state: string; inMenu: boolean }[] };
    const state = (r: Awaited<ReturnType<typeof bulk>>) => r.rows.find((x) => x.id === json.id)!;
    expect(state(await bulk('addMenu')).inMenu).toBe(true);
    expect(await (await get('/')).text()).toContain('href="/toplu-sayfa"');
    expect(state(await bulk('trash')).state).toBe('trash');
    expect((await get('/toplu-sayfa')).status).toBe(404);
    expect(await (await get('/')).text()).not.toContain('href="/toplu-sayfa"');
    expect(state(await bulk('undoTrash', [json.id])).state).toBe('published');
    expect((await get('/toplu-sayfa')).status).toBe(200);
    expect(state(await bulk('draft')).state).toBe('draft');
    expect((await get('/toplu-sayfa')).status).toBe(404);
    expect(await (await admin('/admin/pages')).text()).toContain('Toplu');
  });

  it('anahtarla sayfa eklenir', async () => {
    verify(true);
    const { secret } = await (await send('POST', '/api/admin/connections', { action: 'key-add', name: 'Sayfa betiği' })).json();
    const add = (body: unknown, key = secret) => get('/api/v1/pages', { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    expect((await add({ title: 'x' }, 'yanlis')).status).toBe(401);
    expect((await (await add({ title: 'x', kind: 'olmayan' })).json()).error).toContain('"kind" must be one of');
    expect((await add({ title: 'x', parent: 'olmayan-sayfa' })).status).toBe(400);
    const made = await add({ title: 'Betik sayfası', body: '## Soru?\n\nYanıt.', kind: 'faq', status: 'published', translations: { en: { title: 'Script page', body: 'Text.' } } });
    expect(made.status).toBe(201);
    expect(await made.json()).toMatchObject({ status: 'published', urls: { tr: `${url}/betik-sayfasi` } });
    expect(await (await get('/betik-sayfasi')).text()).toContain('"@type":"FAQPage"');
    const [key] = JSON.parse(query<{ value: string }>("select value from settings where key = 'apiKeys'")[0]!.value).filter((k: { name: string }) => k.name === 'Sayfa betiği');
    await send('POST', '/api/admin/connections', { action: 'key-remove', id: key.id });
  });
});
