// İndirmeler: dosya yükleme (PUT, gövde dosyanın kendisi) ve panelden indirme (GET ?version=).
// Dosya form alanı olarak değil gövde olarak gelir: belleğe alınmadan depoya akar (bkz. lib/server/downloads → storeUpload).
import { pt } from '../../../lib/pt';
import { eq } from 'drizzle-orm';
import { db, schema } from '../../../db';
import { audit } from '../../../lib/server/audit';
import { publishVersion } from '../../../lib/server/download-events';
import { panelState } from '../../../lib/server/download-panel';
import { createDownload, sendVersion, storeUpload } from '../../../lib/server/downloads';
import { handler, idParam, jsonError } from '../../../lib/server/http';
import { clearRenderCache } from '../../../lib/server/markdown';

/** ?name=<dosya adı> · yeni dosya için ayrıca &visibility=&collection= · yeni sürüm için ayrıca ?id=<dosya>&label=&note=&keep=0|1 */
export const PUT = handler('download upload', async ({ request, url, locals }) => {
  const q = url.searchParams;
  const upload = await storeUpload({ body: request.body, size: Number(request.headers.get('content-length')), name: q.get('name') ?? '', type: request.headers.get('content-type') ?? '' });
  const target = idParam(url);
  const id = target ? (publishVersion(target, upload, { label: q.get('label') ?? '', note: q.get('note') ?? '', keepPrevious: q.get('keep') !== '0' }), target) : createDownload(upload, { visibility: q.get('visibility'), collectionId: idParam(url, 'collection') });
  audit('indirme-yukle', upload.fileName, { ip: locals.ip, userAgent: request.headers.get('user-agent') });
  clearRenderCache();
  return Response.json({ ...(await panelState()), id });
}, () => pt('The file could not be uploaded.'));

export const GET = handler('download file', async ({ request, url }) => {
  const id = idParam(url, 'version');
  const version = id ? db.select().from(schema.downloadVersions).where(eq(schema.downloadVersions.id, id)).get() : null;
  const response = version ? await sendVersion(version, request) : null;
  return response ?? jsonError(pt('File not found.'), 404);
});
