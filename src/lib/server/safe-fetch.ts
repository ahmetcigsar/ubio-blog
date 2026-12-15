// Ziyaretçinin verdiği bir adresi güvenle okumak (webmention kaynağı gibi): iç ağa, yerel adreslere ve bunlara
// yönlendiren adreslere istek atılmaz. Ad çözümlemesi bağlantı anında denetlendiğinden "önce dış IP, sonra iç IP"
// döndüren ad sunucusu hilesi (DNS rebinding) de işe yaramaz. Yanıt boyutu ve süresi sınırlıdır.
import { pt } from '../pt';
import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import { request as httpRequest, type IncomingMessage } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { isIP } from 'node:net';
import { isPrivateAddress } from '../seo-rules';

export class SafeFetchError extends Error {}

type LookupCallback = (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void;

/** Bağlanılacak adresi çözer ve iç ağdaysa bağlantıyı reddeder. */
function guardedLookup(hostname: string, options: { all?: boolean }, cb: LookupCallback) {
  dnsLookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return cb(err, []);
    const list = addresses as LookupAddress[];
    if (!list.length || list.some((a) => isPrivateAddress(a.address))) return cb(new SafeFetchError(pt('Requests to internal network addresses are not made.')), []);
    if (options.all) return cb(null, list);
    cb(null, list[0]!.address, list[0]!.family);
  });
}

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
    if (/^(localhost|.*\.local|.*\.internal|.*\.localhost)$/i.test(host) || (isIP(host) && isPrivateAddress(host))) throw new SafeFetchError(pt('Requests to internal network addresses are not made.'));
    const res = await new Promise<IncomingMessage>((resolve, reject) => {
      const req = (u.protocol === 'https:' ? httpsRequest : httpRequest)(
        u,
        { method: 'GET', lookup: guardedLookup as never, headers: { 'user-agent': opts.userAgent ?? 'Mozilla/5.0 (compatible; site-fetch)', accept: 'text/html,application/xhtml+xml,*/*;q=0.5' }, timeout: Math.max(1, deadline - Date.now()) },
        resolve,
      );
      req.on('timeout', () => req.destroy(new SafeFetchError(pt('Timed out.'))));
      req.on('error', reject);
      req.end();
    });
    const status = res.statusCode ?? 0;
    if (status >= 300 && status < 400 && res.headers.location) {
      res.resume();
      url = new URL(res.headers.location, url).toString();
      continue;
    }
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of res as AsyncIterable<Buffer>) {
      size += chunk.length;
      if (size > maxBytes) {
        res.destroy();
        break;
      }
      chunks.push(chunk);
      if (Date.now() > deadline) {
        res.destroy();
        throw new SafeFetchError(pt('Timed out.'));
      }
    }
    return { url, status, contentType: String(res.headers['content-type'] ?? ''), body: Buffer.concat(chunks).toString('utf8') };
  }
  throw new SafeFetchError(pt('Too many redirects.'));
}
