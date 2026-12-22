// Sızmış parola denetimi (Have I Been Pwned). Parola gönderilmez: SHA-1 özetinin yalnızca ilk beş karakteri gider, dönen
// yüzlerce özet burada karşılaştırılır. Hizmete ulaşılamazsa parola kabul edilir: başka bir sitenin kesintisi yöneticiyi
// dışarıda bırakmasın. Güvenlik sayfasından ya da PASSWORD_LEAK_CHECK=0 ile kapatılır.
import { createHash } from 'node:crypto';
import { setSetting } from './content';
import { getSetting } from './site-settings';

const RANGE = 'https://api.pwnedpasswords.com/range/';
const RECHECK_MS = 30 * 86_400_000;

export const leakCheckLocked = () => process.env.PASSWORD_LEAK_CHECK?.trim() === '0';
export const leakCheckOn = () => !leakCheckLocked() && getSetting('passwordLeakCheck') !== 'off';
export const setLeakCheck = (on: boolean) => {
  setSetting('passwordLeakCheck', on ? 'on' : 'off');
  // Kapatılınca eski sonuç uyarı olarak kalmasın; açılınca sonraki girişte yeniden bakılır.
  setSetting('passwordLeaked', '');
  setSetting('passwordLeakAt', '');
};
/** Kullanımdaki parola bilinen bir sızıntıda bulunmuş mu (son denetime göre). */
export const passwordLeaked = () => leakCheckOn() && getSetting('passwordLeaked') === '1';

/** Parola bilinen bir sızıntıda geçiyor mu; denetlenemediyse null. */
export async function isLeaked(password: string): Promise<boolean | null> {
  if (!leakCheckOn()) return null;
  const hash = createHash('sha1').update(password.normalize('NFKC')).digest('hex').toUpperCase();
  try {
    // Add-Padding: yanıtın boyu, hangi aralığın sorulduğunu ele vermesin. Dolgu satırlarının sayısı 0'dır.
    const res = await fetch(RANGE + hash.slice(0, 5), { headers: { 'Add-Padding': 'true' }, signal: AbortSignal.timeout(4000) });
    if (!res.ok) return null;
    return (await res.text()).split('\n').some((l) => {
      const [tail, n] = l.trim().split(':');
      return tail === hash.slice(5) && Number(n) > 0;
    });
  } catch {
    return null;
  }
}

/** Yeni parola kaydedildi: sonuç bilinen değerle başlar. */
export function rememberLeak(leaked: boolean | null) {
  setSetting('passwordLeaked', leaked ? '1' : '');
  setSetting('passwordLeakAt', leaked === null ? '' : String(Date.now()));
}
/** Parolayla girişten sonra: saklanan yalnızca özet olduğundan parola ancak bu anda denetlenebilir; ayda en çok bir kez. */
export async function recheckLeak(password: string) {
  if (!leakCheckOn() || Date.now() - (Number(getSetting('passwordLeakAt')) || 0) < RECHECK_MS) return;
  const leaked = await isLeaked(password);
  if (leaked !== null) rememberLeak(leaked);
}
