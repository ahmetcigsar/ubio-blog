// Yüklenen temaların stil, görsel ve yazı tipi dosyaları (bkz. lib/server/themes). theme.css içindeki göreli adresler
// (images/zemin.webp) de bu klasöre çözülür. Adres içeriğin özetini taşır: güncel sürüm uzun süre saklanır. Önbellekteki
// eski sayfalar eski özeti isteyebilir; onlara bugünkü dosya kısa süreliğine verilir.
import type { APIRoute } from 'astro';
import { themeFile } from '../../../../lib/server/themes';

export const GET: APIRoute = ({ params }) => {
  const f = themeFile(params.id ?? '', params.version ?? '', params.file ?? '');
  if (!f) return new Response(null, { status: 404 });
  return new Response(f.data, {
    headers: {
      'Content-Type': f.type,
      'Cache-Control': f.current ? 'public, max-age=31536000, immutable' : 'public, max-age=60',
      'X-Content-Type-Options': 'nosniff',
    },
  });
};
