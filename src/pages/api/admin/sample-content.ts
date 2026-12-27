// Kurulumda eklenen örnek içeriği siler (Özet'teki kart). Kaç yazının silindiğini ve değiştirildiği için kaldığını döndürür.
import { audit } from '../../../lib/server/audit';
import { handler } from '../../../lib/server/http';
import { removeSampleContent } from '../../../lib/server/sample-content';

export const DELETE = handler('sample-content', async ({ request, locals }) => {
  const result = await removeSampleContent();
  if (result.removed) audit('ornek-sil', String(result.removed), { ip: locals.ip, userAgent: request.headers.get('user-agent') });
  return Response.json(result);
});
