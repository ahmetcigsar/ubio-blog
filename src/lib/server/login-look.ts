// Giriş sayfası görünümünün okunması ve saklanması (bkz. lib/login-look).
import { normalizeLoginLook, type LoginLook } from '../login-look';
import { getSettings, setSetting } from './content';
import { imagesById, imageUrl } from './images';

const KEY = 'loginLook';

export function loginLook(): LoginLook {
  try {
    return normalizeLoginLook(JSON.parse(getSettings()[KEY] || '{}'));
  } catch {
    return normalizeLoginLook({});
  }
}
export const saveLoginLook = (look: LoginLook) => setSetting(KEY, JSON.stringify(look));

/** Arka plan görselinin adresleri: geniş ekran ve telefon için. Görsel silinmişse null. */
export function loginPhoto(id: string) {
  const img = id ? imagesById([id])[0] : undefined;
  return img && (img.kind === 'image' || img.kind === 'svg') ? { wide: imageUrl(img, 2000), small: imageUrl(img, 960) } : null;
}
