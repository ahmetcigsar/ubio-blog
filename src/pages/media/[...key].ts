// Yerel depolamadaki dosyaları sunar (bkz. lib/server/storage). Depo S3'e taşındıktan sonra da, eski adresi
// önbelleğinde tutan sayfalar kırılmasın diye diskte duran dosya sunulmaya devam eder.
import type { APIRoute } from 'astro';
import { readStoredFile } from '@platform/files';
import { TRASH_PREFIX } from '../../lib/server/storage';

// Yalnızca görseller: klasöre başka türde bir dosya düşse bile tarayıcıya sayfa ya da betik olarak verilmez.
const TYPES: Record<string, string> = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', avif: 'image/avif', gif: 'image/gif' };
const missing = () => new Response(null, { status: 404 });

export const GET: APIRoute = async ({ params }) => {
  const key = params.key ?? '';
  const type = TYPES[key.split('.').pop()?.toLowerCase() ?? ''];
  // Silinen dosyalar (çöp öneki) herkese açık değildir.
  // İndirmeler modülünün dosyaları da (bkz. lib/server/downloads) yalnızca kendi ucundan, erişim denetimiyle verilir.
  if (!type || key.startsWith(TRASH_PREFIX) || key.startsWith('downloads/')) return missing();
  const body = await readStoredFile(key);
  if (!body) return missing();
  // Dosya adları sürümlüdür (değişen görsel yeni ad alır): bir yıl önbelleğe alınabilir.
  return new Response(body as BodyInit, {
    headers: { 'Content-Type': type, 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' },
  });
};
