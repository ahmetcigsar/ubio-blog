// Kurulum sihirbazı: günlükteki bağlantıdan son ekrana kadar; kullanıcı adı ve parola, isteğe bağlı gerçek bir passkey kaydıyla
// (yazılımsal doğrulayıcı).
import { createHash, generateKeyPairSync, randomBytes } from 'node:crypto';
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
    expect(JSON.parse(settings().setup!)).toEqual({ done: 1, locale: 'tr' });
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

    expect(to(await send({ language: 'es', tagline: 'Mis textos' }))).toBe('/admin/setup?step=content');
    // Geri dönülüp dil değiştirilir: önceki dil kapanır, eski tanıtım cümlesi kalmaz.
    expect(await html('/admin/setup?step=site')).toMatch(/<option value="es"[^>]* selected/);
    expect(to(await send({ tagline: '' }))).toBe('/admin/setup?step=content');
    expect(settings()).toMatchObject({ name: 'Ada', timeZone: 'Asia/Tokyo', siteLocale: 'tr', formerLocales: '' });
    expect(sql('select code from languages where enabled = 1')).toEqual([{ code: 'tr' }]);
    const cookies = new Map(jar);
    jar.clear();
    const home = await html('/');
    expect(home).toContain('<html lang="tr"');
    expect(home).not.toContain('Mis textos');
    for (const [k, v] of cookies) jar.set(k, v);
  });

  it('içerik: kapatılanlar sitede görünmez, formlar seçilen korumayla açılır', async () => {
    const page = await html('/admin/setup');
    expect(page).toContain('İzlediklerim');
    const ids = [...page.matchAll(/name="(category_\d+)"/g)].map((m) => m[1]!);
    expect(ids.length).toBeGreaterThan(1);
    const base = { intent: 'content', [ids[0]!]: 'on', review: 'on', contact: 'on' };
    const missing = await (await post('/admin/setup?step=content', { ...base, protection: 'turnstile', siteKey: 'abc' })).text();
    expect(missing).toContain('İki Turnstile anahtarını da yazın');
    expect(missing).toMatch(/value="turnstile" checked/);
    expect(settings()['module:review']).toBeUndefined();

    expect(to(await post('/admin/setup?step=content', { ...base, protection: 'builtin' }))).toBe('/admin/setup?step=done');
    expect(settings()).toMatchObject({ contactForm: 'on' });
    expect(JSON.parse(settings()['module:comments']!).enabled).toBe(false);
    expect(sql<{ n: number }>('select count(*) as n from categories where hidden = 0')[0]!.n).toBe(1);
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
    expect((await req('/admin')).status).toBe(200);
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
    const pages = ['', '/stats', '/posts', '/posts/new', '/posts/tags', '/posts/import', '/entries', '/entries/new', '/entries/import', '/entries/trash', '/lists', '/lists/new', '/media', '/pages', '/pages/new', '/pages/about', '/pages/now', '/pages/privacy', '/pages/contact',
      '/inbox', '/links', '/subscribers', '/subscribers?section=subscribers', '/newsletter/new', '/collections', '/posts/categories', '/modules', '/modules/maintenance', '/modules/review', '/modules/newsletter', '/modules/seo', '/languages', '/languages/en', '/security',
      ...['identity', 'appearance', 'layout', 'posts', 'access'].map((s) => `/site?section=${s}`),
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
    // Dillerin kendi adları ve Koleksiyonlar sayfasının taşıdığı Türkçe çeviriler dışında.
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
});
