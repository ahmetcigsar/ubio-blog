// Dış bağlantı denetimi (site taramasının parçası): yazılardaki ve sayfalardaki başka sitelere giden bağlantılar
// hâlâ açılıyor mu. Sonuçlar `settings` tablosunda `seoExternal` anahtarında tutulur: çalışan bağlantı 30 günde bir,
// sorunlu olan her taramada yeniden denenir. Geçici kesintiler yüzünden uyarı çıkmasın diye bir bağlantı ancak
// iki taramada üst üste ulaşılamazsa kırık sayılır; 404 ve 410 ilk seferde sayılır.
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { isPrivateAddress } from '../seo-rules';
import { getSettings, setSetting } from './content';

const KEY = 'seoExternal';
const DAY = 86_400_000;
const FRESH = 30 * DAY;
/** Bir taramada en çok bu kadar adres istenir (kalanlar sonraki taramalarda). */
const PER_RUN = 150;
const AGENT = 'Mozilla/5.0 (compatible; site-link-check)';

/** s: son durum kodu (0: ulaşılamadı), at: denetim zamanı, f: üst üste başarısız deneme sayısı. */
type Entry = { s: number; at: number; f: number };
/** İç ağ adresi: denetlenmez, sorun da sayılmaz. */
const SKIPPED = -1;
export type ExternalState = 'ok' | 'gone' | 'error' | 'unknown';

function load(): Record<string, Entry> {
  try {
    return JSON.parse(getSettings()[KEY] ?? '{}') as Record<string, Entry>;
  } catch {
    return {};
  }
}

/** Adres iç ağa mı gidiyor: yerel ad, özel IP ya da özel bir IP'ye çözülen alan adı. Çözülemeyen ad iç ağ sayılmaz
 *  (istek zaten başarısız olur ve "ulaşılamıyor" denir). */
export async function internal(url: string) {
  let host: string;
  try {
    host = new URL(url).hostname.replace(/^\[|\]$/g, '');
  } catch {
    return true;
  }
  if (/^(localhost|.*\.local|.*\.internal|.*\.localhost)$/i.test(host)) return true;
  if (isIP(host)) return isPrivateAddress(host);
  try {
    const all = await lookup(host, { all: true });
    return all.some((r) => isPrivateAddress(r.address));
  } catch {
    return false;
  }
}

/** Adresi ister: önce HEAD, sunucu HEAD'i kabul etmezse GET (gövde okunmaz). Yönlendirmeler elle, en çok 5 adım
 *  izlenir ve her adımda adres yeniden denetlenir: dış bir site iç ağa yönlendirse de istek atılmaz. */
async function status(start: string) {
  const ask = async (url: string, method: 'HEAD' | 'GET') => {
    const res = await fetch(url, { method, redirect: 'manual', headers: { 'user-agent': AGENT, accept: 'text/html,*/*' }, signal: AbortSignal.timeout(10_000) });
    await res.body?.cancel();
    return { s: res.status, location: res.headers.get('location') };
  };
  try {
    let url = start;
    for (let hop = 0; hop < 6; hop++) {
      if (await internal(url)) return SKIPPED;
      let r = await ask(url, 'HEAD');
      if (r.s === 405 || r.s === 403 || r.s === 501) r = await ask(url, 'GET');
      if (r.s >= 300 && r.s < 400 && r.location) {
        url = new URL(r.location, url).toString();
        continue;
      }
      return r.s;
    }
    return 0;
  } catch {
    return 0;
  }
}

/** Sitelerin çoğu bot korumasıyla 403 ya da 429 (LinkedIn 999) döndürür: bunlar kırık sayılmaz. */
const isOk = (s: number) => (s >= 200 && s < 400) || s === 401 || s === 403 || s === 429 || s === 999;

/** Verilen adresleri (gerekenleri) denetler ve her biri için sonucu döndürür. `all`: liste sitenin bütün dış
 *  bağlantılarıdır, burada olmayanların kaydı silinir (tek bir metin denetlenirken false). */
export async function checkExternal(urls: string[], now = Date.now(), all = true): Promise<Map<string, ExternalState>> {
  const store = load();
  const due = urls.filter((u) => {
    const e = store[u];
    return !e || (!isOk(e.s) && e.s !== SKIPPED) || now - e.at > FRESH;
  });
  // Aynı siteye art arda yüklenmemek için adresler sitelere göre sıralanıp dörderli istenir.
  const queue = due.sort((a, b) => a.localeCompare(b)).slice(0, PER_RUN);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(4, queue.length) }, async () => {
    while (i < queue.length) {
      const u = queue[i++]!;
      const s = await status(u);
      const prev = store[u];
      store[u] = { s, at: now, f: isOk(s) || s === SKIPPED ? 0 : (prev?.f ?? 0) + 1 };
    }
  }));
  // Artık hiçbir yerde geçmeyen adresler unutulur.
  const keep = new Set(urls);
  if (all) for (const u of Object.keys(store)) if (!keep.has(u)) delete store[u];
  setSetting(KEY, JSON.stringify(store));
  return new Map(urls.map((u): [string, ExternalState] => [u, stateOf(store[u])]));
}

function stateOf(e: Entry | undefined): ExternalState {
  if (!e || e.s === SKIPPED) return 'unknown';
  if (isOk(e.s)) return 'ok';
  if (e.s === 404 || e.s === 410) return 'gone';
  return e.f >= 2 ? 'error' : 'unknown';
}

/** Son taramadaki durumlar (istek atmadan): hiç denetlenmemiş adres 'unknown'. */
export function externalStates(urls: string[]): Map<string, ExternalState> {
  const store = load();
  return new Map(urls.map((u): [string, ExternalState] => [u, stateOf(store[u])]));
}

export const externalStatusCode = (url: string) => load()[url]?.s ?? null;
