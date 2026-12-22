// Tek kullanıcılı giriş: kullanıcı adı ve parola, passkey, e-postaya gönderilen tek kullanımlık kod ya da kurtarma kodu.
// Kurulumda parola belirlenir; passkey ve e-posta kodu sonradan açılan seçeneklerdir.
import { panelTag, pt } from '../pt';
import { adm, toInternalAdmin } from '../admin-path';
import { timeZone } from '../time';
import { randomBytes, randomInt, scryptSync } from 'node:crypto';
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
import { env, siteHost } from './env';
import { sendEmail } from './email';
import { dropAll, loginLimit, loginLimitIp, putState, takeState } from './auth-state';
import { hmac, hmacMatches, rateLimit, safeEqual, sha256 } from './security';
import { audit, type AuditCtx } from './audit';
import { countryLabel, deviceInfo } from '../device';
import { getSetting } from './site-settings';
import { getSettings, setSetting } from './content';
import { isLeaked, rememberLeak } from './password-leak';
import { mailReady } from './providers';

const site = new URL(env.siteUrl);
const rpID = site.hostname;
const origin = site.origin;
const secure = site.protocol === 'https:';
export const cookieBase = { httpOnly: true, secure, sameSite: 'lax' as const, path: '/' };
/** HTTPS'te çerezler `__Host-` önekiyle yazılır: tarayıcı bunları yalnızca bu alan adından, güvenli bağlantıyla ve
 *  alt alan adı belirtilmeden kabul eder; bir alt alan adı oturum çerezini ezemez ya da önceden yerleştiremez. */
export const cookieName = (name: string) => (secure ? `__Host-${name}` : name);
const SESSION_COOKIE = cookieName('panel_oturum');
const CHALLENGE_COOKIE = cookieName('panel_sinama');
const NEXT_COOKIE = cookieName('panel_sonra');
// Çerez adları değişmeden önce açılmış oturum ve tanınan tarayıcı: okunmaya devam eder, yeni adla yazılır.
const OLD_SESSION_COOKIE = cookieName('ab_oturum');
const OLD_DEVICE_COOKIE = cookieName('ab_cihaz');
/** Kodu isteyen tarayıcıya verilen rastgele değer: kod yalnızca o tarayıcıdan doğrulanabilir. */
const OTP_COOKIE = cookieName('panel_kod');
/** Daha önce giriş yapılmış tarayıcı: kod isteği tanımadık tarayıcıların ortak kotasından etkilenmez. */
const DEVICE_COOKIE = cookieName('panel_cihaz');
/** Oturumun en uzun süresi ve kullanılmadan açık kalabileceği süre (gün): Güvenlik sayfasından seçilir. */
export const SESSION_CHOICES = [7, 30, 90];
export const IDLE_CHOICES = [1, 7, 30];
export function sessionLimits() {
  const s = getSettings();
  const pick = (v: string | undefined, choices: number[], def: number) => (choices.includes(Number(v)) ? Number(v) : def);
  return { days: pick(s.sessionDays, SESSION_CHOICES, 30), idle: pick(s.sessionIdleDays, IDLE_CHOICES, 7) };
}
/** Son görülme en çok bu sıklıkla yazılır: her istekte veritabanına yazılmasın. */
const SEEN_EVERY_MS = 5 * 60_000;
/** Önemli işlemler (passkey ekleme ya da silme, yedek ve abone indirme) için kimliğin bu kadar dakika içinde doğrulanmış olması gerekir. */
export const FRESH_MINUTES = 10;
const OTP_MINUTES = 10;
const OTP_MAX_ATTEMPTS = 5;
/** Kod uzunluğu ve günlük kod sayısı birlikte kaba kuvveti anlamsız kılar: günde en çok
 *  OTP_PER_DAY × OTP_MAX_ATTEMPTS tahmin, 10^OTP_DIGITS olasılık içinden. */
export const OTP_DIGITS = 8;
/** Tanımadık tarayıcıların ortak kotası. Biri bu kotayı doldursa bile daha önce giriş yapılmış tarayıcılar
 *  kendi sınırlarıyla kod isteyebilir; yönetici dışarıda kalmaz. */
const OTP_PER_HOUR = 10;
const OTP_PER_DAY = 30;
/** Tek bir kaynağın (IP) ya da bilinen bir tarayıcının saatlik kod sınırı. */
const OTP_PER_SOURCE_HOUR = 3;
const OTP_PER_DEVICE_HOUR = 5;


// --- Oturum ---

/** Oturum açar. Bu tarayıcıdan daha önce giriş yapılmamışsa yöneticiye e-posta gider; dönen değer bunu söyler
 *  (hareket kaydına "yeni cihaz" olarak yazılsın diye). */
export function createSession(cookies: AstroCookies, userAgent: string | null, method: string, country?: string | null) {
  const token = randomBytes(32).toString('base64url');
  const now = new Date();
  const expiresAt = new Date(now.getTime() + sessionLimits().days * 86400_000);
  db.insert(schema.sessions).values({ tokenHash: sha256(token), userAgent: userAgent?.slice(0, 200), expiresAt, lastSeenAt: now, verifiedAt: now, country: country ?? null }).run();
  db.delete(schema.sessions).where(lt(schema.sessions.expiresAt, now)).run();
  cookies.set(SESSION_COOKIE, token, { ...cookieBase, expires: expiresAt });
  const newDevice = !deviceId(cookies);
  rememberDevice(cookies);
  if (newDevice) notifyNewDevice(userAgent, method, now, country);
  return { newDevice };
}

/** Doğrulanmış girişi tamamlar: oturumu açar ve hareket kaydına yazar. */
export function signIn(cookies: AstroCookies, method: string, ctx: AuditCtx) {
  const { newDevice } = createSession(cookies, ctx.userAgent ?? null, method, ctx.country);
  audit('giris', newDevice ? pt('{method} · new device', { method }) : method, { ...ctx, newDevice });
}

/** Tanınmayan tarayıcıdan giriş: yöneticiye haber verilir. Gönderim beklenmez; giriş e-postaya takılmaz. */
function notifyNewDevice(userAgent: string | null, method: string, at: Date, country?: string | null) {
  if (!env.adminEmail) return;
  const when = new Intl.DateTimeFormat(panelTag(), { dateStyle: 'long', timeStyle: 'short', timeZone: timeZone() }).format(at);
  void sendEmail({
    to: env.adminEmail,
    subject: pt('{siteHost}: sign-in from a new device', { siteHost }),
    text: [
      pt('Someone signed in to the admin panel from a device that has not been seen before.'),
      '',
      pt('Device: {name}', { name: deviceInfo(userAgent).name }),
      pt('Method: {method}', { method }),
      ...(country ? [pt('Location: {country}', { country: countryLabel(country) })] : []),
      pt('Time: {when}', { when }),
      '',
      pt('If this was not you, end the other sessions at {origin}{v2} right away and review your list of passkeys.', { origin, v2: adm('/security') }),
    ].join('\n'),
  }).catch((err) => console.error('[sign-in] new device email could not be sent:', err));
}

/** Giriş yapılan tarayıcıyı bir yıl boyunca tanır (imzalı rastgele kimlik; kişisel veri içermez). */
function rememberDevice(cookies: AstroCookies) {
  const id = deviceId(cookies) ?? randomBytes(12).toString('base64url');
  cookies.set(DEVICE_COOKIE, `${id}.${hmac(`cihaz:${id}`)}`, { ...cookieBase, maxAge: 365 * 86400 });
}
export function deviceId(cookies: AstroCookies) {
  const [id, sig] = (cookies.get(DEVICE_COOKIE) ?? cookies.get(OLD_DEVICE_COOKIE))?.value.split('.') ?? [];
  return id && sig && hmacMatches(`cihaz:${id}`, sig) ? id : null;
}

/** Bu tarayıcının oturum belirteci (yeni ya da önceki çerez adıyla). Belirteç yalnızca buradan okunur: çıkış, liste ve
 *  kapatma, oturumu açık sayan denetimle aynı çerezi görsün. */
const sessionToken = (cookies: AstroCookies) => (cookies.get(SESSION_COOKIE) ?? cookies.get(OLD_SESSION_COOKIE))?.value;

function currentSession(cookies: AstroCookies) {
  const token = sessionToken(cookies);
  if (!token) return undefined;
  return db
    .select()
    .from(schema.sessions)
    .where(and(eq(schema.sessions.tokenHash, sha256(token)), gt(schema.sessions.expiresAt, new Date())))
    .get();
}

/** Geçerli oturum var mı. Uzun süredir kullanılmayan ya da (süre sonradan kısaltıldıysa) süresi dolan oturum burada kapanır; kullanılan oturumun son görülme
 *  zamanı beş dakikada bir güncellenir. */
export function hasSession(cookies: AstroCookies) {
  const row = currentSession(cookies);
  if (!row) return false;
  const now = Date.now();
  const seen = (row.lastSeenAt ?? row.createdAt).getTime();
  const { days, idle } = sessionLimits();
  if (now - seen > idle * 86_400_000 || now - row.createdAt.getTime() > days * 86_400_000) {
    db.delete(schema.sessions).where(eq(schema.sessions.tokenHash, row.tokenHash)).run();
    return false;
  }
  if (now - seen > SEEN_EVERY_MS) db.update(schema.sessions).set({ lastSeenAt: new Date(now) }).where(eq(schema.sessions.tokenHash, row.tokenHash)).run();
  return true;
}

/** Kimlik son {FRESH_MINUTES} dakika içinde doğrulandı mı (giriş ya da yeniden doğrulama). */
export function isFresh(cookies: AstroCookies) {
  const at = currentSession(cookies)?.verifiedAt;
  return Boolean(at && Date.now() - at.getTime() < FRESH_MINUTES * 60_000);
}

/** Yeniden doğrulama başarılı: bu oturum {FRESH_MINUTES} dakika boyunca önemli işlemleri yapabilir. */
export function markVerified(cookies: AstroCookies) {
  const row = currentSession(cookies);
  if (row) db.update(schema.sessions).set({ verifiedAt: new Date() }).where(eq(schema.sessions.tokenHash, row.tokenHash)).run();
}

/** Önemli işlem uçları için: kimlik taze değilse 403 yanıtı, tazeyse null. Panel bu yanıtı görünce doğrulama penceresini açar. */
export function reauthRequired(cookies: AstroCookies) {
  if (isFresh(cookies)) return null;
  return Response.json({ error: pt('Confirm it’s you again for this action.'), dogrula: true }, { status: 403, headers: { 'Cache-Control': 'no-store' } });
}

export function destroySession(cookies: AstroCookies) {
  const token = sessionToken(cookies);
  if (token) db.delete(schema.sessions).where(eq(schema.sessions.tokenHash, sha256(token))).run();
  cookies.delete(SESSION_COOKIE, cookieBase);
  cookies.delete(OLD_SESSION_COOKIE, cookieBase);
}

/** Açık oturumlar; `current` bu tarayıcınınki. Kimlik, belirtecin özetinin ilk 16 karakteridir. */
export function listSessions(cookies: AstroCookies) {
  const token = sessionToken(cookies);
  const mine = token ? sha256(token) : '';
  return db
    .select()
    .from(schema.sessions)
    .where(gt(schema.sessions.expiresAt, new Date()))
    .orderBy(desc(schema.sessions.createdAt))
    .all()
    .map((r) => ({ id: r.tokenHash.slice(0, 16), userAgent: r.userAgent, country: r.country, createdAt: r.createdAt, expiresAt: r.expiresAt, lastSeenAt: r.lastSeenAt ?? r.createdAt, current: r.tokenHash === mine }));
}

/** Bu tarayıcınınki dışındaki oturumu kapatır (kendi oturumunuz için Çıkış kullanılır). */
export function revokeSession(cookies: AstroCookies, id: string) {
  const token = sessionToken(cookies);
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
  const token = sessionToken(cookies);
  if (!token) return 0;
  return db.delete(schema.sessions).where(ne(schema.sessions.tokenHash, sha256(token))).returning({ h: schema.sessions.tokenHash }).all().length;
}

/** Panel içi bir adres mi (dış adresiyle: /admin/yazilar?durum=taslak). */
const inPanel = (target: string) => toInternalAdmin(target.split(/[?#]/)[0]!) !== null;
/** Girişten önce açılmak istenen yönetim adresi (örn. telefondan paylaşım) girişten sonra açılır. */
export function rememberNext(cookies: AstroCookies, target: string) {
  if (inPanel(target) && !target.startsWith(adm('/login'))) cookies.set(NEXT_COOKIE, target.slice(0, 1000), { ...cookieBase, maxAge: 900 });
}
export function takeNext(cookies: AstroCookies) {
  const v = cookies.get(NEXT_COOKIE)?.value;
  cookies.delete(NEXT_COOKIE, cookieBase);
  return v && inPanel(v) && !v.startsWith('//') ? v : adm();
}

// --- E-posta kodu ---

/** Adres yöneticiye ait değilse sessizce hiçbir şey yapmaz; yanıt (çerez ve süre) her durumda aynıdır.
 *  Kod, isteyen tarayıcıya verilen rastgele değerle birlikte özetlenir: başka bir tarayıcı doğru kodu bilse
 *  bile giremez, yanlış kod göndererek yöneticinin kodunu da yakamaz. `allowed`: e-posta kodu tek başına giriş yolu
 *  olarak kapalıyken paroladan sonraki ikinci adımda kullanılabilir (bkz. second-step). */
export async function requestOtp(cookies: AstroCookies, email: string, ip: string, allowed = emailLoginEnabled) {
  const nonce = randomBytes(18).toString('base64url');
  cookies.set(OTP_COOKIE, nonce, { ...cookieBase, maxAge: OTP_MINUTES * 60 + 300 });
  if (!env.adminEmail || email.trim().toLowerCase() !== env.adminEmail) return;
  if (!allowed()) return;
  if (!otpAllowed(deviceId(cookies), ip)) return;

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
    subject: pt('{siteHost} sign-in code', { siteHost }),
    text: pt('Your sign-in code for the {siteHost} admin panel: {code}\n\nThe code is valid for {OTP_MINUTES} minutes and works only in the browser where you requested it. If you did not make this request, ignore this email.', { siteHost, code, OTP_MINUTES }),
  }).catch((err) => console.error('[sign-in] code email could not be sent:', err));
}

/** Kod gönderilebilir mi: bilinen tarayıcı yalnızca kendi sınırına, tanımadık tarayıcı kaynak (IP) sınırına ve
 *  ortak kotaya bakar. Ortak kota dolunca hareket kaydına yazılır (saatte en fazla bir kez). */
function otpAllowed(device: string | null, ip: string) {
  if (device) return loginLimit(`otp-cihaz-dk:${device}`, 1, 60_000) && loginLimit(`otp-cihaz:${device}`, OTP_PER_DEVICE_HOUR, 3600_000);
  if (!loginLimitIp('otp-kaynak', ip, OTP_PER_SOURCE_HOUR, 3600_000, 4)) return false;
  const recent = db
    .select()
    .from(schema.otpCodes)
    .where(gt(schema.otpCodes.createdAt, new Date(Date.now() - 86_400_000)))
    .orderBy(desc(schema.otpCodes.createdAt))
    .all();
  const lastHour = recent.filter((r) => Date.now() - r.createdAt.getTime() < 3600_000).length;
  const full = recent.length >= OTP_PER_DAY || lastHour >= OTP_PER_HOUR;
  if (full && rateLimit('otp-kota-kaydi', 1, 3600_000)) audit('giris-kotasi', pt('{recent} {recent|code|codes} requested in the last 24 hours', { recent: recent.length }), { ip });
  return !full && !(recent[0] && Date.now() - recent[0].createdAt.getTime() < 60_000);
}

export function verifyOtp(cookies: AstroCookies, code: string, allowed = emailLoginEnabled) {
  if (!allowed()) return false;
  const nonce = cookies.get(OTP_COOKIE)?.value;
  if (!nonce) return false;
  const digits = code.replace(/\D/g, '');
  // Uzunluğu tutmayan giriş (yazım hatası) deneme hakkından düşmez, ama kabul de edilmez.
  if (digits.length !== OTP_DIGITS) return false;
  // Deneme hakkı tarayıcı başınadır: başkasının yanlış denemeleri yöneticinin kodunu geçersiz kılamaz.
  if (!loginLimit(`otp:${sha256(nonce)}`, OTP_MAX_ATTEMPTS, OTP_MINUTES * 60_000)) return false;
  const hash = hmac(`otp:${nonce}:${digits}`);
  const row = db
    .select()
    .from(schema.otpCodes)
    .where(and(isNull(schema.otpCodes.usedAt), gt(schema.otpCodes.expiresAt, new Date())))
    .all()
    .find((r) => safeEqual(r.codeHash, hash));
  if (!row) return false;
  db.update(schema.otpCodes).set({ usedAt: new Date() }).where(eq(schema.otpCodes.id, row.id)).run();
  cookies.delete(OTP_COOKIE, cookieBase);
  return true;
}

// --- Passkey ---

// Passkey sınaması sunucuda tutulur ve bir kez kullanılır: aynı yanıtın tekrar gönderilmesi (eşitlenen passkey'lerde
// sayaç hep 0 olduğundan sayaçla yakalanamaz) ikinci kez oturum açmaz. Tarayıcıya yalnızca rastgele bir kimlik gider.
const CHALLENGE_TTL_MS = 5 * 60_000;

function setChallenge(cookies: AstroCookies, challenge: string) {
  const id = randomBytes(18).toString('base64url');
  putState('challenge', id, challenge, CHALLENGE_TTL_MS);
  cookies.set(CHALLENGE_COOKIE, `${id}.${hmac(`chal:${id}`)}`, { ...cookieBase, maxAge: CHALLENGE_TTL_MS / 1000 });
}
function takeChallenge(cookies: AstroCookies) {
  const raw = cookies.get(CHALLENGE_COOKIE)?.value;
  cookies.delete(CHALLENGE_COOKIE, cookieBase);
  const [id, sig] = raw?.split('.') ?? [];
  if (!id || !sig || !safeEqual(sig, hmac(`chal:${id}`))) return null;
  return takeState('challenge', id);
}

export const listPasskeys = () => db.select().from(schema.passkeys).orderBy(schema.passkeys.createdAt).all();

export async function passkeyRegisterOptions(cookies: AstroCookies) {
  const existing = listPasskeys();
  const options = await generateRegistrationOptions({
    rpName: siteHost,
    rpID,
    userName: env.adminEmail ?? 'yonetici',
    userID: new TextEncoder().encode('site-admin'),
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

// --- Kullanıcı adı ve parola ---

const USERNAME_KEY = 'adminUsername';
const PASSWORD_KEY = 'adminPassword';
export const PASSWORD_MIN = 12;
export const PASSWORD_MAX = 200;
export const USERNAME_PATTERN = '[\\p{L}\\p{N}._@\\-]{3,40}';
const USERNAME_RE = /^[\p{L}\p{N}._@-]{3,40}$/u;
/** scrypt (N = 2^15, r = 8): bir deneme birkaç on milisaniye sürer, 32 MB bellek ister. Ayarlar kayıtla birlikte yazılır
 *  (scrypt$N$r$p$tuz$özet): ileride değerler büyürse eski parolalar çalışmaya devam eder. */
const SCRYPT = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

/** Kullanıcı adı büyük-küçük harf ve baştaki/sondaki boşluk fark etmeden karşılaştırılır. */
const normalizeUsername = (name: string) => name.trim().normalize('NFKC').toLocaleLowerCase('en');

export function hashPassword(password: string) {
  const salt = randomBytes(16).toString('base64url');
  const hash = scryptSync(password.normalize('NFKC'), salt, 32, SCRYPT).toString('base64url');
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt}$${hash}`;
}
function checkHash(password: string, stored: string) {
  const [kind, n, r, p, salt, hash] = stored.split('$');
  if (kind !== 'scrypt' || !salt || !hash) return false;
  const params = { N: Number(n), r: Number(r), p: Number(p), maxmem: SCRYPT.maxmem };
  return safeEqual(scryptSync(password.normalize('NFKC'), salt, 32, params).toString('base64url'), hash);
}
/** Kullanıcı adı yanlışken de aynı hesap yapılır: yanıt süresi adın doğru olup olmadığını ele vermesin. */
let dummyHash: string | null = null;

/** Kurulum sihirbazı kendi dilindeki metni `key` ile seçer; panel `message`ı gösterir. */
export class CredentialError extends Error {
  constructor(readonly key: 'username' | 'short' | 'long' | 'same' | 'mismatch' | 'leaked', message: string) {
    super(message);
  }
}

/** Kurulumda ve Güvenlik sayfasında: kullanıcı adı ve parola birlikte denetlenir. */
export function checkCredentials(username: string, password: string, repeat: string) {
  if (!USERNAME_RE.test(username.trim())) throw new CredentialError('username', pt('The username must be 3–40 characters: letters, digits and . _ - @'));
  if ([...password].length < PASSWORD_MIN) throw new CredentialError('short', pt('The password must be at least {PASSWORD_MIN} characters.', { PASSWORD_MIN }));
  if ([...password].length > PASSWORD_MAX) throw new CredentialError('long', pt('The password can be at most {PASSWORD_MAX} characters.', { PASSWORD_MAX }));
  if (normalizeUsername(password) === normalizeUsername(username)) throw new CredentialError('same', pt('The password cannot be the same as the username.'));
  if (password !== repeat) throw new CredentialError('mismatch', pt('The two passwords are not the same.'));
}
export function setCredentials(username: string, password: string, repeat: string) {
  checkCredentials(username, password, repeat);
  setSetting(USERNAME_KEY, username.trim());
  setSetting(PASSWORD_KEY, hashPassword(password));
}
/** Yeni parola (kurulumda ve Güvenlik sayfasında): bilinen bir sızıntıda geçen parola kabul edilmez. Parola değişince bu
 *  tarayıcı dışındaki oturumlar kapanır ve hatırlanan cihazlar unutulur: eski parolayla girmiş biri içeride kalmasın.
 *  Kapatılan oturum sayısını döndürür. */
export async function changeCredentials(cookies: AstroCookies, username: string, password: string, repeat: string) {
  checkCredentials(username, password, repeat);
  const leaked = await isLeaked(password);
  if (leaked) throw new CredentialError('leaked', pt('This password appears in a known data leak. Choose another one.'));
  setCredentials(username, password, repeat);
  rememberLeak(leaked);
  dropAll('trusted');
  return revokeOtherSessions(cookies);
}
export const adminUsername = () => getSetting(USERNAME_KEY) ?? null;
export const passwordSet = () => Boolean(getSetting(USERNAME_KEY) && getSetting(PASSWORD_KEY));
/** Parolayla giriş açık mı: parola belirlenmiş ve "yalnızca passkey" seçilmemiş. */
export const passwordLoginEnabled = () => passwordSet() && !passkeyOnlyActive();

/** Kullanıcı adı ve parola doğru mu. Kaynak (IP) başına saatte 10 deneme; parolanın kendisi en az 12 karakter olduğundan
 *  ortak bir üst sınır konmaz: biri onu doldurup yöneticiyi dışarıda bırakamasın. */
export function verifyPassword(username: string, password: string, ip: string) {
  if (!passwordLoginEnabled() || !password || [...password].length > PASSWORD_MAX) return false;
  if (!loginLimitIp('parola', ip, 10, 3600_000, 4)) return false;
  const stored = getSetting(PASSWORD_KEY)!;
  const nameOk = normalizeUsername(username) === normalizeUsername(adminUsername() ?? '');
  const passOk = checkHash(password, nameOk ? stored : (dummyHash ??= hashPassword(randomBytes(16).toString('base64url'))));
  return nameOk && passOk;
}
/** Yeniden doğrulama: oturum zaten açık, yalnızca parola sorulur. */
export function verifyOwnPassword(password: string, ip: string) {
  return verifyPassword(adminUsername() ?? '', password, ip);
}

// --- Yalnızca passkey ---

const PASSKEY_ONLY = 'loginPasskeyOnly';

/** Güvenlik → Giriş yöntemleri: açıksa parola ve e-posta koduyla giriş kapanır. Passkey kalmazsa ayar kendiliğinden
 *  etkisiz kalır: yönetici hiçbir zaman dışarıda kalmaz. */
export const passkeyOnlySetting = () => getSetting(PASSKEY_ONLY) === 'on';
const passkeyOnlyActive = () => passkeyOnlySetting() && listPasskeys().length > 0;
export function setPasskeyOnly(on: boolean) {
  setSetting(PASSKEY_ONLY, on ? 'on' : 'off');
}

// --- E-posta kodu ---

const EMAIL_LOGIN = 'loginEmailCode';
/** Kod gönderilebilir mi: ADMIN_EMAIL tanımlı ve e-posta gönderimi ayarlı. Geliştirmede kod günlüğe yazılır. */
export const emailCodeReady = () => Boolean(env.adminEmail) && (mailReady() || env.dev);
/** E-posta koduyla giriş seçildi mi. Parola belirlenmeden önce kurulmuş sitelerde (ayar hiç yazılmamışsa) açık sayılır:
 *  onların tek yolu buydu. Yeni kurulumlarda parola belirlenince kapalı başlar, Güvenlik sayfasından açılır. */
export const emailLoginSetting = () => {
  const v = getSetting(EMAIL_LOGIN);
  return v ? v === 'on' : !passwordSet();
};
export function setEmailLogin(on: boolean) {
  setSetting(EMAIL_LOGIN, on ? 'on' : 'off');
}
/** E-posta koduyla giriş gerçekten çalışır mı: seçilmiş, kod gönderilebiliyor ve "yalnızca passkey" kapalı. */
export const emailLoginEnabled = () => emailLoginSetting() && emailCodeReady() && !passkeyOnlyActive();

// --- Kurtarma kodları ---

export const RECOVERY_COUNT = 10;
/** Karışmayan harf ve rakamlar (0/o, 1/l/i yok): 10 karakter ≈ 50 bit; kod başına tahmin sınırıyla birlikte yeterli. */
const RECOVERY_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
const normalizeRecovery = (code: string) => code.toLowerCase().replace(/[^a-z0-9]/g, '');
const recoveryText = (code: string) => `kurtarma:${normalizeRecovery(code)}`;

/** Yeni kod takımı: eskilerin hepsi geçersiz olur. Kodlar yalnızca bu dönüşte görünür, sunucuda özetleri saklanır. */
export function generateRecoveryCodes() {
  const codes = Array.from({ length: RECOVERY_COUNT }, () => {
    const raw = Array.from({ length: 10 }, () => RECOVERY_ALPHABET[randomInt(RECOVERY_ALPHABET.length)]).join('');
    return `${raw.slice(0, 5)}-${raw.slice(5)}`;
  });
  db.transaction((tx) => {
    tx.delete(schema.recoveryCodes).run();
    tx.insert(schema.recoveryCodes).values(codes.map((c) => ({ codeHash: hmac(recoveryText(c)) }))).run();
  });
  return codes;
}

export function recoveryStatus() {
  const rows = db.select().from(schema.recoveryCodes).all();
  return { total: rows.length, left: rows.filter((r) => !r.usedAt).length, createdAt: rows[0]?.createdAt ?? null };
}

/** Kurtarma koduyla giriş: kod bir kez çalışır, kaynak (IP) başına saatte 5 deneme. Ortak bir üst sınır yok: biri
 *  onu doldurup yöneticinin son giriş yolunu kapatamasın; 50 bitlik kodlar kaynak sınırıyla tahmin edilemez.
 *  Kullanılınca yöneticiye e-posta gider (kalan kod sayısıyla). */
export function useRecoveryCode(code: string, ip: string) {
  if (normalizeRecovery(code).length !== 10) return false;
  if (!loginLimitIp('kurtarma', ip, 5, 3600_000, 4)) return false;
  const row = db.select().from(schema.recoveryCodes).where(isNull(schema.recoveryCodes.usedAt)).all().find((r) => hmacMatches(recoveryText(code), r.codeHash));
  if (!row) return false;
  db.update(schema.recoveryCodes).set({ usedAt: new Date() }).where(eq(schema.recoveryCodes.id, row.id)).run();
  const { left } = recoveryStatus();
  if (env.adminEmail)
    void sendEmail({
      to: env.adminEmail,
      subject: pt('{siteHost}: sign-in with a recovery code', { siteHost }),
      text: pt('Someone signed in to the admin panel with a recovery code. {left} {left|code is|codes are} left.\n\nIf this was not you, create new recovery codes at {origin}{v3} right away and end the other sessions.', { left, origin, v3: adm('/security') }),
    }).catch((err) => console.error('[sign-in] recovery email could not be sent:', err));
  return true;
}
