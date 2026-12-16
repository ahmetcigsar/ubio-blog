// İndirmeler: dosya ayarları, toplu işlemler, sürümler ve koleksiyonlar (POST, JSON).
// Her yanıt güncel durumu döndürür (bkz. lib/server/downloads → downloadState).
import { pt } from '../../../lib/pt';
import { isVisibility } from '../../../lib/downloads';
import { audit } from '../../../lib/server/audit';
import {
  deleteCollection, deleteDownloads, deleteVersion, downloadState, renewToken, reorderDownloads, resetCount, saveCollection, saveDownload,
  setCurrentVersion, setVisibility, updateVersion, type DownloadInput,
} from '../../../lib/server/downloads';
import { handler, jsonError, readJson } from '../../../lib/server/http';
import { clearRenderCache } from '../../../lib/server/markdown';

const ids = (v: unknown) => (Array.isArray(v) ? v.map(Number).filter((n) => Number.isInteger(n) && n > 0) : []);

export const GET = handler('downloads', () => Response.json(downloadState()));

export const POST = handler('downloads', async ({ request, locals }) => {
  const b = await readJson(request);
  const id = Number(b?.id);
  const ctx = { ip: locals.ip, userAgent: request.headers.get('user-agent') };
  let note: Record<string, unknown> = {};
  switch (b?.action) {
    case 'save':
      saveDownload(b as unknown as DownloadInput);
      break;
    case 'delete': {
      const gone = await deleteDownloads(ids(b.ids));
      if (gone.length) audit('indirme-sil', gone.length === 1 ? gone[0]!.title : pt('{n} {n|file|files}', { n: gone.length }), ctx);
      break;
    }
    case 'visibility':
      if (!isVisibility(b.visibility)) return jsonError(pt('Invalid request.'));
      note = setVisibility(ids(b.ids), b.visibility);
      break;
    case 'order':
      reorderDownloads(ids(b.ids));
      break;
    case 'renew-token':
      renewToken(b.kind === 'collection' ? 'collection' : 'file', id);
      break;
    case 'reset-count':
      resetCount(id);
      break;
    case 'version-save':
      updateVersion({ ...b, id });
      break;
    case 'version-current':
      setCurrentVersion(id);
      break;
    case 'version-delete':
      await deleteVersion(id);
      break;
    case 'collection-save':
      note = { collectionId: saveCollection(b) };
      break;
    case 'collection-delete': {
      const row = deleteCollection(id);
      if (row) audit('indirme-sil', row.title, ctx);
      break;
    }
    default:
      return jsonError(pt('Invalid request.'));
  }
  // Yazılardaki indirme kartları dosyanın adını ve boyutunu taşır.
  clearRenderCache();
  return Response.json({ ...downloadState(), ...note });
});
