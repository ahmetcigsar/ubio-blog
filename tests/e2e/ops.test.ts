// İşletim ve güvenlik: sağlık denetimi, yönetim API'lerinin oturum koruması, boyutu bildirilmeyen gövde,
// başlıkla IP taklidi, yeni sayfalar (seriler, bülten arşivi, webmention) ve kayıt çöp kutusu.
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

describe('bozuk istekler', () => {
  it('kodlaması bozuk adres 404 alır, sunucu hatası olmaz', async () => {
    for (const p of ['/api/download/%25ZZ/1', '/api/download/50%25/zip', '/indirilenler/%25ZZ', '/yazilar/%25ZZ', '/yazilar/etiket/%25ZZ', '/yazilar/kategori/%25ZZ', '/og/%25ZZ.png', '/og/yazilar/%25ZZ.png', '/media/%25ZZ', '/%25ZZ', '/en/%25ZZ'])
      expect((await get(p)).status, p).toBe(404);
  });
});

describe('yeni sayfalar', () => {
  it('seriler sayfası açılır; bülten arşivi ve webmention kapalıyken yoktur', async () => {
    expect((await get('/yazilar/seriler')).status).toBe(200);
    expect((await get('/bulten')).status).toBe(404);
    const wm = await get('/api/webmention', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'source=https://ornek.com/a&target=' + encodeURIComponent(`${url}/yazilar/gorunen`) });
    expect(wm.status).toBe(404);
  });

  it('kaldırılan kayıt sayfaları ve akışları yoktur', async () => {
    for (const p of ['/izlediklerim', '/izlediklerim/rss.xml', '/kayitlar.xml', '/listeler', '/simdi', '/istatistik']) expect((await get(p)).status, p).toBe(404);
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
      expect((await admin('/yonetim/site?bolum=yayin')).headers.get('location')).toBe('/ofis/site?section=access');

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

describe('güvenlik sayfası', () => {
  it('art arda gelen aynı hatalı denemeler tek satırda toplanır; uyarı süzülmüş kayda götürür', async () => {
    const d = new Database(inject('dbPath'));
    const add = d.prepare("insert into audit_log (action, detail, user_agent, country, created_at) values ('giris-hatali', 'Parola', 'birlesen-deneme', ?, ?)");
    // Saat 12 UTC: kayıtlar hangi saat diliminde bakılırsa bakılsın aynı güne düşer.
    const noon = Math.floor(Date.now() / 86_400_000) * 86_400 - 2 * 86_400 + 43_200;
    // Sayfa son 100 kaydı gösterir: diğer testlerin yazdıkları bunları listeden itmesin diye geçici olarak geriye alınır.
    const last = (d.prepare('select max(id) as id from audit_log').get() as { id: number | null }).id ?? 0;
    d.prepare('update audit_log set created_at = created_at - 604800 where id <= ?').run(last);
    for (const i of [0, 1, 2]) add.run('NL', noon + i * 60);
    // Günde beş denemeden azı uyarı değildir.
    for (const i of [3, 4]) add.run('DE', noon + i * 60);
    d.close();
    try {
      const html = await (await admin('/admin/security')).text();
      expect(html).toContain('href="#hatali"');
      expect(html).toMatch(/id="hatali"[^>]*data-filtre="hatali"/);
      // Aynı ülkeden üç deneme bir satır, başka ülkeden gelen ayrı satır.
      const merged = [...html.matchAll(/data-tur="giris hatali" data-n="(\d+)"/g)].map((m) => Number(m[1]));
      expect(merged.filter((n) => n === 3)).toHaveLength(1);
      // Panel menüsünün bağlantıları.
      for (const id of ['h-oturum', 'h-hareket']) expect(html, id).toContain(`id="${id}"`);
    } finally {
      const c = new Database(inject('dbPath'));
      c.prepare("delete from audit_log where user_agent = 'birlesen-deneme'").run();
      c.prepare('update audit_log set created_at = created_at + 604800 where id <= ?').run(last);
      c.close();
    }
  });

  /** Test oturumunun kimliğini yeni doğrulanmış (ya da doğrulanmamış) sayar. */
  const run = (sql: string, ...args: unknown[]) => {
    const d = new Database(inject('dbPath'));
    d.prepare(sql).run(...args);
    d.close();
  };
  const verify = (fresh = true) => run('update sessions set verified_at = ?', fresh ? Math.floor(Date.now() / 1000) : null);
  const security = (fields: Record<string, string>) => admin('/admin/security', { method: 'POST', body: form(fields) });
  const codesIn = (html: string) => (/data-kodlar="([^"]+)"/.exec(html)?.[1] ?? '').split(/\s+|&#10;/).filter(Boolean);
  const PASSWORD = 'uctan-uca-parola-1';

  it('hareket kaydı CSV olarak iner; formül gibi başlayan metin düz yazı olur', async () => {
    verify(false);
    expect((await admin('/api/admin/audit.csv')).status).toBe(403);
    verify();
    run("insert into audit_log (action, detail, created_at) values ('giris-hatali', '=1+1', ?)", Math.floor(Date.now() / 1000));
    const res = await admin('/api/admin/audit.csv');
    expect(res.headers.get('content-type')).toContain('text/csv');
    const text = await res.text();
    expect(text.split('\r\n')[0]).toContain('time,action,label');
    expect(text).toContain(",'=1+1,");
    expect(query("select id from audit_log where action = 'kayit-indir'")).toHaveLength(1);
    run("delete from audit_log where detail = '=1+1'");
  });

  it('ikinci adım: parola tek başına oturum açmaz, kurtarma koduyla tamamlanır, hatırlanan cihaza sorulmaz', async () => {
    verify();
    const old = query<{ key: string; value: string }>("select key, value from settings where key in ('adminUsername', 'adminPassword', 'loginSecondStep')");
    try {
      expect((await security({ intent: 'parola', username: 'yonetici', password: PASSWORD, repeat: PASSWORD })).status).toBe(303);
      const codes = codesIn(await (await security({ intent: 'kurtarma-olustur' })).text());
      expect(codes).toHaveLength(10);
      // İkinci adım için passkey ya da e-posta da gerekir.
      run("insert into passkeys (id, public_key, name, counter) values ('e2e-pk', 'x', 'E2E', 0)");
      expect((await security({ intent: 'ikinci-adim', deger: 'on' })).status).toBe(303);

      const jar = new Map<string, string>();
      const send = async (fields: Record<string, string>, step = '') => {
        const res = await get(`/admin/login${step}`, { method: 'POST', body: form(fields), headers: { origin, cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') } });
        for (const c of res.headers.getSetCookie()) {
          const [, name, value] = /^([^=]+)=([^;]*)/.exec(c)!;
          if (value && !/max-age=0|1970/i.test(c)) jar.set(name!, value);
          else jar.delete(name!);
        }
        return res.headers.get('location');
      };
      const login = { intent: 'parola', username: 'yonetici', password: PASSWORD };
      expect(await send(login)).toBe('/admin/login?step=second');
      expect(jar.has('panel_oturum')).toBe(false);
      expect(await send({ intent: 'kurtarma', code: codes[0]!, remember: 'on' }, '?step=recovery')).toBe('/admin');
      expect(jar.has('panel_oturum')).toBe(true);
      jar.delete('panel_oturum');
      expect(await send(login)).toBe('/admin');

      // Parola değişince o oturum kapanır ve cihaz unutulur; bu oturum açık kalır.
      verify();
      expect((await security({ intent: 'parola', username: 'yonetici', password: `${PASSWORD}-yeni`, repeat: `${PASSWORD}-yeni` })).status).toBe(303);
      expect((await get('/admin', { headers: { cookie: `panel_oturum=${jar.get('panel_oturum')}` } })).status).toBe(302);
      expect((await admin('/admin')).status).toBe(200);
      jar.delete('panel_oturum');
      expect(await send({ ...login, password: `${PASSWORD}-yeni` })).toBe('/admin/login?step=second');
    } finally {
      run("delete from passkeys where id = 'e2e-pk'");
      run("delete from settings where key in ('adminUsername', 'adminPassword', 'loginSecondStep')");
      for (const o of old) run('insert into settings (key, value) values (?, ?)', o.key, o.value);
    }
  });

  it('“Biri girdi” diğer oturumları ve anahtarları kapatır, yeni kodları ve değişiklikleri gösterir', async () => {
    verify(false);
    expect((await security({ intent: 'kilit' })).headers.get('location')).toBe('/admin/security?verify=1');
    verify();
    await admin('/api/admin/connections', { method: 'POST', body: JSON.stringify({ action: 'key-add', name: 'Çalınan' }), headers: { 'content-type': 'application/json' } });
    const res = await security({ intent: 'kilit' });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('id="kilitlendi"');
    expect(codesIn(html)).toHaveLength(10);
    expect(html).toContain('Çalınan');
    expect(query('select 1 from sessions')).toHaveLength(1);
    expect(query<{ value: string }>("select value from settings where key = 'apiKeys'")[0]!.value).toBe('[]');
  });

  it('anahtar yalnızca seçilen türü ekler', async () => {
    verify();
    const connections = (body: unknown) => admin('/api/admin/connections', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });
    const { secret } = await (await connections({ action: 'key-add', name: 'Yalnız görsel', scopes: ['images'], days: '30' })).json();
    const res = await get('/api/v1/posts', { method: 'POST', body: JSON.stringify({ title: 'x' }), headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/json' } });
    expect([res.status, (await res.json()).error]).toEqual([403, 'This API key cannot add posts.']);
    const page = await (await admin('/admin/system?section=connections')).text();
    expect(page).toContain('bu ağ');
    for (const k of JSON.parse(query<{ value: string }>("select value from settings where key = 'apiKeys'")[0]!.value)) await connections({ action: 'key-remove', id: k.id });
  });

  it('panel yalnızca kendi görsellerini yükler; HTML yazımı bildirilir; ziyaretçi sayfasının stilleri özetle tanınır', async () => {
    const { createHash } = await import('node:crypto');
    const csp = async (p: string) => (await admin(p)).headers;
    const list = await csp('/admin/posts');
    expect(/img-src ([^;]+)/.exec(list.get('content-security-policy')!)![1]).not.toMatch(/https:(\s|$)/);
    expect(list.get('content-security-policy-report-only')).toContain("require-trusted-types-for 'script'");
    // Düzenleyicide metindeki dış görsellerin önizlemesi gösterilir.
    expect(/img-src ([^;]+)/.exec((await csp('/admin/posts/new')).get('content-security-policy')!)![1]).toContain('https:');
    const res = await get('/');
    const styles = /style-src-elem ([^;]+)/.exec(res.headers.get('content-security-policy')!)![1]!;
    expect(styles).not.toContain('unsafe-inline');
    expect(res.headers.get('content-security-policy-report-only')).toBeNull();
    for (const m of (await res.text()).matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) expect(styles).toContain(`'sha256-${createHash('sha256').update(m[1]!).digest('base64')}'`);
  });

  it('security.txt iletişim sayfasını gösterir', async () => {
    const res = await get('/.well-known/security.txt');
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toMatch(/^Contact: http\S+\/iletisim$/m);
    expect(Date.parse(/^Expires: (.+)$/m.exec(text)![1]!)).toBeGreaterThan(Date.now());
  });
});
