// Sistem sekmelerinin tarayıcıdaki ortak yardımcıları.
import { pt } from '../../../lib/pt';
import { adm } from '../../../lib/admin-path';

const panel = () => window as unknown as { panelDogrula: () => Promise<boolean>; panelOnay: (m: string, b?: string, t?: string) => Promise<boolean> };
/** Kimliği yeniden doğrular (yakında doğrulandıysa sormaz). */
export const fresh = () => panel().panelDogrula();
export const confirm = (message: string, button: string, title: string) => panel().panelOnay(message, button, title);

export async function post(body: object) {
  const res = await fetch('/api/admin/system', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || pt('The action could not be completed.'));
  return json;
}

/** Düğmenin yazısını (son <span>) değiştirir, simge kalır. */
export function busy(b: HTMLButtonElement, on: boolean, text: string) {
  b.disabled = on;
  b.setAttribute('aria-busy', String(on));
  const label = b.querySelector('span:last-of-type');
  if (label) label.textContent = text;
  else b.textContent = text;
}

/** Sonuç satırını yazar ve gösterir. */
export function show(out: HTMLElement | null, text: string, ok: boolean | null = null) {
  if (!out) return;
  out.textContent = text;
  out.style.color = ok === null ? '' : ok ? 'var(--success)' : 'var(--destructive)';
  out.classList.remove('hidden');
}

/** Sekmeyi yeni veriyle açar. Yalnızca çapa değişirse tarayıcı sayfayı yüklemez: adres yazılıp sayfa yenilenir. */
export function reopen(section: string, anchor = '') {
  history.replaceState(null, '', `${adm(`/system?section=${section}`)}${anchor && `#${anchor}`}`);
  location.reload();
}
