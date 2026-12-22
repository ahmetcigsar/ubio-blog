// Yeni sürüm bildirimi: günde bir GitHub'daki son yayına bakılır. İstekte siteye ait hiçbir bilgi gitmez; yalnızca sürüm
// numarası okunur. Panelden kapatılabilir (Sistem → Sunucu). Güncelleme kendiliğinden yapılmaz.
import { pt } from '../pt';
import { getSettings, setSetting } from './content';
import { UserError } from './http';

const RELEASES = 'https://api.github.com/repos/ahmetcigsar/ubio-blog/releases';
const LATEST = `${RELEASES}/latest`;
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
export function availableUpdate(current = currentVersion()): { version: string; url: string; /** Aradaki sürümlerden biri güvenlik düzeltmesi içeriyor. */ security: boolean } | null {
  const latest = getSettings().updateLatest;
  if (!latest || !current || !updateCheckOn() || !isNewer(latest, current)) return null;
  return { version: latest.replace(/^v/, ''), url: `https://github.com/ahmetcigsar/ubio-blog/releases/tag/${latest}`, security: isNewer(getSettings().updateSecurity ?? '', current) };
}

const ask = (url: string) => fetch(url, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'ubio-blog' }, signal: AbortSignal.timeout(10_000) }).catch(() => null);

/** Notlarında "### Security" bölümü olan en yeni sürüm (notlar CHANGELOG'dan gelir); yoksa boş. */
export function newestSecurityRelease(releases: unknown) {
  const tags = (Array.isArray(releases) ? releases : [])
    .filter((r) => /^#{2,4}\s+Security\s*$/im.test(String(r?.body ?? '')) && /^v?\d+\.\d+\.\d+$/.test(String(r?.tag_name ?? '')))
    .map((r) => String(r.tag_name));
  return tags.reduce((best, t) => (!best || isNewer(t, best) ? t : best), '');
}

export async function checkForUpdate() {
  const res = await ask(LATEST);
  setSetting('updateCheckedAt', String(Date.now()));
  if (!res?.ok) throw new UserError(res?.status === 404 ? pt('No published release was found.') : pt('GitHub did not respond; it will be tried again tomorrow.'));
  const tag = String(((await res.json().catch(() => null)) as { tag_name?: string } | null)?.tag_name ?? '');
  if (/^v?\d+\.\d+\.\d+$/.test(tag)) setSetting('updateLatest', tag);
  // Yalnızca yeni sürüm varsa: aradaki sürümlerin notlarında güvenlik düzeltmesi aranır.
  if (availableUpdate()) {
    const list = await ask(`${RELEASES}?per_page=30`);
    if (list?.ok) setSetting('updateSecurity', newestSecurityRelease(await list.json().catch(() => null)));
  }
  return availableUpdate();
}

/** Saatlik turdan çağrılır; günde bir bakar. Ulaşılamaması sorun sayılmaz. */
export async function updateTick(now = Date.now()) {
  if (!updateCheckOn() || now - (updateCheckedAt() ?? 0) < DAY) return;
  await checkForUpdate().catch(() => undefined);
}
