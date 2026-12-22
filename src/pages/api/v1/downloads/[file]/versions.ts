// Dosyanın yeni sürümünü ekleme: POST /api/v1/downloads/<adres ya da numara>/versions (bkz. docs/api.md). Gövde dosyanın
// kendisidir; ad, sürüm adı ve not adres satırındadır (?name=&label=&note=&keep=0). Yalnızca panelde açılmış bir dosyaya
// sürüm eklenir: anahtar yeni dosya açamaz, erişimi değiştiremez, hiçbir şeyi silemez ya da listeleyemez.
import type { APIRoute } from 'astro';
import { and, eq, isNull } from 'drizzle-orm';
import { db, schema } from '../../../../../db';
import { requireApiKey } from '../../../../../lib/server/api-keys';
import { audit } from '../../../../../lib/server/audit';
import { publishVersion } from '../../../../../lib/server/download-events';
import { downloadsOn, storeUpload } from '../../../../../lib/server/downloads';
import { UserError } from '../../../../../lib/server/http';

/** Hatalı isteğin okunmamış gövdesini okuyup atar: Cloudflare'de Worker gövdeyi nesneye aktarırken yanıt biterse bağlantı
 *  kopar ve gönderen asıl hata yerine 500 görür. Buraya yalnızca geçerli anahtarla gelinir (bkz. middleware apiLimit);
 *  yine de 100 MB'tan sonra bırakılır. */
async function discardBody(request: Request) {
  if (!request.body || request.bodyUsed) return;
  const reader = request.body.getReader();
  try {
    for (let read = 0; read < 100 * 1024 * 1024; ) {
      const { done, value } = await reader.read();
      if (done) return;
      read += value.byteLength;
    }
    await reader.cancel();
  } catch {
    // Bağlantı kopmuş: atılacak bir şey kalmadı.
  }
}

const headers = { 'Cache-Control': 'no-store' };

export const POST: APIRoute = async ({ params, request, url, locals }) => {
  try {
    const key = requireApiKey(request, { ip: locals.ip, country: locals.country }, 'downloads');
    if (!downloadsOn()) throw new UserError('The Downloads module is switched off on this site.');
    const ref = params.file ?? '';
    const { downloads } = schema;
    // Tamamı rakam olan bir adres de olabilir: önce adrese bakılır.
    const find = (by: ReturnType<typeof eq>) => db.select({ id: downloads.id }).from(downloads).where(and(by, isNull(downloads.deletedAt))).get();
    const file = find(eq(downloads.slug, ref)) ?? (/^\d{1,9}$/.test(ref) ? find(eq(downloads.id, Number(ref))) : undefined);
    if (!file) throw new UserError('There is no file with this address or number.', 404);
    const q = url.searchParams;
    const name = q.get('name')?.trim();
    if (!name) throw new UserError('"name" (the file name, for example app-1.2.zip) is required in the query string.');
    const upload = await storeUpload({ body: request.body, size: Number(request.headers.get('content-length')), name, type: request.headers.get('content-type') ?? '' });
    const { version, url: address } = publishVersion(file.id, upload, { label: q.get('label') ?? '', note: q.get('note') ?? '', keepPrevious: q.get('keep') !== '0' });
    audit('indirme-yukle', `${key.name} · ${upload.fileName}`, { ip: locals.ip, userAgent: request.headers.get('user-agent') });
    return Response.json({ id: file.id, version: version.id, label: version.label, fileName: version.fileName, size: version.size, sha256: version.sha256, url: address }, { status: 201, headers });
  } catch (err) {
    await discardBody(request);
    if (err instanceof UserError) return Response.json({ error: err.message }, { status: err.status, headers });
    console.error('[api]', err);
    return Response.json({ error: 'Something went wrong on the server.' }, { status: 500, headers });
  }
};
