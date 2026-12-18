// Anlık bildirim abonelikleri: GET ortak anahtar ve cihazlar · POST { subscription, label } ekle ·
// POST { test: true } bütün cihazlara deneme · DELETE ?id= (ya da ?endpoint=) kaldır.
import { pt } from '../../../../lib/pt';
import { adm } from '../../../../lib/admin-path';
import { handler, jsonError, readJson } from '../../../../lib/server/http';
import { addPushSubscription, deliverPush, pushPublicKey, pushSubscriptions, removePushSubscription } from '../../../../lib/server/push';

const devices = () => pushSubscriptions().map(({ id, label, createdAt, endpoint }) => ({ id, label, createdAt, endpoint }));

export const GET = handler('push', async () => Response.json({ publicKey: await pushPublicKey(), devices: devices() }));

export const POST = handler('push', async ({ request }) => {
  const b = await readJson<{ subscription?: { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } }; label?: unknown; test?: unknown }>(request);
  if (b?.test === true) {
    const subs = pushSubscriptions();
    if (!subs.length) return jsonError(pt('Notifications are not turned on for any device.'));
    const results = await Promise.allSettled(subs.map((s) => deliverPush(s, { title: pt('Test notification'), body: pt('Notifications from the inbox arrive like this.'), url: adm('/inbox') })));
    const failed = results.filter((r) => r.status === 'rejected').length;
    if (failed) return jsonError(pt('{failed} of {n} devices could not be reached.', { failed, n: subs.length }), 502);
    return Response.json({ sent: subs.length, devices: devices() });
  }
  if (!b?.subscription) return jsonError(pt('Invalid request.'));
  addPushSubscription({ ...b.subscription, label: b.label });
  return Response.json({ devices: devices() });
});

export const DELETE = handler('push', ({ url }) => {
  removePushSubscription(url.searchParams.get('id') ?? url.searchParams.get('endpoint') ?? '');
  return Response.json({ devices: devices() });
});
