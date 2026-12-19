// Dosyanın kendisi: /api/download/<adres>/<sürüm> ve koleksiyonun tamamı /api/download/<adres>/zip. Önizleme:
// /api/download/<adres>/<sürüm>/view, dosya sayfasında gösterilmek üzere; sayılmaz (bkz. previewOf).
// <adres> dosyanın ya da koleksiyonun adresidir (bkz. lib/server/downloads → resolveAddress).
// Erişim her istekte yeniden denetlenir: şifre çerezi yoksa, süre ya da sınır dolmuşsa ziyaretçi dosyanın
// sayfasına, sayfanın verdiği dilde (?l=en) döner. Yarım kalan indirme (Range) sürdürülebilir; yalnızca baştan
// başlayan istek sayılır, aynı ziyaretçinin aynı gün yinelediği indirme de sayılmaz (bkz. countVisit).
import type { APIRoute } from 'astro';
import { defaultLocale, isLocale, path } from '../../../lib/i18n';
import { addressFiles, countVisit, downloadTitle, gateClear, gateOf, previewOf, resolveAddress, sendVersion, zipOf } from '../../../lib/server/downloads';
import { limitIp } from '../../../lib/server/security';

const missing = () => new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });

const serve: APIRoute = async ({ params, request, cookies, locals, url }) => {
  const [key, what, mode, ...rest] = (params.path ?? '').split('/').map((s) => decodeURIComponent(s));
  if (!key || !what || rest.length || (mode !== undefined && mode !== 'view')) return missing();
  const view = mode === 'view';
  const address = resolveAddress(key, locals.admin);
  if (!address) return missing();
  const lang = url.searchParams.get('l');
  const page = path(isLocale(lang) ? lang : defaultLocale(), 'downloads', key);
  const visitor = { ip: locals.ip, userAgent: request.headers.get('user-agent') };
  // Önizleme bir sayfanın içinde (img, video) istenir: oraya sayfa gönderilmez.
  if (!gateClear(gateOf(address, cookies, locals.admin))) return view ? missing() : new Response(null, { status: 303, headers: { Location: page, 'Cache-Control': 'no-store' } });
  const files = addressFiles(address, locals.admin);
  const head = request.method === 'HEAD';
  // Yönetici ve HEAD istekleri sayılmaz; kaldığı yerden süren indirme (aralığı baştan başlamayan istek) yeniden sayılmaz.
  const counted = !view && !locals.admin && !head && /^(bytes=0-\d*)?$/.test(request.headers.get('range') ?? '');
  // Video ve ses ileri sarıldıkça yeni aralık ister: önizlemenin sınırı ayrı ve geniştir.
  if (!locals.admin && !head && !(view ? limitIp('dl-view', locals.ip, 600, 10 * 60_000) : limitIp('dl', locals.ip, 120, 10 * 60_000))) return new Response(null, { status: 429, headers: { 'Retry-After': '600', 'Cache-Control': 'no-store' } });

  if (what === 'zip') {
    if (address.kind !== 'collection' || view) return missing();
    const response = zipOf(files.map((f) => f.current), downloadTitle(address.collection, defaultLocale()));
    if (!response) return missing();
    if (head) return new Response(null, { headers: response.headers });
    if (counted) for (const f of files) countVisit(f.file, f.current.id, visitor);
    return response;
  }

  const id = Number(what);
  const match = files.flatMap((f) => [f.current, ...f.older].map((version) => ({ file: f.file, version }))).find((x) => x.version.id === id);
  if (!match) return missing();
  if (view) {
    const preview = previewOf(match.file, match.version);
    return preview ? ((await sendVersion(match.version, request, preview)) ?? missing()) : missing();
  }
  if (counted && !countVisit(match.file, match.version.id, visitor)) return new Response(null, { status: 303, headers: { Location: page, 'Cache-Control': 'no-store' } });
  return (await sendVersion(match.version, request)) ?? missing();
};

export const GET = serve;
export const HEAD = serve;
