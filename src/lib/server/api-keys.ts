// API anahtarları (Sistem → Webhook ve API): panel dışından yazı ve kayıt eklemek için. Anahtarın kendisi yalnızca
// oluşturulduğunda gösterilir; saklanan, özetidir. Anahtarla içerik eklenir, hiçbir şey okunmaz ya da silinmez. Tek istisna
// aboneleri yönetme iznidir: oluştururken ayrıca verilir, eski anahtarlarda yoktur. Neyi ekleyebileceği ve ne zaman
// biteceği de oluşturulurken seçilir.
import { pt } from '../pt';
import { randomBytes } from 'node:crypto';
import { getSettings, setSetting } from './content';
import { UserError } from './http';
import { hashIp, limitIp, rateLimit, safeEqual, sha256 } from './security';

export const API_SCOPES = ['posts', 'pages', 'images', 'downloads'] as const;
export type ApiScope = (typeof API_SCOPES)[number];
/** Anahtarın süresi (gün); 0: süresiz. */
export const KEY_DAYS = [30, 90, 365, 0];
/** Bu kadar gün kullanılmayan anahtar için Güvenlik sayfası silmeyi önerir. */
export const UNUSED_DAYS = 90;

export interface ApiKey {
  id: string; name: string; hash: string; createdAt: string; lastUsedAt: string | null;
  /** Yoksa (sınırlardan önce oluşturulmuş anahtar) her şeyi ekleyebilir. */
  scopes?: ApiScope[];
  /** Aboneleri ekleyebilir, sorabilir ve çıkarabilir (pages/api/v1/subscribers). */
  subscribers?: boolean;
  /** Yoksa süresizdir. */
  expiresAt?: string | null;
  /** Son kullanımın geldiği ağın özeti ve ülkesi. */
  lastNetwork?: string | null; lastCountry?: string | null;
}
const MAX = 10;
export const keyExpired = (k: ApiKey) => Boolean(k.expiresAt && Date.parse(k.expiresAt) <= Date.now());
export const keyUnused = (k: ApiKey) => !keyExpired(k) && Date.now() - Date.parse(k.lastUsedAt ?? k.createdAt) > UNUSED_DAYS * 86_400_000;

export function listApiKeys(): ApiKey[] {
  try {
    const v = JSON.parse(getSettings().apiKeys || '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}
const save = (list: ApiKey[]) => setSetting('apiKeys', JSON.stringify(list));

/** Yeni anahtar; düz hâli yalnızca burada döner. */
export function createApiKey(rawName: unknown, limits: { scopes?: unknown; days?: unknown; subscribers?: boolean } = {}) {
  const name = typeof rawName === 'string' ? rawName.trim().slice(0, 60) : '';
  if (!name) throw new UserError(pt('Give the key a name, so you know later where it is used.'));
  const scopes = Array.isArray(limits.scopes) ? API_SCOPES.filter((x) => (limits.scopes as unknown[]).includes(x)) : [...API_SCOPES];
  // Yalnızca aboneleri yöneten anahtar içerik ekleyemez.
  if (!scopes.length && !limits.subscribers) throw new UserError(pt('Choose at least one thing the key can add.'));
  const days = Number(limits.days ?? 0);
  if (!KEY_DAYS.includes(days)) throw new UserError(pt('Invalid request.'));
  const list = listApiKeys();
  if (list.length >= MAX) throw new UserError(pt('You can have at most {n} keys. Delete one you no longer use.', { n: MAX }));
  const key = `key_${randomBytes(30).toString('base64url')}`;
  save([...list, { id: randomBytes(6).toString('hex'), name, hash: sha256(key), createdAt: new Date().toISOString(), lastUsedAt: null, scopes, ...(limits.subscribers ? { subscribers: true } : {}), expiresAt: days ? new Date(Date.now() + days * 86_400_000).toISOString() : null }]);
  return key;
}
export const deleteApiKey = (id: string) => save(listApiKeys().filter((k) => k.id !== id));

/** Bütün anahtarları siler; silinen (süresi dolmamış) anahtar sayısını döndürür. */
export function deleteAllApiKeys() {
  const n = listApiKeys().filter((k) => !keyExpired(k)).length;
  save([]);
  return n;
}

const bearer = (request: Request) => /^Bearer\s+(\S{1,200})$/i.exec(request.headers.get('authorization') ?? '')?.[1] ?? null;
const match = (request: Request) => {
  const token = bearer(request);
  if (!token) return null;
  const hash = sha256(token);
  return listApiKeys().find((k) => safeEqual(k.hash, hash)) ?? null;
};
/** İstek geçerli bir anahtar taşıyor mu (kullanım zamanı yazılmadan). */
export const hasApiKey = (request: Request) => {
  const key = match(request);
  return key !== null && !keyExpired(key);
};

const HOUR = 3600_000;
/** Anahtarı ve yetkisini denetler; geçersizse UserError (401, yetkisi yoksa 403), çok sık istekte 429. Son kullanım
 *  saatte en çok bir kez, başka bir ağdan gelince hemen yazılır. */
export function requireApiKey(request: Request, from: { ip: string; country?: string | null }, scope: ApiScope | 'subscribers'): ApiKey {
  const key = match(request);
  if (!key || keyExpired(key)) {
    if (!limitIp('api-hatali', from.ip, 20, 10 * 60_000, 4)) throw new UserError('Too many requests.', 429);
    throw new UserError(key ? 'This API key has expired. Create a new one in the panel.' : 'Missing or invalid API key. Send it as "Authorization: Bearer <key>".', 401);
  }
  if (!rateLimit(`api:${key.id}`, 120, HOUR)) throw new UserError('Too many requests: at most 120 an hour.', 429);
  const network = hashIp(from.ip);
  if (!key.lastUsedAt || key.lastNetwork !== network || Date.now() - Date.parse(key.lastUsedAt) > HOUR)
    save(listApiKeys().map((k) => (k.id === key.id ? { ...k, lastUsedAt: new Date().toISOString(), lastNetwork: network, lastCountry: from.country ?? null } : k)));
  if (scope === 'subscribers') {
    if (!key.subscribers) throw new UserError('This key may not manage subscribers. Create one with that permission in the panel.', 403);
  } else if (key.scopes && !key.scopes.includes(scope)) throw new UserError(`This API key cannot add ${scope}.`, 403);
  return key;
}
