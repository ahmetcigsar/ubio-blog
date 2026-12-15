// İşletim ve güvenlik: sağlık denetimi, yönetim API'lerinin oturum koruması, boyutu bildirilmeyen gövde,
// başlıkla IP taklidi, yeni sayfalar (serbest sayfa, seriler, bülten arşivi, webmention) ve kayıt çöp kutusu.
import { readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import Database from 'better-sqlite3';
import { describe, expect, inject, it } from 'vitest';

const url = inject('url');
const cookie = `panel_oturum=${inject('token')}`;
const origin = url;
const ua = { 'user-agent': 'Mozilla/5.0 (e2e)' };
const get = (p: string, init: RequestInit = {}) => fetch(url + p, { redirect: 'manual', ...init, headers: { ...ua, ...init.headers } });
const admin = (p: string, init: RequestInit = {}) => get(p, { ...init, headers: { cookie, origin, ...init.headers } });
const form = (fields: Record<string, string>) => {
  const body = new FormData();
  for (const [k, v] of Object.entries(fields)) body.append(k, v);
  return body;
};
const query = <T>(sql: string, ...args: unknown[]) => {
  const d = new Database(inject('dbPath'), { readonly: true });
  try {
    return d.prepare(sql).all(...args) as T[];
  } finally {
    d.close();
  }
};

/** src/pages/api/admin altındaki bütün rotalar (giriş uçları hariç). */
function adminRoutes() {
  const root = join(process.cwd(), 'src/pages/api/admin');
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const f of readdirSync(dir)) {
      const full = join(dir, f);
      if (statSync(full).isDirectory()) walk(full);
      else if (f.endsWith('.ts')) out.push(`/api/admin/${relative(root, full).replace(/\.ts$/, '').replace(/\[[^\]]+\]/g, '1')}`);
    }
  };
  walk(root);
  return out.filter((p) => !p.startsWith('/api/admin/login/') && !p.startsWith('/api/admin/text/'));
}

describe('işletim', () => {
  it('sağlık denetimi veritabanını ve diski yoklar', async () => {
    const res = await get('/saglik');
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toMatchObject({ ok: true, db: true, disk: true });
  });

  it('yönetim API’lerinin hiçbiri oturumsuz yanıt vermez', async () => {
    const routes = adminRoutes();
    expect(routes.length).toBeGreaterThan(20);
    for (const p of routes) {
      for (const method of ['GET', 'POST']) {
        const res = await get(p, { method, headers: { origin, 'content-type': 'application/json' }, body: method === 'POST' ? '{}' : undefined });
        expect(res.status, `${method} ${p}`).toBe(401);
      }
    }
  });

  it('oturumsuz istekte boyutu bildirilmeyen gövde reddedilir', async () => {
    const body = new ReadableStream({ start: (c) => (c.enqueue(new TextEncoder().encode('name=x')), c.close()) });
    const res = await get('/iletisim', { method: 'POST', body, headers: { origin, 'content-type': 'application/x-www-form-urlencoded' }, duplex: 'half' } as RequestInit);
    expect(res.status).toBe(411);
  });

  it('başka siteden gönderilen form reddedilir; sitenin kendi kökeni kabul edilir', async () => {
    const post = (headers: Record<string, string>) => get('/iletisim', { method: 'POST', body: 'name=x', headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers } });
    expect((await post({ origin: 'https://kotu.example' })).status).toBe(403);
    // İsteğin sunucuda göründüğü adres (localhost) sitenin adresi değildir.
    expect((await post({ origin: origin.replace('127.0.0.1', 'localhost') })).status).toBe(403);
    expect((await post({ 'sec-fetch-site': 'cross-site' })).status).toBe(403);
    expect((await post({ origin })).status).not.toBe(403);
    expect((await post({ 'sec-fetch-site': 'same-origin' })).status).not.toBe(403);
  });

  it('CSP satır içi betiklere özetle izin verir, unsafe-inline ve olay özniteliklerine izin vermez', async () => {
    const { createHash } = await import('node:crypto');
    for (const p of ['/', '/yazilar/gorunen', '/admin/pages']) {
      const res = p.startsWith('/admin') ? await admin(p) : await get(p);
      const csp = res.headers.get('content-security-policy') ?? '';
      const html = await res.text();
      const scriptSrc = /script-src ([^;]+)/.exec(csp)?.[1] ?? '';
      expect(scriptSrc, p).not.toContain("'unsafe-inline'");
      expect(csp).toContain("script-src-attr 'none'");
      for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
        if (/\bsrc\s*=/i.test(m[1]!)) continue;
        expect(scriptSrc, `${p}: ${m[2]!.slice(0, 40)}`).toContain(`'sha256-${createHash('sha256').update(m[2]!).digest('base64')}'`);
      }
      expect(html).not.toMatch(/\son(click|submit|load|error)="/);
    }
  });

  it('dışarıdan gelen cf-connecting-ip başlığına güvenilmez', async () => {
    // Test sunucusuna yerelden bağlanılır: X-Forwarded-For'un sağdaki girdisi alınır, Cloudflare başlığı yok sayılır.
    const res = await get('/saglik', { headers: { 'cf-connecting-ip': '1.2.3.4', 'x-forwarded-for': '203.0.113.50' } });
    expect(res.status).toBe(200);
  });
});

describe('yeni sayfalar', () => {
  it('serbest sayfa panelden açılır, sitede görünür; adres değişince eski adres yönlenir', async () => {
    const made = await admin('/admin/pages/new', { method: 'POST', body: form({ intent: 'kaydet', slug: 'kullandiklarim', title_tr: 'Kullandıklarım', body_tr: '## Donanım\r\n\r\nBir **dizüstü**.' }) });
    expect(made.status).toBe(303);
    const page = await get('/kullandiklarim');
    expect(page.status).toBe(200);
    const html = await page.text();
    expect(html).toContain('<strong>dizüstü</strong>');
    expect(query<{ body: string }>("select body from pages where key = 'sayfa:kullandiklarim'")[0]!.body).not.toContain('\r');
    expect(await (await get('/sitemap.xml')).text()).toContain('/kullandiklarim</loc>');
    // Kategoriyle ya da sitenin kendi adresiyle çakışan adres kabul edilmez.
    const clash = await (await admin('/admin/pages/new', { method: 'POST', body: form({ intent: 'kaydet', slug: 'yazilar', title_tr: 'X' }) })).text();
    expect(clash).toContain('sitenin kendi sayfalarından birinin adresi');
    const renamed = await admin('/admin/pages/kullandiklarim', { method: 'POST', body: form({ intent: 'kaydet', slug: 'araclar', title_tr: 'Araçlar', body_tr: 'Metin' }) });
    expect(renamed.headers.get('location')).toContain('/admin/pages/araclar');
    const old = await get('/kullandiklarim');
    expect(old.status).toBe(301);
    expect(old.headers.get('location')).toBe('/araclar');
  });

  it('seriler sayfası açılır; bülten arşivi ve webmention kapalıyken yoktur', async () => {
    expect((await get('/yazilar/seriler')).status).toBe(200);
    expect((await get('/bulten')).status).toBe(404);
    const wm = await get('/api/webmention', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'source=https://ornek.com/a&target=' + encodeURIComponent(`${url}/yazilar/gorunen`) });
    expect(wm.status).toBe(404);
  });

  it('kategori RSS akışı yalnızca o kategorinin kayıtlarını taşır', async () => {
    const res = await get('/izlediklerim/rss.xml');
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('Stalker');
  });
});

describe('kayıt çöp kutusu', () => {
  it('silinen kayıt sitede 404 olur, geri alınınca döner', async () => {
    const [row] = query<{ id: number; slug: string }>("select id, slug from media_items where title = 'Stalker'");
    expect((await get(`/izlediklerim/${row!.slug}`)).status).toBe(200);
    const del = await admin(`/api/admin/entry?id=${row!.id}`, { method: 'DELETE' });
    expect(await del.json()).toEqual({ deleted: 1, ids: [row!.id] });
    expect((await get(`/izlediklerim/${row!.slug}`)).status).toBe(404);
    const back = await admin('/api/admin/entry', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ restore: [row!.id] }) });
    expect(await back.json()).toEqual({ restored: 1 });
    expect((await get(`/izlediklerim/${row!.slug}`)).status).toBe(200);
  });
});

describe('Panel adresi', () => {
  /** Adres değişikliği kimliğin yeni doğrulanmış olmasını ister: test oturumu doğrulanmış sayılır. */
  const verify = () => {
    const d = new Database(inject('dbPath'));
    d.prepare('update sessions set verified_at = ?').run(Math.floor(Date.now() / 1000));
    d.close();
  };
  const setPath = (from: string, to: string) => admin(`${from}/security`, { method: 'POST', body: form({ intent: 'panel-adresi', adres: to }) });

  it('varsayılan adres /admin; eski /yonetim adresi oraya yönlenir', async () => {
    expect((await get('/admin/login')).status).toBe(200);
    const closed = await get('/admin/posts');
    expect(closed.status).toBe(302);
    expect(closed.headers.get('location')).toBe('/admin/login');
    expect((await get('/yonetim/giris')).headers.get('location')).toBe('/admin/login');
    expect((await admin('/yonetim/yazilar?durum=taslak')).headers.get('location')).toBe('/admin/posts?status=draft');
    expect(await (await get('/robots.txt')).text()).toContain('Disallow: /admin\n');
    expect((await get('/manifest.webmanifest')).status).toBe(200);
  });

  it('adres Güvenlik sayfasından değişir; eski adresler oturumsuz ziyaretçiye bulunamadı verir', async () => {
    // Kimlik taze değilken değişmez.
    expect((await setPath('/admin', 'ofis')).headers.get('location')).toBe('/admin/security?verify=1');
    verify();
    // Sitenin kendi adresi alınamaz; hata formda gösterilir.
    const taken = await setPath('/admin', 'yazilar');
    expect(taken.status).toBe(200);
    expect(await taken.text()).toContain('sitenin kendi sayfalarından birinin adresi');

    const moved = await setPath('/admin', 'ofis');
    expect(moved.status).toBe(303);
    expect(moved.headers.get('location')).toBe('/ofis/security');
    try {
      const page = await admin('/ofis/security');
      expect(page.status).toBe(200);
      const html = await page.text();
      expect(html).toContain('data-admin="/ofis"');
      expect(html).toContain('href="/ofis/posts"');
      expect(html).not.toMatch(/(href|action)="\/(admin|yonetim)[/"?#]/);
      // Panelin başka bir sayfası ve kayıt formu yeni adreste çalışır.
      expect((await admin('/ofis/site?section=identity')).status).toBe(200);
      expect((await admin('/ofis/posts')).status).toBe(200);

      // Oturumsuz ziyaretçi: yalnızca yeni adres giriş sayfasını açar.
      expect((await get('/ofis/login')).status).toBe(200);
      expect((await get('/ofis')).headers.get('location')).toBe('/ofis/login');
      for (const p of ['/admin', '/admin/login', '/yonetim', '/yonetim/giris', '/yonetim/guvenlik']) {
        const r = await get(p);
        expect(r.status, p).toBe(404);
        expect(r.headers.get('location'), p).toBeNull();
        expect(await r.text(), p).not.toContain('ofis');
      }
      // Oturumu olan yönetici eski bağlantılardan yeni adrese gider.
      expect((await admin('/yonetim/site?bolum=yayin')).headers.get('location')).toBe('/ofis/site?section=publishing');

      // Herkesin okuduğu dosyalar yeni adresi ele vermez.
      const robots = await (await get('/robots.txt')).text();
      expect(robots).not.toContain('ofis');
      expect(robots).not.toContain('Disallow: /admin');
      expect(await (await get('/')).text()).not.toContain('/ofis');
      expect((await get('/manifest.webmanifest')).status).toBe(404);
      const manifest = await admin('/manifest.webmanifest');
      expect(manifest.headers.get('cache-control')).toContain('no-store');
      expect((await manifest.json()).start_url).toBe('/ofis');
    } finally {
      verify();
      await setPath('/ofis', 'admin');
    }
    expect((await admin('/admin/security')).status).toBe(200);
    expect((await get('/ofis/login')).status).toBe(404);
    expect(query<{ detail: string }>("select detail from audit_log where action = 'giris-ayari' order by id desc limit 2").map((r) => r.detail)).toEqual(['Panel adresi değişti: /admin', 'Panel adresi değişti: /ofis']);
  });
});
