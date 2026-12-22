// İndirmeler: dosya ayarları, toplu işlemler, sürümler ve koleksiyonlar (POST, JSON).
// Her yanıt güncel durumu döndürür (bkz. lib/server/download-panel).
import { pt } from '../../../lib/pt';
import { isVisibility } from '../../../lib/downloads';
import { audit } from '../../../lib/server/audit';
import {
  deleteCollection, deleteVersion, moveToCollection, purgeDownloadTrash, renewToken, reorderCollections, reorderDownloads, resetCount, restoreDownloads, saveCollection, saveDownload,
  setCurrentVersion, setExpiry, setVisibility, trashDownloads, updateVersion, type DownloadInput, type DownloadRow,
} from '../../../lib/server/downloads';
import { panelState } from '../../../lib/server/download-panel';
import { handler, jsonError, readJson } from '../../../lib/server/http';
import { clearRenderCache } from '../../../lib/server/markdown';

const ids = (v: unknown) => (Array.isArray(v) ? v.map(Number).filter((n) => Number.isInteger(n) && n > 0) : []);

const named = (rows: DownloadRow[]) => (rows.length === 1 ? rows[0]!.title : pt('{n} {n|file|files}', { n: rows.length }));

export const GET = handler('downloads', async () => Response.json(await panelState()));

export const POST = handler('downloads', async ({ request, locals }) => {
  const b = await readJson(request);
  const id = Number(b?.id);
  const ctx = { ip: locals.ip, userAgent: request.headers.get('user-agent') };
  let note: Record<string, unknown> = {};
  switch (b?.action) {
    case 'save':
      saveDownload(b as unknown as DownloadInput);
      break;
    case 'trash': {
      const gone = trashDownloads(ids(b.ids));
      if (gone.length) audit('indirme-cop', named(gone), ctx);
      break;
    }
    case 'restore': {
      const back = restoreDownloads(ids(b.ids));
      if (back.length) audit('indirme-geri', named(back), ctx);
      break;
    }
    case 'purge': {
      const gone = await purgeDownloadTrash(ids(b.ids));
      if (gone.length) audit('indirme-sil', named(gone), ctx);
      break;
    }
    case 'visibility':
      if (!isVisibility(b.visibility)) return jsonError(pt('Invalid request.'));
      note = setVisibility(ids(b.ids), b.visibility);
      break;
    case 'order':
      reorderDownloads(ids(b.ids));
      break;
    case 'collection-order':
      reorderCollections(ids(b.ids));
      break;
    case 'collect':
      moveToCollection(ids(b.ids), Number(b.collectionId) || null);
      break;
    case 'expiry':
      setExpiry(ids(b.ids), b.expiresAt);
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
  return Response.json({ ...(await panelState()), ...note });
});
