// Site ayarları (oturumla): hareket kaydı, yayın ve RSS, görünüm ve düzen (menü bağlantısı, duyuru, alt bilgi), simge,
// güvenilen yorumcu ve bakım/parolalı site kapısı.
import { createHash } from 'node:crypto';
import Database from 'better-sqlite3';
import { afterAll, describe, expect, inject, it } from 'vitest';

const url = inject('url');
const cookie = `panel_oturum=${inject('token')}`;
const origin = url;
const ua = { 'user-agent': 'Mozilla/5.0 (e2e)' };
const admin = (p: string, init: RequestInit = {}) => fetch(url + p, { redirect: 'manual', ...init, headers: { cookie, origin, ...ua, ...init.headers } });
const form = (fields: Record<string, string | Blob>) => {
  const body = new FormData();
  for (const [k, v] of Object.entries(fields)) body.append(k, v);
  return body;
};
const post = (p: string, fields: Record<string, string | Blob>) => admin(p, { method: 'POST', body: form(fields) });
const json = (p: string, body: unknown) => admin(p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
/** Oturumsuz ziyaretçi; her test kendi adresinden gelir (hız sınırı testleri birbirine karışmasın). */
const visitor = (p: string, init: RequestInit = {}, ip = '203.0.113.9') =>
  fetch(url + p, { redirect: 'manual', ...init, headers: { origin, ...ua, 'x-forwarded-for': ip, ...init.headers } });
const query = <T>(sql: string, ...args: unknown[]) => {
  const d = new Database(inject('dbPath'), { readonly: true });
  try {
    return d.prepare(sql).all(...args) as T[];
  } finally {
    d.close();
  }
};
/** Düzen formu menü işaretleriyle gönderilir; işaretsiz sayfa menüden çıkar. */
const MENU_ON = { intent: 'duzen', menu_posts: 'on', menu_about: 'on', menu_contact: 'on', menu_year: 'on', menu_links: 'on' };
/** Kimlik formunun zorunlu alanı: ad. */
const IDENTITY = { intent: 'kimlik', name: 'Ahmet' };
const OPEN = { intent: 'erisim', siteMode: 'open' };
const READING = { intent: 'yazilar', postsPerPage: '12', rssCount: '30', rssFull: 'tam' };

afterAll(async () => {
  // Site bir sonraki test dosyası için açık bırakılır.
  await post('/admin/site?section=access', OPEN);
  await post('/admin/site?section=layout', MENU_ON);
  await post('/admin/appearance?section=theme', { intent: 'gorunum' });
});

describe('Site ayarları', () => {
  it('bölümler açılır, eski adresler yeni yerlerine gider', async () => {
    for (const b of ['identity', 'layout', 'posts', 'access']) expect((await admin(`/admin/site?section=${b}`)).status).toBe(200);
    for (const b of ['theme', 'typefaces', 'sign-in']) expect((await admin(`/admin/appearance?section=${b}`)).status).toBe(200);
    for (const p of ['/admin/pages/about', '/admin/pages/privacy', '/admin/pages/contact']) expect((await admin(p)).status).toBe(200);
    const moved = { tercihler: '/admin/appearance?section=theme', appearance: '/admin/appearance?section=theme', 'sign-in': '/admin/appearance?section=sign-in', profil: '/admin/site?section=identity', okuma: '/admin/site?section=posts', publishing: '/admin/site?section=access', contact: '/admin/pages/contact', hakkimda: '/admin/pages/about', gizlilik: '/admin/pages/privacy', comments: '/admin/modules/comments' };
    for (const [old, to] of Object.entries(moved)) expect((await admin(`/admin/site?section=${old}`)).headers.get('location')).toBe(to);
  });

  it('kayıt hareket kaydına yazılır; RSS özet kipine geçer', async () => {
    expect((await post('/admin/site?section=posts', { ...READING, rssFull: 'ozet', rssCount: '5' })).status).toBe(303);
    expect(query<{ detail: string }>("select detail from audit_log where action = 'site-kaydet' order by id desc limit 1")[0]?.detail).toBe('Yazılar');
    const rss = await (await visitor('/rss.xml')).text();
    expect(rss).toContain('<description>');
    expect(rss).not.toContain('<content:encoded>');
    await post('/admin/site?section=posts', READING);
    expect(await (await visitor('/rss.xml')).text()).toContain('<content:encoded>');
  });

  it('giriş sayfasının tasarımı seçilir, önizlenir ve oturumsuz ziyaretçiye görünür', async () => {
    const SIGN_IN = { intent: 'giris', design: 'leaves', tone: 'sections', scheme: 'auto', title: '', motion: 'on' };
    const page = async () => (await visitor('/admin/login', {}, '203.0.113.77')).text();
    // Hiç kaydedilmemişse Sade tasarımın Şafak varyantı görünür.
    expect(await page()).toMatch(/data-tasarim="plain"[^>]*data-zemin="glow"/);
    // Önizleme kaydedilmemiş seçimi gösterir, kaydı değiştirmez, yalnızca oturumla açılır ve panelde çerçevelenebilir.
    const draft = `/admin/sign-in-preview?s=${encodeURIComponent(JSON.stringify({ design: 'mosaic', title: 'Taslak <b>' }))}`;
    const preview = await admin(draft);
    expect(preview.headers.get('content-security-policy')).toContain("frame-ancestors 'self'");
    const html = await preview.text();
    expect(html).toContain('data-tasarim="mosaic"');
    expect(html).toContain('Taslak &lt;b&gt;');
    expect((await visitor(draft)).status).toBe(302);
    expect(await page()).toContain('data-zemin="glow"');
    // Varsayılan, panelde ilk varyantla aynıdır.
    const first = /data-preset="([^"]*)" aria-pressed/.exec(await (await admin('/admin/appearance?section=sign-in')).text())![1]!;
    expect(JSON.parse(first.replaceAll('&quot;', '"').replaceAll('&#34;', '"'))).toMatchObject({ design: 'plain', tone: 'sections', scheme: 'light', corners: 'round', ground: 'glow' });
    try {
      expect((await post('/admin/appearance?section=sign-in', { ...SIGN_IN, design: 'plain', tone: 'read', scheme: 'dark', title: 'Hoş geldin' })).headers.get('location')).toBe('/admin/appearance?section=sign-in&saved=1');
      const plain = await page();
      expect(plain).toContain('data-tasarim="plain"');
      // Eski adıyla gönderilen bölüm rengi özel renk olarak saklanır.
      expect(plain).toContain('data-ton="custom"');
      // Bu veritabanında giriş yöntemi yoktur: sayfa kurulum adımındadır ve kendi başlığını korur. Kayıtlı başlık önizlemede görünür.
      expect(plain).not.toContain('Hoş geldin');
      expect(await (await admin('/admin/sign-in-preview')).text()).toContain('Hoş geldin');
      // Görseli olmayan "Fotoğraf" kaydedilmez; tanınmayan tasarım kayıtlıyı değiştirmez.
      expect(await (await post('/admin/appearance?section=sign-in', { ...SIGN_IN, design: 'photo' })).text()).toContain('Giriş sayfası için bir görsel seçin.');
      await post('/admin/appearance?section=sign-in', { ...SIGN_IN, design: 'yok' });
      expect(await page()).toContain('data-tasarim="plain"');
      // Kimlik, köşe ve zemin; ayarın kendisi başka tasarıma geçince de saklanır.
      await post('/admin/appearance?section=sign-in', { ...SIGN_IN, design: 'plain', ground: 'dots', brand: 'icon', corners: 'square', tone: 'custom', color: '#e07a1f' });
      const dotted = await page();
      expect(dotted).toContain('data-zemin="dots"');
      expect(dotted).toContain('data-kose="square"');
      expect(dotted).toContain('src="/favicon.svg');
      expect(dotted).toMatch(/style="--ozel-acik: #[0-9a-f]{6}; --ozel-koyu: #[0-9a-f]{6}"/);
      await post('/admin/appearance?section=sign-in', { ...SIGN_IN, leaf0: 'coffee', leaf1: 'writing', signature: 'Çiğdem' });
      const leaves = await page();
      expect(leaves).toContain('class="buhar"');
      expect(leaves).toContain('class="isaretler"');
      const settings = await (await admin('/admin/appearance?section=sign-in')).text();
      expect(settings).toMatch(/value="dots" checked/);
      // Varyantlar ada, metinlere ve görsellere dokunmaz.
      const presets = [...settings.matchAll(/data-preset="([^"]*)" aria-pressed/g)].map((m) => JSON.parse(m[1]!.replaceAll('&quot;', '"').replaceAll('&#34;', '"')) as Record<string, unknown>);
      expect(presets).toHaveLength(7);
      for (const p of presets) for (const own of ['brand', 'heading', 'title', 'note', 'signature', 'photos']) expect(p).not.toHaveProperty(own);
    } finally {
      await post('/admin/appearance?section=sign-in', { ...SIGN_IN, leaf0: 'writing', leaf1: 'film', signature: '', ground: 'flat', brand: 'host', corners: 'round', heading: 'default' });
    }
  });

  it('giriş sayfasındaki görseller ve yazılar: mozaik yalnızca açık sitede içerik gösterir, girişten gelen panel kapanışı oynatır', async () => {
    const SIGN_IN = { intent: 'giris', design: 'mosaic', tone: 'sections', scheme: 'auto', title: '', motion: 'on', live: 'on' };
    const page = async () => (await visitor('/admin/login', {}, '203.0.113.78')).text();
    const shape = new Blob(['<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"><rect width="40" height="30" fill="#345"/></svg>'], { type: 'image/svg+xml' });
    const { id } = (await (await post('/api/admin/image', { file: shape })).json()) as { id: string };
    const closing = async (referer: string) => (await (await admin('/admin', { headers: { Referer: `${url}${referer}` } })).text()).includes('yaprak-kapan');
    try {
      await post('/admin/appearance?section=sign-in', SIGN_IN);
      expect(await page()).toContain('class="karo-yazi"');
      await post('/admin/site?section=access', { ...OPEN, siteMode: 'maintenance' });
      const closed = await page();
      expect(closed).toContain('data-tasarim="mosaic"');
      expect(closed).not.toContain('class="karo-yazi"');
      expect(closed).not.toContain('class="karo-sayi"');
      await post('/admin/site?section=access', OPEN);
      await post('/admin/appearance?section=sign-in', { ...SIGN_IN, design: 'photo', photos: JSON.stringify([{ id, x: 20, y: 80 }]), photoStyle: 'frosted', side: 'left' });
      const photo = await page();
      expect(photo).toContain('data-tasarim="photo"');
      expect(photo).toContain('data-yan="left"');
      expect(photo).toContain('data-foto="frosted"');
      expect(photo).toContain('--odak: 20% 80%');
      // Ayar kancaları yalnızca paneldeki önizlemededir.
      expect(photo).not.toContain('data-ayar');
      expect(await (await admin('/admin/sign-in-preview')).text()).toContain('data-ayar="photos"');
      expect(photo).toContain(id);
      expect([await closing('/admin/login'), await closing('/admin/site')]).toEqual([true, false]);
    } finally {
      await post('/admin/site?section=access', OPEN);
      await post('/admin/appearance?section=sign-in', { ...SIGN_IN, design: 'leaves', photos: '[]', photoStyle: 'clear', side: 'right' });
    }
  });

  it('yazı tipleri kendi sekmesinde kaydedilir, tema kaydı onları değiştirmez', async () => {
    const stored = () => query<{ value: string }>("select value from settings where key = 'typography'")[0]?.value ?? '';
    const save = (typography: string) => post('/admin/appearance?section=typefaces', { intent: 'yazi-tipleri', typography });
    try {
      expect((await save(JSON.stringify({ head: { family: 'system', weight: 700, size: 110 } }))).headers.get('location')).toBe('/admin/appearance?section=typefaces&saved=1');
      const saved = stored();
      expect(saved).toContain('110');
      await post('/admin/appearance?section=theme', { intent: 'gorunum' });
      expect(stored()).toBe(saved);
      // Başlığın yazı tipi ziyaretçinin sayfasında alt başlıklara da geçer, metne geçmez.
      await save(JSON.stringify({ v: 2, head: { family: 'system' } }));
      const css = /<style data-yazi-tipleri>([\s\S]*?)<\/style>/.exec(await (await visitor('/')).text())?.[1];
      expect(css).toContain('--f-sub:system-ui');
      expect(css).not.toContain('--f-body');
      // Önizleme yalnızca oturumla açılır ve panelde çerçevelenebilir.
      const preview = await admin('/admin/typeface-preview');
      expect(preview.headers.get('content-security-policy')).toContain("frame-ancestors 'self'");
      expect(await preview.text()).toContain('data-rol="quote"');
      expect((await visitor('/admin/typeface-preview')).status).toBe(302);
      // Panelde hazır eşleşmeler ve adların çizimleri vardır.
      const page = await (await admin('/admin/appearance?section=typefaces')).text();
      expect(page.match(/data-pair="/g)).toHaveLength(12);
      // Arama alanı ilk bölümdedir ve listede bütün aileler görünür.
      expect(page).toMatch(/id="bolum-fonts"(?![^>]*\shidden)[\s\S]*?role="combobox"/);
      expect(page.match(/data-font="/g)!.length).toBeGreaterThan(150);
      const names = /href="([^"#]*names[^"#]*\.svg)#playfair-display"/.exec(page)![1]!;
      expect((await visitor(names)).headers.get('content-type')).toContain('image/svg+xml');
    } finally {
      await save('{}');
    }
    expect(stored()).not.toContain('110');
  });

  it('ad boş kaydedilemez', async () => {
    const html = await (await post('/admin/site?section=identity', { intent: 'kimlik', name: '' })).text();
    expect(html).toContain('Sitede görünen adı yazın.');
  });

  it('görünüm ve düzen: hatalı menü bağlantısı reddedilir; tema, bağlantı, duyuru ve alt bilgi sitede görünür', async () => {
    const bad = await (await post('/admin/site?section=layout', { ...MENU_ON, menuLinks: JSON.stringify([{ label: 'Kötü', url: 'javascript:alert(1)' }]) })).text();
    expect(bad).toContain('Menü bağlantısı için');
    expect((await post('/admin/appearance?section=theme', { intent: 'gorunum', theme: 'dark', accent: 'listen' })).status).toBe(303);
    const ok = await post('/admin/site?section=layout', {
      ...MENU_ON, menuLinks: JSON.stringify([{ names: { tr: 'Özgeçmiş' }, url: 'https://ornek.com/cv' }, { names: { tr: 'Gizli bağlantı' }, url: 'https://ornek.com/gizli', off: true }, { names: { tr: 'Aynı sekmede' }, url: 'https://ornek.com/ayni', newTab: false }]),
      announce_tr: 'Yeni dizi başladı', announceUrl: '/yazilar/gorunen', footer_tr: 'İstanbul’dan sevgiyle',
    });
    expect(ok.status).toBe(303);
    const home = await (await visitor('/')).text();
    expect(home).toMatch(/href="https:\/\/ornek\.com\/cv"[^>]*target="_blank"/);
    expect(home).not.toContain('Gizli bağlantı');
    expect(home).toMatch(/href="https:\/\/ornek\.com\/ayni"(?![^>]*target)/);
    expect(home).toContain('Yeni dizi başladı');
    expect(home).toContain('İstanbul’dan sevgiyle');
    expect(home).toContain('themeDefault = "dark"');
    expect(home).toContain('--c:var(--listen)');
    // Geçmiş bir son gün duyuruyu kaldırır.
    await post('/admin/site?section=layout', { ...MENU_ON, announce_tr: 'Yeni dizi başladı', announceUntil: '2020-01-01' });
    expect(await (await visitor('/')).text()).not.toContain('Yeni dizi başladı');
  });

  it('menü: ögelere verilen ad yalnızca menüde görünür; İletişim menüden çıkarılabilir; alanlar gönderilmezse kayıtlılar kalır', async () => {
    const menu = (p: string) => visitor(p).then((r) => r.text()).then((html) => html.match(/<nav class="site-nav"[\s\S]*?<\/nav>/)![0]);
    const { menu_contact: _, ...rest } = MENU_ON;
    expect((await post('/admin/site?section=layout', { ...rest, menuNames: JSON.stringify({ posts: { tr: 'Günlük' }, about: { tr: 'Ben kimim' } }) })).status).toBe(303);
    const nav = await menu('/');
    expect(nav).toContain('Günlük');
    expect(nav).toContain('Ben kimim');
    expect(nav).not.toContain('href="/iletisim"');
    expect((await visitor('/iletisim')).status).toBe(200);
    expect(await (await visitor('/yazilar')).text()).toContain('<title>Yazılar');
    await post('/admin/site?section=layout', MENU_ON);
    expect(await menu('/')).toContain('Günlük');
    await post('/admin/site?section=layout', { ...MENU_ON, menuNames: '{}', menuLinks: '[]' });
    const back = await menu('/');
    expect(back).not.toContain('Günlük');
    expect(back).toContain('href="/iletisim"');
  });

  it('menü: seçilen ikon ve renk üst menüde, telefon menüsünde ve alt bilgide görünür', async () => {
    const icon = { name: 'house', nodes: [['path', { d: 'M1 2h3' }]] };
    await post('/admin/site?section=layout', { ...MENU_ON, menuLooks: JSON.stringify({ posts: { tone: '#ffee00', icon }, about: { tone: 'watch' }, links: { icon: { name: 'kotu', nodes: [['script', {}]] } } }) });
    const home = await (await visitor('/')).text();
    expect(home.match(/<path d="M1 2h3"/g)).toHaveLength(3);
    expect(home).toMatch(/\.tone-xffee00\{--c:#[0-9a-f]{6}\}/);
    expect(home).toMatch(/<li data-key="posts" class="tone-xffee00">/);
    expect(home).toMatch(/<li data-key="about" class="tone-watch"><a[^>]*><span class="nav-dot"/);
    await post('/admin/site?section=layout', { ...MENU_ON, menuLooks: '{}' });
    expect(await (await visitor('/')).text()).not.toContain('M1 2h3');
  });

  it('özel renk okunaklı tona çevrilir; özel CSS sitenin adresinden gelir; yazı sayfasının parçaları kapanır', async () => {
    expect(await (await post('/admin/appearance?section=theme', { intent: 'gorunum', accent: 'custom', accentColor: 'kirmizi' })).text()).toContain('#3654f5');
    expect((await post('/admin/appearance?section=theme', { intent: 'gorunum', accent: 'custom', accentColor: '#ffcc00', customCss: '.prose { color: teal; }' })).status).toBe(303);
    const home = await (await visitor('/')).text();
    expect(home).toContain('--c:var(--own)');
    expect(home).not.toContain(':root{--own:#ffcc00}');
    const href = home.match(/href="(\/custom\.css\?v=[^"]+)"/)![1]!;
    // İkisi de sitenin derlenmiş stillerinden sonra gelmelidir; önce gelirlerse aynı ağırlıktaki kuralları ezemezler.
    const last = home.lastIndexOf('rel="stylesheet" href="/_astro/');
    expect(last).toBeGreaterThan(0);
    expect(home.indexOf('--c:var(--own)')).toBeGreaterThan(last);
    expect(home.indexOf('rel="stylesheet" href="/custom.css')).toBeGreaterThan(last);
    const css = await visitor(href);
    expect(css.headers.get('content-type')).toContain('text/css');
    expect(await css.text()).toBe('.prose { color: teal; }');
    expect(await (await admin('/admin')).text()).not.toContain('/custom.css');
    const slug = '/yazilar/gorunen';
    expect(await (await visitor(slug)).text()).toContain('post-share');
    await post('/admin/site?section=posts', { ...READING, postPage: '1', postToc: 'on' });
    expect(await (await visitor(slug)).text()).not.toContain('class="post-share"');
    await post('/admin/site?section=posts', { ...READING, postPage: '1', postToc: 'on', postRelated: 'on', postShare: 'on', postReadingTime: 'on' });
    await post('/admin/appearance?section=theme', { intent: 'gorunum', customCss: '' });
    expect(await (await visitor('/')).text()).not.toContain('/custom.css');
  });

  it('site simgesi yüklenir; sekme simgesi ve PNG simgeler ondan üretilir', async () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#7a35ea"/></svg>';
    const res = await post('/admin/site?section=identity', { ...IDENTITY, siteIcon: new File([svg], 'simge.svg', { type: 'image/svg+xml' }) });
    expect(res.status).toBe(303);
    const fav = await visitor('/favicon.svg');
    expect(await fav.text()).toBe(svg);
    expect(fav.headers.get('content-security-policy')).toContain("default-src 'none'");
    const png = await visitor('/icon-192.png');
    expect(png.headers.get('content-type')).toBe('image/png');
    expect((await png.arrayBuffer()).byteLength).toBeGreaterThan(100);
    expect(await (await visitor('/')).text()).toMatch(/\/favicon\.svg\?v=/);
    await post('/admin/site?section=identity', { ...IDENTITY, removeIcon: 'on' });
    expect(await (await visitor('/favicon.svg')).text()).not.toBe(svg);
  });
});

describe('yorum onayı', () => {
  const comment = (body: string, ip: string, email = 'dost@ornek.com') =>
    visitor('/yazilar/gorunen', { method: 'POST', body: form({ name: 'Dost', email, body }) }, ip);
  const statusOf = (body: string) => query<{ status: string }>('select status from comments where body = ?', body)[0]?.status;

  it('güvenilen yorumcu kapalıyken yorum onay bekler', async () => {
    expect((await comment('Kapalıyken yazdım.', '198.51.100.1')).status).toBe(303);
    expect(statusOf('Kapalıyken yazdım.')).toBe('pending');
  });

  it('açıkken onaylı yorumcunun yorumu yayımlanır; bağlantılı ya da yeni yorumcu onaya düşer', async () => {
    expect((await json('/api/admin/module', { key: 'comments', settings: { open: true, trust: true, maxLinks: 2, notify: true } })).status).toBe(200);
    await comment('Yine ben.', '198.51.100.2');
    await comment('Şuna bakın https://ornek.com', '198.51.100.3');
    await comment('Yeni biriyim.', '198.51.100.4', 'yeni@ornek.com');
    expect(statusOf('Yine ben.')).toBe('approved');
    expect(statusOf('Şuna bakın https://ornek.com')).toBe('pending');
    expect(statusOf('Yeni biriyim.')).toBe('pending');
  });

  it('bağlantı sınırı ayardan okunur', async () => {
    await json('/api/admin/module', { key: 'comments', settings: { trust: false, maxLinks: 0 } });
    await comment('Tek bağlantı www.ornek.com', '198.51.100.5', 'baska@ornek.com');
    expect(statusOf('Tek bağlantı www.ornek.com')).toBe('spam');
    await json('/api/admin/module', { key: 'comments', settings: { maxLinks: 2 } });
  });

  it('iletişim formu kapatılınca sayfada form olmaz ve gönderim kaydedilmez', async () => {
    await post('/admin/pages/contact', { contactForm: 'off', contactIntro_tr: 'Şimdilik sosyal medyadan.' });
    const html = await (await visitor('/iletisim')).text();
    expect(html).toContain('Şimdilik sosyal medyadan.');
    expect(html).not.toContain('name="body"');
    await visitor('/iletisim', { method: 'POST', body: form({ name: 'Biri', email: 'biri@ornek.com', body: 'Merhaba dünya' }) }, '198.51.100.6');
    expect(query('select id from messages where email = ?', 'biri@ornek.com')).toEqual([]);
    await post('/admin/pages/contact', { contactForm: 'on', notifyMessages: 'on' });
  });
});

/** Kapalı site: muaf adreslerin yalnızca kendisi açıktır; olmayan adreslerin sayfası da içerik göstermez. */
async function closedToVisitors(status: number) {
  for (const p of ['/saglikli-yasam', '/icon-dersleri', '/favicon.svgx', '/saglik/x']) expect((await visitor(p)).status, p).toBe(status);
  for (const p of ['/_astro/yok.js', '/api/v1/yok', '/api/admin/login/yok', '/admin/login/yok']) {
    const res = await visitor(p);
    expect(res.status, p).toBe(404);
    expect(res.headers.get('cache-control'), p).toBe('no-store');
    expect(await res.text(), p).not.toMatch(/Görünen yazı|<html/);
  }
}

describe('erişim', () => {
  it('bakım modunda ziyaretçi 503 alır; yönetici, panel ve simgeler açık kalır', async () => {
    expect((await json('/api/admin/maintenance', { page: { template: 'minimal', until: '' }, texts: { tr: { head: '', text: 'Yarın döneceğim.' } } })).status).toBe(200);
    expect((await post('/admin/site?section=access', { ...OPEN, siteMode: 'maintenance' })).status).toBe(303);
    const page = await visitor('/');
    expect(page.status).toBe(503);
    expect(page.headers.get('retry-after')).toBe('3600');
    expect(await page.text()).toContain('Yarın döneceğim.');
    for (const p of ['/favicon.svg', '/favicon.ico', '/icon-192.png', '/apple-touch-icon.png', '/manifest.webmanifest', '/saglik']) expect((await visitor(p)).status, p).toBe(200);
    await closedToVisitors(503);
    expect((await admin('/')).status).toBe(200);
    expect(query<{ action: string }>("select action from audit_log order by id desc limit 2").map((r) => r.action)).toContain('site-modu');
  });

  it('parolalı sitede parola olmadan açılmaz; doğru parola çerezle açar', async () => {
    const noPass = await (await post('/admin/site?section=access', { ...OPEN, siteMode: 'password' })).text();
    expect(noPass).toContain('Parolalı site için bir parola belirleyin.');
    expect((await post('/admin/site?section=access', { ...OPEN, siteMode: 'password', sitePassword: 'gizli-parola' })).status).toBe(303);
    expect((await visitor('/')).status).toBe(401);
    await closedToVisitors(401);
    const wrong = await visitor('/', { method: 'POST', body: form({ site_parola: 'yanlis-parola' }) }, '198.51.100.20');
    expect(wrong.status).toBe(401);
    expect(await wrong.text()).toContain('Parola yanlış.');
    const right = await visitor('/yazilar', { method: 'POST', body: form({ site_parola: 'gizli-parola' }) }, '198.51.100.21');
    expect(right.status).toBe(303);
    expect(right.headers.get('location')).toBe('/yazilar');
    const pass = right.headers.get('set-cookie')!.split(';')[0]!;
    const inside = await visitor('/yazilar', { headers: { cookie: pass } });
    expect(inside.status).toBe(200);
    // Parolayı geçen ziyaretçinin gördüğü sayfa aradaki önbellekte (Cloudflare) saklanmaz.
    expect(inside.headers.get('cache-control')).toBe('private, no-store');
    await post('/admin/site?section=access', OPEN);
    expect((await visitor('/yazilar')).headers.get('cache-control')).toContain('s-maxage=300');
    expect((await visitor('/')).status).toBe(200);
  });

  it('Bakım modu modülü siteyi kapatır; şablon, tahmini dönüş ve kendiliğinden açılma', async () => {
    const until = new Date(Date.now() + 2 * 3600_000).toISOString();
    expect((await json('/api/admin/maintenance', { page: { template: 'maximal', until, autoOpen: false }, texts: { tr: { head: 'Yeni yüz geliyor', text: 'Az kaldı.' } } })).status).toBe(200);
    const on = await (await json('/api/admin/module', { key: 'maintenance', enabled: true })).json();
    expect(on.modules.find((m: { key: string }) => m.key === 'maintenance').enabled).toBe(true);
    const page = await visitor('/yazilar', {}, '203.0.113.40');
    expect(page.status).toBe(503);
    expect(Number(page.headers.get('retry-after'))).toBeGreaterThan(7000);
    const html = await page.text();
    expect(html).toContain('Yeni yüz geliyor');
    // Maksimalist temanın dev rakamı dönüşe kalan saattir (iki saat sonrası için 2 ya da 1).
    expect(html).toMatch(/class="ghost tnum"[^>]*data-cd="H"/);
    expect(html).toContain(`data-until="${until}"`);
    // Panel önizlemesi kaydedilmemiş şablonu gösterir ve panelin çerçevesine izin verir.
    const preview = await admin(`/admin/maintenance-preview?s=${encodeURIComponent(JSON.stringify({ page: { template: 'maximal' }, head: 'Taslak başlık' }))}`);
    expect(preview.status).toBe(200);
    expect(preview.headers.get('content-security-policy')).toContain("frame-ancestors 'self'");
    const draft = await preview.text();
    expect(draft).toContain('Taslak başlık');
    // Maksimalist temanın dev rakamı dönüşe kalan saati gösterir ve sayaçla güncellenir.
    expect(draft).toMatch(/class="ghost tnum"[^>]*data-cd="H"/);
    expect((await visitor('/admin/maintenance-preview', {}, '203.0.113.41')).status).toBe(302);
    // Süresi geçmiş tahmini dönüş ve "kendiliğinden aç": site ilk istekte açılır.
    await json('/api/admin/maintenance', { page: { until: new Date(Date.now() - 60_000).toISOString(), autoOpen: true } });
    expect((await visitor('/yazilar', {}, '203.0.113.42')).status).toBe(200);
    const off = await (await json('/api/admin/module', { key: 'maintenance', enabled: false })).json();
    expect(off.modules.find((m: { key: string }) => m.key === 'maintenance').enabled).toBe(false);
  });

  it('önizleme bağlantısı bakım sürerken siteyi çerezle açar; yenilenince eskisi geçersizleşir', async () => {
    await json('/api/admin/maintenance', { page: { until: '', autoOpen: false } });
    await json('/api/admin/module', { key: 'maintenance', enabled: true });
    const { url: link } = await (await json('/api/admin/maintenance-link', { on: true })).json();
    const key = new URL(link).searchParams.get('bakim')!;
    expect(key.length).toBeGreaterThan(20);
    // Doğru anahtar: çerez verilir ve anahtar adresten silinir (diğer sorgular kalır).
    const open = await visitor(`/yazilar?sayfa=2&bakim=${key}`, {}, '203.0.113.50');
    expect(open.status).toBe(303);
    expect(open.headers.get('location')).toBe('/yazilar?sayfa=2');
    const pass = open.headers.get('set-cookie')!.split(';')[0]!;
    expect(pass).toMatch(/^bakim_onizleme=/);
    const inside = await visitor('/yazilar', { headers: { cookie: pass } }, '203.0.113.50');
    expect(inside.status).toBe(200);
    expect(inside.headers.get('cache-control')).toBe('private, no-store');
    // Yanlış anahtar çerez vermez; adres yine temizlenir.
    const wrong = await visitor('/?bakim=yanlis', {}, '203.0.113.51');
    expect(wrong.status).toBe(303);
    expect(wrong.headers.get('set-cookie')).toBeNull();
    expect((await visitor('/', {}, '203.0.113.51')).status).toBe(503);
    // Taslakların ?onizleme= bağlantısına dokunulmaz (bakım sayfası gelir, yönlendirme olmaz).
    expect((await visitor('/?onizleme=abc', {}, '203.0.113.52')).status).toBe(503);
    // Yenileme eski bağlantıyı ve çerezi geçersiz kılar; kapatınca bağlantı yok.
    await json('/api/admin/maintenance-link', { on: true });
    expect((await visitor('/yazilar', { headers: { cookie: pass } }, '203.0.113.50')).status).toBe(503);
    expect((await visitor(`/?bakim=${key}`, {}, '203.0.113.53')).headers.get('set-cookie')).toBeNull();
    expect((await (await json('/api/admin/maintenance-link', { on: false })).json()).url).toBeNull();
    await json('/api/admin/module', { key: 'maintenance', enabled: false });
    expect((await visitor('/', {}, '203.0.113.54')).status).toBe(200);
  });

  // Şeridin kendisi (betikte de aynı seçici geçtiği için öğeye bakılır).
  const STRIP = /<div[^>]*data-bakim-seridi/;
  it('bakım açıkken panelin üst çubuğunda uyarı, sitede yöneticiye rozet görünür; kapanınca ikisi de kalkar', async () => {
    await json('/api/admin/module', { key: 'maintenance', enabled: true });
    expect(await (await admin('/admin/posts')).text()).toMatch(STRIP);
    // Uyarı her sayfanın üst çubuğunda; "Bakımı bitir" düğmesi yalnızca Bakım modu sayfasında yok (orada kendi düğmesi var).
    expect(await (await admin('/admin')).text()).toMatch(STRIP);
    const page = await (await admin('/admin/modules/maintenance')).text();
    expect(page).toMatch(STRIP);
    expect(page).not.toMatch(/<button[^>]*data-bakim-ac/);
    expect(await (await admin('/admin/posts')).text()).toMatch(/<button[^>]*data-bakim-ac/);
    const site = await admin('/');
    expect(site.status).toBe(200);
    expect(await site.text()).toContain('class="admin-bakim"');
    await json('/api/admin/module', { key: 'maintenance', enabled: false });
    expect(await (await admin('/admin/posts')).text()).not.toMatch(STRIP);
    expect(await (await admin('/')).text()).not.toContain('class="admin-bakim"');
  });

  it('bakım teması özelleştirilir ve tek istekte gelir: renk, düzen, yazı tipi, profil görseli', async () => {
    const preview = async (page: Record<string, unknown>) =>
      (await admin(`/admin/maintenance-preview?s=${encodeURIComponent(JSON.stringify({ page }))}`)).text();
    // Varsayılan: cihazın yazı tipi (yazı tipi dosyası yok), dış stil ya da betik dosyası yok.
    const plain = await preview({ template: 'minimal', accent: 'watch', scheme: 'dark', font: 'system', avatar: false });
    expect(plain).not.toContain('@font-face');
    expect(plain).not.toMatch(/<link[^>]+stylesheet|<script[^>]+src=/);
    expect(plain).toContain('color-scheme:dark');
    expect(plain).toContain('--a:light-dark(#d4175f,#ff5c9b)');
    expect(plain).not.toContain('<img');
    expect(plain).not.toMatch(/filter:|backdrop-filter/);
    // Site yazı tipi seçilince @font-face gelir; seçilen renk düzeni sayfaya yazılır.
    const site = await preview({ template: 'maximal', scheme: 'light', font: 'site' });
    expect(site).toContain('@font-face');
    expect(site).toContain('color-scheme:light');
    // Kaldırılan temalar artık kabul edilmez: kayıt önceki şablonda kalır.
    for (const template of ['futuristic', 'matrix']) {
      const kept = await (await json('/api/admin/maintenance', { page: { template } })).json();
      expect(['minimal', 'maximal']).toContain(kept.page.template);
    }
    // Kayıt: bilinmeyen değerler varsayılana döner.
    const saved = await (await json('/api/admin/maintenance', { page: { accent: 'kahverengi', scheme: 'mor', font: 'site', avatar: false } })).json();
    expect(saved.page).toMatchObject({ accent: 'write', scheme: 'auto', font: 'site', avatar: false });
    await json('/api/admin/maintenance', { page: { font: 'system', avatar: true } });
  });

  it('minimalist temanın zaman çizgisi: gerçek başlangıç yazılır, önizlemedeki örnek başlangıç yazılmaz', async () => {
    const until = new Date(Date.now() + 3 * 3600_000).toISOString();
    const draft = await (await admin(`/admin/maintenance-preview?s=${encodeURIComponent(JSON.stringify({ page: { template: 'minimal', until } }))}`)).text();
    expect(draft).toContain('class="mk"');
    expect(draft).not.toContain('Başladı');
    await json('/api/admin/maintenance', { page: { template: 'minimal', until, autoOpen: false } });
    await json('/api/admin/module', { key: 'maintenance', enabled: true });
    const live = await (await visitor('/', {}, '203.0.113.60')).text();
    expect(live).toContain('Başladı');
    expect(live).toContain('Tahmini dönüş');
    await json('/api/admin/module', { key: 'maintenance', enabled: false });
    await json('/api/admin/maintenance', { page: { until: '' } });
  });

  it('konsol şablonu: içerik betiksiz de tam, renkler vurguyla uyumlu, komut satırı ve kod ayarlanabilir', async () => {
    const until = new Date(Date.now() + 26 * 3600_000).toISOString();
    const preview = async (page: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
      admin(`/admin/maintenance-preview?s=${encodeURIComponent(JSON.stringify({ page: { template: 'console', until, ...page }, ...extra }))}`);
    const res = await preview({ accent: 'write' }, { head: 'Kod <b>yazılıyor</b>' });
    const html = await res.text();
    // Başlık sunucudan tam metin olarak gelir ve kaçışlanır; kod parçalarından yalnızca ilki açıktır.
    expect(html).toContain('<bdi>Kod &lt;b&gt;yazılıyor&lt;/b&gt;</bdi>');
    expect(html.match(/<div class="sn"/g)?.length).toBe(3);
    expect(html.match(/<div class="sn" hidden/g)?.length).toBe(2);
    expect(html).toContain('site.ts');
    expect(html).toContain('data-cd="s"');
    // Mavi vurguda anahtar sözcükler pembe: metinlerin rengiyle karışmaz.
    expect(html).toContain('--kw:light-dark(#d4175f,#ff5c9b)');
    expect(html).not.toMatch(/filter:|<link[^>]+stylesheet|<script[^>]+src=/);
    // Satır içi betiklerin ikisi de önizlemenin CSP'sinde özetiyle izinlidir.
    const csp = res.headers.get('content-security-policy') ?? '';
    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!);
    expect(scripts).toHaveLength(2);
    for (const s of scripts) expect(csp).toContain(`sha256-${createHash('sha256').update(s).digest('base64')}`);
    // Dönüş bilinmiyorsa komutların listesi; komut satırı da kapalıysa terminal hiç çizilmez.
    const hacker = await (await preview({ until: '', consoleCode: 'hacker' })).text();
    expect(hacker).toContain('unlock.py');
    expect(hacker).toContain('data-run="status"');
    const bare = await (await preview({ until: '', consoleShell: false })).text();
    expect(bare).not.toMatch(/<aside|<form/);
    const saved = await (await json('/api/admin/maintenance', { page: { template: 'console', consoleCode: 'cobol', consoleShell: false } })).json();
    expect(saved.page).toMatchObject({ template: 'console', consoleCode: 'developer', consoleShell: false });
    await json('/api/admin/maintenance', { page: { template: 'minimal', consoleShell: true } });
  });

  it('kişiselleştirme: özel renk okunaklı tonlara çevrilir, parçalar gizlenir, düğme güvenli adresle görünür', async () => {
    const until = new Date(Date.now() + 26 * 3600_000).toISOString();
    const preview = async (page: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
      (await admin(`/admin/maintenance-preview?s=${encodeURIComponent(JSON.stringify({ page: { until, ...page }, ...extra }))}`)).text();
    // Sarı, açık düzende beyaz zeminde okunsun diye koyulaşır; koyu düzende olduğu gibi kalır.
    expect(await preview({ template: 'minimal', accent: 'custom', customColor: '#ffeb3b' })).toContain('--a:light-dark(#827500,#ffeb3b)');
    // Gizlenen parçalar sayfaya hiç yazılmaz.
    const hidden = await preview({ template: 'maximal', showCountdown: false, showProgress: false, showBack: false, showName: false });
    expect(hidden).not.toMatch(/data-cd="s"|class="bar"|Tahmini dönüş/);
    expect(hidden).toContain('<div class="who"></div>');
    // Düğme: yazı ve geçerli adres birlikteyse görünür; javascript: adresi kayıtta atılır.
    expect(await preview({ template: 'maximal', ctaUrl: 'https://instagram.com/ornek' }, { cta: 'Takip et' })).toContain('<a class="cta" href="https://instagram.com/ornek" rel="noopener">Takip et</a>');
    expect(await preview({ template: 'maximal', ctaUrl: '' }, { cta: 'Takip et' })).not.toContain('class="cta"');
    const bad = await (await json('/api/admin/maintenance', { page: { ctaUrl: 'javascript:alert(1)' }, texts: { tr: { cta: 'Tıkla' } } })).json();
    expect(bad.page.ctaUrl).toBe('');
    // Kaydedilen düğme ziyaretçi sayfasında da görünür.
    await json('/api/admin/maintenance', { page: { template: 'minimal', ctaUrl: 'mailto:merhaba@ornek.com', showName: true, showCountdown: true, showProgress: true, showBack: true, accent: 'write' }, texts: { tr: { cta: 'Bana yaz' } } });
    await json('/api/admin/module', { key: 'maintenance', enabled: true });
    expect(await (await visitor('/', {}, '203.0.113.70')).text()).toContain('href="mailto:merhaba@ornek.com" rel="noopener">Bana yaz</a>');
    await json('/api/admin/module', { key: 'maintenance', enabled: false });
    await json('/api/admin/maintenance', { page: { ctaUrl: '' }, texts: { tr: { cta: '' } } });
  });

  it('şablona özel ayarlar: büyük başlık, dev rakamın metni', async () => {
    const until = new Date(Date.now() + 26 * 3600_000).toISOString();
    const preview = async (page: Record<string, unknown>) =>
      (await admin(`/admin/maintenance-preview?s=${encodeURIComponent(JSON.stringify({ page: { until, ...page } }))}`)).text();
    expect(await preview({ template: 'minimal', minimalHead: 'large' })).toMatch(/<h1 class="lg">/);
    // Dev rakam: kendi metni en çok 3 karakter; kalan saat seçiliyken sayaçla güncellenir.
    const ghost = await preview({ template: 'maximal', maximalGhost: 'text', maximalGhostText: 'v2.0beta' });
    expect(ghost).toMatch(/<span class="ghost tnum g3" aria-hidden="true">v2\.<\/span>/);
    expect(await preview({ template: 'maximal', maximalGhost: 'hours' })).toMatch(/class="ghost tnum"[^>]*data-cd="H"/);
  });

  it('üst çubuk: arama, bildirimler, siteyi aç ve hesap menüsü her panel sayfasında; yan menüde tekrar edilmez', async () => {
    const html = await (await admin('/admin/posts/categories')).text();
    expect(html).toMatch(/<header data-ust-cubuk/);
    expect(html).toMatch(/aria-label="Bildirimler: \d+|aria-label="Bildirimler: yok"/);
    // Arama düğmeleri yalnızca üst çubukta (geniş ve dar ekran için iki tane), yan menüde yok.
    expect(html.match(/data-komut/g)?.length).toBe(2);
    // Hesap menüsü: çıkış formu tek yerde (yan menüde ve telefon menüsünde tekrar edilmez).
    expect(html).toMatch(/aria-label="Hesap: [^"]+"/);
    expect(html.match(/action="\/admin\/logout"/g)?.length).toBe(1);
  });
});
