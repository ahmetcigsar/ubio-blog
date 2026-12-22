// Güvenlik: kalıcı deneme sınırları, ikinci adım, parola değişince kapanan oturumlar, sızmış parola denetimi, "biri girdi",
// API anahtarının sınırları, APP_SECRET değişikliği ve Güvenlik sayfasının kontrolleri.
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mails: { subject: string; text: string }[] = [];
vi.mock('../src/lib/server/email', () => ({ sendEmail: vi.fn(async (m: { subject: string; text: string }) => void mails.push(m)) }));
process.env.ADMIN_EMAIL = 'yonetici@ornek.com';

const { db, schema } = await import('../src/db');
const auth = await import('../src/lib/server/auth');
const state = await import('../src/lib/server/auth-state');
const second = await import('../src/lib/server/second-step');
const leak = await import('../src/lib/server/password-leak');
const { lockDown, recentSecurityEvents } = await import('../src/lib/server/lockdown');
const { audit, onSecurityEvent } = await import('../src/lib/server/audit');
const keys = await import('../src/lib/server/api-keys');
const { decryptSecret, encryptSecret } = await import('../src/lib/server/providers');
const { suppress, suppressionOf } = await import('../src/lib/server/subscribers');
const { secretChangedAt, syncSecret } = await import('../src/lib/server/secret-rotation');
const { env } = await import('../src/lib/server/env');
const { getSettings, setSetting } = await import('../src/lib/server/content');
const { hashIp } = await import('../src/lib/server/security');
const checks = await import('../src/lib/server/security-checks');
const { bypassed, noteArrival } = await import('../src/lib/server/access-path');
const { newestSecurityRelease } = await import('../src/lib/server/updates');
const { notifySecurityChange } = await import('../src/lib/server/security-mail');

function jar() {
  const store = new Map<string, string>();
  return {
    store,
    get: (k: string) => (store.has(k) ? { value: store.get(k)! } : undefined),
    set: (k: string, v: string) => void store.set(k, v),
    delete: (k: string) => void store.delete(k),
    has: (k: string) => store.has(k),
  } as unknown as import('astro').AstroCookies & { store: Map<string, string> };
}
const DAY = 86_400_000;
const GOOD = 'uzun-ve-tek-kullanimlik-1';
const addPasskey = (id: string) => db.insert(schema.passkeys).values({ id, publicKey: 'x', name: id }).run();
/** Sızıntı hizmetinin yerine: verilen parolalar sızmış sayılır. */
const leaks = (...passwords: string[]) => {
  const hashes = passwords.map((p) => createHash('sha1').update(p).digest('hex').toUpperCase());
  const mock = vi.fn(async (url: string) => new Response([...hashes.filter((h) => url.endsWith(h.slice(0, 5))).map((h) => `${h.slice(5)}:42`), `${'0'.repeat(35)}:0`].join('\r\n')));
  vi.stubGlobal('fetch', mock);
  return mock;
};

beforeEach(() => {
  mails.length = 0;
  for (const t of [schema.authState, schema.sessions, schema.passkeys, schema.recoveryCodes, schema.auditLog, schema.otpCodes]) db.delete(t).run();
  for (const k of ['apiKeys', 'loginSecondStep', 'passwordLeaked', 'passwordLeakAt', 'passwordLeakCheck', 'secretMark', 'secretChangedAt', 'seenCloudflareAt', 'seenDirectAt', 'adminUsername', 'adminPassword', 'loginPasskeyOnly']) setSetting(k, '');
  leaks();
});
afterEach(() => vi.unstubAllGlobals());

describe('girişin durumu', () => {
  it('sınır veritabanında sayılır; anahtardaki adres düz yazılmaz', () => {
    for (let i = 0; i < 3; i++) expect(state.loginLimit('giris:198.51.100.1', 3, 60_000)).toBe(true);
    expect(state.loginLimit('giris:198.51.100.1', 3, 60_000)).toBe(false);
    expect(state.loginLimit('giris:198.51.100.2', 3, 60_000)).toBe(true);
    const rows = db.select().from(schema.authState).all();
    expect(rows).toHaveLength(2);
    expect(JSON.stringify(rows)).not.toContain('198.51.100');
  });
  it('değer bir kez alınır, süresi geçen okunmaz', () => {
    state.putState('challenge', 'a', 'deger', 60_000);
    expect(state.takeState('challenge', 'a')).toBe('deger');
    expect(state.takeState('challenge', 'a')).toBeNull();
    state.putState('challenge', 'b', 'deger', -1);
    expect(state.getState('challenge', 'b')).toBeNull();
  });
});

describe('ikinci adım', () => {
  it('passkey ve kurtarma kodu olmadan açılamaz; hiçbir yol kalmadıysa parola yeter', () => {
    env.adminEmail = undefined as never;
    try {
      expect(second.canUseSecondStep()).toBe(false);
      addPasskey('pk');
      expect(second.canUseSecondStep()).toBe(false);
      auth.generateRecoveryCodes();
      expect(second.canUseSecondStep()).toBe(true);
      second.setSecondStep(true);
      expect(second.secondStepActive()).toBe(true);
      db.delete(schema.passkeys).run();
      expect(second.secondStepActive()).toBe(true);
      db.delete(schema.recoveryCodes).run();
      expect(second.secondStepActive()).toBe(false);
    } finally {
      env.adminEmail = 'yonetici@ornek.com';
    }
  });
  it('yalnızca parolayı doğrulayan tarayıcı bekler; hatırlanan cihaz ayar değişince unutulur', () => {
    const c = jar();
    expect(second.secondStepPending(c)).toBe(false);
    second.beginSecondStep(c);
    expect(second.secondStepPending(c)).toBe(true);
    expect(second.secondStepPending(jar())).toBe(false);
    // İmzası değiştirilmiş çerez geçmez.
    const forged = jar();
    for (const [k, v] of c.store) forged.store.set(k, `${v}x`);
    expect(second.secondStepPending(forged)).toBe(false);

    auth.createSession(c, 'test', 'Passkey');
    second.endSecondStep(c, true);
    expect(second.secondStepPending(c)).toBe(false);
    expect(second.isTrustedDevice(c)).toBe(true);
    expect(second.isTrustedDevice(jar())).toBe(false);
    second.setSecondStep(true);
    expect(second.isTrustedDevice(c)).toBe(false);
  });
  it('parola doğrulanmadan cihaz hatırlatılamaz', () => {
    const c = jar();
    auth.createSession(c, 'test', 'Passkey');
    second.endSecondStep(c, true);
    expect(second.isTrustedDevice(c)).toBe(false);
  });
});

describe('parola', () => {
  it('değişince diğer oturumlar kapanır, bu oturum kalır, hatırlanan cihazlar unutulur', async () => {
    const here = jar();
    const other = jar();
    auth.createSession(here, 'a', 'Passkey');
    auth.createSession(other, 'b', 'Passkey');
    second.beginSecondStep(other);
    second.endSecondStep(other, true);
    expect(second.isTrustedDevice(other)).toBe(true);
    expect(await auth.changeCredentials(here, 'yonetici', GOOD, GOOD)).toBe(1);
    expect(auth.hasSession(here)).toBe(true);
    expect(auth.hasSession(other)).toBe(false);
    expect(second.isTrustedDevice(other)).toBe(false);
    expect(auth.verifyPassword('yonetici', GOOD, '198.51.100.40')).toBe(true);
  });
  it('sızmış parola kabul edilmez; hizmete yalnızca özetin ilk beş karakteri gider', async () => {
    const mock = leaks('sizmis-parola-1234');
    await expect(auth.changeCredentials(jar(), 'yonetici', 'sizmis-parola-1234', 'sizmis-parola-1234')).rejects.toMatchObject({ key: 'leaked' });
    expect(auth.passwordSet()).toBe(false);
    expect(mock.mock.calls[0]![0]).toMatch(/\/range\/[0-9A-F]{5}$/);
  });
  it('hizmete ulaşılamazsa parola kabul edilir; kapatılınca sorulmaz', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('ağ yok'); }));
    await auth.changeCredentials(jar(), 'yonetici', GOOD, GOOD);
    expect(auth.passwordSet()).toBe(true);
    const mock = leaks(GOOD);
    leak.setLeakCheck(false);
    expect(await leak.isLeaked(GOOD)).toBeNull();
    expect(mock).not.toHaveBeenCalled();
  });
  it('kullanımdaki parola girişte yeniden denetlenir, ayda bir kez', async () => {
    const mock = leaks(GOOD);
    await leak.recheckLeak(GOOD);
    expect(leak.passwordLeaked()).toBe(true);
    await leak.recheckLeak(GOOD);
    expect(mock).toHaveBeenCalledTimes(1);
    leak.setLeakCheck(false);
    expect(leak.passwordLeaked()).toBe(false);
  });
});

describe('biri girdi', () => {
  it('diğer oturumları, anahtarları, hatırlanan cihazları ve eski kodları geçersiz kılar', () => {
    const here = jar();
    const thief = jar();
    auth.createSession(here, 'a', 'Passkey');
    auth.createSession(thief, 'b', 'Passkey');
    second.beginSecondStep(thief);
    second.endSecondStep(thief, true);
    const [old] = auth.generateRecoveryCodes();
    keys.createApiKey('Telefon');
    addPasskey('pk');
    const out = lockDown(here);
    expect(out).toMatchObject({ sessions: 1, keys: 1 });
    expect(auth.hasSession(here)).toBe(true);
    expect(auth.hasSession(thief)).toBe(false);
    expect(second.isTrustedDevice(thief)).toBe(false);
    expect(keys.listApiKeys()).toEqual([]);
    expect(auth.useRecoveryCode(old!, '198.51.100.50')).toBe(false);
    expect(auth.useRecoveryCode(out.codes[0]!, '198.51.100.51')).toBe(true);
    // Hangisinin yabancı olduğunu yalnızca yönetici bilir.
    expect(auth.listPasskeys()).toHaveLength(1);
  });
  it('son haftanın olaylarını gösterir, hatalı denemeleri göstermez', () => {
    audit('passkey-ekle', 'Yabancı');
    audit('giris-hatali', 'Parola');
    db.insert(schema.auditLog).values({ action: 'parola', createdAt: new Date(Date.now() - 8 * DAY) }).run();
    expect(recentSecurityEvents().map((e) => e.action)).toEqual(['passkey-ekle']);
  });
  it('güvenlik olayları dinleyiciye iletilir', () => {
    const seen: unknown[] = [];
    onSecurityEvent((e: unknown) => void seen.push(e));
    audit('parola', null);
    audit('yazi-sil' as never, 'x');
    expect(seen).toHaveLength(1);
    onSecurityEvent(() => {});
  });
});

describe('API anahtarının sınırları', () => {
  const request = (key: string) => new Request('https://blog.example/api/v1/posts', { method: 'POST', headers: { authorization: `Bearer ${key}` } });
  it('yalnızca seçilen türü ekler, süresi dolunca geçmez, geldiği ağ saklanır', () => {
    const key = keys.createApiKey('Yalnız görsel', { scopes: ['images'], days: 30 });
    expect(keys.requireApiKey(request(key), { ip: '198.51.100.60', country: 'TR' }, 'images').name).toBe('Yalnız görsel');
    expect(() => keys.requireApiKey(request(key), { ip: '198.51.100.60' }, 'posts')).toThrow(/cannot add posts/);
    expect(keys.listApiKeys()[0]).toMatchObject({ lastNetwork: hashIp('198.51.100.60'), scopes: ['images'] });
    setSetting('apiKeys', JSON.stringify(keys.listApiKeys().map((k) => ({ ...k, expiresAt: new Date(Date.now() - 1000).toISOString() }))));
    expect(keys.hasApiKey(request(key))).toBe(false);
    expect(() => keys.requireApiKey(request(key), { ip: '198.51.100.60' }, 'images')).toThrow(/expired/);
  });
  it('sınırlardan önceki anahtar her şeyi eklemeyi sürdürür; boş seçim ve bilinmeyen süre reddedilir', () => {
    const key = keys.createApiKey('Eski');
    setSetting('apiKeys', JSON.stringify(keys.listApiKeys().map(({ scopes: _s, expiresAt: _e, ...k }) => k)));
    expect(keys.requireApiKey(request(key), { ip: '198.51.100.61' }, 'pages').name).toBe('Eski');
    expect(() => keys.createApiKey('x', { scopes: [] })).toThrow();
    // Yalnızca aboneleri yöneten anahtar içerik ekleyemez; izin istenmeden verilmez.
    const form = keys.createApiKey('Form', { scopes: [], subscribers: true });
    expect(keys.requireApiKey(request(form), { ip: '198.51.100.62' }, 'subscribers').name).toBe('Form');
    expect(() => keys.requireApiKey(request(form), { ip: '198.51.100.62' }, 'posts')).toThrow(/cannot add posts/);
    expect(() => keys.requireApiKey(request(key), { ip: '198.51.100.62' }, 'subscribers')).toThrow(/may not manage/);
    expect(() => keys.createApiKey('x', { days: 7 })).toThrow();
  });
});

describe('APP_SECRET değişikliği', () => {
  it('şifreli ayarlar yeni anahtara taşınır; eski değer olmadan okunmaz', () => {
    const old = env.appSecret;
    syncSecret();
    expect(secretChangedAt()).toBeNull();
    setSetting('smtp-deneme', JSON.stringify({ pass: encryptSecret('gizli') }));
    suppress('cikan@ornek.com');
    const read = () => decryptSecret((JSON.parse(getSettings()['smtp-deneme']!) as { pass: string }).pass);
    try {
      (env as { appSecret: string }).appSecret = 'yepyeni-ve-uzun-bir-anahtar-degeri';
      expect(read()).not.toBe('gizli');
      (env as { appSecretOld?: string }).appSecretOld = old;
      expect(read()).toBe('gizli');
      expect(syncSecret()).toBe(2);
      expect(secretChangedAt()).not.toBeNull();
      (env as { appSecretOld?: string }).appSecretOld = undefined;
      expect(read()).toBe('gizli');
      // Listeden çıkan kişi yeni anahtarla da tanınır; içe aktarmayla geri dönemez.
      expect(suppressionOf('Cikan@ornek.com')).toBe('unsubscribed');
    } finally {
      (env as { appSecret: string }).appSecret = old;
      (env as { appSecretOld?: string }).appSecretOld = undefined;
      setSetting('smtp-deneme', '');
    }
  });
});

describe('kontroller', () => {
  const now = Date.now();
  const fail = (n: number, ip: (i: number) => string, ago = 3600_000) => {
    for (let i = 0; i < n; i++) db.insert(schema.auditLog).values({ action: 'giris-hatali', ipHash: ip(i), createdAt: new Date(now - ago - i * 1000) }).run();
  };
  it('tek tük yanlış parola uyarı değildir; çok deneme öneri, birkaç ağdan gelirse sorundur', () => {
    fail(2, () => 'a');
    expect(checks.loginAttempts(now)).toMatchObject({ week: 2, state: 'ok' });
    fail(4, () => 'a');
    expect(checks.loginAttempts(now).state).toBe('warn');
    fail(4, (i) => `ag-${i}`);
    expect(checks.loginAttempts(now).state).toBe('bad');
  });
  it('denemelerin ardından tanınmayan bir cihaz girerse sorundur; bilinen cihaz girerse değildir', () => {
    fail(5, () => 'a');
    const enter = (newDevice: boolean) => db.insert(schema.auditLog).values({ action: 'giris', newDevice, createdAt: new Date(now - 60_000) }).run();
    enter(false);
    expect(checks.loginAttempts(now)).toMatchObject({ state: 'warn', suspect: null });
    enter(true);
    expect(checks.loginAttempts(now).state).toBe('bad');
  });
  it('parola, passkey ve kurtarma kodları', async () => {
    const c = jar();
    const get = (key: string) => checks.securityChecks(c).find((x) => x.key === key)!;
    expect([get('password').state, get('passkey').state, get('recovery').state]).toEqual(['warn', 'warn', 'warn']);
    await auth.changeCredentials(c, 'yonetici', GOOD, GOOD);
    addPasskey('bir');
    addPasskey('iki');
    auth.generateRecoveryCodes();
    expect([get('password').state, get('passkey').state, get('recovery').state]).toEqual(['warn', 'ok', 'ok']);
    second.setSecondStep(true);
    expect(get('password').state).toBe('ok');
    leak.rememberLeak(true);
    expect(get('password').state).toBe('bad');
    setSetting('secretChangedAt', String(Date.now() + 1000));
    expect(get('recovery').state).toBe('bad');
    expect(checks.securityChecks(c).find((x) => x.key === 'api')).toBeUndefined();
  });
  it('sunucuya Cloudflare olmadan da ulaşıldığını iki yoldan istek gelince söyler', () => {
    noteArrival(new Headers(), '127.0.0.1');
    noteArrival(new Headers(), '173.245.48.10');
    expect(bypassed()).toBe(false);
    noteArrival(new Headers(), '203.0.113.80');
    expect(bypassed()).toBe(true);
    expect(bypassed(Date.now() + 8 * DAY)).toBe(false);
  });
  it('güvenlik düzeltmesi içeren en yeni sürümü bulur', () => {
    const list = [{ tag_name: 'v2.3.0', body: '### Added\n- x' }, { tag_name: 'v2.2.0', body: '### Security\n- y' }, { tag_name: 'v2.10.0', body: '### Fixed\n- a\n\n### Security\n- b' }, { tag_name: 'v3.0.0-beta', body: '### Security' }];
    expect(newestSecurityRelease(list)).toBe('v2.10.0');
    expect(newestSecurityRelease(null)).toBe('');
  });
});

it('güvenlik değişikliği e-postası ne yapılacağını söyler', () => {
  notifySecurityChange('Bir passkey silindi: Telefon', { userAgent: 'Mozilla/5.0 (Macintosh)', country: 'TR' });
  expect(mails[0]!.text).toContain('Bir passkey silindi: Telefon');
  expect(mails[0]!.text).toContain('/admin/security#kilit');
});
