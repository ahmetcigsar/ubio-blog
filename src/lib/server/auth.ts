// Tek kullanıcılı giriş: passkey ya da e-postaya gönderilen tek kullanımlık kod.
import { randomBytes, randomInt } from 'node:crypto';
import type { AstroCookies } from 'astro';
import { and, eq, gt, isNull, lt, desc, ne } from 'drizzle-orm';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import type { AuthenticationResponseJSON, RegistrationResponseJSON, AuthenticatorTransport } from '@simplewebauthn/server';
import { db, schema } from '../../db';
import { env } from './env';
import { sendEmail } from './email';
import { hmac, rateLimit, safeEqual, sha256 } from './security';

const SESSION_COOKIE = 'ab_oturum';
const CHALLENGE_COOKIE = 'ab_sinama';
const NEXT_COOKIE = 'ab_sonra';
/** Kodu isteyen tarayıcıya verilen rastgele değer: kod yalnızca o tarayıcıdan doğrulanabilir. */
const OTP_COOKIE = 'ab_kod';
const SESSION_DAYS = 30;
const OTP_MINUTES = 10;
const OTP_MAX_ATTEMPTS = 5;
/** Kod uzunluğu ve günlük kod sayısı birlikte kaba kuvveti anlamsız kılar: günde en çok
 *  OTP_PER_DAY × OTP_MAX_ATTEMPTS tahmin, 10^OTP_DIGITS olasılık içinden. */
export const OTP_DIGITS = 8;
const OTP_PER_HOUR = 5;
const OTP_PER_DAY = 10;

const site = new URL(env.siteUrl);
const rpID = site.hostname;
const origin = site.origin;
const cookieBase = { httpOnly: true, secure: site.protocol === 'https:', sameSite: 'lax' as const, path: '/' };

// --- Oturum ---

export function createSession(cookies: AstroCookies, userAgent: string | null) {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86400_000);
  db.insert(schema.sessions).values({ tokenHash: sha256(token), userAgent: userAgent?.slice(0, 200), expiresAt }).run();
  db.delete(schema.sessions).where(lt(schema.sessions.expiresAt, new Date())).run();
  cookies.set(SESSION_COOKIE, token, { ...cookieBase, expires: expiresAt });
}

export function hasSession(cookies: AstroCookies) {
  const token = cookies.get(SESSION_COOKIE)?.value;
  if (!token) return false;
  const row = db
    .select()
    .from(schema.sessions)
    .where(and(eq(schema.sessions.tokenHash, sha256(token)), gt(schema.sessions.expiresAt, new Date())))
    .get();
  return Boolean(row);
}

export function destroySession(cookies: AstroCookies) {
  const token = cookies.get(SESSION_COOKIE)?.value;
  if (token) db.delete(schema.sessions).where(eq(schema.sessions.tokenHash, sha256(token))).run();
  cookies.delete(SESSION_COOKIE, { path: '/' });
}

/** Girişten önce açılmak istenen yönetim adresi (örn. telefondan paylaşım) girişten sonra açılır. */
/** Açık oturumlar; `current` bu tarayıcınınki. Kimlik, belirtecin özetinin ilk 16 karakteridir. */
export function listSessions(cookies: AstroCookies) {
  const token = cookies.get(SESSION_COOKIE)?.value;
  const mine = token ? sha256(token) : '';
  return db
    .select()
    .from(schema.sessions)
    .where(gt(schema.sessions.expiresAt, new Date()))
    .orderBy(desc(schema.sessions.createdAt))
    .all()
    .map((r) => ({ id: r.tokenHash.slice(0, 16), userAgent: r.userAgent, createdAt: r.createdAt, expiresAt: r.expiresAt, current: r.tokenHash === mine }));
}

/** Bu tarayıcınınki dışındaki oturumu kapatır (kendi oturumunuz için Çıkış kullanılır). */
export function revokeSession(cookies: AstroCookies, id: string) {
  const token = cookies.get(SESSION_COOKIE)?.value;
  const mine = token ? sha256(token) : '';
  const row = listSessions(cookies).find((s) => s.id === id && !s.current);
  if (!row) return false;
  const full = db.select({ h: schema.sessions.tokenHash }).from(schema.sessions).all().find((r) => r.h.startsWith(id) && r.h !== mine);
  if (!full) return false;
  db.delete(schema.sessions).where(eq(schema.sessions.tokenHash, full.h)).run();
  return true;
}

/** Bu tarayıcınınki dışındaki bütün oturumları kapatır; kapatılan oturum sayısını döndürür. */
export function revokeOtherSessions(cookies: AstroCookies) {
  const token = cookies.get(SESSION_COOKIE)?.value;
  if (!token) return 0;
  return db.delete(schema.sessions).where(ne(schema.sessions.tokenHash, sha256(token))).returning({ h: schema.sessions.tokenHash }).all().length;
}

export function rememberNext(cookies: AstroCookies, target: string) {
  if (/^\/yonetim(\/|$)/.test(target) && !target.startsWith('/yonetim/giris')) cookies.set(NEXT_COOKIE, target.slice(0, 1000), { ...cookieBase, maxAge: 900 });
}
export function takeNext(cookies: AstroCookies) {
  const v = cookies.get(NEXT_COOKIE)?.value;
  cookies.delete(NEXT_COOKIE, { path: '/' });
  return v && /^\/yonetim(\/|$|\?)/.test(v) && !v.startsWith('//') ? v : '/yonetim';
}

// --- E-posta kodu ---

/** Adres yöneticiye ait değilse sessizce hiçbir şey yapmaz; yanıt (çerez ve süre) her durumda aynıdır.
 *  Kod, isteyen tarayıcıya verilen rastgele değerle birlikte özetlenir: başka bir tarayıcı doğru kodu bilse
 *  bile giremez, yanlış kod göndererek yöneticinin kodunu da yakamaz. */
export async function requestOtp(cookies: AstroCookies, email: string) {
  const nonce = randomBytes(18).toString('base64url');
  cookies.set(OTP_COOKIE, nonce, { ...cookieBase, maxAge: OTP_MINUTES * 60 + 300 });
  if (!env.adminEmail || email.trim().toLowerCase() !== env.adminEmail) return;
  const recent = db
    .select()
    .from(schema.otpCodes)
    .where(gt(schema.otpCodes.createdAt, new Date(Date.now() - 86_400_000)))
    .orderBy(desc(schema.otpCodes.createdAt))
    .all();
  // Dakikada en fazla 1, saatte en fazla 5, günde en fazla 10 kod.
  const lastHour = recent.filter((r) => Date.now() - r.createdAt.getTime() < 3600_000).length;
  if (recent.length >= OTP_PER_DAY || lastHour >= OTP_PER_HOUR || (recent[0] && Date.now() - recent[0].createdAt.getTime() < 60_000)) return;

  const code = String(randomInt(0, 10 ** OTP_DIGITS)).padStart(OTP_DIGITS, '0');
  // Günlük sınır son 24 saatin kodlarını saydığı için eski kodlar iki gün sonra silinir.
  db.delete(schema.otpCodes).where(lt(schema.otpCodes.expiresAt, new Date(Date.now() - 2 * 86_400_000))).run();
  db.insert(schema.otpCodes)
    .values({ codeHash: hmac(`otp:${nonce}:${code}`), expiresAt: new Date(Date.now() + OTP_MINUTES * 60_000) })
    .run();
  // Gönderim beklenmez: yanıt süresi adresin doğru olup olmadığını ele vermesin.
  // Kod konuya yazılmaz; kilit ekranındaki bildirimde görünmesin.
  void sendEmail({
    to: env.adminEmail,
    subject: 'ahmet.bio giriş kodu',
    text: `ahmet.bio yönetim paneli giriş kodunuz: ${code}\n\nKod ${OTP_MINUTES} dakika geçerlidir ve yalnızca kodu istediğiniz tarayıcıda çalışır. Bu isteği siz yapmadıysanız bu e-postayı yok sayın.`,
  }).catch((err) => console.error('[giriş] kod e-postası gönderilemedi:', err));
}

export function verifyOtp(cookies: AstroCookies, code: string) {
  const nonce = cookies.get(OTP_COOKIE)?.value;
  if (!nonce) return false;
  const digits = code.replace(/\D/g, '');
  // Uzunluğu tutmayan giriş (yazım hatası) deneme hakkından düşmez, ama kabul de edilmez.
  if (digits.length !== OTP_DIGITS) return false;
  // Deneme hakkı tarayıcı başınadır: başkasının yanlış denemeleri yöneticinin kodunu geçersiz kılamaz.
  if (!rateLimit(`otp:${sha256(nonce)}`, OTP_MAX_ATTEMPTS, OTP_MINUTES * 60_000)) return false;
  const hash = hmac(`otp:${nonce}:${digits}`);
  const row = db
    .select()
    .from(schema.otpCodes)
    .where(and(isNull(schema.otpCodes.usedAt), gt(schema.otpCodes.expiresAt, new Date())))
    .all()
    .find((r) => safeEqual(r.codeHash, hash));
  if (!row) return false;
  db.update(schema.otpCodes).set({ usedAt: new Date() }).where(eq(schema.otpCodes.id, row.id)).run();
  cookies.delete(OTP_COOKIE, { path: '/' });
  return true;
}

// --- Passkey ---

function setChallenge(cookies: AstroCookies, challenge: string) {
  cookies.set(CHALLENGE_COOKIE, `${challenge}.${hmac(`chal:${challenge}`)}`, { ...cookieBase, maxAge: 300 });
}
function takeChallenge(cookies: AstroCookies) {
  const raw = cookies.get(CHALLENGE_COOKIE)?.value;
  cookies.delete(CHALLENGE_COOKIE, { path: '/' });
  const [challenge, sig] = raw?.split('.') ?? [];
  return challenge && sig && safeEqual(sig, hmac(`chal:${challenge}`)) ? challenge : null;
}

export const listPasskeys = () => db.select().from(schema.passkeys).orderBy(schema.passkeys.createdAt).all();

export async function passkeyRegisterOptions(cookies: AstroCookies) {
  const existing = listPasskeys();
  const options = await generateRegistrationOptions({
    rpName: 'ahmet.bio',
    rpID,
    userName: env.adminEmail ?? 'ahmet',
    userID: new TextEncoder().encode('ahmet-bio-admin'),
    attestationType: 'none',
    excludeCredentials: existing.map((p) => ({ id: p.id, transports: p.transports as AuthenticatorTransport[] })),
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
  });
  setChallenge(cookies, options.challenge);
  return options;
}

export async function passkeyRegisterVerify(cookies: AstroCookies, response: RegistrationResponseJSON, name: string) {
  const expectedChallenge = takeChallenge(cookies);
  if (!expectedChallenge) return false;
  const result = await verifyRegistrationResponse({ response, expectedChallenge, expectedOrigin: origin, expectedRPID: rpID });
  if (!result.verified || !result.registrationInfo) return false;
  const { credential } = result.registrationInfo;
  db.insert(schema.passkeys)
    .values({
      id: credential.id,
      publicKey: Buffer.from(credential.publicKey).toString('base64url'),
      counter: credential.counter,
      transports: credential.transports ?? [],
      name: name.trim().slice(0, 60) || 'Passkey',
    })
    .run();
  return true;
}

export async function passkeyLoginOptions(cookies: AstroCookies) {
  const options = await generateAuthenticationOptions({ rpID, userVerification: 'required' });
  setChallenge(cookies, options.challenge);
  return options;
}

export async function passkeyLoginVerify(cookies: AstroCookies, response: AuthenticationResponseJSON) {
  const expectedChallenge = takeChallenge(cookies);
  if (!expectedChallenge) return false;
  const key = db.select().from(schema.passkeys).where(eq(schema.passkeys.id, response.id)).get();
  if (!key) return false;
  const result = await verifyAuthenticationResponse({
    response,
    expectedChallenge,
    expectedOrigin: origin,
    expectedRPID: rpID,
    credential: {
      id: key.id,
      publicKey: new Uint8Array(Buffer.from(key.publicKey, 'base64url')),
      counter: key.counter,
      transports: key.transports as AuthenticatorTransport[],
    },
  });
  if (!result.verified) return false;
  db.update(schema.passkeys)
    .set({ counter: result.authenticationInfo.newCounter, lastUsedAt: new Date() })
    .where(eq(schema.passkeys.id, key.id))
    .run();
  return true;
}

export function deletePasskey(id: string) {
  db.delete(schema.passkeys).where(eq(schema.passkeys.id, id)).run();
}
