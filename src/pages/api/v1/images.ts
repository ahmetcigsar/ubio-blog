// Görsel ekleme: POST /api/v1/images (bkz. docs/api.md). Gövde ya görselin kendisidir (Content-Type: image/jpeg…;
// alt metin ve dosya adı adres satırında: ?alt=…&name=…) ya da JSON'dur: { "url": "https://…", "alt": "…" }.
// Yanıttaki adres bir yazının gövdesinde ya da kapağında kullanılır. Anahtar yalnızca ekler: listeleme ve silme yoktur.
import type { APIRoute } from 'astro';
import { requireApiKey } from '../../../lib/server/api-keys';
import { audit } from '../../../lib/server/audit';
import { env } from '../../../lib/server/env';
import { UserError } from '../../../lib/server/http';
import { addImage, addImageFromSite, altOf, imagesById, imageUrl } from '../../../lib/server/images';

const headers = { 'Cache-Control': 'no-store' };

export const POST: APIRoute = async ({ request, url, locals }) => {
  try {
    const key = requireApiKey(request, locals, 'images');
    const type = request.headers.get('content-type') ?? '';
    let made: { id: string; duplicate: boolean };
    let what = '';
    if (type.includes('application/json')) {
      const body = (await request.json().catch(() => null)) as { url?: unknown; alt?: unknown } | null;
      if (typeof body?.url !== 'string' || !/^https?:\/\//.test(body.url)) throw new UserError('"url" must be the address of an image (https://…).');
      if (body.alt !== undefined && typeof body.alt !== 'string') throw new UserError('"alt" must be text.');
      what = body.url;
      made = await addImageFromSite(body.url, body.alt?.trim().slice(0, 200) || undefined);
    } else {
      if (!type.startsWith('image/')) throw new UserError('Send the image as the request body with its Content-Type (image/jpeg, image/png, image/webp, image/avif or image/gif), or a JSON object with "url".');
      const data = new Uint8Array(await request.arrayBuffer());
      if (!data.byteLength) throw new UserError('The request body is empty.');
      what = url.searchParams.get('name') ?? '';
      made = await addImage(data, type, url.searchParams.get('alt')?.trim().slice(0, 200) || undefined, { name: what });
    }
    const row = imagesById([made.id])[0]!;
    const absolute = (u: string) => (u.startsWith('http') ? u : env.siteUrl + u);
    const address = absolute(imageUrl(row, 1600));
    audit('api-ekle', `${key.name} · ${what.slice(0, 120)}`, { ip: locals.ip, userAgent: request.headers.get('user-agent') });
    return Response.json(
      { id: row.id, url: address, markdown: `![${altOf(row).replace(/[[\]]/g, '')}](${address})`, width: row.width, height: row.height, duplicate: made.duplicate },
      { status: 201, headers },
    );
  } catch (err) {
    if (err instanceof UserError) return Response.json({ error: err.message }, { status: err.status, headers });
    console.error('[api]', err);
    return Response.json({ error: 'Something went wrong on the server.' }, { status: 500, headers });
  }
};
