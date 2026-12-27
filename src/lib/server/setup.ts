// İlk giriş: parola ve passkey henüz yokken ve e-posta ayarlı değilken (giriş kodu gönderilemez) panele girmenin yolu.
// Sunucu açılırken günlüğe tek kullanımlık bir kurulum bağlantısı yazılır; bağlantıyı açan kişi oturum açar ve
// kullanıcı adıyla parolasını belirler (yeni kurulumda sihirbazda, sonra Güvenlik sayfasında). Bağlantıyı yalnızca sunucunun günlüğünü okuyabilen kişi görür.
import { adm } from '../admin-path';
import { randomBytes } from 'node:crypto';
import { db, schema } from '../../db';
import { getSetting } from './site-settings';
import { setSetting } from './content';
import { env } from './env';
import { mailReady } from './providers';
import { passwordSet } from './auth';
import { hmac, safeEqual } from './security';
import { SETUP_KEY } from '../../db/site-locale';
import { isPanelLocale } from '../panel-i18n';
import type { Locale } from '../locale';

const KEY = 'setupToken';
/** Ortamdan gelen belirteç kullanıldıysa özeti: aynı bağlantı ikinci kez çalışmaz. */
const USED_KEY = 'setupTokenUsed';
const VALID_MS = 60 * 60_000;

/** Sihirbazın adımları, sırasıyla. `done` adımı son ekrandır. */
export const SETUP_STEPS = ['language', 'sign-in', 'site', 'look', 'content'] as const;
/** Görünüm adımı eklenmeden önceki sihirbazın adım sayısı: o sürümde biten kurulum yeniden açılmaz. */
const FIRST_STEPS = 4;
export type SetupStep = (typeof SETUP_STEPS)[number];
export interface SetupState {
  /** Tamamlanan adım sayısı; SETUP_STEPS.length olunca kurulum bitmiştir. */
  done: number;
  /** Kurulumda seçilen dil; henüz seçilmediyse yok. */
  locale?: Locale;
}

/** Sihirbazın durumu; sihirbazdan önceki bir kurulumsa null. */
export function setupState(): SetupState | null {
  const raw = getSetting(SETUP_KEY);
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<SetupState> & { steps?: number };
    const done = Math.max(Number(v.done) || 0, 0);
    return { done: !v.steps && done >= FIRST_STEPS ? SETUP_STEPS.length : Math.min(done, SETUP_STEPS.length), ...(isPanelLocale(v.locale) ? { locale: v.locale } : {}) };
  } catch {
    return null;
  }
}
/** Kurulum sürüyor mu: panelin bütün sayfaları sihirbaza yönlenir (bkz. middleware). */
export const setupPending = () => {
  const s = setupState();
  return s !== null && s.done < SETUP_STEPS.length;
};
/** Adımı tamamlanmış sayar; geri dönülen bir adım ilerlemeyi azaltmaz. */
export function completeStep(step: SetupStep, locale?: Locale) {
  const cur = setupState();
  if (!cur) return;
  setSetting(SETUP_KEY, JSON.stringify({ ...cur, steps: SETUP_STEPS.length, done: Math.max(cur.done, SETUP_STEPS.indexOf(step) + 1), ...(locale ? { locale } : {}) }));
}

/** Kurulumdaki ilk passkey: oturum dakikalar önce kurulum bağlantısıyla açılmıştır ve kimliği yeniden doğrulayacak bir yol
 *  henüz yoktur; bu yüzden taze doğrulama istenmez. */
export const firstPasskeyInSetup = () => setupPending() && !hasPasskey();

const hasPasskey = () => db.select({ id: schema.passkeys.id }).from(schema.passkeys).limit(1).all().length > 0;

/** Bağlantıya ihtiyaç var mı: parola ve passkey yok, e-postayla kod da gönderilemiyor. Geliştirmede kod zaten günlüğe yazılır. */
export const setupNeeded = () => !passwordSet() && !hasPasskey() && !mailReady() && !(env.dev && env.adminEmail);

/** Sunucu açılışında çağrılır. Yeni bir belirteç üretir (öncekini geçersiz kılar) ve bağlantıyı günlüğe yazar.
 *  Yeni kurulumda bağlantı sihirbazı açar; kurulumu bitmiş sitede yalnızca oturum açar. */
export function announceSetupLink() {
  try {
    // Belirteç dışarıdan verildiyse (Cloudflare) bağlantıyı kurulum komutu gösterir: orada site sık sık yeniden açılır ve
    // her açılışta üretilen bağlantı bir öncekini geçersiz kılardı.
    if (!setupNeeded() || env.setupToken) return null;
    const token = randomBytes(32).toString('base64url');
    setSetting(KEY, JSON.stringify({ hash: hmac(`setup:${token}`), until: Date.now() + VALID_MS }));
    const first = setupPending();
    const url = `${env.siteUrl}${adm(first ? '/setup?token=' : '/login?setup=')}${token}`;
    console.log(`\n[setup] ${first ? 'Open this link to set up your site' : 'There is no passkey and email is not configured. Open this link to sign in'} (valid for 60 minutes, works once):\n${url}\nIf it expires, restart the server to get a new one.\n`);
    return url;
  } catch (err) {
    console.warn('[setup] the setup link could not be created:', (err as Error).message);
    return null;
  }
}

/** Belirteç geçerliyse tüketir. Passkey eklendikten ya da e-posta ayarlandıktan sonra bağlantı çalışmaz. */
export function useSetupToken(token: string) {
  if (!token || !setupNeeded()) return false;
  if (env.setupToken) {
    const hash = hmac(`setup:${token}`);
    if (!safeEqual(hash, hmac(`setup:${env.setupToken}`)) || !(Number(token.split('.')[0]) > Date.now()) || getSetting(USED_KEY) === hash) return false;
    setSetting(USED_KEY, hash);
    return true;
  }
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
