// İlk giriş: e-posta henüz ayarlı değilken (giriş kodu gönderilemez) ve hiç passkey yokken panele girmenin yolu.
// Sunucu açılırken günlüğe tek kullanımlık bir kurulum bağlantısı yazılır; bağlantıyı açan kişi oturum açar ve
// Güvenlik sayfasından passkey ekler. Bağlantıyı yalnızca sunucunun günlüğünü okuyabilen kişi görür.
import { adm } from '../admin-path';
import { randomBytes } from 'node:crypto';
import { db, schema } from '../../db';
import { getSetting } from './site-settings';
import { setSetting } from './content';
import { env } from './env';
import { mailReady } from './providers';
import { hmac, safeEqual } from './security';

const KEY = 'setupToken';
const VALID_MS = 60 * 60_000;

const hasPasskey = () => db.select({ id: schema.passkeys.id }).from(schema.passkeys).limit(1).all().length > 0;

/** Bağlantıya ihtiyaç var mı: passkey yok ve e-postayla kod gönderilemiyor. Geliştirmede kod zaten günlüğe yazılır. */
export const setupNeeded = () => !hasPasskey() && !mailReady() && !(env.dev && env.adminEmail);

/** Sunucu açılışında çağrılır. Yeni bir belirteç üretir (öncekini geçersiz kılar) ve bağlantıyı günlüğe yazar. */
export function announceSetupLink() {
  try {
    if (!setupNeeded()) return null;
    const token = randomBytes(32).toString('base64url');
    setSetting(KEY, JSON.stringify({ hash: hmac(`setup:${token}`), until: Date.now() + VALID_MS }));
    const url = `${env.siteUrl}${adm('/giris?kurulum=')}${token}`;
    console.log(`\n[kurulum] Henüz passkey yok ve e-posta ayarlı değil. Panele ilk giriş için (60 dakika geçerli, tek kullanımlık):\n${url}\nSüresi dolarsa sunucuyu yeniden başlatın.\n`);
    return url;
  } catch (err) {
    console.warn('[kurulum] bağlantı hazırlanamadı:', (err as Error).message);
    return null;
  }
}

/** Belirteç geçerliyse tüketir. Passkey eklendikten ya da e-posta ayarlandıktan sonra bağlantı çalışmaz. */
export function useSetupToken(token: string) {
  if (!token || !setupNeeded()) return false;
  let saved: { hash?: string; until?: number };
  try {
    saved = JSON.parse(getSetting(KEY) || '{}');
  } catch {
    return false;
  }
  if (!saved.hash || !saved.until || Date.now() > saved.until) return false;
  if (!safeEqual(hmac(`setup:${token}`), saved.hash)) return false;
  setSetting(KEY, '');
  return true;
}
