// Sekme simgesi. Yüklenen SVG içinde betik olsa bile bu adres doğrudan açıldığında çalışmasın diye
// yanıt kendi sıkı CSP'siyle gider.
import { iconSvg } from '../lib/server/icons';

export const GET = () =>
  new Response(iconSvg(), {
    headers: {
      'Content-Type': 'image/svg+xml; charset=utf-8',
      'Cache-Control': 'public, max-age=604800',
      'Content-Security-Policy': "default-src 'none'; img-src data:; style-src 'unsafe-inline'",
    },
  });
