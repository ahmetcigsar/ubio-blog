// Paneldeki yazı tipi önizlemesi: seçilen ailenin dosyalarını (yoksa Google Fonts'tan indirerek) hazırlar ve
// @font-face kurallarını döndürür. İndirilen ama kaydedilmeyen aileler bir sonraki kayıtta silinir.
import { pt } from '../../../lib/pt';
import type { APIRoute } from 'astro';
import { ensureFamily, FontError, fontFaces } from '../../../lib/server/fonts';

export const GET: APIRoute = async ({ url }) => {
  const id = url.searchParams.get('aile') ?? '';
  try {
    await ensureFamily(id);
  } catch (err) {
    return Response.json({ error: err instanceof FontError ? err.message : pt('The typeface could not be prepared.') }, { status: 502 });
  }
  return Response.json({ css: fontFaces([id]) });
};
