// Yazının Bluesky ve Mastodon'da paylaşılması. Hesap bilgileri Sistem → Entegrasyonlar'dadır (bkz. keys); ne zaman
// paylaşılacağına ve yeniden denemelere outbox karar verir.
import { pt } from '../pt';
import { keyOf } from './keys';

export type Network = 'bluesky' | 'mastodon';
export const NETWORKS: Network[] = ['bluesky', 'mastodon'];
export const NETWORK_LABEL: Record<Network, string> = { bluesky: 'Bluesky', mastodon: 'Mastodon' };

export interface SharedPost { title: string; excerpt: string; url: string; locale: string; /** Aynı gönderim yeniden denenirse ikinci kez paylaşılmasın (Mastodon). */ key: string }

const mastodonUrl = () => (keyOf('MASTODON_URL') ?? '').replace(/\/+$/, '');
export const networkReady = (n: Network) => (n === 'bluesky' ? Boolean(keyOf('BLUESKY_HANDLE') && keyOf('BLUESKY_APP_PASSWORD')) : Boolean(mastodonUrl() && keyOf('MASTODON_TOKEN')));
export const readyNetworks = () => NETWORKS.filter(networkReady);

/** Metni en çok `max` harfe (görünen karaktere) indirir. */
export function clip(text: string, max: number) {
  const letters = [...new Intl.Segmenter().segment(text.trim())].map((s) => s.segment);
  return letters.length <= max ? text.trim() : `${letters.slice(0, max - 1).join('').trimEnd()}…`;
}

async function call<T>(url: string, init: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(15_000) });
  const body = (await res.json().catch(() => ({}))) as T & { message?: string; error?: string };
  if (res.ok) return body;
  if (res.status === 401 || res.status === 403) throw new Error(pt('The account details were not accepted. Check them under System → Integrations.'));
  throw new Error(`${res.status} ${body.message ?? body.error ?? ''}`.trim());
}

const BLUESKY = 'https://bsky.social/xrpc';
const blueskySession = () =>
  call<{ accessJwt: string; did: string; handle: string }>(`${BLUESKY}/com.atproto.server.createSession`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: keyOf('BLUESKY_HANDLE')!.replace(/^@/, ''), password: keyOf('BLUESKY_APP_PASSWORD') }),
  });

/** Yazıyı paylaşır; gönderinin adresini döndürür. */
export async function share(network: Network, post: SharedPost): Promise<string> {
  if (network === 'bluesky') {
    const s = await blueskySession();
    // Bağlantı kartta görünür; metin yalnızca özettir (en çok 300 harf).
    const record = {
      $type: 'app.bsky.feed.post',
      text: clip(post.excerpt || post.title, 300),
      createdAt: new Date().toISOString(),
      langs: [post.locale],
      embed: { $type: 'app.bsky.embed.external', external: { uri: post.url, title: clip(post.title, 200), description: clip(post.excerpt, 250) } },
    };
    const r = await call<{ uri: string }>(`${BLUESKY}/com.atproto.repo.createRecord`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${s.accessJwt}` },
      body: JSON.stringify({ repo: s.did, collection: 'app.bsky.feed.post', record }),
    });
    return `https://bsky.app/profile/${s.handle}/post/${r.uri.split('/').pop()}`;
  }
  const r = await call<{ url: string }>(`${mastodonUrl()}/api/v1/statuses`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${keyOf('MASTODON_TOKEN')}`, 'Idempotency-Key': post.key },
    // Sunucuların çoğunda sınır 500 harftir; adres 23 harf sayılır.
    body: JSON.stringify({ status: [clip(post.title, 150), clip(post.excerpt, 300), post.url].filter(Boolean).join('\n\n'), language: post.locale.split('-')[0], visibility: 'public' }),
  });
  return r.url;
}

/** Hesap bilgilerini hiçbir şey paylaşmadan dener; hesabın adını döndürür. */
export async function pingNetwork(network: Network): Promise<string> {
  if (!networkReady(network)) throw new Error(pt('Not set up'));
  if (network === 'bluesky') return `@${(await blueskySession()).handle}`;
  const r = await call<{ acct: string }>(`${mastodonUrl()}/api/v1/accounts/verify_credentials`, { headers: { Authorization: `Bearer ${keyOf('MASTODON_TOKEN')}` } });
  return `@${r.acct}`;
}
