// API anahtarları (Sistem → Webhook ve API): panel dışından yazı ve kayıt eklemek için. Anahtarın kendisi yalnızca
// oluşturulduğunda gösterilir; saklanan, özetidir. Anahtarla içerik eklenir, hiçbir şey okunmaz ya da silinmez.
import { pt } from '../pt';
import { randomBytes } from 'node:crypto';
import { getSettings, setSetting } from './content';
import { UserError } from './http';
import { limitIp, rateLimit, safeEqual, sha256 } from './security';

export interface ApiKey { id: string; name: string; hash: string; createdAt: string; lastUsedAt: string | null }
const MAX = 10;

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
export function createApiKey(rawName: unknown) {
  const name = typeof rawName === 'string' ? rawName.trim().slice(0, 60) : '';
  if (!name) throw new UserError(pt('Give the key a name, so you know later where it is used.'));
  const list = listApiKeys();
  if (list.length >= MAX) throw new UserError(pt('You can have at most {n} keys. Delete one you no longer use.', { n: MAX }));
  const key = `key_${randomBytes(30).toString('base64url')}`;
  save([...list, { id: randomBytes(6).toString('hex'), name, hash: sha256(key), createdAt: new Date().toISOString(), lastUsedAt: null }]);
  return key;
}
export const deleteApiKey = (id: string) => save(listApiKeys().filter((k) => k.id !== id));

const bearer = (request: Request) => /^Bearer\s+(\S{1,200})$/i.exec(request.headers.get('authorization') ?? '')?.[1] ?? null;
const match = (request: Request) => {
  const token = bearer(request);
  if (!token) return null;
  const hash = sha256(token);
  return listApiKeys().find((k) => safeEqual(k.hash, hash)) ?? null;
};
/** İstek geçerli bir anahtar taşıyor mu (kullanım zamanı yazılmadan). */
export const hasApiKey = (request: Request) => match(request) !== null;

const HOUR = 3600_000;
/** Anahtarı denetler; geçersizse UserError (401), çok sık istekte 429. Son kullanım saatte en çok bir kez yazılır. */
export function requireApiKey(request: Request, ip: string): ApiKey {
  const key = match(request);
  if (!key) {
    if (!limitIp('api-hatali', ip, 20, 10 * 60_000, 4)) throw new UserError('Too many requests.', 429);
    throw new UserError('Missing or invalid API key. Send it as "Authorization: Bearer <key>".', 401);
  }
  if (!rateLimit(`api:${key.id}`, 120, HOUR)) throw new UserError('Too many requests: at most 120 an hour.', 429);
  if (!key.lastUsedAt || Date.now() - Date.parse(key.lastUsedAt) > HOUR) save(listApiKeys().map((k) => (k.id === key.id ? { ...k, lastUsedAt: new Date().toISOString() } : k)));
  return key;
}
