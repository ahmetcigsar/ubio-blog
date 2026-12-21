// Spotify Web API: sanatçı sayfalarının takipçi sayısı (bkz. followers) ve Sistem → Entegrasyonlar'daki deneme.
// İstemci kimliği ve gizli anahtarla (client credentials) alınan erişim anahtarı süresi dolana kadar bellekte tutulur.
import { pt } from '../pt';
import { UserError } from './http';
import { keyOf } from './keys';

let token: { id: string; value: string; expires: number } | undefined;

async function getJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new UserError(pt('The source did not respond ({status}).', { status: res.status }));
  return (await res.json()) as T;
}

export async function spotifyGet(pathname: string): Promise<any> {
  const id = keyOf('SPOTIFY_CLIENT_ID');
  const secret = keyOf('SPOTIFY_CLIENT_SECRET');
  if (!id || !secret) throw new UserError(pt('{name} has no key yet. Add it under System → Integrations.', { name: 'Spotify' }));
  if (!token || token.id !== id || token.expires < Date.now()) {
    const tok = await getJson<{ access_token: string; expires_in: number }>('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: { Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString('base64')}` },
      body: new URLSearchParams({ grant_type: 'client_credentials' }),
    });
    token = { id, value: tok.access_token, expires: Date.now() + (tok.expires_in - 60) * 1000 };
  }
  return getJson<any>(`https://api.spotify.com/v1${pathname}`, { headers: { Authorization: `Bearer ${token.value}` } });
}
