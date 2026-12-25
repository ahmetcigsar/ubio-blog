// Stil temaları uçtan uca: panelden yükleme, yalnızca yöneticinin gördüğü önizleme, etkinleştirme, dosyaların sunumu ve silme.
import { afterAll, describe, expect, inject, it } from 'vitest';
import { zip } from '../../src/lib/server/zip';

const url = inject('url');
const session = `panel_oturum=${inject('token')}`;
const admin = (p: string, init: RequestInit = {}, cookie = session) => fetch(url + p, { redirect: 'manual', ...init, headers: { cookie, origin: url, 'user-agent': 'Mozilla/5.0 (e2e)', ...init.headers } });
const visitor = (p: string, cookie = '') => fetch(url + p, { redirect: 'manual', headers: { 'user-agent': 'Mozilla/5.0 (e2e)', 'x-forwarded-for': '203.0.113.77', ...(cookie ? { cookie } : {}) } });

const WEBP = Buffer.from('RIFF\x24\0\0\0WEBPVP8 ', 'latin1');
const pack = (css: string, version = '1.0') =>
  zip([
    { name: 'theme.json', data: JSON.stringify({ format: 1, id: 'deneme', name: 'Deneme', version, author: 'E2E', colors: { bg: ['#dfeee6', '#04140d'] } }) },
    { name: 'theme.css', data: css },
    { name: 'images/a.webp', data: WEBP },
  ]);
const upload = (data: Uint8Array, cookie = session) => {
  const body = new FormData();
  body.append('file', new Blob([new Uint8Array(data)], { type: 'application/zip' }), 'tema.zip');
  return admin('/api/admin/themes', { method: 'POST', body }, cookie);
};
const activate = (id: string | null) => admin('/api/admin/themes', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id }) });
/** Yanıt, depodaki kod temaları ayıklanmış listeyle: onların sayısı bu testleri ilgilendirmez. */
const uploaded = async (res: Response) => {
  const body = (await res.json()) as { themes: { builtIn: boolean }[] };
  return { ...body, themes: body.themes.filter((t) => !t.builtIn) };
};
const remove = () => admin('/api/admin/themes?id=deneme', { method: 'DELETE' });

afterAll(async () => {
  await activate(null);
  await remove();
});

describe('temalar', () => {
  it('temanın ana sayfa düzeni önce yöneticiye, etkinleşince herkese uygulanır', async () => {
    const theme = zip([{ name: 'theme.json', data: JSON.stringify({ format: 2, id: 'deneme', name: 'Deneme', version: '1.0', author: 'E2E', home: [{ block: 'lead', size: 'two-thirds' }, { block: 'posts', size: 'third' }, { block: 'topic', style: 'cards' }, { block: 'year' }] }) }]);
    expect((await upload(theme)).status).toBe(200);
    const preview = (await admin('/api/admin/theme-preview?id=deneme')).headers.get('set-cookie')!.split(';')[0]!;
    expect(await (await admin('/', {}, `${session}; ${preview}`)).text()).toContain('home-blocks');
    const before = await (await visitor('/')).text();
    expect(before).toContain('home bento');
    expect(before).not.toContain('home-blocks');
    expect(await (await admin('/admin/site?section=layout')).text()).not.toContain('name="topic_tr_0"');

    expect((await activate('deneme')).status).toBe(200);
    const html = await (await visitor('/')).text();
    expect([...html.matchAll(/data-block="(\w+)"/g)].map((m) => m[1])).toEqual(expect.arrayContaining(['lead', 'year']));
    expect(html).not.toContain('home bento');
    // Profil bloğu yokken de sayfanın tek bir ana başlığı vardır.
    expect(html.match(/<h1/g)).toHaveLength(1);
    const layout = await (await admin('/admin/site?section=layout')).text();
    expect(layout).toContain('name="topic_tr_0"');
    expect(layout).not.toContain('name="tile_0"');
    await activate(null);
    await remove();
  });

  it('oturumsuz ve başka siteden istek reddedilir', async () => {
    expect((await upload(pack(''), 'x=1')).status).toBe(401);
    expect((await visitor('/api/admin/theme-preview?id=deneme')).status).toBe(401);
    const body = new FormData();
    body.append('file', new Blob([new Uint8Array(pack(''))]), 'tema.zip');
    expect((await admin('/api/admin/themes', { method: 'POST', body, headers: { origin: 'https://kotu.test' } })).status).toBe(403);
  });

  it('başlangıç paketi indirilir ve olduğu gibi yüklenebilir', async () => {
    expect((await visitor('/api/admin/theme-starter')).status).toBe(401);
    const res = await admin('/api/admin/theme-starter');
    expect(res.headers.get('content-type')).toBe('application/zip');
    expect(await (await upload(new Uint8Array(await res.arrayBuffer()))).json()).toMatchObject({ name: 'Starter', warnings: [] });
    expect((await admin('/api/admin/themes?id=starter', { method: 'DELETE' })).status).toBe(200);
  });

  it('dışarıya bağlanan tema yüklenmez, hatası yerini söyler', async () => {
    const res = await upload(pack('.a{}\n.b{background:url(https://kotu.test/x)}'));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain('kotu.test');
    expect((await upload(Buffer.from('zip değil'))).status).toBe(400);
  });

  it('yüklenen tema önce yalnızca yöneticiye görünür, etkinleşince herkese', async () => {
    const res = await upload(pack('.tile{background:url(images/a.webp)}'));
    expect(res.status).toBe(200);
    expect(await uploaded(res)).toMatchObject({ name: 'Deneme', replaced: false, warnings: [], themes: [{ id: 'deneme', active: false }] });
    expect(await (await visitor('/')).text()).not.toContain('/theme-files/');

    const start = await admin('/api/admin/theme-preview?id=deneme');
    expect([start.status, start.headers.get('location')]).toEqual([302, '/']);
    const preview = start.headers.get('set-cookie')!.split(';')[0]!;
    const seen = await admin('/', {}, `${session}; ${preview}`);
    expect(seen.headers.get('cache-control')).toContain('no-store');
    const html = await seen.text();
    expect(html).toContain('/theme-files/deneme/');
    expect(html).toContain('class="admin-bakim admin-tema"');
    // Çerez tek başına, oturumsuz bir işe yaramaz.
    expect(await (await visitor('/', preview)).text()).not.toContain('/theme-files/');
    // Bitirince gelinen sayfaya dönülür; başka bir siteye yönlendirilmez.
    expect((await admin('/api/admin/theme-preview', { headers: { referer: `${url}/yazilar` } })).headers.get('location')).toBe('/yazilar');
    for (const referer of ['https://kotu.test/x', `${url}//kotu.test`]) expect((await admin('/api/admin/theme-preview', { headers: { referer } })).headers.get('location')).toBe('/');

    expect((await activate('deneme')).status).toBe(200);
    const home = await (await visitor('/')).text();
    const css = home.match(/rel="stylesheet" href="(\/theme-files\/[^"]+)"/)![1]!;
    expect(home.indexOf(`rel="stylesheet" href="${css}"`)).toBeGreaterThan(home.lastIndexOf('rel="stylesheet" href="/_astro/'));
    expect(home).toContain('content="#dfeee6"');
    expect(home).not.toContain('admin-tema"');

    const style = await visitor(css);
    expect(style.headers.get('content-type')).toContain('text/css');
    expect(style.headers.get('cache-control')).toContain('immutable');
    expect(await style.text()).toContain('--bg:light-dark(#dfeee6,#04140d)');
    const image = await visitor(new URL('images/a.webp', url + css).pathname);
    expect(image.headers.get('content-type')).toBe('image/webp');
    expect(Buffer.from(await image.arrayBuffer()).equals(WEBP)).toBe(true);
    expect((await visitor(css.replace('theme.css', 'theme.json'))).status).toBe(404);
  });

  it('güncellenen tema yeni adresten gelir; etkin tema silinmez, panel temadan etkilenmez', async () => {
    const before = (await (await visitor('/')).text()).match(/\/theme-files\/[^"]+\.css/)![0];
    expect(await uploaded(await upload(pack('.tile{color:red}', '1.1')))).toMatchObject({ replaced: true, themes: [{ version: '1.1', active: true }] });
    const after = (await (await visitor('/')).text()).match(/\/theme-files\/[^"]+\.css/)![0];
    expect(after).not.toBe(before);
    expect((await visitor(before)).headers.get('cache-control')).toBe('public, max-age=60');

    const panel = await (await admin('/admin/appearance?section=theme')).text();
    expect(panel).toContain('Deneme');
    expect(panel).not.toContain('rel="stylesheet" href="/theme-files/');
    expect((await remove()).status).toBe(400);
    expect((await activate('yok')).status).toBe(404);
    expect((await activate(null)).status).toBe(200);
    expect(await uploaded(await remove())).toEqual({ themes: [] });
    expect(await (await visitor('/')).text()).not.toContain('/theme-files/');
    expect((await visitor(after)).status).toBe(404);
  });
});
