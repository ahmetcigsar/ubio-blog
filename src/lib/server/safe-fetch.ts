// Ziyaretçinin verdiği bir adresi güvenle okumak (webmention kaynağı gibi): iç ağa, yerel adreslere ve bunlara
// yönlendiren adreslere istek atılmaz. Ad çözümlemesi bağlantı anında denetlendiğinden "önce dış IP, sonra iç IP"
// döndüren ad sunucusu hilesi (DNS rebinding) de işe yaramaz. Yanıt boyutu ve süresi sınırlıdır.
import { pt } from '../pt';
import { isIP } from 'node:net';
import { openUrl } from '@platform/outbound';
import { isPrivateAddress } from '../seo-rules';

export class SafeFetchError extends Error {}

const internal = () => new SafeFetchError(pt('Requests to internal network addresses are not made.'));
const timedOut = () => new SafeFetchError(pt('Timed out.'));

export interface SafeResponse { url: string; status: number; contentType: string; /** Link başlığı. */ link: string | null; body: string }

/** Dışarıdaki bir http(s) adresi; iç ağı gösteriyorsa hata. */
function outside(url: string) {
  const u = new URL(url);
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new SafeFetchError(pt('Only http and https addresses are read.'));
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (/^(localhost|.*\.local|.*\.internal|.*\.localhost)$/i.test(host) || (isIP(host) && isPrivateAddress(host))) throw internal();
  return u;
}

/** Form gönderimi (webmention); yönlendirme izlenmez, yanıtın gövdesi okunmaz. Durum kodu döner. */
export async function safePost(url: string, form: Record<string, string>, opts: Options = {}) {
  const payload = new URLSearchParams(form).toString();
  const res = await openUrl(outside(url), {
    method: 'POST',
    payload,
    headers: { 'user-agent': opts.userAgent ?? 'Mozilla/5.0 (compatible; site-fetch)', 'content-type': 'application/x-www-form-urlencoded', 'content-length': String(Buffer.byteLength(payload)) },
    timeoutMs: opts.timeoutMs ?? 10_000,
    refuse: (ip) => (isPrivateAddress(ip) ? internal() : null),
    timedOut,
  });
  res.cancel();
  return res.status;
}

/** GET isteği: en çok 5 yönlendirme, `maxBytes` gövde, `timeoutMs` toplam süre. Yalnızca http(s). */
export async function safeGet(start: string, opts: Options = {}): Promise<SafeResponse> {
  const res = await safeGetBytes(start, opts);
  return { ...res, body: Buffer.from(res.body).toString('utf8') };
}
interface Options { maxBytes?: number; timeoutMs?: number; userAgent?: string }

/** safeGet ile aynı; gövde bayt olarak döner (görseller). */
export async function safeGetBytes(start: string, opts: Options = {}): Promise<Omit<SafeResponse, 'body'> & { body: Uint8Array }> {
  const maxBytes = opts.maxBytes ?? 1_000_000;
  const deadline = Date.now() + (opts.timeoutMs ?? 10_000);
  let url = start;
  for (let hop = 0; hop < 6; hop++) {
    const u = outside(url);
    const res = await openUrl(u, {
      headers: { 'user-agent': opts.userAgent ?? 'Mozilla/5.0 (compatible; site-fetch)', accept: 'text/html,application/xhtml+xml,*/*;q=0.5' },
      timeoutMs: Math.max(1, deadline - Date.now()),
      refuse: (ip) => (isPrivateAddress(ip) ? internal() : null),
      timedOut,
    });
    const { status } = res;
    if (status >= 300 && status < 400 && res.location) {
      res.cancel();
      url = new URL(res.location, url).toString();
      continue;
    }
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of res.body) {
      size += chunk.length;
      if (size > maxBytes) {
        res.cancel();
        break;
      }
      chunks.push(chunk);
      if (Date.now() > deadline) {
        res.cancel();
        throw timedOut();
      }
    }
    return { url, status, contentType: res.contentType, link: res.link, body: new Uint8Array(Buffer.concat(chunks)) };
  }
  throw new SafeFetchError(pt('Too many redirects.'));
}
