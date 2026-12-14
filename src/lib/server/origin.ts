// Siteler arası form gönderimine (CSRF) karşı köken denetimi. Astro'nun yerleşik denetimi (security.checkOrigin)
// isteğin kökenini derleme anında sabitlenen alan adlarıyla karşılaştırır; hazır derlenmiş bir imaj başka bir alan
// adında çalışınca `Sec-Fetch-Site` göndermeyen tarayıcılarda bütün formlar 403 alırdı. Bu yüzden denetim burada,
// çalışma anındaki SITE_URL'e göre yapılır. Kurallar yerleşik denetimle aynıdır:
//  - GET/HEAD/OPTIONS denetlenmez.
//  - Yalnızca bir HTML formunun gönderebileceği gövde türleri denetlenir; diğerleri (application/json…)
//    tarayıcıda siteler arası gönderilemez (CORS ön isteği ister).
//  - Tarayıcının kendi yazdığı `Sec-Fetch-Site` varsa ona bakılır: same-origin ve none (adres çubuğu) geçer.
//  - Yoksa `Origin` sitenin adresiyle karşılaştırılır. İkisi de yoksa istek tarayıcıdan gelmiyordur
//    (webmention, tek tıkla abonelikten çıkış gibi sunucudan sunucuya istekler): çerez taşımaz, geçer.
const FORM_TYPES = ['application/x-www-form-urlencoded', 'multipart/form-data', 'text/plain'];
const SAFE = ['GET', 'HEAD', 'OPTIONS'];

/** Sitenin kabul edilen kökenleri: SITE_URL ve www'li/www'siz eşi. */
export function siteOrigins(siteUrl: string): string[] {
  const u = new URL(siteUrl);
  const twin = u.hostname.startsWith('www.') ? u.hostname.slice(4) : `www.${u.hostname}`;
  return [u.origin, `${u.protocol}//${twin}${u.port ? `:${u.port}` : ''}`];
}

/** `extra`: geliştirmede isteğin kendi adresi (localhost'un farklı yazımları) gibi ek kabul edilen kökenler. */
export function isCrossSiteForm(request: Request, siteUrl: string, extra: string[] = []) {
  if (SAFE.includes(request.method)) return false;
  const type = request.headers.get('content-type')?.split(';')[0]!.trim().toLowerCase();
  if (type && !FORM_TYPES.includes(type)) return false;
  const fetchSite = request.headers.get('sec-fetch-site');
  if (fetchSite) return fetchSite !== 'same-origin' && fetchSite !== 'none';
  const origin = request.headers.get('origin');
  if (!origin) return false;
  return ![...siteOrigins(siteUrl), ...extra].includes(origin);
}
