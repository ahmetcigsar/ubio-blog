// Yeni sürüm bildirimi: günde bir GitHub'daki son yayına bakılır. İstekte siteye ait hiçbir bilgi gitmez; yalnızca sürüm
// numarası okunur. Panelden kapatılabilir (Sistem → Sunucu). Güncelleme kendiliğinden yapılmaz.
import { pt } from '../pt';
import { getSettings, setSetting } from './content';
import { UserError } from './http';

const LATEST = 'https://api.github.com/repos/ahmetcigsar/ubio-blog/releases/latest';
const DAY = 86_400_000;
declare const __BUILD__: { version?: string } | undefined;
export const currentVersion = () => (typeof __BUILD__ === 'undefined' ? null : __BUILD__.version) || null;

const parts = (v: string) => v.replace(/^v/, '').split('.').map(Number);
/** a, b'den yeni mi (1.10.0 > 1.9.2). Ön sürümler (1.5.0-beta) yeni sayılmaz. */
export function isNewer(a: string, b: string) {
  if (!/^v?\d+\.\d+\.\d+$/.test(a) || !/^v?\d+\.\d+\.\d+/.test(b)) return false;
  const [x, y] = [parts(a), parts(b.replace(/-.*$/, ''))];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i]! > y[i]!;
  return false;
}

export const updateCheckOn = () => getSettings().updateCheck !== 'off';
export const setUpdateCheck = (on: boolean) => setSetting('updateCheck', on ? 'on' : 'off');
export const updateCheckedAt = () => Number(getSettings().updateCheckedAt) || null;

/** Çıkmış yeni sürüm; yoksa (ya da bildirim kapalıysa) null. */
export function availableUpdate(current = currentVersion()): { version: string; url: string } | null {
  const latest = getSettings().updateLatest;
  if (!latest || !current || !updateCheckOn() || !isNewer(latest, current)) return null;
  return { version: latest.replace(/^v/, ''), url: `https://github.com/ahmetcigsar/ubio-blog/releases/tag/${latest}` };
}

export async function checkForUpdate() {
  const res = await fetch(LATEST, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'ubio-blog' }, signal: AbortSignal.timeout(10_000) }).catch(() => null);
  setSetting('updateCheckedAt', String(Date.now()));
  if (!res?.ok) throw new UserError(res?.status === 404 ? pt('No published release was found.') : pt('GitHub did not respond; it will be tried again tomorrow.'));
  const tag = String(((await res.json().catch(() => null)) as { tag_name?: string } | null)?.tag_name ?? '');
  if (/^v?\d+\.\d+\.\d+$/.test(tag)) setSetting('updateLatest', tag);
  return availableUpdate();
}

/** Saatlik turdan çağrılır; günde bir bakar. Ulaşılamaması sorun sayılmaz. */
export async function updateTick(now = Date.now()) {
  if (!updateCheckOn() || now - (updateCheckedAt() ?? 0) < DAY) return;
  await checkForUpdate().catch(() => undefined);
}
