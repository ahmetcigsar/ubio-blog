// Site → Görünüm → Yazı tiplerinde seçilen yazı tiplerinin dosyaları (bkz. lib/server/fonts). Adres dosyanın
// ailesini, alt kümesini ve kalınlığını taşır; içerik değişmediği için uzun süre önbellekte kalır.
import type { APIRoute } from 'astro';
import { fontFile } from '../../lib/server/fonts';

export const GET: APIRoute = ({ params }) => {
  const m = /^([a-z0-9-]+)\.woff2$/.exec(params.file ?? '');
  const data = m ? fontFile(m[1]!) : null;
  if (!data) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(data), {
    headers: {
      'Content-Type': 'font/woff2',
      'Cache-Control': 'public, max-age=31536000, immutable',
      'Access-Control-Allow-Origin': '*',
    },
  });
};
