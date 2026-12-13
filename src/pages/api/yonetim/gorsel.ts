// Yazı gövdesine eklenecek görsel yüklemesi; Markdown'a konacak adresi döndürür.
import { eq } from 'drizzle-orm';
import { db, schema } from '../../../db';
import { createImageFromFile, imageUrl, listLibrary } from '../../../lib/server/images';
import { handler, jsonError } from '../../../lib/server/http';

/** Görsel kütüphanesi: ?q=<alt metinde ara>&offset=<kaçıncıdan>. */
export const GET = handler('görsel', ({ url }) =>
  Response.json(listLibrary({ q: url.searchParams.get('q') ?? '', offset: Number(url.searchParams.get('offset')) || 0 })),
);

export const POST = handler('görsel', async ({ request }) => {
  const form = await request.formData().catch(() => null);
  const file = form?.get('file');
  const alt = String(form?.get('alt') ?? '').trim().slice(0, 200);
  if (!(file instanceof File) || !file.size) return jsonError('Dosya seçin.');
  const id = await createImageFromFile(file, alt || undefined);
  const row = db.select().from(schema.images).where(eq(schema.images.id, id)).get()!;
  return Response.json({ id, url: imageUrl(row, 1600), preview: imageUrl(row, 960), alt });
}, 'Görsel yüklenemedi. Depolama ayarlarını kontrol edin.');
