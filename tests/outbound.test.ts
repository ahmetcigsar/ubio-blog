// Dış istek: bağlanılacak IP bağlantı anında denetlenir, yönlendirme izlenmez.
import './setup';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openUrl } from '../src/platform/node/outbound';
import { safeGet } from '../src/lib/server/safe-fetch';

let hits = 0;
const server = createServer((req, res) => {
  hits++;
  if (req.url === '/git') return void res.writeHead(302, { location: '/son' }).end();
  res.writeHead(200, { 'content-type': 'text/html' }).end('merhaba');
});
let port = 0;
beforeAll(() => new Promise<void>((done) => void server.listen(0, () => { port = (server.address() as AddressInfo).port; done(); })));
afterAll(() => void server.close());
const open = (path: string, refuse: (ip: string) => Error | null = () => null) =>
  openUrl(new URL(`http://localhost:${port}${path}`), { headers: {}, timeoutMs: 3000, refuse, timedOut: () => new Error('süre') });

describe('dış istek', () => {
  it('yanıtı okur, yönlendirmeyi izlemeden bildirir', async () => {
    const res = await open('/');
    let text = '';
    for await (const c of res.body) text += Buffer.from(c).toString();
    expect([res.status, res.contentType, text]).toEqual([200, 'text/html', 'merhaba']);
    const moved = await open('/git');
    expect([moved.status, moved.location]).toEqual([302, '/son']);
    moved.cancel();
  });

  it('adı reddedilen bir IP’ye çözülen adrese bağlanılmaz', async () => {
    const before = hits;
    await expect(open('/', (ip) => (/^(127\.|::1)/.test(ip) ? new Error('iç ağ') : null))).rejects.toThrow('iç ağ');
    await expect(safeGet(`http://127.0.0.1:${port}/`)).rejects.toThrow();
    expect(hits).toBe(before);
  });
});
