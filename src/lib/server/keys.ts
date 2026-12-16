// Dış hizmetlerin anahtarları: içerik kaynakları, yapay zekâ, Search Console, PageSpeed ve ziyaret istatistikleri.
// Anahtar ortam değişkeninin adıyla anılır ve iki yerden gelebilir: ortam değişkeni (tanımlıysa o geçerlidir ve
// paneldeki alan kilitlenir) ya da Sistem → Entegrasyonlar (`settings` tablosunda `keys`, şifreli; bkz. providers).
import { pt } from '../pt';
import { getSettings, setSetting } from './content';
import './env';
import { decryptSecret, encryptSecret, ProviderError, secretHint, type Source } from './providers';

/** Entegrasyonların paneldeki alanları. `secret` olmayan değer (kimlik, model adı) formda açıkça görünür. */
export const KEY_FIELDS = {
  tmdb: [{ name: 'TMDB_API_KEY', secret: true, get label() { return pt('API key'); } }],
  spotify: [
    { name: 'SPOTIFY_CLIENT_ID', secret: false, label: 'Client ID' },
    { name: 'SPOTIFY_CLIENT_SECRET', secret: true, label: 'Client secret' },
  ],
  youtube: [{ name: 'YOUTUBE_API_KEY', secret: true, get label() { return pt('API key'); } }],
  igdb: [
    { name: 'IGDB_CLIENT_ID', secret: false, label: 'Client ID' },
    { name: 'IGDB_CLIENT_SECRET', secret: true, label: 'Client secret' },
  ],
  lastfm: [{ name: 'LASTFM_API_KEY', secret: true, get label() { return pt('API key'); } }],
  ai: [
    { name: 'ANTHROPIC_API_KEY', secret: true, get label() { return pt('{name} key', { name: 'Claude' }); } },
    { name: 'ANTHROPIC_MODEL', secret: false, get label() { return pt('{name} model (optional)', { name: 'Claude' }); } },
    { name: 'OPENAI_API_KEY', secret: true, get label() { return pt('{name} key', { name: 'ChatGPT' }); } },
    { name: 'OPENAI_MODEL', secret: false, get label() { return pt('{name} model (optional)', { name: 'ChatGPT' }); } },
    { name: 'GEMINI_API_KEY', secret: true, get label() { return pt('{name} key', { name: 'Gemini' }); } },
    { name: 'GEMINI_MODEL', secret: false, get label() { return pt('{name} model (optional)', { name: 'Gemini' }); } },
  ],
  gsc: [{ name: 'GSC_SERVICE_ACCOUNT', secret: true, multiline: true, get label() { return pt('Service account key (JSON)'); } }],
  pagespeed: [{ name: 'PAGESPEED_API_KEY', secret: true, get label() { return pt('API key'); } }],
  bluesky: [
    { name: 'BLUESKY_HANDLE', secret: false, get label() { return pt('Handle'); } },
    { name: 'BLUESKY_APP_PASSWORD', secret: true, get label() { return pt('App password'); } },
  ],
  mastodon: [
    { name: 'MASTODON_URL', secret: false, get label() { return pt('Server address'); } },
    { name: 'MASTODON_TOKEN', secret: true, get label() { return pt('Access token'); } },
  ],
  analytics: [{ name: 'CF_ANALYTICS_TOKEN', secret: false, get label() { return pt('Site token'); } }],
} satisfies Record<string, { name: string; secret: boolean; multiline?: boolean; label: string }[]>;

export type KeyedIntegration = keyof typeof KEY_FIELDS;
export type KeyName = (typeof KEY_FIELDS)[KeyedIntegration][number]['name'];
export const isKeyed = (key: string): key is KeyedIntegration => Object.hasOwn(KEY_FIELDS, key);

const MAX_LENGTH = 8000;
const fromEnv = (name: KeyName) => process.env[name]?.trim() || undefined;

let parsed: { raw: string | undefined; stored: Partial<Record<KeyName, string>>; plain: Partial<Record<KeyName, string>> } | undefined;
function saved() {
  const raw = getSettings().keys;
  if (parsed && parsed.raw === raw) return parsed;
  let stored: Partial<Record<KeyName, string>> = {};
  try {
    const v = JSON.parse(raw || '{}');
    if (v && typeof v === 'object') stored = v;
  } catch {
    // Bozuk kayıt: anahtarlar tanımsız sayılır.
  }
  const plain = Object.fromEntries(Object.entries(stored).map(([k, v]) => [k, decryptSecret(v)]));
  return (parsed = { raw, stored, plain });
}

/** Anahtarın geçerli değeri; hiçbir yerde tanımlı değilse undefined. */
export const keyOf = (name: KeyName): string | undefined => fromEnv(name) ?? (saved().plain[name] || undefined);

const sourceOf = (name: KeyName): Source => (fromEnv(name) ? 'env' : saved().plain[name] ? 'panel' : 'default');

/** Paneldeki form: gizli değerler yalnızca ipucu olarak döner. */
export function keyForm(integration: KeyedIntegration) {
  const fields = KEY_FIELDS[integration].map((f) => {
    const source = sourceOf(f.name);
    const value = keyOf(f.name) ?? '';
    return { name: f.name as string, label: f.label, secret: f.secret, multiline: 'multiline' in f, locked: source === 'env', saved: source === 'panel', value: f.secret ? '' : value, hint: f.secret ? secretHint(value) : '' };
  });
  return { integration, fields, editable: fields.some((f) => !f.locked), removable: fields.some((f) => f.saved) };
}
export type KeyForm = ReturnType<typeof keyForm>;

function check(name: KeyName, value: string) {
  if (value.length > MAX_LENGTH) throw new ProviderError(pt('The value is too long.'));
  if (name === 'GSC_SERVICE_ACCOUNT') {
    try {
      const j = JSON.parse(value.startsWith('{') ? value : Buffer.from(value, 'base64').toString('utf8')) as { client_email?: string; private_key?: string };
      if (j.client_email && j.private_key) return;
    } catch {
      // aşağıdaki iletiyle reddedilir
    }
    throw new ProviderError(pt('This is not a service account key: paste the whole JSON file you downloaded from Google Cloud.'));
  }
  if (name === 'MASTODON_URL' && !/^https:\/\/[^/\s]+\/?$/.test(value)) throw new ProviderError(pt('Enter the server address like this: https://mastodon.social'));
  if (/\s/.test(value)) throw new ProviderError(pt('A key cannot contain spaces. Check that you copied it completely.'));
}

/** Formdaki değerleri kaydeder. Boş bırakılan gizli alan kayıtlı değeri korur, boş bırakılan açık alan (model adı) silinir. */
export function saveKeys(integration: KeyedIntegration, input: Record<string, unknown>) {
  const next = { ...saved().stored };
  for (const f of KEY_FIELDS[integration]) {
    if (fromEnv(f.name)) continue;
    const value = typeof input[f.name] === 'string' ? (input[f.name] as string).trim() : '';
    if (value) {
      check(f.name, value);
      next[f.name] = encryptSecret(value);
    } else if (!f.secret) delete next[f.name];
  }
  setSetting('keys', JSON.stringify(next));
}

export function removeKeys(integration: KeyedIntegration) {
  const next = { ...saved().stored };
  for (const f of KEY_FIELDS[integration]) delete next[f.name];
  setSetting('keys', JSON.stringify(next));
}
