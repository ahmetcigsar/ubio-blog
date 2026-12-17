// Ekleme kutusunun araması: ?q=<metin ya da bağlantı> (bkz. lib/server/add).
import type { APIRoute } from 'astro';
import { lookup } from '../../../lib/server/add';

export const GET: APIRoute = async ({ url }) => {
  try {
    return Response.json(await lookup(url.searchParams.get('q') ?? ''));
  } catch (err) {
    // Bozuk adres (new URL) aramayı düşürmesin: metin yine de yazı ya da fikir olabilir.
    console.error('[add]', err);
    return Response.json({ title: (url.searchParams.get('q') ?? '').trim().slice(0, 200), link: null, groups: [] });
  }
};
