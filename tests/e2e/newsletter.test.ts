// E-bülten, gerçek sunucuda (Node ve Cloudflare) ve gerçek SMTP ile: abone olma, onay, tercihler, bülten yazıp gönderme,
// çıkış, site kapalıyken bağlantılar, abone API'si ve panelin bütün bölümleri.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import type { Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mailServer, type Mail } from './smtp';
import { freePort, startSite, type Running } from './target';

const TOKEN = 'bulten-testi-oturumu';
const dir = mkdtempSync(join(tmpdir(), 'ubio-blog-bulten-'));
const inbox: Mail[] = [];
let smtp: Server;
let site: Running;

beforeAll(async () => {
  const port = await freePort();
  smtp = mailServer(inbox).listen(port, '127.0.0.1');
  const seed = join(dir, 'seed.db');
  execFileSync('node', ['--experimental-strip-types', 'tests/e2e/seed.ts'], { env: { ...process.env, DATABASE_PATH: seed, E2E_SESSION_TOKEN: TOKEN } });
  const db = new Database(seed);
  db.prepare('update sessions set verified_at = ?').run(Math.floor(Date.now() / 1000));
  db.pragma('wal_checkpoint(TRUNCATE)');
  db.close();
  site = await startSite(dir, { APP_SECRET: 'bulten-secret', SMTP_HOST: '127.0.0.1', SMTP_PORT: String(port), SMTP_SECURE: '0', EMAIL_FROM: 'Site <site@example.com>', ADMIN_EMAIL: 'admin@example.com', TURNSTILE_OFF: '1' }, seed);
});
afterAll(async () => {
  await site?.stop();
  smtp?.close();
  rmSync(dir, { recursive: true, force: true });
});

const send = (p: string, fields: Record<string, string>, headers: Record<string, string> = {}) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.append(k, v);
  return fetch(site.url + p, { method: 'POST', redirect: 'manual', body: f, headers: { origin: site.url, ...headers } });
};
const cookie = { cookie: `panel_oturum=${TOKEN}` };
const panel = (p: string) => fetch(site.url + p, { headers: cookie, redirect: 'manual' });
const api = async (p: string, body: unknown) => {
  const r = await fetch(site.url + p, { method: 'POST', headers: { ...cookie, origin: site.url, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: r.status, body: (await r.json()) as Record<string, unknown> };
};
/** Quoted-printable iletinin düz hâli. */
const plain = (m: Mail) => m.text.replace(/=\n/g, '').replace(/=([0-9A-F]{2})/g, (_x, h: string) => String.fromCharCode(parseInt(h, 16)));
async function mailTo(to: string, part = '') {
  for (let i = 0; i < 300; i++) {
    const m = inbox.find((x) => x.to === to && plain(x).includes(part));
    if (m) return plain(m);
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`no email to ${to}: ${JSON.stringify(inbox.map((m) => m.to))}`);
}
/** E-postadaki yönetim bağlantısının yolu. */
const link = (mail: string, key: string) => {
  const u = new URL(mail.match(new RegExp(`https?://[^\\s"<>]*[?&]${key}=[^\\s"<>]+`))![0].replace(/&amp;/g, '&'));
  return u.pathname + u.search;
};
let prefs = '';
let leave = '';

describe('abone', () => {
  it('formdan sayfadan ayrılmadan abone olur, bağlantıyı açmak onaylamaz, düğme onaylar', async () => {
    const r = await send('/abonelik', { email: 'okur@example.com', kaynak: 'alt' }, { accept: 'application/json' });
    expect(await r.json()).toMatchObject({ state: 'pending', bad: false });
    const confirm = link(await mailTo('okur@example.com'), 'onay');
    expect(await (await fetch(site.url + confirm)).text()).toContain('value="onay"');
    expect(await (await panel('/api/admin/subscribers.csv?state=pending')).text()).toContain('okur@example.com');
    const token = new URL(site.url + confirm).searchParams.get('onay')!;
    expect((await send(confirm, { intent: 'onay', token })).status).toBe(200);
    expect(await (await panel('/api/admin/subscribers.csv?state=confirmed')).text()).toMatch(/okur@example\.com,tr,confirmed,.*,footer,default/);
  });
});

describe('bülten', () => {
  it('önizleme, denetim ve deneme kaydetmeden çalışır', async () => {
    const letter = { subject: 'Taslak', body: '## Selam\n\n[[Oku]](/yazilar/gorunen)', locale: 'tr', audience: 'all', translations: {} };
    const p = await api('/api/admin/newsletter', { action: 'preview', letter, locale: 'tr' });
    expect(p.body).toMatchObject({ subject: 'Taslak', html: expect.stringContaining('Selam') });
    expect((await api('/api/admin/newsletter', { action: 'check', letter })).body).toHaveProperty('checks');
    expect((await api('/api/admin/newsletter', { action: 'test', letter, locale: 'tr', to: 'deneme@example.com' })).status).toBe(200);
    await mailTo('deneme@example.com', 'Taslak');
    expect((await api('/api/admin/newsletter', { action: 'test', letter, locale: 'tr', to: 'bozuk' })).status).toBe(400);
    expect((await fetch(`${site.url}/api/admin/newsletter`, { method: 'POST', headers: { origin: site.url } })).status).toBeGreaterThanOrEqual(401);
  });
  it('yazılıp gönderilir; e-postadaki bağlantılar açılır', async () => {
    const r = await send('/admin/newsletter/new', { intent: 'gonder', subject: 'Ilk bulten', preheader: 'Kisa', body: 'Merhaba okur.\n\n[[Oku]](/yazilar/gorunen)', locale: 'tr', audience: 'all', translations: '{}' }, cookie);
    expect(r.status).toBe(303);
    const mail = await mailTo('okur@example.com', 'Merhaba okur');
    prefs = link(mail, 'tercih');
    leave = link(mail, 'cik');
    const view = mail.match(/\/api\/eb\/view\/[^\s"<>]+/)![0];
    const online = await fetch(site.url + view);
    expect(online.status).toBe(200);
    expect(await online.text()).toContain('Merhaba okur');
    expect((await fetch(`${site.url + view}0`)).status).toBe(404);
    const page = await (await panel(r.headers.get('location')!)).text();
    expect(page).toContain('Ilk bulten');
  });
  it('panelin bütün bölümleri ve düzenleyici açılır', async () => {
    for (const p of ['/admin/subscribers', '/admin/subscribers?section=subscribers', '/admin/subscribers?section=subscribers&state=confirmed&q=okur', '/admin/subscribers?section=growth', '/admin/subscribers?section=welcome', '/admin/newsletter/new']) {
      const r = await panel(p);
      expect([p, r.status]).toEqual([p, 200]);
    }
  });
});

describe('tercihler ve çıkış', () => {
  it('tercihler kaydedilir; site bakımdayken de açılır, uydurma bağlantı açılmaz', async () => {
    expect((await api('/api/admin/module', { key: 'maintenance', enabled: true })).status).toBe(200);
    try {
      expect((await fetch(`${site.url}/yazilar/gorunen`)).status).toBe(503);
      expect((await fetch(`${site.url}/abonelik?cik=uydurma`)).status).toBe(503);
      expect((await fetch(site.url + prefs)).status).toBe(200);
      const token = new URL(site.url + prefs).searchParams.get('tercih')!;
      expect((await send(prefs, { intent: 'tercih', token, frequency: 'monthly', locale: 'tr' })).status).toBe(200);
      expect(await (await panel('/api/admin/subscribers.csv')).text()).toMatch(/okur@example\.com.*,monthly/);
    } finally {
      await api('/api/admin/module', { key: 'maintenance', enabled: false });
    }
  });
  it('e-posta uygulamasının tek tıkla çıkışı çalışır; kişi listeden silinir', async () => {
    expect((await fetch(site.url + leave)).status).toBe(200);
    expect(await (await panel('/api/admin/subscribers.csv')).text()).toContain('okur@example.com');
    // RFC 8058: istek tarayıcıdan gelmez, Origin başlığı yoktur.
    const r = await fetch(site.url + leave, { method: 'POST', body: new URLSearchParams({ 'List-Unsubscribe': 'One-Click' }) });
    expect(r.status).toBe(200);
    expect(await (await panel('/api/admin/subscribers.csv')).text()).not.toContain('okur@example.com');
  });
});

describe('API', () => {
  it('yalnızca izinli anahtar aboneleri yönetir', async () => {
    const make = async (subscribers: boolean) => {
      const r = await api('/api/admin/connections', { action: 'key-add', name: 'Test', subscribers });
      return (r.body as { secret: string }).secret;
    };
    const call = (key: string, method: string, body?: unknown, p = '/api/v1/subscribers') =>
      fetch(site.url + p, { method, headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    expect((await call(await make(false), 'GET')).status).toBe(403);
    const key = await make(true);
    expect((await call(key, 'POST', { email: 'api@example.com', confirmed: true })).status).toBe(201);
    expect(await (await call(key, 'GET')).json()).toMatchObject({ confirmed: 1 });
    expect((await call(key, 'POST', { email: 'api@example.com', type: 'bounce' }, '/api/v1/bounces')).status).toBe(200);
    expect(await (await call(key, 'GET')).json()).toMatchObject({ confirmed: 0, stopped: 1 });
    // Çıkmış kişi izinle de geri eklenemez.
    expect((await call(key, 'POST', { email: 'okur@example.com', confirmed: true })).status).toBe(409);
  });
});

// Burada durur, çünkü site bu dosyaya özeldir: istekler form ve giriş sınırlarını harcar, abonelik sayfası da açıktır.
describe('form yerine başka bir gövde', () => {
  it('sunucu hatası olmaz, sayfa olağan yanıtını verir', async () => {
    const bodies = [['application/json', '{"name":"x"}'], ['multipart/form-data', 'x'], ['multipart/form-data; boundary=a', '--a\r\nbozuk']] as const;
    for (const p of ['/iletisim', '/yazilar/gorunen', '/abonelik', '/admin/login', '/admin/setup'])
      for (const [type, body] of bodies) {
        const res = await fetch(site.url + p, { method: 'POST', redirect: 'manual', body, headers: { origin: site.url, 'content-type': type } });
        expect(res.status, `${p} ${type}`).toBeLessThan(500);
      }
  });
});
