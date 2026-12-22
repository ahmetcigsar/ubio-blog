// Anlık bildirim (Web Push): yeni yorum ve mesaj, panelin açık olmadığı telefona ya da bilgisayara bildirim olarak gelir.
// Tarayıcının bildirim hizmetine (Google, Mozilla, Apple, Microsoft) giden içerik RFC 8291'e göre uçtan uca şifrelenir;
// hizmet metni okuyamaz. İmza için VAPID anahtarları ilk kullanımda üretilir ve ayarlarda (gizli yarısı şifreli) saklanır.
// Yalnızca Web Crypto kullanılır: Node'da da Cloudflare'de de aynı kod çalışır. Gönderim, yeniden denenebilsin diye
// giden kuyruğundan (outbox, tür `push`) yapılır.
import { pt } from '../pt';
import { getSettings, setSetting } from './content';
import { env } from './env';
import { UserError } from './http';
import { decryptSecret, encryptSecret } from './providers';

const subtle = globalThis.crypto.subtle;
const enc = new TextEncoder();
const MAX_SUBS = 10;

export const b64url = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64url');
type Bytes = Uint8Array<ArrayBuffer>;
export const fromB64url = (s: string): Bytes => new Uint8Array(Buffer.from(s, 'base64url'));
const concat = (...parts: Uint8Array[]): Bytes => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};
async function hmac(key: Bytes, data: Bytes): Promise<Bytes> {
  const k = await subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await subtle.sign('HMAC', k, data));
}

// --- Anahtarlar ---

interface Keys { publicKey: string; jwk: JsonWebKey }

async function vapidKeys(): Promise<Keys> {
  const s = getSettings();
  const jwk = s.pushPrivate ? decryptSecret(s.pushPrivate) : null;
  if (s.pushPublic && jwk) return { publicKey: s.pushPublic, jwk: JSON.parse(jwk) as JsonWebKey };
  const pair = (await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  const publicKey = b64url(new Uint8Array(await subtle.exportKey('raw', pair.publicKey)));
  const priv = await subtle.exportKey('jwk', pair.privateKey);
  setSetting('pushPublic', publicKey);
  setSetting('pushPrivate', encryptSecret(JSON.stringify(priv)));
  return { publicKey, jwk: priv };
}

export const pushPublicKey = async () => (await vapidKeys()).publicKey;

/** VAPID imzası (RFC 8292): bildirim hizmeti, bildirimin bu siteden geldiğini buradan anlar. */
async function vapidHeader(endpoint: string, keys: Keys) {
  const head = b64url(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const sub = env.adminEmail ? `mailto:${env.adminEmail}` : env.siteUrl;
  const body = b64url(enc.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub })));
  const key = await subtle.importKey('jwk', { ...keys.jwk, key_ops: ['sign'] }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sig = new Uint8Array(await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(`${head}.${body}`)));
  return `vapid t=${head}.${body}.${b64url(sig)}, k=${keys.publicKey}`;
}

/** İçeriği aboneliğin anahtarlarıyla şifreler (RFC 8291, aes128gcm). `salt` ve `local` yalnızca testte verilir. */
export async function encryptPush(payload: Bytes, sub: { p256dh: string; auth: string }, fixed?: { salt: Bytes; local: CryptoKeyPair }): Promise<Bytes> {
  const uaPublic = fromB64url(sub.p256dh);
  const auth = fromB64url(sub.auth);
  const local = fixed?.local ?? ((await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair);
  const asPublic = new Uint8Array(await subtle.exportKey('raw', local.publicKey));
  const uaKey = await subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const secret = new Uint8Array(await subtle.deriveBits({ name: 'ECDH', public: uaKey }, local.privateKey, 256));
  const ikm = await hmac(await hmac(auth, secret), concat(enc.encode('WebPush: info\0'), uaPublic, asPublic, new Uint8Array([1])));
  const salt: Bytes = fixed?.salt ?? globalThis.crypto.getRandomValues(new Uint8Array(16));
  const prk = await hmac(salt, ikm);
  const cek = (await hmac(prk, concat(enc.encode('Content-Encoding: aes128gcm\0'), new Uint8Array([1])))).slice(0, 16);
  const nonce = (await hmac(prk, concat(enc.encode('Content-Encoding: nonce\0'), new Uint8Array([1])))).slice(0, 12);
  const key = await subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const cipher = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, concat(payload, new Uint8Array([2]))));
  const header = new Uint8Array(21);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, 4096);
  header[20] = asPublic.length;
  return concat(header, asPublic, cipher);
}

// --- Abonelikler ---

export interface PushSub { id: string; endpoint: string; p256dh: string; auth: string; label: string; createdAt: string }

// Yalnızca tarayıcıların bildirim hizmetlerine gönderilir: kayıtlı adres iç ağa ya da başka bir siteye istek açtıramaz.
const PUSH_HOSTS = /(^|\.)(fcm\.googleapis\.com|android\.googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)$/;

export function pushSubscriptions(): PushSub[] {
  try {
    const v = JSON.parse(getSettings().pushSubs || '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}
const saveSubs = (list: PushSub[]) => setSetting('pushSubs', JSON.stringify(list));

export function addPushSubscription(input: { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown }; label?: unknown }): PushSub {
  const endpoint = String(input.endpoint ?? '');
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    throw new UserError(pt('This browser returned an invalid subscription.'));
  }
  if (url.protocol !== 'https:' || !PUSH_HOSTS.test(url.hostname) || endpoint.length > 1000) throw new UserError(pt('This browser’s notification service is not supported.'));
  const p256dh = String(input.keys?.p256dh ?? '');
  const auth = String(input.keys?.auth ?? '');
  if (fromB64url(p256dh).length !== 65 || fromB64url(auth).length !== 16) throw new UserError(pt('This browser returned an invalid subscription.'));
  const rest = pushSubscriptions().filter((s) => s.endpoint !== endpoint);
  if (rest.length >= MAX_SUBS) throw new UserError(pt('You can turn on notifications on at most {n} devices.', { n: MAX_SUBS }));
  const sub: PushSub = { id: Math.random().toString(36).slice(2, 10), endpoint, p256dh, auth, label: String(input.label ?? '').slice(0, 60) || pt('Device'), createdAt: new Date().toISOString() };
  saveSubs([...rest, sub]);
  return sub;
}

export const removePushSubscription = (idOrEndpoint: string) => saveSubs(pushSubscriptions().filter((s) => s.id !== idOrEndpoint && s.endpoint !== idOrEndpoint));

/** `tag`: aynı etiketli bildirim öncekinin yerine geçer. */
export interface PushMessage { title: string; body: string; url: string; tag?: string }

/** Tek aboneliğe gönderir. Abonelik artık yoksa (404, 410) silinir ve hata sayılmaz. */
export async function deliverPush(sub: PushSub, msg: PushMessage) {
  const keys = await vapidKeys();
  const payload = enc.encode(JSON.stringify({ title: msg.title.slice(0, 120), body: msg.body.slice(0, 240), url: msg.url, tag: msg.tag ?? 'gelen' }));
  const res = await fetch(sub.endpoint, {
    method: 'POST',
    redirect: 'manual',
    headers: { Authorization: await vapidHeader(sub.endpoint, keys), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '86400', Urgency: 'normal' },
    body: await encryptPush(payload, sub),
    signal: AbortSignal.timeout(10_000),
  });
  await res.body?.cancel().catch(() => {});
  if (res.status === 404 || res.status === 410) return removePushSubscription(sub.id);
  if (res.status < 200 || res.status > 299) throw new Error(pt('The address answered with {status}.', { status: res.status }));
}
