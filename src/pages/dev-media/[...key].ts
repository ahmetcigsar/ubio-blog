// Yalnızca geliştirme: R2 ayarı yokken yerelde saklanan dosyaları sunar. Üretimde 404 döner.
import type { APIRoute } from 'astro';
import { readFile } from 'node:fs/promises';
import { join, normalize } from 'node:path';
import { DEV_MEDIA_DIR } from '../../lib/server/storage';

const TYPES: Record<string, string> = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', avif: 'image/avif', gif: 'image/gif' };

export const GET: APIRoute = async ({ params }) => {
  if (!import.meta.env.DEV) return new Response(null, { status: 404 });
  const file = normalize(join(DEV_MEDIA_DIR, params.key ?? ''));
  if (!file.startsWith(DEV_MEDIA_DIR)) return new Response(null, { status: 404 });
  try {
    return new Response(await readFile(file), { headers: { 'Content-Type': TYPES[file.split('.').pop() ?? ''] ?? 'application/octet-stream' } });
  } catch {
    return new Response(null, { status: 404 });
  }
};
