// Webhook'lar ve API anahtarları (Sistem → Webhook ve API). Ekleme, sitedeki bilgiyi dışarı açtığı için taze kimlik ister.
import { pt } from '../../../lib/pt';
import { createApiKey, deleteApiKey } from '../../../lib/server/api-keys';
import { audit } from '../../../lib/server/audit';
import { notifySecurityChange } from '../../../lib/server/security-mail';
import { reauthRequired } from '../../../lib/server/auth';
import { handler, jsonError, readJson } from '../../../lib/server/http';
import { addWebhook, removeWebhook } from '../../../lib/server/webhooks';

export const POST = handler('connections', async ({ request, locals, cookies }) => {
  const b = (await readJson<{ action?: string; id?: unknown; name?: unknown; url?: unknown; events?: unknown; scopes?: unknown; days?: unknown; subscribers?: unknown }>(request)) ?? {};
  const ctx = { ip: locals.ip, userAgent: request.headers.get('user-agent'), country: locals.country };
  if (b.action === 'webhook-add' || b.action === 'key-add') {
    const denied = reauthRequired(cookies);
    if (denied) return denied;
    const secret = b.action === 'key-add' ? createApiKey(b.name, { scopes: b.scopes, days: b.days, subscribers: b.subscribers === true }) : addWebhook(b).secret;
    const name = b.action === 'key-add' ? String(b.name).trim().slice(0, 60) : new URL(String(b.url)).host;
    audit(b.action === 'key-add' ? 'api-anahtari' : 'webhook', name, ctx);
    notifySecurityChange(b.action === 'key-add' ? pt('An API key was created: {name}', { name }) : pt('A webhook was added: {name}', { name }), ctx);
    return Response.json({ secret });
  }
  if (b.action === 'webhook-remove') removeWebhook(String(b.id));
  else if (b.action === 'key-remove') deleteApiKey(String(b.id));
  else return jsonError(pt('Invalid request.'));
  audit(b.action === 'key-remove' ? 'api-anahtari' : 'webhook', null, ctx);
  return Response.json({ ok: true });
});
