// Kurulum sihirbazı: günlükteki bağlantıdan son ekrana kadar; kullanıcı adı ve parola, isteğe bağlı gerçek bir passkey kaydıyla
// (yazılımsal doğrulayıcı).
import { createHash, createHmac, generateKeyPairSync, randomBytes } from 'node:crypto';
import Database from 'better-sqlite3';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startFresh, type FreshServer } from './fresh-server';

let site: FreshServer;
let token = '';
const jar = new Map<string, string>();

async function req(path: string, init: RequestInit = {}, lang = 'fr-FR,fr;q=0.9') {
  const res = await fetch(site.url + path, {
    redirect: 'manual', ...init,
    headers: { 'user-agent': 'Mozilla/5.0 (Macintosh) Safari/605', 'accept-language': lang, origin: site.url, cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '), ...init.headers },
  });
  for (const c of res.headers.getSetCookie()) {
    const [k, v] = c.split(';')[0]!.split('=') as [string, string];
    if (v) jar.set(k, v);
    else jar.delete(k);
  }
  return res;
}
const html = async (path: string, lang?: string) => (await req(path, {}, lang)).text();
const post = (path: string, data: Record<string, string>) => req(path, { method: 'POST', body: new URLSearchParams(data) });
const to = (r: Response) => r.headers.get('location');
const sql = <T>(query: string) => {
  const d = new Database(site.dbPath, { readonly: true });
  try {
    return d.prepare(query).all() as T[];
  } finally {
    d.close();
  }
};
const settings = () => Object.fromEntries(sql<{ key: string; value: string }>('select key, value from settings').map((r) => [r.key, r.value]));

/** Passkey oluşturan tarayıcının yanıtı (ES256, "none" kanıtı). */
function createPasskey(options: { challenge: string; rp: { id: string } }, origin: string) {
  const bytes = (b: Buffer) => Buffer.concat([b.length < 24 ? Buffer.from([0x40 + b.length]) : b.length < 256 ? Buffer.from([0x58, b.length]) : Buffer.from([0x59, b.length >> 8, b.length & 255]), b]);
  const str = (s: string) => Buffer.concat([Buffer.from([0x60 + s.length]), Buffer.from(s)]);
  const jwk = generateKeyPairSync('ec', { namedCurve: 'P-256' }).publicKey.export({ format: 'jwk' });
  const key = Buffer.concat([Buffer.from([0xa5, 0x01, 0x02, 0x03, 0x26, 0x20, 0x01, 0x21]), bytes(Buffer.from(jwk.x!, 'base64url')), Buffer.from([0x22]), bytes(Buffer.from(jwk.y!, 'base64url'))]);
  const id = randomBytes(16);
  const authData = Buffer.concat([createHash('sha256').update(options.rp.id).digest(), Buffer.from([0x45, 0, 0, 0, 0]), Buffer.alloc(16), Buffer.from([0, id.length]), id, key]);
  const attestation = Buffer.concat([Buffer.from([0xa3]), str('fmt'), str('none'), str('attStmt'), Buffer.from([0xa0]), str('authData'), bytes(authData)]);
  const client = Buffer.from(JSON.stringify({ type: 'webauthn.create', challenge: options.challenge, origin, crossOrigin: false }));
  return { id: id.toString('base64url'), rawId: id.toString('base64url'), type: 'public-key', clientExtensionResults: {}, response: { clientDataJSON: client.toString('base64url'), attestationObject: attestation.toString('base64url'), transports: ['internal'] } };
}

beforeAll(async () => {
  site = await startFresh();
  token = /\/admin\/setup\?token=([\w-]+)/.exec(site.log())?.[1] ?? '';
});
afterAll(() => site?.stop());

describe('kurulum sihirbazı', () => {
  it('bağlantı olmadan yalnızca nasıl başlanacağını söyler; dil tarayıcıdan gelir', async () => {
    expect(token).not.toBe('');
    expect(to(await req('/admin'))).toBe('/admin/login');
    expect(to(await req('/admin/login'))).toBe('/admin/setup');
    expect(await html('/admin/setup')).toContain('<html lang="en" dir="ltr"');
    expect(await html('/admin/setup', 'ja,en;q=0.5')).toContain('セットアップ用リンク');
    expect(await html('/admin/setup', 'ar-EG')).toContain('<html lang="ar" dir="rtl"');
    expect(await html('/admin/setup?step=content')).toContain('Open the setup link');
    // Oturumsuz gönderim hiçbir adımı kaydetmez.
    await post('/admin/setup?step=site', { intent: 'site', name: 'Yabancı', timeZone: 'UTC' });
    expect(settings().name).toBeUndefined();
    expect((await post('/api/admin/passkey/options', {})).status).toBe(401);
  });

  it('bağlantı dil seçimiyle açılır ve bir kez çalışır', async () => {
    const page = await html(`/admin/setup?token=${token}`);
    expect(page).toContain('Choose your language');
    expect(page.replace(/&(amp|#38);/g, '&')).toContain(`token=${token}&lang=tr`);
    expect(await html(`/admin/setup?token=${token}&lang=tr`)).toContain('Dilinizi seçin');
    expect(await (await post('/admin/setup', { intent: 'language', lang: 'tr', token: 'yanlis' })).text()).toContain('süresi dolmuş');
    expect(to(await post('/admin/setup', { intent: 'language', lang: 'tr', token }))).toBe('/admin/setup?step=sign-in');
    expect(JSON.parse(settings().setup!)).toEqual({ done: 1, steps: 5, locale: 'tr' });
    const mine = new Map(jar);
    jar.clear();
    expect(await (await post('/admin/setup', { intent: 'language', lang: 'tr', token })).text()).toContain('süresi dolmuş');
    jar.clear();
    for (const [k, v] of mine) jar.set(k, v);
  });

  it('kurulum bitmeden panelin diğer sayfaları ve sonraki adımlar açılmaz', async () => {
    for (const p of ['/admin', '/admin/posts', '/admin/security']) expect(to(await req(p)), p).toBe('/admin/setup');
    expect(await html('/admin/setup?step=content')).toContain('Girişinizi oluşturun');
    expect(to(await post('/admin/setup?step=content', { intent: 'content' }))).toBe('/admin/setup');
    expect(await (await post('/admin/setup?step=sign-in', { intent: 'sign-in' })).text()).toContain('Devam etmeden önce bir kullanıcı adı ve parola belirleyin.');
  });

  it('kullanıcı adı, parola ve kurtarma kodları', async () => {
    const password = (o: Record<string, string>) => post('/admin/setup?step=sign-in', { intent: 'password', username: 'ada', password: 'uzun bir parola cümlesi', repeat: 'uzun bir parola cümlesi', ...o });
    expect(await (await password({ password: 'kisa', repeat: 'kisa' })).text()).toContain('Parola en az 12 karakter olmalı.');
    const mismatch = await (await password({ repeat: 'başka bir parola cümlesi' })).text();
    expect(mismatch).toContain('İki parola aynı değil.');
    expect(mismatch).toContain('value="ada"');
    expect(await (await password({ username: 'a b' })).text()).toContain('Kullanıcı adı 3–40 karakter olmalı');
    expect(settings().adminPassword).toBeUndefined();

    const page = await (await password({})).text();
    expect(page).toContain('Parola belirlendi');
    expect(page.match(/<li[^>]*>[a-z2-9]{5}-[a-z2-9]{5}<\/li>/g)).toHaveLength(10);
    expect(settings().adminUsername).toBe('ada');
    expect(settings().adminPassword).toMatch(/^scrypt\$/);
    // Parola bir kez belirlenir; aynı form yeniden gönderilince değişmez, kodlar yeniden gösterilmez.
    const again = await password({ password: 'baska bir uzun parola', repeat: 'baska bir uzun parola' });
    expect(to(again)).toBe('/admin/setup?step=sign-in');
    expect(await html('/admin/setup?step=sign-in')).toContain('Hazır kurtarma kodu: 10');
  });

  it('isteğe bağlı passkey', async () => {
    // Kimliği doğrulamanın üzerinden zaman geçse de ilk passkey eklenebilir.
    const d = new Database(site.dbPath);
    d.prepare('update sessions set verified_at = 0').run();
    d.close();
    const options = await (await post('/api/admin/passkey/options', {})).json();
    const body = JSON.stringify({ response: createPasskey(options, site.url), name: 'Mac · Safari' });
    expect((await req('/api/admin/passkey/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body })).status).toBe(200);
    // İkincisi için artık doğrulama gerekir.
    expect((await post('/api/admin/passkey/options', {})).status).toBe(403);
    expect(await html('/admin/setup?step=sign-in')).toContain('Passkey hazır');
    // Kodlar taze doğrulama olmadan değişmez.
    const again = await (await post('/admin/setup?step=sign-in', { intent: 'codes' })).text();
    expect(again).toContain('Hazır kurtarma kodu: 10');
    expect(to(await post('/admin/setup?step=sign-in', { intent: 'sign-in' }))).toBe('/admin/setup?step=site');
  });

  it('kimlik: doğrulanır, ana dil değişince site o dilde açılır', async () => {
    const page = await html('/admin/setup');
    expect(page).toContain('Sitenizi tanıtın');
    expect(page).toMatch(/<option value="tr"[^>]* selected/);
    const send = (o: Record<string, string>) => {
      const f = new FormData();
      for (const [k, v] of Object.entries({ intent: 'site', name: 'Ada', tagline: 'Yazılar', timeZone: 'Asia/Tokyo', language: 'tr', ...o })) f.set(k, v);
      return req('/admin/setup?step=site', { method: 'POST', body: f });
    };
    expect(await (await send({ name: ' ' })).text()).toContain('Bir ad yazın.');
    const bad = await (await send({ timeZone: 'Mars/Base' })).text();
    expect(bad).toContain('Saat dilimini listeden seçin.');
    expect(bad).toContain('value="Yazılar"');
    expect(settings().name).toBeUndefined();

    expect(to(await send({ language: 'es', tagline: 'Mis textos' }))).toBe('/admin/setup?step=look');
    // Geri dönülüp dil değiştirilir: önceki dil kapanır, eski tanıtım cümlesi kalmaz.
    expect(await html('/admin/setup?step=site')).toMatch(/<option value="es"[^>]* selected/);
    expect(to(await send({ tagline: '' }))).toBe('/admin/setup?step=look');
    expect(settings()).toMatchObject({ name: 'Ada', timeZone: 'Asia/Tokyo', siteLocale: 'tr', formerLocales: '' });
    expect(sql('select code from languages where enabled = 1')).toEqual([{ code: 'tr' }]);
    const cookies = new Map(jar);
    jar.clear();
    const home = await html('/');
    expect(home).toContain('<html lang="tr"');
    expect(home).not.toContain('Mis textos');
    for (const [k, v] of cookies) jar.set(k, v);
  });

  it('görünüm: tema seçilir, örnek içerik eklenir; geri dönülüp işaret kaldırılınca silinir', async () => {
    const page = await html('/admin/setup');
    expect(page).toContain('Görünümü seçin');
    expect(page).toMatch(/name="theme" value(="")? checked/);
    expect(page).toContain('value="code:vitrine"');
    expect(page).toMatch(/name="sample"[^>]* checked/);
    const send = (data: Record<string, string>) => post('/admin/setup?step=look', { intent: 'look', ...data });
    const titles = () => sql<{ title: string }>('select title from post_translations').map((r) => r.title);

    expect(to(await send({ theme: 'code:vitrine', sample: 'on' }))).toBe('/admin/setup?step=content');
    expect(titles()).toHaveLength(8);
    expect(titles()).toContain('Yeni sitenize hoş geldiniz');
    const home = await html('/');
    expect(home).toContain('Yeni sitenize hoş geldiniz');
    const cover = /src="([^"]+\.(?:webp|avif))"/.exec(home)![1]!;
    expect((await req(cover.replace(site.url, ''))).status).toBe(200);
    expect(await html('/yazilar/kategori/mutfak')).toContain('On dakikada narenciye salatası');
    // Hiçbiri yeni yayımlanmış sayılmaz: duyuru ve bildirim kuyruğu boştur.
    expect(sql('select id from posts where announce = 1 or live_at is null')).toEqual([]);

    expect(await html('/admin/setup?step=look')).toMatch(/value="code:vitrine" checked/);
    expect(to(await send({ theme: '' }))).toBe('/admin/setup?step=content');
    expect(titles()).toEqual([]);
    expect(sql('select id from post_categories')).toEqual([]);
    expect(await html('/admin/setup?step=look')).not.toMatch(/name="sample"[^>]* checked/);
    expect(to(await send({ theme: '', sample: 'on' }))).toBe('/admin/setup?step=content');
    expect(titles()).toHaveLength(8);
  }, 90_000);

  it('içerik: kapatılanlar sitede görünmez, formlar seçilen korumayla açılır', async () => {
    const page = await html('/admin/setup');
    expect(page).toContain('name="comments"');
    expect(page).not.toContain('name="review"');
    const base = { intent: 'content', newsletter: 'on', contact: 'on' };
    const missing = await (await post('/admin/setup?step=content', { ...base, protection: 'turnstile', siteKey: 'abc' })).text();
    expect(missing).toContain('İki Turnstile anahtarını da yazın');
    expect(missing).toMatch(/value="turnstile" checked/);
    expect(settings()['module:newsletter']).toBeUndefined();

    expect(to(await post('/admin/setup?step=content', { ...base, protection: 'builtin' }))).toBe('/admin/setup?step=done');
    expect(settings()).toMatchObject({ contactForm: 'on' });
    expect(JSON.parse(settings()['module:comments']!).enabled).toBe(false);
    const contact = await html('/iletisim');
    expect(contact).toContain('<textarea');
  });

  it('kurulum bitince panel açılır; sihirbaz yalnızca son ekranı gösterir', async () => {
    const done = await html('/admin/setup');
    expect(done).toContain('Siteniz hazır');
    expect(done).toContain('href="/admin/posts/new"');
    expect(await html('/admin/setup?step=site')).toContain('Siteniz hazır');
    await post('/admin/setup?step=site', { intent: 'site', name: 'Başka', timeZone: 'UTC' });
    expect(settings().name).toBe('Ada');
    expect(done).toContain('Örnek içeriği silin');
    expect((await req('/admin')).status).toBe(200);
  });

  it('örnek içerik Özet sayfasından tek istekle silinir', async () => {
    expect(await html('/admin')).toContain('Sitede örnek içerik var');
    expect((await fetch(`${site.url}/api/admin/sample-content`, { method: 'DELETE', headers: { origin: site.url, 'content-type': 'application/json' }, body: '{}' })).status).toBe(401);
    expect(sql('select id from posts')).toHaveLength(8);
    const res = await req('/api/admin/sample-content', { method: 'DELETE' });
    expect(await res.json()).toEqual({ removed: 8, kept: 0 });
    for (const t of ['posts', 'post_categories', 'images', 'redirects']) expect(sql(`select 1 from ${t}`), t).toEqual([]);
    expect(await html('/admin')).not.toContain('Sitede örnek içerik var');
    expect(sql("select id from audit_log where action = 'ornek-sil'")).toHaveLength(1);
  });

  it('panel sihirbazda seçilen dilde açılır; dili Diller sayfasından değişir', async () => {
    const panel = (code: string) => req('/api/admin/language', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ panel: code }) });
    const turkish = await html('/admin/languages');
    expect(turkish).toContain('<html lang="tr" dir="ltr"');
    const script = /src="(\/api\/admin\/text\/tr\.js\?v=\w+)"/.exec(turkish)![1]!;
    const text = await req(script);
    expect(text.headers.get('cache-control')).toContain('immutable');
    expect(await text.text()).toContain('globalThis.__panelText=');
    expect((await req('/api/admin/text/de.js')).status).toBe(404);

    expect((await panel('de')).status).toBe(400);
    expect((await panel('ar')).status).toBe(200);
    expect(await html('/admin/languages')).toMatch(/<html lang="ar" dir="rtl"[\s\S]*\/api\/admin\/text\/ar\.js/);
    expect((await panel('en')).status).toBe(200);
    expect(settings().panelLocale).toBe('en');
    const english = await html('/admin/languages');
    expect(english).toContain('<html lang="en" dir="ltr"');
    expect(english).not.toContain('/api/admin/text/');
  });

  it('İngilizce panelin hiçbir sayfasında Türkçe metin kalmamıştır', async () => {
    const pages = ['', '/stats', '/posts', '/posts/new', '/posts/tags', '/posts/import', '/media', '/pages', '/pages/new', '/pages/about', '/pages/privacy', '/pages/contact',
      '/inbox', '/links', '/subscribers', '/subscribers?section=subscribers', '/newsletter/new', '/posts/categories', '/modules', '/modules/maintenance', '/modules/newsletter', '/modules/seo', '/languages', '/languages/en', '/security',
      ...['identity', 'layout', 'posts', 'access'].map((s) => `/site?section=${s}`), ...['theme', 'typefaces', 'sign-in'].map((s) => `/appearance?section=${s}`),
      ...['overview', 'search-console', 'ai', 'bulk', 'titles', 'schema', 'indexing', 'verification', 'redirects', '404'].map((s) => `/seo?section=${s}`), '/system'];
    // İçerik de İngilizce olsun diye sitenin varsayılan dili değiştirilir: geriye yalnızca panelin kendi metinleri kalır.
    expect((await req('/api/admin/language', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ default: 'en' }) })).status).toBe(200);
    await req('/api/admin/language', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: 'tr', enabled: false }) });
    const turkish = /[^<>"\n]*(?:[çğışöüÇĞİŞÖÜ]|(?<![-\w])(?:sil|ekle|yok|gizli|bitti|elle|saat|abone|yorum|yeni|kapat|adres|taslak|e-posta|kelime|karakter|derlendi|harita)(?![-\w]))[^<>"\n]*/g;
    const left: string[] = [];
    for (const p of pages) {
      const res = await req(`/admin${p}`);
      expect([200, 302], p).toContain(res.status);
      if (res.status !== 200) continue;
      const body = (await res.text()).replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>|<!--[\s\S]*?-->/g, '').replace(/&quot;/g, '"');
      for (const m of body.replace(/\s(?:class|id|for|name|value|href|data-[\w-]+|aria-(?:labelledby|controls|describedby))="[^"]*"/g, '').matchAll(turkish)) left.push(`${p}: ${m[0].trim().slice(0, 140)}`);
    }
    // Dillerin kendi adları ve Bölümler sayfasının taşıdığı Türkçe çeviriler dışında.
    expect([...new Set(left)].filter((x) => !/Türkçe|Español|^\/collections: /.test(x))).toEqual([]);
  });

  it('oturumsuz istekler girişe döner; parolayla girilir, e-posta kodu kapalıdır', async () => {
    jar.clear();
    expect(to(await req('/admin/setup'))).toBe('/admin/login');
    const login = await html('/admin/login');
    expect(login).toContain('autocomplete="current-password"');
    expect(login).not.toContain('name="email"');
    const wrong = await (await post('/admin/login', { intent: 'parola', username: 'ada', password: 'yanlış bir parola' })).text();
    expect(wrong).toContain('The username or password is wrong.');
    expect(wrong).toContain('value="ada"');
    expect(to(await post('/admin/login', { intent: 'parola', username: 'ADA', password: 'uzun bir parola cümlesi' }))).toBe('/admin');
    expect((await req('/admin')).status).toBe(200);
    expect(sql<{ detail: string }>("select detail from audit_log where action = 'giris' order by id desc limit 1")[0]!.detail).toContain('Password');
  });

  it('doğrulama uygulaması: kurulur, paroladan sonra sorulur, kod bir kez çalışır, kaldırılır', async () => {
    const run = (query: string) => {
      const d = new Database(site.dbPath);
      d.prepare(query).run();
      d.close();
    };
    // Sihirbazın ve önceki testin denemeleri aynı sınırdan düşer.
    run("delete from auth_state where kind = 'limit'");
    const security = (data: Record<string, string>) => post('/admin/security', data);
    const step = () => Math.floor(Date.now() / 30_000);
    const code = (key: string, at: number) => {
      const bits = [...key].map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('');
      const counter = Buffer.alloc(8);
      counter.writeBigUInt64BE(BigInt(at));
      const mac = createHmac('sha1', Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)))).update(counter).digest();
      return String((mac.readUInt32BE(mac[19]! & 15) & 0x7fffffff) % 1e6).padStart(6, '0');
    };
    const setupIn = (page: string) => ({ id: /name="id" value="([\w-]{24})"/.exec(page)![1]!, key: /<code[^>]*>([A-Z2-7 ]+)<\/code>/.exec(page)![1]!.replaceAll(' ', '') });

    const page = await (await security({ intent: 'uygulama-kur' })).text();
    const { id, key } = setupIn(page);
    expect(page).toContain('src="data:image/svg+xml,');
    expect(settings().loginTotp).toBeUndefined();
    const at = step();
    const wrong = await (await security({ intent: 'uygulama-onayla', id, code: code(key, at - 20) })).text();
    expect(wrong).toContain('The code does not match.');
    expect(setupIn(wrong)).toEqual({ id, key });
    expect(to(await security({ intent: 'uygulama-onayla', id, code: code(key, at) }))).toBe('/admin/security');
    expect(settings().loginTotp).toContain('enc:v1:');
    expect(await html('/admin/security')).not.toContain(key);
    expect(to(await security({ intent: 'ikinci-adim', deger: 'on' }))).toBe('/admin/security');

    const login = { intent: 'parola', username: 'ada', password: 'uzun bir parola cümlesi' };
    jar.clear();
    // Uygulamanın kodu parola olmadan işe yaramaz ve sayfası açılmaz.
    expect(await html('/admin/login?step=app')).toContain('autocomplete="current-password"');
    expect(await (await post('/admin/login?step=app', { intent: 'uygulama', code: code(key, at + 1) })).text()).toContain('Enter your password again.');
    // Bu sitede passkey de vardır: önce seçim gösterilir.
    expect(to(await post('/admin/login', login))).toBe('/admin/login?step=second');
    expect(jar.has('panel_oturum')).toBe(false);
    expect(await html('/admin/login?step=second')).toContain('href="/admin/login?step=app"');
    expect(await html('/admin/login?step=app')).toContain('Code from the app');
    // Kurulumda kullanılan kod yeniden geçmez, sonraki geçer.
    expect(await (await post('/admin/login?step=app', { intent: 'uygulama', code: code(key, at) })).text()).toContain('was already used');
    expect(to(await post('/admin/login?step=app', { intent: 'uygulama', code: code(key, at + 1), remember: 'on' }))).toBe('/admin');
    expect((await req('/admin')).status).toBe(200);
    expect(sql<{ detail: string }>("select detail from audit_log where action = 'giris' order by id desc limit 1")[0]!.detail).toContain('Authenticator app');
    // Hatırlanan cihaza yalnızca parola sorulur.
    jar.delete('panel_oturum');
    expect(to(await post('/admin/login', login))).toBe('/admin');

    // Kimlik yeni doğrulanmamışsa kaldırılamaz ve yenisi kurulamaz.
    run('update sessions set verified_at = 0');
    for (const intent of ['uygulama-kaldir', 'uygulama-kur', 'uygulama-onayla']) expect(to(await security({ intent })), intent).toBe('/admin/security?verify=1');
    expect(settings().loginTotp).toBeDefined();
    run(`update sessions set verified_at = ${Math.floor(Date.now() / 1000)}`);
    expect(to(await security({ intent: 'uygulama-kaldir' }))).toBe('/admin/security');
    expect(settings().loginTotp).toBeUndefined();
  });
});
