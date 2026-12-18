// Gelen kutusunun hazır yanıtları: GET liste · POST { id?, title, body } kaydet · DELETE ?id= sil.
import { handler } from '../../../lib/server/http';
import { deleteReplyTemplate, replyTemplates, saveReplyTemplate } from '../../../lib/server/inbox';

export const GET = handler('inbox-templates', () => Response.json({ templates: replyTemplates() }));
export const POST = handler('inbox-templates', async ({ request }) => {
  const item = saveReplyTemplate(((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>);
  return Response.json({ item, templates: replyTemplates() });
});
export const DELETE = handler('inbox-templates', ({ url }) => {
  deleteReplyTemplate(url.searchParams.get('id') ?? '');
  return Response.json({ templates: replyTemplates() });
});
