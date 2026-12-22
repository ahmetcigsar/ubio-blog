// APP_SECRET değişikliği: yeni değer APP_SECRET'e, eskisi APP_SECRET_OLD'a yazılır ve site yeniden başlatılır. Açılışta
// ayarlardaki şifreli değerler yeni anahtarla yeniden şifrelenir; sonra APP_SECRET_OLD silinebilir. Kurtarma kodlarının
// yalnızca özeti durduğu için dönüştürülemez: eski değer silinince çalışmazlar, Güvenlik sayfası yenilenmelerini ister.
import { db, schema } from '../../db';
import { env } from './env';
import { setSetting } from './content';
import { reencrypt } from './providers';
import { hmac } from './security';
import { getSetting } from './site-settings';

/** Anahtarın kendisini ele vermeyen izi: değiştiği buradan anlaşılır. */
const MARK = 'secretMark';
const CHANGED = 'secretChangedAt';

export function syncSecret(now = Date.now()) {
  try {
    const mark = hmac('secret-mark').slice(0, 16);
    const before = getSetting(MARK);
    if (before && before !== mark) setSetting(CHANGED, String(now));
    if (before !== mark) setSetting(MARK, mark);
    if (!env.appSecretOld) return 0;
    let done = 0;
    for (const s of db.select().from(schema.settings).all()) {
      const value = reencrypt(s.value);
      if (value === s.value) continue;
      setSetting(s.key, value);
      done++;
    }
    console.log(`[secret] ${done ? `${done} settings were encrypted again with the new APP_SECRET` : 'nothing is encrypted with the old APP_SECRET any more'}; APP_SECRET_OLD can be removed.`);
    return done;
  } catch (err) {
    console.error('[secret] stored keys could not be moved to the new APP_SECRET:', err);
    return 0;
  }
}
/** APP_SECRET en son ne zaman değişti; bilinmiyorsa null. */
export const secretChangedAt = () => Number(getSetting(CHANGED)) || null;
