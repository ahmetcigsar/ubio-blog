// Dış hizmet anahtarları: panelde şifreli saklanır, ortam değişkeni önceliklidir, form gizli değeri geri vermez.
import './setup';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getSettings } from '../src/lib/server/content';
import { keyForm, keyOf, removeKeys, saveKeys } from '../src/lib/server/keys';
import { gscAccount } from '../src/lib/server/search-console';

for (const n of ['YOUTUBE_API_KEY', 'SPOTIFY_CLIENT_ID', 'SPOTIFY_CLIENT_SECRET', 'GSC_SERVICE_ACCOUNT', 'ANTHROPIC_API_KEY', 'ANTHROPIC_MODEL']) delete process.env[n];
afterEach(() => vi.unstubAllEnvs());

describe('anahtarlar', () => {
  it('şifreli saklanır; formda yalnızca ipucu vardır', () => {
    expect(keyOf('YOUTUBE_API_KEY')).toBeUndefined();
    saveKeys('youtube', { YOUTUBE_API_KEY: ' yt-gizli-4321 ' });
    expect(keyOf('YOUTUBE_API_KEY')).toBe('yt-gizli-4321');
    expect(getSettings().keys).not.toContain('gizli');
    expect(keyForm('youtube').fields[0]).toMatchObject({ value: '', hint: '••••4321', locked: false, saved: true });
  });
  it('boş gizli alan kayıtlı değeri korur, boş açık alan silinir', () => {
    saveKeys('spotify', { SPOTIFY_CLIENT_ID: 'kimlik', SPOTIFY_CLIENT_SECRET: 'sir' });
    saveKeys('spotify', { SPOTIFY_CLIENT_ID: '', SPOTIFY_CLIENT_SECRET: '' });
    expect([keyOf('SPOTIFY_CLIENT_ID'), keyOf('SPOTIFY_CLIENT_SECRET')]).toEqual([undefined, 'sir']);
    removeKeys('spotify');
    expect(keyOf('SPOTIFY_CLIENT_SECRET')).toBeUndefined();
    expect(keyOf('YOUTUBE_API_KEY')).toBe('yt-gizli-4321');
  });
  it('ortam değişkeni önceliklidir ve alanı kilitler', () => {
    vi.stubEnv('YOUTUBE_API_KEY', 'ortamdan');
    expect(keyOf('YOUTUBE_API_KEY')).toBe('ortamdan');
    expect(keyForm('youtube')).toMatchObject({ editable: false, removable: false });
    saveKeys('youtube', { YOUTUBE_API_KEY: 'yok-sayilir' });
    vi.unstubAllEnvs();
    expect(keyOf('YOUTUBE_API_KEY')).toBe('yt-gizli-4321');
  });
  it('servis hesabı JSON olarak doğrulanır', () => {
    expect(() => saveKeys('gsc', { GSC_SERVICE_ACCOUNT: '{"a":1}' })).toThrow();
    expect(() => saveKeys('youtube', { YOUTUBE_API_KEY: 'iki kelime' })).toThrow();
    saveKeys('gsc', { GSC_SERVICE_ACCOUNT: JSON.stringify({ client_email: 'a@b.iam', private_key: 'x' }, null, 2) });
    expect(gscAccount()?.client_email).toBe('a@b.iam');
  });
});
