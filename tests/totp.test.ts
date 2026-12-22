// Doğrulama uygulaması (TOTP): RFC 6238 değerleri, kurulum, bir kez çalışan kod, saat farkı, deneme sınırı ve ikinci adım.
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/server/email', () => ({ sendEmail: vi.fn(async () => {}) }));

const { db, schema } = await import('../src/db');
const auth = await import('../src/lib/server/auth');
const second = await import('../src/lib/server/second-step');
const totp = await import('../src/lib/server/totp');
const { env } = await import('../src/lib/server/env');
const { reencrypt } = await import('../src/lib/server/providers');
const { getSettings, setSetting } = await import('../src/lib/server/content');
const { qrMatrix } = await import('../src/lib/qr');

function jar() {
  const store = new Map<string, string>();
  return {
    get: (k: string) => (store.has(k) ? { value: store.get(k)! } : undefined),
    set: (k: string, v: string) => void store.set(k, v),
    delete: (k: string) => void store.delete(k),
  } as unknown as import('astro').AstroCookies;
}
/** Uygulamanın yaptığı: anahtarı base32'den çözer. */
function secretOf(key: string) {
  const bits = [...key].map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('');
  return Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
}
const NOW = 1_800_000_015_000;
const STEP = 30_000;
const codeAt = (secret: Uint8Array, at: number) => totp.totpCode(secret, Math.floor(at / STEP));
function install(at = NOW) {
  const setup = totp.startTotp('ada');
  const secret = secretOf(setup.key);
  expect(totp.confirmTotp(setup.id, codeAt(secret, at), at)).toBe(true);
  return secret;
}

const adminEmail = env.adminEmail;
beforeEach(() => {
  env.adminEmail = undefined as never;
  for (const t of [schema.authState, schema.sessions, schema.passkeys, schema.recoveryCodes, schema.settings]) db.delete(t).run();
});
afterAll(() => {
  env.adminEmail = adminEmail;
});

describe('kod', () => {
  it('RFC 6238 ve RFC 4648 örnekleri', () => {
    const secret = Buffer.from('12345678901234567890');
    // Belgedeki sekiz haneli değerlerin son altı hanesi.
    for (const [seconds, code] of [[59, '287082'], [1111111109, '081804'], [1111111111, '050471'], [1234567890, '005924'], [2000000000, '279037'], [20000000000, '353130']] as const)
      expect(codeAt(secret, seconds * 1000), String(seconds)).toBe(code);
    for (const [text, out] of [['', ''], ['f', 'MY'], ['fo', 'MZXQ'], ['foo', 'MZXW6'], ['foob', 'MZXW6YQ'], ['fooba', 'MZXW6YTB'], ['foobar', 'MZXW6YTBOI']] as const)
      expect(totp.base32(Buffer.from(text)), text).toBe(out);
    expect(secretOf(totp.base32(secret))).toEqual(secret);
  });
});

describe('kurulum', () => {
  it('ilk doğru koda dek hiçbir şey değişmez; anahtar düz saklanmaz', () => {
    const setup = totp.startTotp('ada');
    const secret = secretOf(setup.key);
    expect(secret).toHaveLength(20);
    expect(totp.totpReady()).toBe(false);
    expect(totp.confirmTotp(setup.id, codeAt(secret, NOW - 5 * STEP), NOW)).toBe(false);
    expect(totp.confirmTotp('baska', codeAt(secret, NOW), NOW)).toBe(false);
    expect(totp.pendingTotp(setup.id, 'ada')).toEqual(setup);
    expect(totp.totpReady()).toBe(false);

    const kept = () => JSON.stringify([db.select().from(schema.settings).all(), db.select().from(schema.authState).all()]);
    const hidden = () => [setup.key, secret.toString('base64url'), secret.toString('hex')].every((s) => !kept().includes(s));
    expect(hidden()).toBe(true);
    // Boşluklu yazılan kod da geçer.
    expect(totp.confirmTotp(setup.id, codeAt(secret, NOW).replace(/^(...)/, '$1 '), NOW)).toBe(true);
    expect(totp.totpReady()).toBe(true);
    expect(totp.totpAddedAt()?.getTime()).toBe(NOW);
    expect(hidden()).toBe(true);
    // Kurulum bir kez tamamlanır.
    expect(totp.pendingTotp(setup.id, 'ada')).toBeNull();
    expect(totp.confirmTotp(setup.id, codeAt(secret, NOW), NOW)).toBe(false);
  });
  it('süresi dolan kurulum tamamlanamaz', () => {
    const setup = totp.startTotp('ada');
    db.update(schema.authState).set({ expiresAt: Date.now() - 1 }).run();
    expect(totp.pendingTotp(setup.id, 'ada')).toBeNull();
    expect(totp.confirmTotp(setup.id, codeAt(secretOf(setup.key), NOW), NOW)).toBe(false);
  });
  it('adres uygulamaların beklediği biçimdedir ve her kullanıcı adıyla QR koduna sığar', () => {
    const { uri, key } = totp.startTotp('ada@ornek');
    const url = new URL(uri);
    expect(uri).toMatch(/^otpauth:\/\/totp\/[^/?]+:ada%40ornek\?/);
    expect(url.searchParams.get('secret')).toBe(key);
    expect(url.searchParams.get('issuer')).toBeTruthy();
    for (const name of ['a'.repeat(40), 'ğ'.repeat(40), '漢'.repeat(40)]) expect(() => qrMatrix(totp.startTotp(name).uri), name).not.toThrow();
  });
  it('APP_SECRET değişince önceki anahtarla çevrilir; çevrilemeyen anahtar kurulmamış sayılır', () => {
    const secret = install();
    const old = env.appSecret;
    try {
      env.appSecret = 'yeni-anahtar';
      expect(totp.totpReady()).toBe(false);
      env.appSecretOld = old;
      setSetting('loginTotp', reencrypt(getSettings().loginTotp!));
      env.appSecretOld = undefined as never;
      expect(totp.totpReady()).toBe(true);
      expect(totp.verifyTotp(jar(), codeAt(secret, NOW + STEP), NOW + STEP)).toBe('ok');
    } finally {
      env.appSecret = old;
      env.appSecretOld = undefined as never;
    }
    setSetting('loginTotp', 'bozuk');
    expect(totp.totpReady()).toBe(false);
  });
});

describe('giriş kodu', () => {
  it('bir kez çalışır; kurulumda kullanılan kod da yeniden geçmez', () => {
    const secret = install();
    expect(totp.verifyTotp(jar(), codeAt(secret, NOW), NOW)).toBe('wrong');
    const later = NOW + STEP;
    expect(totp.verifyTotp(jar(), codeAt(secret, later), later)).toBe('ok');
    expect(totp.verifyTotp(jar(), codeAt(secret, later), later)).toBe('wrong');
    // Kullanılandan önceki adımın kodu da artık geçmez.
    expect(totp.verifyTotp(jar(), codeAt(secret, NOW), later)).toBe('wrong');
  });
  it('bir adım saat farkı kabul edilir, iki adım edilmez', () => {
    const secret = install();
    const at = NOW + 10 * STEP;
    expect(totp.verifyTotp(jar(), codeAt(secret, at - 2 * STEP), at)).toBe('wrong');
    expect(totp.verifyTotp(jar(), codeAt(secret, at + 2 * STEP), at)).toBe('wrong');
    expect(totp.verifyTotp(jar(), codeAt(secret, at - STEP), at)).toBe('ok');
    expect(totp.verifyTotp(jar(), codeAt(secret, at + STEP), at)).toBe('ok');
  });
  it('saatte on deneme; bilinen tarayıcının hakkı ayrıdır, eksik haneli kod saymaz', () => {
    const secret = install();
    const at = NOW + 10 * STEP;
    const wrong = String((Number(codeAt(secret, at)) + 1) % 1e6).padStart(6, '0');
    for (let i = 0; i < 15; i++) expect(totp.verifyTotp(jar(), '123', at)).toBe('wrong');
    for (let i = 0; i < 10; i++) expect(totp.verifyTotp(jar(), wrong, at)).not.toBe('limit');
    expect(totp.verifyTotp(jar(), codeAt(secret, at), at)).toBe('limit');
    const known = jar();
    auth.createSession(known, 'test', 'Passkey');
    expect(totp.verifyTotp(known, codeAt(secret, at + STEP), at + STEP)).toBe('ok');
  });
  it('kaldırılınca hiçbir kod geçmez', () => {
    const secret = install();
    totp.removeTotp();
    expect(totp.totpReady()).toBe(false);
    expect(totp.verifyTotp(jar(), codeAt(secret, NOW + STEP), NOW + STEP)).toBe('wrong');
  });
});

describe('ikinci adım', () => {
  it('passkey ve e-posta olmadan uygulamayla açılabilir; kod yalnızca paroladan sonra sorulur', () => {
    auth.generateRecoveryCodes();
    expect(second.canUseSecondStep()).toBe(false);
    install();
    expect(second.canUseSecondStep()).toBe(true);
    second.setSecondStep(true);
    expect(second.secondStepActive()).toBe(true);
    const c = jar();
    expect(second.secondStepApp(c)).toBe(false);
    second.beginSecondStep(c);
    expect(second.secondStepApp(c)).toBe(true);
    expect(second.secondStepEmail(c)).toBe(false);
    // Kurtarma kodları bitse de uygulama ikinci adımı ayakta tutar.
    db.delete(schema.recoveryCodes).run();
    expect(second.secondStepActive()).toBe(true);
    expect(second.canUseSecondStep()).toBe(false);
  });
});
