// Dosyanın kendisi: /api/download/<adres>/<sürüm> ve koleksiyonun tamamı /api/download/<adres>/zip.
// <adres> dosyanın, koleksiyonun ya da ek paylaşım bağlantısının adresidir (bkz. lib/server/downloads → resolveAddress).
// Erişim her istekte yeniden denetlenir: şifre ya da e-posta çerezi yoksa, süre ya da sınır dolmuşsa ziyaretçi dosyanın
// sayfasına döner. Yarım kalan indirme (Range) sürdürülebilir; yalnızca baştan başlayan istek sayılır.
import type { APIRoute } from 'astro';
import { defaultLocale, path } from '../../../lib/i18n';
import { addressFiles, countDownload, downloadTitle, gateClear, gateOf, resolveAddress, sendVersion, zipOf } from '../../../lib/server/downloads';
import { rateLimit } from '../../../lib/server/security';

const missing = () => new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });

const serve: APIRoute = async ({ params, request, cookies, locals }) => {
  const [key, what, ...rest] = (params.path ?? '').split('/').map((s) => decodeURIComponent(s));
  if (!key || !what || rest.length) return missing();
  const address = resolveAddress(key, locals.admin);
  if (!address) return missing();
  const page = path(defaultLocale(), 'downloads', key);
  if (!gateClear(gateOf(address, cookies, locals.admin))) return new Response(null, { status: 303, headers: { Location: page, 'Cache-Control': 'no-store' } });
  const files = addressFiles(address, locals.admin);
  const head = request.method === 'HEAD';
  // Yönetici ve HEAD istekleri sayılmaz; kaldığı yerden süren indirme (aralığı baştan başlamayan istek) yeniden sayılmaz.
  const counted = !locals.admin && !head && /^(bytes=0-\d*)?$/.test(request.headers.get('range') ?? '');
  if (!locals.admin && !head && !rateLimit(`dl:${locals.ip}`, 120, 10 * 60_000)) return new Response(null, { status: 429, headers: { 'Retry-After': '600', 'Cache-Control': 'no-store' } });

  if (what === 'zip') {
    if (address.kind !== 'collection') return missing();
    const response = zipOf(files.map((f) => f.current), downloadTitle(address.collection, defaultLocale()));
    if (!response) return missing();
    if (head) return new Response(null, { headers: response.headers });
    if (counted) {
      // Bağlantının sayacı arşiv başına bir kez artar; dosyalarınki ayrı ayrı.
      files.forEach((f, i) => countDownload(f.file, i === 0 ? address.link : null));
    }
    return response;
  }

  const id = Number(what);
  const match = files.flatMap((f) => [f.current, ...f.older].map((version) => ({ file: f.file, version }))).find((x) => x.version.id === id);
  if (!match) return missing();
  if (counted && !countDownload(match.file, address.link)) return new Response(null, { status: 303, headers: { Location: page, 'Cache-Control': 'no-store' } });
  return (await sendVersion(match.version, request)) ?? missing();
};

export const GET = serve;
export const HEAD = serve;
