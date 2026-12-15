// Gelen kutusu işlemleri: { type, id, action, reply? }.
import { pt } from '../../../lib/pt';
import type { APIRoute } from 'astro';
import { actOnInbox, InboxError, type InboxAction } from '../../../lib/server/inbox';

const ACTIONS: InboxAction[] = ['approve', 'pending', 'spam', 'delete', 'read', 'unread', 'reply', 'block', 'unblock', 'empty-spam'];

export const POST: APIRoute = async ({ request }) => {
  const b = (await request.json().catch(() => null)) as { type?: unknown; id?: unknown; action?: unknown; reply?: unknown } | null;
  const type = b?.type === 'comment' || b?.type === 'message' ? b.type : null;
  const id = Number(b?.id);
  const action = ACTIONS.find((a) => a === b?.action);
  if (!type || !Number.isInteger(id) || !action) return Response.json({ error: pt('Invalid request.') }, { status: 400 });
  try {
    await actOnInbox(type, id, action, typeof b?.reply === 'string' ? b.reply : '');
    return new Response(null, { status: 204 });
  } catch (err) {
    if (err instanceof InboxError) return Response.json({ error: err.message }, { status: 400 });
    console.error('[inbox]', err);
    return Response.json({ error: pt('The action could not be completed.') }, { status: 500 });
  }
};
