// Yazı gövdesine eklenecek görsel yüklemesi; Markdown'a konacak adresi döndürür.
import type { APIRoute } from 'astro';
import { eq } from 'drizzle-orm';
import { db, schema } from '../../../db';
import { createImageFromFile, ImageError, imageUrl, listLibrary } from '../../../lib/server/images';

/** Görsel kütüphanesi: ?q=<alt metinde ara>&offset=<kaçıncıdan>. */
export const GET: APIRoute = ({ url }) =>
  Response.json(listLibrary({ q: url.searchParams.get('q') ?? '', offset: Number(url.searchParams.get('offset')) || 0 }));

export const POST: APIRoute = async ({ request }) => {
  const form = await request.formData();
  const file = form.get('file');
  const alt = String(form.get('alt') ?? '').trim().slice(0, 200);
  if (!(file instanceof File) || !file.size) return Response.json({ error: 'Dosya seçin.' }, { status: 400 });
  try {
    const id = await createImageFromFile(file, alt || undefined);
    const row = db.select().from(schema.images).where(eq(schema.images.id, id)).get()!;
    return Response.json({ id, url: imageUrl(row, 1600), preview: imageUrl(row, 960), alt });
  } catch (err) {
    if (err instanceof ImageError) return Response.json({ error: err.message }, { status: 400 });
    console.error('[görsel]', err);
    return Response.json({ error: 'Görsel yüklenemedi. Depolama ayarlarını kontrol edin.' }, { status: 500 });
  }
};
