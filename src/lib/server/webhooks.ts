// Webhook'lar (Sistem → Webhook ve API): seçilen olaylarda panelde yazılan adrese imzalı bir JSON gönderilir.
// Adresi yönetici yazdığı için iç ağdaki bir hizmet de (ör. aynı sunucudaki n8n) olabilir.
import { pt } from '../pt';
import { createHmac, randomBytes } from 'node:crypto';
import { getSettings, setSetting } from './content';
import { UserError } from './http';
import { decryptSecret, encryptSecret } from './providers';

export type WebhookEvent = 'post.published' | 'comment.created' | 'message.created' | 'subscriber.confirmed' | 'subscriber.unsubscribed' | 'module.changed' | 'download.version' | 'security.event';
export const WEBHOOK_EVENTS: { key: WebhookEvent; label: string }[] = [
  { key: 'post.published', get label() { return pt('A post is published'); } },
  { key: 'comment.created', get label() { return pt('A comment arrives'); } },
  { key: 'message.created', get label() { return pt('A contact message arrives'); } },
  { key: 'subscriber.confirmed', get label() { return pt('Someone confirms their subscription'); } },
  { key: 'subscriber.unsubscribed', get label() { return pt('Someone unsubscribes, or their address stops accepting email'); } },
  { key: 'download.version', get label() { return pt('A new version of a download is uploaded'); } },
  { key: 'module.changed', get label() { return pt('A module is switched on or off'); } },
  { key: 'security.event', get label() { return pt('Someone signs in, fails to, or changes a security setting'); } },
];
export interface Webhook { id: string; url: string; events: WebhookEvent[]; /** Şifreli. */ secret: string }
const MAX = 5;

export function listWebhooks(): Webhook[] {
  try {
    const v = JSON.parse(getSettings().webhooks || '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

/** Yeni webhook; imza anahtarı yalnızca burada düz döner. */
export function addWebhook(input: { url?: unknown; events?: unknown }): { id: string; secret: string } {
  const list = listWebhooks();
  if (list.length >= MAX) throw new UserError(pt('You can add at most {n} webhooks.', { n: MAX }));
  let url: URL;
  try {
    url = new URL(String(input.url ?? '').trim());
  } catch {
    throw new UserError(pt('Enter a full address, for example https://example.com/hook.'));
  }
  if (!/^https?:$/.test(url.protocol) || url.username || url.href.length > 1000) throw new UserError(pt('Enter a full address, for example https://example.com/hook.'));
  const events = WEBHOOK_EVENTS.map((e) => e.key).filter((k) => Array.isArray(input.events) && input.events.includes(k));
  if (!events.length) throw new UserError(pt('Choose at least one event.'));
  const id = randomBytes(6).toString('hex');
  const secret = randomBytes(24).toString('base64url');
  setSetting('webhooks', JSON.stringify([...list, { id, url: url.href, events, secret: encryptSecret(secret) }]));
  return { id, secret };
}
export const removeWebhook = (id: string) => setSetting('webhooks', JSON.stringify(listWebhooks().filter((w) => w.id !== id)));

/** İmza: gövdenin HMAC-SHA256 özeti. Alıcı aynı hesabı yapıp karşılaştırır. */
export const sign = (secret: string, body: string) => `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;

/** Gönderir; 2xx dışındaki yanıt hatadır. */
export async function deliver(hook: Webhook, event: string, body: string) {
  const res = await fetch(hook.url, {
    method: 'POST',
    redirect: 'manual',
    headers: { 'Content-Type': 'application/json', 'User-Agent': 'site-webhook', 'X-Webhook-Event': event, 'X-Webhook-Signature': sign(decryptSecret(hook.secret) ?? '', body) },
    body,
    signal: AbortSignal.timeout(10_000),
  });
  await res.body?.cancel().catch(() => {});
  if (res.status < 200 || res.status > 299) throw new Error(pt('The address answered with {status}.', { status: res.status }));
}
