// Paroladan sonra ikinci adım (Güvenlik → Giriş yöntemleri): parola tek başına oturum açmaz; ardından passkey, doğrulama
// uygulamasının kodu, e-posta kodu ya da kurtarma kodu istenir. Uygulamanın kodu (ve kapalıysa e-posta kodu) yalnızca burada
// geçerlidir, ötekiler tek başına da giriş yoludur. Hatırlanan cihaz 30 gün boyunca yalnızca parolayla girer.
import { randomBytes } from 'node:crypto';
import type { AstroCookies } from 'astro';
import { cookieBase, cookieName, deviceId, emailCodeReady, listPasskeys, recoveryStatus } from './auth';
import { dropAll, dropState, getState, putState } from './auth-state';
import { setSetting } from './content';
import { hmac, safeEqual } from './security';
import { getSetting } from './site-settings';
import { totpReady } from './totp';

const KEY = 'loginSecondStep';
const COOKIE = cookieName('panel_adim');
const TTL_MS = 10 * 60_000;
export const TRUST_DAYS = 30;

const hasWay = () => listPasskeys().length > 0 || totpReady() || emailCodeReady();
export const secondStepSetting = () => getSetting(KEY) === 'on';
/** Açmak için passkey, doğrulama uygulaması ya da çalışan e-posta ve kullanılmamış kurtarma kodu gerekir: yönetici dışarıda kalmasın. */
export const canUseSecondStep = () => hasWay() && recoveryStatus().left > 0;
/** Seçili ve istenebilecek bir ikinci adım var. Hiçbiri kalmadıysa parola yeter: aksi halde panele hiç girilemezdi. */
export const secondStepActive = () => secondStepSetting() && (hasWay() || recoveryStatus().left > 0);
export function setSecondStep(on: boolean) {
  setSetting(KEY, on ? 'on' : 'off');
  dropAll('trusted');
}

const pendingId = (cookies: AstroCookies) => {
  const [id, sig] = cookies.get(COOKIE)?.value.split('.') ?? [];
  return id && sig && safeEqual(sig, hmac(`adim:${id}`)) ? id : null;
};
/** Parola doğrulandı: bu tarayıcı on dakika içinde ikinci adımı tamamlayabilir. */
export function beginSecondStep(cookies: AstroCookies) {
  const id = randomBytes(18).toString('base64url');
  putState('second', id, '1', TTL_MS);
  cookies.set(COOKIE, `${id}.${hmac(`adim:${id}`)}`, { ...cookieBase, maxAge: TTL_MS / 1000 });
}
/** Bu tarayıcı parolayı doğruladı ve ikinci adımı bekliyor mu. */
export const secondStepPending = (cookies: AstroCookies) => {
  const id = pendingId(cookies);
  return id !== null && getState('second', id) !== null;
};
/** Bekleyen ikinci adımda e-posta kodu istenebilir mi. */
export const secondStepEmail = (cookies: AstroCookies) => secondStepPending(cookies) && emailCodeReady();
/** Bekleyen ikinci adımda doğrulama uygulamasının kodu istenebilir mi. */
export const secondStepApp = (cookies: AstroCookies) => secondStepPending(cookies) && totpReady();

/** Giriş tamamlandı (oturum açıldıktan sonra çağrılır); `remember` ile bu cihazda 30 gün boyunca ikinci adım istenmez. */
export function endSecondStep(cookies: AstroCookies, remember: boolean) {
  const id = pendingId(cookies);
  if (!id) return;
  if (remember && secondStepPending(cookies)) {
    const device = deviceId(cookies);
    if (device) putState('trusted', device, '1', TRUST_DAYS * 86_400_000);
  }
  dropState('second', id);
  cookies.delete(COOKIE, cookieBase);
}
export const isTrustedDevice = (cookies: AstroCookies) => {
  const device = deviceId(cookies);
  return device !== null && getState('trusted', device) !== null;
};
