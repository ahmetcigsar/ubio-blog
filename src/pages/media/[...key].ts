// Yerel depolamadaki dosyaları sunar (bkz. lib/server/storage). Depo S3'e taşındıktan sonra da, eski adresi
// önbelleğinde tutan sayfalar kırılmasın diye diskte duran dosya sunulmaya devam eder.
import type { APIRoute } from 'astro';
import { openFile, readStoredFile } from '@platform/files';
import { CONTENT_TYPES } from '../../lib/server/images';
import { TRASH_PREFIX } from '../../lib/server/storage';

// Yalnızca kütüphanenin türleri: klasöre başka türde bir dosya düşse bile tarayıcıya sayfa ya da betik olarak verilmez.
const missing = () => new Response(null, { status: 404 });
/** Akışla ve parça parça (Range) sunulanlar: video ve ses oynatıcıları dosyanın ortasından ister. */
const STREAMED = /^(video|audio)\//;

export const GET: APIRoute = async ({ params, request }) => {
  const key = params.key ?? '';
  const type = CONTENT_TYPES[key.split('.').pop()?.toLowerCase() ?? ''];
  // Silinen dosyalar (çöp öneki) herkese açık değildir.
  // İndirmeler modülünün dosyaları da (bkz. lib/server/downloads) yalnızca kendi ucundan, erişim denetimiyle verilir.
  if (!type || key.startsWith(TRASH_PREFIX) || key.startsWith('downloads/')) return missing();
  // Dosya adları sürümlüdür (değişen görsel yeni ad alır): bir yıl önbelleğe alınabilir.
  const headers: Record<string, string> = { 'Content-Type': type, 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' };
  // SVG betik taşıyabilir: <img> içinde çalışmaz; adresi doğrudan açılırsa da çalışmasın.
  if (type === 'image/svg+xml') headers['Content-Security-Policy'] = "default-src 'none'; style-src 'unsafe-inline'; sandbox";

  if (STREAMED.test(type)) {
    const whole = await openFile(key);
    if (!whole) return missing();
    headers['Accept-Ranges'] = 'bytes';
    const m = request.headers.get('range')?.match(/^bytes=(\d*)-(\d*)$/);
    if (!m || (!m[1] && !m[2])) return new Response(whole.body as BodyInit, { headers: { ...headers, 'Content-Length': String(whole.size) } });
    await whole.body.cancel().catch(() => undefined);
    // "bytes=-500": son 500 bayt.
    const start = m[1] ? Number(m[1]) : Math.max(0, whole.size - Number(m[2]));
    const end = m[1] && m[2] ? Math.min(Number(m[2]), whole.size - 1) : whole.size - 1;
    if (start > end || start >= whole.size) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${whole.size}` } });
    const part = await openFile(key, { start, end });
    if (!part) return missing();
    return new Response(part.body as BodyInit, { status: 206, headers: { ...headers, 'Content-Range': `bytes ${start}-${end}/${whole.size}`, 'Content-Length': String(end - start + 1) } });
  }

  const body = await readStoredFile(key);
  if (!body) return missing();
  return new Response(body as BodyInit, { headers });
};
