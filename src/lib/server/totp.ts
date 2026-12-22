// Doğrulama uygulaması (TOTP, RFC 6238): paroladan sonraki ikinci adımın yollarından biri. Kod, uygulama ile sitenin
// paylaştığı gizli anahtardan ve saatten hesaplanır; dış hizmet, hesap ya da ağ isteği gerekmez. Tek başına giriş yolu
// değildir, yalnızca parola doğrulandıktan sonra sorulur (bkz. second-step).
// Anahtar ayarlarda şifreli durur ve kurulum tamamlandıktan sonra bir daha gösterilmez.
import { createHmac, randomBytes } from 'node:crypto';
import type { AstroCookies } from 'astro';
import { eq } from 'drizzle-orm';
import { db, schema } from '../../db';
import { deviceId } from './auth';
import { dropState, getState, loginLimit, putState } from './auth-state';
import { setSetting } from './content';
import { siteHost } from './env';
import { decryptSecret, encryptSecret } from './providers';
import { safeEqual } from './security';
import { getSetting } from './site-settings';

// Uygulamaların hepsinin desteklediği değerler (adreste yazılmayınca varsayılan sayılırlar): SHA-1, 6 hane, 30 saniye.
export const TOTP_DIGITS = 6;
const STEP_MS = 30_000;
/** Saat farkı için bir önceki ve bir sonraki kod da kabul edilir. */
const DRIFT = 1;
/** Saatlik deneme hakkı. Buraya yalnızca parolayı bilen ulaşır; bilinen tarayıcının hakkı ayrı sayılır ki parolayı ele
 *  geçiren biri ortak hakkı doldurup yöneticinin yolunu kapatamasın. */
const TRIES_PER_HOUR = 10;
const SETUP_TTL_MS = 10 * 60_000;

const KEY = 'loginTotp';
const LAST = 'son';

// --- Kod ---

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
/** Base32 (RFC 4648, dolgusuz): uygulamaların anahtar biçimi. */
export function base32(bytes: Uint8Array) {
  let out = '';
  let value = 0;
  let bits = 0;
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
    value &= (1 << bits) - 1;
  }
  return bits ? out + ALPHABET[(value << (5 - bits)) & 31] : out;
}

const stepAt = (now: number) => Math.floor(now / STEP_MS);
export function totpCode(secret: Uint8Array, step: number) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', secret).update(counter).digest();
  const at = mac[mac.length - 1]! & 15;
  return String((mac.readUInt32BE(at) & 0x7fffffff) % 10 ** TOTP_DIGITS).padStart(TOTP_DIGITS, '0');
}
/** Kodun ait olduğu adım; tutmuyorsa null. Hangi adımda tuttuğu süreden anlaşılmasın diye hepsine bakılır. */
function matchingStep(secret: Uint8Array, code: string, now: number) {
  let found: number | null = null;
  for (let d = -DRIFT; d <= DRIFT; d++) if (safeEqual(totpCode(secret, stepAt(now) + d), code)) found = stepAt(now) + d;
  return found;
}
const digitsOf = (code: string) => code.replace(/\D/g, '');
/** Kod bir kez çalışır: o adım ve öncekiler artık kabul edilmez. */
const markUsed = (step: number) => putState('totp', LAST, String(step), (2 * DRIFT + 2) * STEP_MS);

// --- Kayıtlı anahtar ---

/** Anahtar çözülemiyorsa (APP_SECRET değişmiş) kurulmamış sayılır. */
function stored() {
  try {
    const row = JSON.parse(getSetting(KEY) ?? 'null') as { secret: string; at: number } | null;
    const secret = Buffer.from(decryptSecret(row?.secret), 'base64url');
    return row && secret.length ? { secret, addedAt: new Date(row.at) } : null;
  } catch {
    return null;
  }
}
export const totpReady = () => stored() !== null;
export const totpAddedAt = () => stored()?.addedAt ?? null;
export function removeTotp() {
  db.delete(schema.settings).where(eq(schema.settings.key, KEY)).run();
  dropState('totp', LAST);
}

/** İkinci adımdaki kod doğru mu. Çağıran, parolanın doğrulandığını denetlemiş olmalıdır. */
export function verifyTotp(cookies: AstroCookies, code: string, now = Date.now()): 'ok' | 'wrong' | 'limit' {
  const digits = digitsOf(code);
  const saved = stored();
  // Uzunluğu tutmayan giriş (yazım hatası) deneme hakkından düşmez, ama kabul de edilmez.
  if (!saved || digits.length !== TOTP_DIGITS) return 'wrong';
  const device = deviceId(cookies);
  if (!loginLimit(device ? `totp-cihaz:${device}` : 'totp', TRIES_PER_HOUR, 3600_000)) return 'limit';
  const step = matchingStep(saved.secret, digits, now);
  if (step === null || step <= Number(getState('totp', LAST) ?? 0)) return 'wrong';
  markUsed(step);
  return 'ok';
}

// --- Kurulum ---

export interface TotpSetup { id: string; key: string; uri: string }

/** QR koduna sığsın diye (en çok 213 bayt) uzun ad kısaltılır, o da yetmezse kullanıcı adı yazılmaz. */
function setupUri(key: string, account: string) {
  const site = encodeURIComponent(siteHost.slice(0, 60));
  const uri = (name: string) => `otpauth://totp/${site}${name && `:${encodeURIComponent(name)}`}?secret=${key}&issuer=${site}`;
  return uri(account).length <= 213 ? uri(account) : uri('');
}
const setupOf = (id: string, secret: Uint8Array, account: string): TotpSetup => {
  const key = base32(secret);
  return { id, key, uri: setupUri(key, account) };
};
/** Yeni anahtar üretir. Uygulamadaki ilk kod girilene dek (en çok on dakika) bekler; o zamana dek hiçbir şey değişmez. */
export function startTotp(account: string) {
  const id = randomBytes(18).toString('base64url');
  const secret = randomBytes(20);
  putState('totp', `yeni:${id}`, encryptSecret(secret.toString('base64url')), SETUP_TTL_MS);
  return setupOf(id, secret, account);
}
const pendingSecret = (id: string) => {
  const secret = Buffer.from(decryptSecret(getState('totp', `yeni:${id}`)), 'base64url');
  return secret.length ? secret : null;
};
/** Bekleyen kurulum; süresi dolduysa null. */
export function pendingTotp(id: string, account: string) {
  const secret = pendingSecret(id);
  return secret && setupOf(id, secret, account);
}
/** Uygulamanın gösterdiği kod doğruysa anahtarı kaydeder. */
export function confirmTotp(id: string, code: string, now = Date.now()) {
  const secret = pendingSecret(id);
  const step = secret && matchingStep(secret, digitsOf(code), now);
  if (!secret || step === null) return false;
  setSetting(KEY, JSON.stringify({ secret: encryptSecret(secret.toString('base64url')), at: now }));
  dropState('totp', `yeni:${id}`);
  markUsed(step);
  return true;
}
