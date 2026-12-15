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

export interface SafeResponse { url: string; status: number; contentType: string; body: string }

/** GET isteği: en çok 5 yönlendirme, `maxBytes` gövde, `timeoutMs` toplam süre. Yalnızca http(s). */
export async function safeGet(start: string, opts: { maxBytes?: number; timeoutMs?: number; userAgent?: string } = {}): Promise<SafeResponse> {
  const maxBytes = opts.maxBytes ?? 1_000_000;
  const deadline = Date.now() + (opts.timeoutMs ?? 10_000);
  let url = start;
  for (let hop = 0; hop < 6; hop++) {
    const u = new URL(url);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new SafeFetchError(pt('Only http and https addresses are read.'));
    const host = u.hostname.replace(/^\[|\]$/g, '');
    if (/^(localhost|.*\.local|.*\.internal|.*\.localhost)$/i.test(host) || (isIP(host) && isPrivateAddress(host))) throw internal();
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
    return { url, status, contentType: res.contentType, body: Buffer.concat(chunks).toString('utf8') };
  }
  throw new SafeFetchError(pt('Too many redirects.'));
}
