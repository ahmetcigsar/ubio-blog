import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import { ipNetwork } from './client-ip';
import { env } from './env';
import { captchaConfig } from './providers';

export const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');
export const hmacWith = (secret: string, v: string) => createHmac('sha256', secret).update(v).digest('hex');
export const hmac = (v: string) => hmacWith(env.appSecret, v);

export function safeEqual(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** `sig`, `v` değerinin özeti mi. APP_SECRET değiştirilirken önceki anahtarla (APP_SECRET_OLD) üretilmiş özetler de
 *  geçerlidir: kurtarma kodları ve tanınan tarayıcılar değişiklikten etkilenmez. */
export const hmacMatches = (v: string, sig: string) => safeEqual(sig, hmac(v)) || Boolean(env.appSecretOld && safeEqual(sig, hmacWith(env.appSecretOld, v)));

/** IP adresi düz saklanmaz; yalnızca kötüye kullanım takibi için özeti tutulur. IPv6'da hız sınırındaki gibi /64 ağının
 *  özetidir: bir bağlantı o ağın içinde istediği kadar adres kullanabilir; tek tek sayılsaydı aynı kişi defalarca puan
 *  verir, engellenince adres değiştirip dönerdi. */
export const hashIp = (ip: string) => hmac(`ip:${ipNetwork(ip, 64)}`).slice(0, 32);

/** Gönderilen form; gövde form değilse ya da bozuksa boş form. Ziyaretçi 500 yerine sayfanın olağan hata yanıtını alır. */
export const postedForm = (request: Request) => request.formData().catch(() => new FormData());

// Tek süreçli sunucu için bellek içi hız sınırı. Anahtar sayısı sınırlıdır: dolunca en eski anahtarlar
// atılır (Map ekleme sırasını korur). Süresi dolanlar her istekte değil, dakikada bir temizlenir.
const buckets = new Map<string, { hits: number[]; windowMs: number }>();
const MAX_KEYS = 20_000;
let lastSweep = 0;
export function rateLimit(key: string, max: number, windowMs: number) {
  const t = Date.now();
  if (t - lastSweep > 60_000) {
    lastSweep = t;
    for (const [k, v] of buckets) if (!v.hits.some((h) => t - h < v.windowMs)) buckets.delete(k);
  }
  const entry = buckets.get(key);
  const hits = (entry?.hits ?? []).filter((h) => t - h < windowMs);
  // Son kullanılan anahtar sona taşınır; taşma olursa baştaki (en eski) anahtarlar düşer.
  buckets.delete(key);
  if (hits.length >= max) {
    buckets.set(key, { hits, windowMs });
    return false;
  }
  hits.push(t);
  buckets.set(key, { hits, windowMs });
  if (buckets.size > MAX_KEYS) {
    // Önce süresi dolanlar gider; süren bir sınır ancak yer kalmadıysa düşer.
    for (const [k, v] of buckets) if (!v.hits.some((h) => t - h < v.windowMs)) buckets.delete(k);
    for (const k of buckets.keys()) { if (buckets.size <= MAX_KEYS * 0.9) break; buckets.delete(k); }
  }
  return true;
}
/** Sınır dolu mu; deneme sayılmaz, kayıt açılmaz. */
const rateFull = (key: string, max: number, windowMs: number) => (buckets.get(key)?.hits.filter((h) => Date.now() - h < windowMs).length ?? 0) >= max;

/** İstemci adresine göre hız sınırı. IPv6'da tek adres değil /64 ağı sayılır: bir bağlantıya genellikle bütün bir /64
 *  verilir ve içinde adres değiştirmek bedavadır. `wide` verilirse /48 ağına ayrıca `wide` kat geniş bir sınır konur
 *  (tünel sağlayıcıları ücretsiz /48 verir); parola, kod gibi tahmin edilebilecek sırlar için kullanılır. Ortak /48'i
 *  paylaşan sıradan ziyaretçiler etkilenmesin diye herkese açık formlarda kullanılmaz. `full`: /48'in sınırı dolduysa
 *  yeni /64 kaydı açılmaz; yoksa 65 bin /64'ü olan biri kayıt tablosunu taşırıp kendi sınırını düşürebilirdi. */
type Limit = (key: string, max: number, windowMs: number) => boolean;
export const ipLimiter = (limit: Limit, full: Limit) => (name: string, ip: string, max: number, windowMs: number, wide = 0) => {
  if (isIP(ip) !== 6) return limit(`${name}:${ip}`, max, windowMs);
  if (wide && full(`${name}:${ipNetwork(ip, 48)}`, max * wide, windowMs)) return false;
  return limit(`${name}:${ipNetwork(ip, 64)}`, max, windowMs) && (!wide || limit(`${name}:${ipNetwork(ip, 48)}`, max * wide, windowMs));
};
/** Bellekte sayılan sınır: herkese açık formlar ve sayaçlar. Parola ve kod denemeleri burada
 *  değil, veritabanında sayılır (auth-state loginLimitIp): bellekteki tablo doldurularak sıfırlanamazlar. */
export const limitIp = ipLimiter(rateLimit, rateFull);

/** Turnstile durumu: anahtarlar tanımlıysa (ortamda ya da panelde) doğrulanır; geliştirmede ya da bilerek
 *  kapatıldıysa (TURNSTILE_OFF=1, panelde "Turnstile'sız") atlanır ve formlar bal küpü ile hız sınırına kalır;
 *  üretimde hiçbir seçim yoksa formlar kapalıdır (bot koruması olmadan sessizce açık kalmasın). */
export const turnstileMode = (): 'on' | 'off' | 'missing' => captchaConfig().mode;

/** Yanıtın bu siteye ait olduğu da denetlenir. Cloudflare'e ulaşılamazsa (10 sn) gönderim reddedilir. */
export async function verifyTurnstile(token: FormDataEntryValue | null, ip: string) {
  const mode = turnstileMode();
  if (mode === 'off') return true;
  if (mode === 'missing') {
    console.warn('[turnstile] no bot protection chosen (System → Integrations); forms are closed.');
    return false;
  }
  if (typeof token !== 'string' || !token) return false;
  try {
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body: new URLSearchParams({ secret: captchaConfig().secretKey!, response: token, remoteip: ip }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return false;
    const out = (await res.json()) as { success: boolean; hostname?: string };
    if (out.success !== true) return false;
    const host = new URL(env.siteUrl).hostname;
    return env.dev || !out.hostname || out.hostname === host || out.hostname === `www.${host}`;
  } catch (err) {
    console.warn('[turnstile] could not be verified:', (err as Error).message);
    return false;
  }
}
