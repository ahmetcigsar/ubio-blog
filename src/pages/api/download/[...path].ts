// Dosyanın kendisi: /api/download/<adres>/<sürüm> ve koleksiyonun tamamı /api/download/<adres>/zip. Önizleme:
// /api/download/<adres>/<sürüm>/view, dosya sayfasında gösterilmek üzere; sayılmaz (bkz. previewOf).
// <adres> dosyanın ya da koleksiyonun adresidir (bkz. lib/server/downloads → resolveAddress).
// Koleksiyondan yalnızca seçilenler: /zip?sec=1&v=<sürüm>&v=<sürüm>. ?k= indirmenin geldiği yerdir (bkz. sourceFrom).
// Erişim her istekte yeniden denetlenir: şifre çerezi yoksa, süre ya da sınır dolmuşsa ziyaretçi dosyanın
// sayfasına, sayfanın verdiği dilde (?l=en) döner. Yarım kalan indirme (Range) sürdürülebilir; yalnızca baştan
// başlayan istek sayılır, aynı ziyaretçinin aynı gün yinelediği indirme de sayılmaz (bkz. countVisit).
import type { APIRoute } from 'astro';
import { decodeSegment, defaultLocale, isLocale, path } from '../../../lib/i18n';
import { addressFiles, cleanSource, countVisit, downloadTitle, gateClear, gateOf, previewOf, resolveAddress, sendVersion, versionStored, zipOf } from '../../../lib/server/downloads';
import { limitIp } from '../../../lib/server/security';

const missing = () => new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });

const serve: APIRoute = async ({ params, request, cookies, locals, url }) => {
  const [key, what, mode, ...rest] = (params.path ?? '').split('/').map(decodeSegment);
  if (!key || !what || rest.length || (mode !== undefined && mode !== 'view')) return missing();
  const view = mode === 'view';
  const address = resolveAddress(key, locals.admin);
  if (!address) return missing();
  const lang = url.searchParams.get('l');
  const page = path(isLocale(lang) ? lang : defaultLocale(), 'downloads', key);
  const visitor = { ip: locals.ip, userAgent: request.headers.get('user-agent'), source: what === 'zip' ? 'zip' : cleanSource(url.searchParams.get('k')) };
  const back = () => new Response(null, { status: 303, headers: { Location: page, 'Cache-Control': 'no-store' } });
  // Önizleme bir sayfanın içinde (img, video) istenir: oraya sayfa gönderilmez.
  if (!gateClear(gateOf(address, cookies, locals.admin))) return view ? missing() : back();
  const files = addressFiles(address, locals.admin);
  const head = request.method === 'HEAD';
  // Yönetici ve HEAD istekleri sayılmaz; kaldığı yerden süren indirme (aralığı baştan başlamayan istek) yeniden sayılmaz.
  const counted = !view && !locals.admin && !head && /^(bytes=0-\d*)?$/.test(request.headers.get('range') ?? '');
  // Video ve ses ileri sarıldıkça yeni aralık ister: önizlemenin sınırı ayrı ve geniştir.
  if (!locals.admin && !head && !(view ? limitIp('dl-view', locals.ip, 600, 10 * 60_000) : limitIp('dl', locals.ip, 120, 10 * 60_000))) return new Response(null, { status: 429, headers: { 'Retry-After': '600', 'Cache-Control': 'no-store' } });

  if (what === 'zip') {
    if (address.kind !== 'collection' || view) return missing();
    const picked = new Set(url.searchParams.getAll('v').map(Number));
    // Hiçbir dosya seçilmeden gönderilen form bütün koleksiyonu indirmesin.
    if (url.searchParams.has('sec') && !picked.size) return back();
    const wanted = picked.size ? files.filter((f) => picked.has(f.current.id)) : files;
    // Depoda bulunamayan dosya arşivi yarıda kesmesin; sayılmadan önce ayıklanır.
    const stored = (await Promise.all(wanted.map(async (f) => ((await versionStored(f.current)) ? [f] : [])))).flat();
    // Arşiv önce denenir: 4 GB'ı aşan seçim sayaçları artırmaz.
    const name = downloadTitle(address.collection, defaultLocale());
    const whole = zipOf(stored.map((f) => f.current), name);
    if (!whole) return missing();
    if (head) return new Response(null, { headers: whole.headers });
    if (!counted) return whole;
    // Bu arada sınırı dolan dosya arşive girmez.
    const allowed = stored.filter((f) => countVisit(f.file, f.current.id, visitor));
    return allowed.length === stored.length ? whole : (zipOf(allowed.map((f) => f.current), name) ?? back());
  }

  const id = Number(what);
  const match = files.flatMap((f) => [f.current, ...f.older].map((version) => ({ file: f.file, version }))).find((x) => x.version.id === id);
  if (!match) return missing();
  if (view) {
    const preview = previewOf(match.file, match.version);
    return preview ? ((await sendVersion(match.version, request, preview)) ?? missing()) : missing();
  }
  if (counted) {
    if (!(await versionStored(match.version))) return missing();
    if (!countVisit(match.file, match.version.id, visitor)) return back();
  }
  return (await sendVersion(match.version, request)) ?? missing();
};

export const GET = serve;
export const HEAD = serve;
