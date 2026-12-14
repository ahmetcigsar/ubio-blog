// Yerel depolamadaki dosyaları sunar (bkz. lib/server/storage). Depo S3'e taşındıktan sonra da, eski adresi
// önbelleğinde tutan sayfalar kırılmasın diye diskte duran dosya sunulmaya devam eder.
import type { APIRoute } from 'astro';
import { readFile } from 'node:fs/promises';
import { mediaDir } from '../../lib/server/providers';
import { localFile, TRASH_PREFIX } from '../../lib/server/storage';

// Yalnızca görseller: klasöre başka türde bir dosya düşse bile tarayıcıya sayfa ya da betik olarak verilmez.
const TYPES: Record<string, string> = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', avif: 'image/avif', gif: 'image/gif' };
const missing = () => new Response(null, { status: 404 });

export const GET: APIRoute = async ({ params }) => {
  const key = params.key ?? '';
  const type = TYPES[key.split('.').pop()?.toLowerCase() ?? ''];
  // Silinen dosyalar (çöp öneki) herkese açık değildir.
  if (!type || key.startsWith(TRASH_PREFIX)) return missing();
  const file = localFile(mediaDir(), key);
  if (!file) return missing();
  try {
    // Dosya adları sürümlüdür (değişen görsel yeni ad alır): bir yıl önbelleğe alınabilir.
    return new Response(await readFile(file), {
      headers: { 'Content-Type': type, 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' },
    });
  } catch {
    return missing();
  }
};
