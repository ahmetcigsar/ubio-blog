import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { env } from './env';

export const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');
export const hmac = (v: string) => createHmac('sha256', env.appSecret).update(v).digest('hex');

export function safeEqual(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** IP adresi düz saklanmaz; yalnızca kötüye kullanım takibi için özeti tutulur. */
export const hashIp = (ip: string) => hmac(`ip:${ip}`).slice(0, 32);

// Tek süreçli sunucu için bellek içi hız sınırı.
const buckets = new Map<string, number[]>();
export function rateLimit(key: string, max: number, windowMs: number) {
  const t = Date.now();
  const hits = (buckets.get(key) ?? []).filter((h) => t - h < windowMs);
  if (hits.length >= max) {
    buckets.set(key, hits);
    return false;
  }
  hits.push(t);
  buckets.set(key, hits);
  if (buckets.size > 5000) for (const [k, v] of buckets) if (!v.some((h) => t - h < windowMs)) buckets.delete(k);
  return true;
}

/** Turnstile anahtarı tanımlı değilse (geliştirme) doğrulama atlanır. */
export async function verifyTurnstile(token: FormDataEntryValue | null, ip: string) {
  if (!env.turnstile.secretKey) return env.dev || !env.turnstile.siteKey;
  if (typeof token !== 'string' || !token) return false;
  const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    body: new URLSearchParams({ secret: env.turnstile.secretKey, response: token, remoteip: ip }),
  });
  return res.ok && ((await res.json()) as { success: boolean }).success === true;
}
