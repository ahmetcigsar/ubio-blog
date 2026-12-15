// Seçili yazıları Markdown olarak indirir: tek dosyaysa .md, birden çoksa dil klasörlü bir .zip.
import { pt } from '../../../lib/pt';
import type { APIRoute } from 'astro';
import { FormError } from '../../../lib/server/admin';
import { exportPosts } from '../../../lib/server/posts';
import { zip } from '../../../lib/server/zip';

export const GET: APIRoute = ({ url }) => {
  try {
    const files = exportPosts((url.searchParams.get('ids') ?? '').split(','));
    const day = new Date().toISOString().slice(0, 10);
    if (files.length === 1) {
      const f = files[0]!;
      return new Response(f.data, { headers: { 'Content-Type': 'text/markdown; charset=utf-8', 'Content-Disposition': `attachment; filename="${f.name.split('/').pop()}"`, 'Cache-Control': 'no-store' } });
    }
    return new Response(new Uint8Array(zip(files)), { headers: { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="posts-${day}.zip"`, 'Cache-Control': 'no-store' } });
  } catch (err) {
    if (err instanceof FormError) return Response.json({ error: err.message }, { status: 400 });
    console.error('[export]', err);
    return Response.json({ error: pt('Could not be exported.') }, { status: 500 });
  }
};
