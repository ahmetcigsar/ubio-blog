// Giriş: e-posta kodu yalnızca isteyen tarayıcıda çalışır, tek kullanımlıktır; tanımadık tarayıcıların kotası dolsa
// bile daha önce giriş yapılmış tarayıcı kod isteyebilir.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mails: string[] = [];
vi.mock('../src/lib/server/email', () => ({ sendEmail: vi.fn(async (m: { text: string }) => void mails.push(m.text)) }));
process.env.ADMIN_EMAIL = 'yonetici@ornek.com';

const { db, schema } = await import('../src/db');
const { inArray } = await import('drizzle-orm');
const auth = await import('../src/lib/server/auth');

/** AstroCookies'in testte yeterli kadarı. */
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
const lastCode = () => /(\d{8})/.exec(mails.at(-1) ?? '')?.[1] ?? '';
const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  mails.length = 0;
  db.delete(schema.otpCodes).run();
});

describe('e-posta kodu', () => {
  it('kod yalnızca isteyen tarayıcıda ve bir kez çalışır', async () => {
    const mine = jar();
    await auth.requestOtp(mine, 'Yonetici@Ornek.com', '198.51.100.10');
    await flush();
    const code = lastCode();
    expect(code).toHaveLength(8);
    expect(auth.verifyOtp(jar(), code)).toBe(false);
    expect(auth.verifyOtp(mine, code)).toBe(true);
    expect(auth.verifyOtp(mine, code)).toBe(false);
  });

  it('başka bir adres için kod gönderilmez, yanıt aynıdır', async () => {
    const c = jar();
    await auth.requestOtp(c, 'baskasi@ornek.com', '198.51.100.11');
    await flush();
    expect(mails).toHaveLength(0);
    expect(c.store.has('panel_kod')).toBe(true);
  });

  it('tek kaynak saatte üç koddan fazlasını isteyemez', async () => {
    for (let i = 0; i < 5; i++) {
      // Dakikada bir kuralı atlatmak için önceki kodlar geriye alınır.
      db.update(schema.otpCodes).set({ createdAt: new Date(Date.now() - 5 * 60_000) }).run();
      await auth.requestOtp(jar(), 'yonetici@ornek.com', '198.51.100.12');
    }
    await flush();
    expect(mails).toHaveLength(3);
  });

  it('ortak kota dolsa da daha önce giriş yapılmış tarayıcı kod alır', async () => {
    const now = Date.now();
    // Son 24 saatte 30 kod istenmiş (tanımadık tarayıcılardan): ortak kota dolu.
    for (let i = 0; i < 30; i++) db.insert(schema.otpCodes).values({ codeHash: `x${i}`, expiresAt: new Date(now + 600_000), createdAt: new Date(now - (i + 2) * 60_000) }).run();
    await auth.requestOtp(jar(), 'yonetici@ornek.com', '198.51.100.13');
    await flush();
    expect(mails).toHaveLength(0);
    const trusted = jar();
    auth.createSession(trusted, 'test', 'Passkey');
    await flush();
    mails.length = 0; // yeni cihaz bildirimi
    await auth.requestOtp(trusted, 'yonetici@ornek.com', '198.51.100.14');
    await flush();
    expect(mails).toHaveLength(1);
  });
});

describe('oturum', () => {
  const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';

  it('yeni tarayıcıdan girişte bir kez e-posta gider, aynı tarayıcıdan sonraki girişte gitmez', async () => {
    const c = jar();
    expect(auth.createSession(c, MAC, 'Passkey').newDevice).toBe(true);
    await flush();
    expect(mails).toHaveLength(1);
    expect(mails[0]).toContain('Mac · Safari');
    expect(auth.createSession(c, MAC, 'Passkey').newDevice).toBe(false);
    await flush();
    expect(mails).toHaveLength(1);
  });

  it('kullanılmayan oturum kapanır, kullanılan oturumun son görülmesi güncellenir', () => {
    db.delete(schema.sessions).run();
    const c = jar();
    auth.createSession(c, MAC, 'Passkey');
    const row = () => db.select().from(schema.sessions).get()!;
    const old = new Date(Date.now() - 2 * 86_400_000);
    db.update(schema.sessions).set({ lastSeenAt: old }).run();
    expect(auth.hasSession(c)).toBe(true);
    expect(row().lastSeenAt!.getTime()).toBeGreaterThan(old.getTime());
    db.update(schema.sessions).set({ lastSeenAt: new Date(Date.now() - (auth.sessionLimits().idle + 1) * 86_400_000) }).run();
    expect(auth.hasSession(c)).toBe(false);
    expect(auth.hasSession(c)).toBe(false);
  });

  it('girişten hemen sonra kimlik tazedir; süre geçince önemli işlem yeniden doğrulama ister', async () => {
    const c = jar();
    auth.createSession(c, MAC, 'Passkey');
    expect(auth.isFresh(c)).toBe(true);
    expect(auth.reauthRequired(c)).toBeNull();
    db.update(schema.sessions).set({ verifiedAt: new Date(Date.now() - (auth.FRESH_MINUTES + 1) * 60_000) }).run();
    expect(auth.isFresh(c)).toBe(false);
    const res = auth.reauthRequired(c)!;
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ dogrula: true });
    auth.markVerified(c);
    expect(auth.isFresh(c)).toBe(true);
    expect(auth.isFresh(jar())).toBe(false);
  });
});

describe('kurtarma kodları ve yalnızca passkey', () => {
  const addPasskey = () => db.insert(schema.passkeys).values({ id: 'pk-test', publicKey: 'x', name: 'Test' }).run();
  beforeEach(() => {
    db.delete(schema.recoveryCodes).run();
    db.delete(schema.passkeys).run();
    auth.setPasskeyOnly(false);
  });

  it('kod bir kez çalışır, büyük harf ve boşluk fark etmez; yeni takım eskileri geçersiz kılar', async () => {
    const codes = auth.generateRecoveryCodes();
    expect(codes).toHaveLength(auth.RECOVERY_COUNT);
    expect(codes[0]).toMatch(/^[a-z2-9]{5}-[a-z2-9]{5}$/);
    expect(auth.useRecoveryCode(` ${codes[0]!.toUpperCase()} `, '198.51.100.30')).toBe(true);
    expect(auth.useRecoveryCode(codes[0]!, '198.51.100.31')).toBe(false);
    expect(auth.recoveryStatus()).toMatchObject({ total: 10, left: 9 });
    await flush();
    expect(mails.at(-1)).toContain('9 kod kaldı');
    const fresh = auth.generateRecoveryCodes();
    expect(auth.useRecoveryCode(codes[1]!, '198.51.100.32')).toBe(false);
    expect(auth.useRecoveryCode(fresh[0]!, '198.51.100.32')).toBe(true);
  });

  it('tek kaynak saatte beş denemeden fazlasını yapamaz', () => {
    const [code] = auth.generateRecoveryCodes();
    for (let i = 0; i < 5; i++) expect(auth.useRecoveryCode('aaaaa-aaaaa', '198.51.100.33')).toBe(false);
    expect(auth.useRecoveryCode(code!, '198.51.100.33')).toBe(false);
    expect(auth.useRecoveryCode(code!, '198.51.100.34')).toBe(true);
  });

  it('yalnızca passkey açıkken e-posta kodu gönderilmez; passkey kalmazsa e-posta yeniden açılır', async () => {
    addPasskey();
    auth.setPasskeyOnly(true);
    expect(auth.emailLoginEnabled()).toBe(false);
    await auth.requestOtp(jar(), 'yonetici@ornek.com', '198.51.100.35');
    await flush();
    expect(mails).toHaveLength(0);
    db.delete(schema.passkeys).run();
    expect(auth.emailLoginEnabled()).toBe(true);
  });
});

describe('kullanıcı adı ve parola', () => {
  const clear = () => db.delete(schema.settings).where(inArray(schema.settings.key, ['adminUsername', 'adminPassword', 'loginEmailCode', 'loginPasskeyOnly'])).run();
  beforeEach(() => {
    clear();
    db.delete(schema.passkeys).run();
  });

  it('kurallara uymayan kullanıcı adı ve parola kaydedilmez', () => {
    const key = (fn: () => void) => {
      try {
        fn();
      } catch (err) {
        return (err as InstanceType<typeof auth.CredentialError>).key;
      }
    };
    expect(key(() => auth.setCredentials('a', 'uzun-bir-parola-1', 'uzun-bir-parola-1'))).toBe('username');
    expect(key(() => auth.setCredentials('ada lovelace', 'uzun-bir-parola-1', 'uzun-bir-parola-1'))).toBe('username');
    expect(key(() => auth.setCredentials('ada', 'kisa', 'kisa'))).toBe('short');
    expect(key(() => auth.setCredentials('ada', 'x'.repeat(201), 'x'.repeat(201)))).toBe('long');
    expect(key(() => auth.setCredentials('adalovelace12', 'AdaLovelace12', 'AdaLovelace12'))).toBe('same');
    expect(key(() => auth.setCredentials('ada', 'uzun-bir-parola-1', 'uzun-bir-parola-2'))).toBe('mismatch');
    expect(auth.passwordSet()).toBe(false);
  });

  it('parola özetlenerek saklanır; kullanıcı adında büyük-küçük harf fark etmez', () => {
    auth.setCredentials('Ada', 'çok gizli bir cümle', 'çok gizli bir cümle');
    const stored = db.select().from(schema.settings).all().find((s) => s.key === 'adminPassword')!.value;
    expect(stored).toMatch(/^scrypt\$32768\$8\$1\$/);
    expect(stored).not.toContain('gizli');
    expect(auth.adminUsername()).toBe('Ada');
    expect(auth.verifyPassword(' ada ', 'çok gizli bir cümle', '198.51.100.40')).toBe(true);
    expect(auth.verifyPassword('ada', 'çok gizli bir cümlE', '198.51.100.40')).toBe(false);
    expect(auth.verifyPassword('ayse', 'çok gizli bir cümle', '198.51.100.40')).toBe(false);
    expect(auth.verifyOwnPassword('çok gizli bir cümle', '198.51.100.40')).toBe(true);
  });

  it('tek kaynak saatte on denemeden fazlasını yapamaz', () => {
    auth.setCredentials('ada', 'çok gizli bir cümle', 'çok gizli bir cümle');
    for (let i = 0; i < 10; i++) expect(auth.verifyPassword('ada', 'yanlis-parola-123', '198.51.100.41')).toBe(false);
    expect(auth.verifyPassword('ada', 'çok gizli bir cümle', '198.51.100.41')).toBe(false);
    expect(auth.verifyPassword('ada', 'çok gizli bir cümle', '198.51.100.42')).toBe(true);
  });

  it('yalnızca passkey açıkken parolayla girilmez; passkey kalmazsa parola yeniden çalışır', () => {
    auth.setCredentials('ada', 'çok gizli bir cümle', 'çok gizli bir cümle');
    db.insert(schema.passkeys).values({ id: 'pk-parola', publicKey: 'x', name: 'Test' }).run();
    auth.setPasskeyOnly(true);
    expect(auth.passwordLoginEnabled()).toBe(false);
    expect(auth.verifyPassword('ada', 'çok gizli bir cümle', '198.51.100.43')).toBe(false);
    db.delete(schema.passkeys).run();
    expect(auth.passwordLoginEnabled()).toBe(true);
  });

  it('e-posta kodu: parolası olmayan eski kurulumlarda açık, parola belirlenince kapalı başlar', async () => {
    expect(auth.emailLoginEnabled()).toBe(true);
    auth.setCredentials('ada', 'çok gizli bir cümle', 'çok gizli bir cümle');
    expect(auth.emailLoginSetting()).toBe(false);
    expect(auth.emailLoginEnabled()).toBe(false);
    await auth.requestOtp(jar(), 'yonetici@ornek.com', '198.51.100.44');
    await flush();
    expect(mails).toHaveLength(0);
    auth.setEmailLogin(true);
    expect(auth.emailLoginEnabled()).toBe(true);
  });
});
