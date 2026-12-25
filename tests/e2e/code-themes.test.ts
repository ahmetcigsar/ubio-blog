// Kod teması uçtan uca (src/themes/_starter): çizdiği sayfada sitenin CSS'i ve çerçevesi yoktur, çizmediği sayfa sitenin kendi
// görünümüyle ve temanın renkleriyle açılır; SEO, başlıklar ve betik ikisinde de aynıdır.
import { afterAll, describe, expect, inject, it } from 'vitest';

const url = inject('url');
const session = `panel_oturum=${inject('token')}`;
const admin = (p: string, init: RequestInit = {}, cookie = session) => fetch(url + p, { redirect: 'manual', ...init, headers: { cookie, origin: url, 'user-agent': 'Mozilla/5.0 (e2e)', ...init.headers } });
const visitor = async (p: string) => (await fetch(url + p, { headers: { 'user-agent': 'Mozilla/5.0 (e2e)', 'x-forwarded-for': '203.0.113.78' } })).text();
const activate = (id: string | null) => admin('/api/admin/themes', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id }) });
const sheets = (html: string) => [...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map((m) => m[1]!);
/** Sayfanın yüklediği bütün stiller tek metinde. */
const styles = async (html: string) => (await Promise.all(sheets(html).map(async (h) => (await fetch(new URL(h.replaceAll('&#38;', '&'), url))).text()))).join('\n') + [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n');
const ID = 'code:_starter';

afterAll(() => activate(null));

describe('kod teması', () => {
  it('önizleme yalnızca yöneticiye görünür', async () => {
    const start = await admin(`/api/admin/theme-preview?id=${encodeURIComponent(ID)}`);
    const preview = start.headers.get('set-cookie')!.split(';')[0]!;
    const html = await (await admin('/', {}, `${session}; ${preview}`)).text();
    expect(html).toContain('<div class="shell">');
    expect(html).toContain('class="admin-bakim admin-tema"');
    expect(await visitor('/')).toContain('site-head');
  });

  it('çizdiği sayfada yalnızca kendi görünümü vardır', async () => {
    expect((await activate(ID)).status).toBe(200);
    const home = await visitor('/');
    expect(home).toContain('<div class="shell">');
    expect(home.match(/<main id="icerik">/g)).toHaveLength(1);
    for (const own of ['site-head', 'site-foot', 'menu-sheet', 'class="tile', 'mona-sans']) expect(home, own).not.toContain(own);
    const css = await styles(home);
    expect(css).toContain('.shell{');
    expect(css).toContain('--bg:light-dark(#ffffff,#101010)');
    for (const own of ['.site-head', '.home.bento', '.foot-grid']) expect(css, own).not.toContain(own);
    // Belge ortaktır: başlık, asıl adres, yapısal veri, tarayıcı çubuğunun rengi, atlama bağlantısı.
    for (const shared of ['<link rel="canonical"', 'application/ld+json', 'property="og:image"', 'content="#101010"', 'class="skip"']) expect(home, shared).toContain(shared);
  });

  it('yazı sayfası metni ve yorumlarıyla temanın çerçevesindedir', async () => {
    const html = await visitor('/yazilar/gorunen');
    expect(html).toContain('<div class="shell">');
    expect(html).toMatch(/class="prose/);
    expect(html).toContain('id="yorumlar"');
    expect(await styles(html)).toContain('.prose .callout');
  });

  it('çizmediği sayfa sitenin görünümünde ve temanın renklerindedir', async () => {
    const html = await visitor('/iletisim');
    expect(html).toContain('site-head');
    expect(html).not.toContain('<div class="shell">');
    const css = await styles(html);
    expect(css).toContain('.site-head');
    expect(css).toContain('--bg:light-dark(#ffffff,#101010)');
    expect(css).not.toContain('.shell{');
  });

  it('panelde görünür, silinemez; kapatılınca iz bırakmaz', async () => {
    const panel = await (await admin('/admin/appearance?section=theme')).text();
    expect(panel).toContain('Starter');
    await activate(null);
    expect((await admin(`/api/admin/themes?id=${encodeURIComponent(ID)}`, { method: 'DELETE' })).status).toBe(400);
    expect((await activate('code:yok')).status).toBe(404);
    const html = await visitor('/');
    expect(html).toContain('site-head');
    expect(await styles(html)).not.toContain('light-dark(#ffffff,#101010)');
  });
});
