// Dış adrese tek istek (yönlendirme izlenmez). Workers'ta bağlanılacak IP seçilemez; ad önceden çözülüp denetlenir.
// Bağlantıyı Cloudflare'in ağı kurar: sitenin arkasında erişilebilecek bir iç ağ yoktur.
import { lookup } from 'node:dns/promises';

export interface Outbound { status: number; location: string | null; contentType: string; body: AsyncIterable<Uint8Array>; cancel: () => void }

export async function openUrl(url: URL, opts: { headers: Record<string, string>; timeoutMs: number; refuse: (ip: string) => Error | null; timedOut: () => Error }): Promise<Outbound> {
  const signal = AbortSignal.timeout(opts.timeoutMs);
  for (const a of await lookup(url.hostname.replace(/^\[|\]$/g, ''), { all: true })) {
    const bad = opts.refuse(a.address);
    if (bad) throw bad;
  }
  try {
    const res = await fetch(url, { headers: opts.headers, redirect: 'manual', signal });
    const body = (res.body ?? new Blob([]).stream()) as unknown as AsyncIterable<Uint8Array>;
    return { status: res.status, location: res.headers.get('location'), contentType: res.headers.get('content-type') ?? '', body, cancel: () => void res.body?.cancel().catch(() => {}) };
  } catch (err) {
    throw signal.aborted ? opts.timedOut() : err;
  }
}
