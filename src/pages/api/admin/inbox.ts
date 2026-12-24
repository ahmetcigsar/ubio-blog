// Gelen kutusu.
// GET: ?view=&type=&post=&locale=&topic=&starred=&unanswered=&q=&source= süzgeçli liste (bkz. lib/inbox-filter) · &before=<imleç> sonraki sayfa · &limit=<n> en çok n öğe ·
//      &since=<tarih> sayfa açıkken gelenler · ?item=<yorum-1> tek öğe · ?thread=<yorum> konuşma · ?conversation=<mesaj> yazışma ·
//      ?person=<e-posta> kişi kartı · ?export=<e-posta> KVKK dışa aktarımı (JSON dosyası).
// POST: { type, id, action, text?, email?, until?, replyId? } tek öğe · { items: [{ type, id }], action, until? } toplu · { action: 'forget', email } KVKK silme.
import { pt } from '../../../lib/pt';
import { reauthRequired } from '../../../lib/server/auth';
import { readInboxFilter } from '../../../lib/inbox-filter';
import { handler, jsonError, readJson } from '../../../lib/server/http';
import {
  actOnInbox, actOnMany, exportPerson, forgetPerson, inboxConversation, inboxCounts, inboxItem, inboxPerson, inboxSince, inboxThread, INBOX_ACTIONS, listInbox, type InboxItem,
} from '../../../lib/server/inbox';

const typeOf = (v: unknown): InboxItem['type'] | null => (v === 'comment' || v === 'message' ? v : null);

export const GET = handler('inbox', ({ url, cookies }) => {
  const p = url.searchParams;
  if (p.has('thread')) {
    const thread = inboxThread(Number(p.get('thread')));
    return thread ? Response.json(thread) : jsonError(pt('Comment not found.'), 404);
  }
  if (p.has('person')) {
    const person = inboxPerson(p.get('person') ?? '');
    return person ? Response.json(person) : jsonError(pt('Enter an email address.'));
  }
  if (p.has('export')) {
    const denied = reauthRequired(cookies);
    if (denied) return denied;
    const data = exportPerson(p.get('export') ?? '');
    const name = `${data.email.replace(/[^a-z0-9.@_-]/gi, '_')}.json`;
    return new Response(JSON.stringify(data, null, 2), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}"` } });
  }
  if (p.has('conversation')) {
    const messages = inboxConversation(Number(p.get('conversation')));
    return messages ? Response.json({ messages }) : jsonError(pt('Message not found.'), 404);
  }
  if (p.has('item')) {
    const item = inboxItem(p.get('item') ?? '');
    return item ? Response.json({ item, counts: inboxCounts() }) : jsonError(pt('This item no longer exists.'), 404);
  }
  const filter = readInboxFilter(p);
  // `now`: bir sonraki ?since= sunucunun saatiyle sorulsun.
  const now = new Date().toISOString();
  if (p.has('since')) return Response.json({ items: inboxSince(p.get('since') ?? '', filter), counts: inboxCounts(), now });
  if (p.has('q') && !filter.q) return Response.json({ items: [], more: false, cursor: null, counts: inboxCounts(), now });
  const limit = Number(p.get('limit'));
  return Response.json({ ...listInbox({ ...filter, before: p.get('before'), limit: Number.isInteger(limit) && limit > 0 ? limit : undefined }), counts: inboxCounts(), now });
});

export const POST = handler('inbox', async ({ request }) => {
  const b = await readJson<{ type?: unknown; id?: unknown; items?: unknown; action?: unknown; text?: unknown; reply?: unknown; email?: unknown; until?: unknown; replyId?: unknown }>(request);
  if (b?.action === 'forget') return Response.json(forgetPerson(String(b.email ?? '')));
  const action = INBOX_ACTIONS.find((a) => a === b?.action);
  if (!b || !action) return jsonError(pt('Invalid request.'));
  const until = typeof b.until === 'string' ? b.until : undefined;
  if (Array.isArray(b.items)) {
    const items = b.items.flatMap((i: { type?: unknown; id?: unknown }) => {
      const type = typeOf(i?.type);
      const id = Number(i?.id);
      return type && Number.isInteger(id) ? [{ type, id }] : [];
    });
    return Response.json({ done: await actOnMany(items, action, { until }), counts: inboxCounts() });
  }
  const type = typeOf(b.type);
  const id = Number(b.id);
  if (!type || !Number.isInteger(id)) return jsonError(pt('Invalid request.'));
  // `reply`: eski istemcilerin yanıt alanı.
  const text = typeof b.text === 'string' ? b.text : typeof b.reply === 'string' ? b.reply : '';
  const result = await actOnInbox(type, id, action, { text, email: b.email === true, until, replyId: Number(b.replyId) || undefined });
  return Response.json({ ...(result ?? {}), counts: inboxCounts() });
});
