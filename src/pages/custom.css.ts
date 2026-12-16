// Site → Görünüm'deki özel CSS. Sitenin kendi adresinden sunulur: CSP değişmez. Yalnızca ziyaretçi sayfaları yükler,
// hatalı bir kural panelin kullanılmasını engellemez. Adresteki sürüm (?v=) içerikle değiştiği için uzun süre saklanır.
import { getSettings } from '../lib/server/content';

export const GET = () =>
  new Response(getSettings().customCss ?? '', { headers: { 'Content-Type': 'text/css; charset=utf-8', 'Cache-Control': 'public, max-age=604800' } });
