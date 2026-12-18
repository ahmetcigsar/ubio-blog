// Gelen kutusu.
// GET: ?before=<tarih> sonraki sayfa · ?q= arama · ?source=<IP özeti> aynı kaynaktan gelenler · ?since=<tarih> sayfa açıkken gelenler · ?thread=<yorum> konuşma ·
//      ?person=<e-posta> kişi kartı · ?export=<e-posta> KVKK dışa aktarımı (JSON dosyası).
// POST: { type, id, action, text?, email? } tek öğe · { items: [{ type, id }], action } toplu · { action: 'forget', email } KVKK silme.
import { pt } from '../../../lib/pt';
import { handler, jsonError, readJson } from '../../../lib/server/http';
import {
  actOnInbox, actOnMany, exportPerson, forgetPerson, inboxBySource, inboxCounts, inboxPerson, inboxSince, inboxThread, INBOX_ACTIONS, listInbox, searchInbox, type InboxItem,
} from '../../../lib/server/inbox';

const typeOf = (v: unknown): InboxItem['type'] | null => (v === 'comment' || v === 'message' ? v : null);

export const GET = handler('inbox', ({ url }) => {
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
    const data = exportPerson(p.get('export') ?? '');
    const name = `${data.email.replace(/[^a-z0-9.@_-]/gi, '_')}.json`;
    return new Response(JSON.stringify(data, null, 2), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}"` } });
  }
  if (p.has('q')) return Response.json({ items: searchInbox(p.get('q') ?? ''), counts: inboxCounts() });
  if (p.has('source')) return Response.json({ items: inboxBySource(p.get('source') ?? ''), counts: inboxCounts() });
  if (p.has('since')) return Response.json({ items: inboxSince(p.get('since') ?? ''), counts: inboxCounts() });
  return Response.json({ ...listInbox({ before: p.get('before') }), counts: inboxCounts() });
});

export const POST = handler('inbox', async ({ request }) => {
  const b = await readJson<{ type?: unknown; id?: unknown; items?: unknown; action?: unknown; text?: unknown; reply?: unknown; email?: unknown }>(request);
  if (b?.action === 'forget') return Response.json(forgetPerson(String(b.email ?? '')));
  const action = INBOX_ACTIONS.find((a) => a === b?.action);
  if (!b || !action) return jsonError(pt('Invalid request.'));
  if (Array.isArray(b.items)) {
    const items = b.items.flatMap((i: { type?: unknown; id?: unknown }) => {
      const type = typeOf(i?.type);
      const id = Number(i?.id);
      return type && Number.isInteger(id) ? [{ type, id }] : [];
    });
    return Response.json({ done: await actOnMany(items, action), counts: inboxCounts() });
  }
  const type = typeOf(b.type);
  const id = Number(b.id);
  if (!type || !Number.isInteger(id)) return jsonError(pt('Invalid request.'));
  // `reply`: eski istemcilerin yanıt alanı.
  const text = typeof b.text === 'string' ? b.text : typeof b.reply === 'string' ? b.reply : '';
  const result = await actOnInbox(type, id, action, { text, email: b.email === true });
  return Response.json({ ...(result ?? {}), counts: inboxCounts() });
});
