// Dış adrese tek istek (yönlendirme izlenmez). Ad çözümlemesi bağlantı anında denetlenir: denetlenen adresle bağlanılan
// adres aynıdır (bkz. lib/server/safe-fetch).
import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import { request as httpRequest, type IncomingMessage } from 'node:http';
import { request as httpsRequest } from 'node:https';

export interface Outbound { status: number; location: string | null; contentType: string; link: string | null; body: AsyncIterable<Uint8Array>; cancel: () => void }
type LookupCallback = (err: Error | null, address: string | LookupAddress[], family?: number) => void;

/** `refuse`: bağlanılacak IP için hata döndürürse istek atılmaz. `timedOut`: süre dolunca verilecek hata. */
export async function openUrl(url: URL, opts: { method?: 'GET' | 'POST'; payload?: string; headers: Record<string, string>; timeoutMs: number; refuse: (ip: string) => Error | null; timedOut: () => Error }): Promise<Outbound> {
  const lookup = (hostname: string, options: { all?: boolean }, cb: LookupCallback) =>
    dnsLookup(hostname, { ...options, all: true }, (err, list) => {
      if (err) return cb(err, []);
      const bad = list.map((a) => opts.refuse(a.address)).find(Boolean);
      if (bad || !list.length) return cb(bad ?? new Error('ENOTFOUND'), []);
      if (options.all) return cb(null, list);
      cb(null, list[0]!.address, list[0]!.family);
    });
  const res = await new Promise<IncomingMessage>((resolve, reject) => {
    const req = (url.protocol === 'https:' ? httpsRequest : httpRequest)(url, { method: opts.method ?? 'GET', lookup: lookup as never, headers: opts.headers, timeout: opts.timeoutMs }, resolve);
    req.on('timeout', () => req.destroy(opts.timedOut()));
    req.on('error', reject);
    req.end(opts.payload);
  });
  return { status: res.statusCode ?? 0, location: res.headers.location ?? null, contentType: String(res.headers['content-type'] ?? ''), link: res.headers.link ? String(res.headers.link) : null, body: res, cancel: () => void res.destroy() };
}
