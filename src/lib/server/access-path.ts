// İsteklerin siteye hangi yoldan geldiği: Cloudflare üzerinden mi, sunucuya doğrudan mı. İkisi de görülüyorsa Cloudflare'in
// arkasındaki sunucu dışarıdan bulunabiliyor demektir (Güvenlik → kontroller). Yalnızca gün düzeyinde bir zaman tutulur.
import { setSetting } from './content';
import { arrival } from './client-ip';
import { getSetting } from './site-settings';

const DAY = 86_400_000;
const KEY = { cloudflare: 'seenCloudflareAt', direct: 'seenDirectAt' } as const;
const noted = { cloudflare: 0, direct: 0 };

/** Her yol günde en çok bir kez yazılır. */
export function noteArrival(headers: Headers, socket: string | undefined, now = Date.now()) {
  const from = arrival(headers, socket);
  if (!from || now - noted[from] < DAY) return;
  noted[from] = now;
  if (now - (Number(getSetting(KEY[from])) || 0) >= DAY) setSetting(KEY[from], String(now));
}
/** Son bir haftada hem Cloudflare'den hem doğrudan istek geldi. */
export const bypassed = (now = Date.now()) => Object.values(KEY).every((k) => now - (Number(getSetting(k)) || 0) < 7 * DAY);
