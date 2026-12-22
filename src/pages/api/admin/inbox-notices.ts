// Gelen kutusunun e-posta bildirimi: her öğe için ayrı ya da günde bir özet. POST { digest, hour }.
import { pt } from '../../../lib/pt';
import { audit } from '../../../lib/server/audit';
import { handler, jsonError, readJson } from '../../../lib/server/http';
import { inboxNotices, saveInboxNotices } from '../../../lib/server/inbox-digest';

export const GET = handler('inbox-notices', () => Response.json(inboxNotices()));

export const POST = handler('inbox-notices', async ({ request }) => {
  const b = await readJson<{ digest?: unknown; hour?: unknown }>(request);
  if (!b) return jsonError(pt('Invalid request.'));
  const saved = saveInboxNotices(b);
  audit('site-kaydet', pt('Inbox notifications'));
  return Response.json(saved);
});
