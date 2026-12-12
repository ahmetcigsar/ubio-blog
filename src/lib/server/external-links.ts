// Dış bağlantı denetimi (site taramasının parçası): yazılardaki ve sayfalardaki başka sitelere giden bağlantılar
// hâlâ açılıyor mu. Sonuçlar `settings` tablosunda `seoExternal` anahtarında tutulur: çalışan bağlantı 30 günde bir,
// sorunlu olan her taramada yeniden denenir. Geçici kesintiler yüzünden uyarı çıkmasın diye bir bağlantı ancak
// iki taramada üst üste ulaşılamazsa kırık sayılır; 404 ve 410 ilk seferde sayılır.
import { getSettings, setSetting } from './content';

const KEY = 'seoExternal';
const DAY = 86_400_000;
const FRESH = 30 * DAY;
/** Bir taramada en çok bu kadar adres istenir (kalanlar sonraki taramalarda). */
const PER_RUN = 150;
const AGENT = 'Mozilla/5.0 (compatible; ahmet-bio link check)';

/** s: son durum kodu (0: ulaşılamadı), at: denetim zamanı, f: üst üste başarısız deneme sayısı. */
type Entry = { s: number; at: number; f: number };
export type ExternalState = 'ok' | 'gone' | 'error' | 'unknown';

function load(): Record<string, Entry> {
  try {
    return JSON.parse(getSettings()[KEY] ?? '{}') as Record<string, Entry>;
  } catch {
    return {};
  }
}

/** Adresi ister: önce HEAD, sunucu HEAD'i kabul etmezse GET (gövde okunmaz). Yönlendirmeler izlenir. */
async function status(url: string) {
  const ask = async (method: 'HEAD' | 'GET') => {
    const res = await fetch(url, { method, redirect: 'follow', headers: { 'user-agent': AGENT, accept: 'text/html,*/*' }, signal: AbortSignal.timeout(10_000) });
    await res.body?.cancel();
    return res.status;
  };
  try {
    const s = await ask('HEAD');
    return s === 405 || s === 403 || s === 501 ? await ask('GET') : s;
  } catch {
    return 0;
  }
}

/** Sitelerin çoğu bot korumasıyla 403 ya da 429 döndürür: bunlar kırık sayılmaz. */
const isOk = (s: number) => (s >= 200 && s < 400) || s === 401 || s === 403 || s === 429;

/** Verilen adresleri (gerekenleri) denetler ve her biri için sonucu döndürür. */
export async function checkExternal(urls: string[], now = Date.now()): Promise<Map<string, ExternalState>> {
  const store = load();
  const due = urls.filter((u) => {
    const e = store[u];
    return !e || !isOk(e.s) || now - e.at > FRESH;
  });
  // Aynı siteye art arda yüklenmemek için adresler sitelere göre sıralanıp dörderli istenir.
  const queue = due.sort((a, b) => a.localeCompare(b)).slice(0, PER_RUN);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(4, queue.length) }, async () => {
    while (i < queue.length) {
      const u = queue[i++]!;
      const s = await status(u);
      const prev = store[u];
      store[u] = { s, at: now, f: isOk(s) ? 0 : (prev?.f ?? 0) + 1 };
    }
  }));
  // Artık hiçbir yerde geçmeyen adresler unutulur.
  const keep = new Set(urls);
  for (const u of Object.keys(store)) if (!keep.has(u)) delete store[u];
  setSetting(KEY, JSON.stringify(store));
  return new Map(urls.map((u): [string, ExternalState] => {
    const e = store[u];
    if (!e) return [u, 'unknown'];
    if (isOk(e.s)) return [u, 'ok'];
    if (e.s === 404 || e.s === 410) return [u, 'gone'];
    return [u, e.f >= 2 ? 'error' : 'unknown'];
  }));
}

export const externalStatusCode = (url: string) => load()[url]?.s ?? null;
