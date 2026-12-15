// Panelin adresi. Sayfa dosyaları src/pages/admin altında durur; ziyaretçinin gördüğü adres ayardan gelir: varsayılan
// /admin, Güvenlik sayfasından değiştirilir. Adres değiştirilmişse ara katman dış adresi dosya yoluna yeniden yazar
// (bkz. middleware). Bu dosya veritabanına dokunmaz: tarayıcıdaki panel bileşenleri de kullanır.

export const DEFAULT_ADMIN_SEGMENT = 'admin';
/** Sayfa dosyalarının durduğu yol; varsayılan adresle aynıdır. */
export const INTERNAL_ADMIN = `/${DEFAULT_ADMIN_SEGMENT}`;
/** Adres sözcüğünün biçimi: 3–40 karakter; küçük harf, rakam ve tire; tireyle başlamaz ve bitmez. */
export const ADMIN_SEGMENT_PATTERN = /^[a-z0-9](?:[a-z0-9-]{1,38})[a-z0-9]$/;

// Sunucuda süreç genelinde tek değer: açılışta, her istekte ve ayar kaydedilince eşitlenir (bkz. server/panel-path).
let base = INTERNAL_ADMIN;
export function setAdminBase(segment: string) {
  base = `/${segment}`;
}

/** Panelin kökü: /admin. Tarayıcıda <html data-admin> özniteliğinden okunur (bkz. layouts/Admin.astro). */
export const adminBase = (): string => (typeof document !== 'undefined' && document.documentElement.dataset.admin) || base;

/** Panel içi adres: adm('/posts') → /admin/posts · adm() → /admin */
export const adm = (sub = ''): string => adminBase() + sub;

/** Adres varsayılandan farklı mı: farklıysa ziyaretçiye giden hiçbir yanıtta geçmemelidir. */
export const isCustomAdmin = () => adminBase() !== INTERNAL_ADMIN;

const under = (pathname: string, root: string) => pathname === root || pathname.startsWith(`${root}/`);

/** Dış adresin dosya yolu: /ofis/posts → /admin/posts. Panel adresi değilse null. */
export function toInternalAdmin(pathname: string): string | null {
  const root = adminBase();
  return under(pathname, root) ? INTERNAL_ADMIN + pathname.slice(root.length) : null;
}

/** Dosya yolunun dış adresi: /admin/posts → /ofis/posts. Dosya yolu değilse null. */
export function fromInternalAdmin(pathname: string): string | null {
  return under(pathname, INTERNAL_ADMIN) ? adminBase() + pathname.slice(INTERNAL_ADMIN.length) : null;
}

// --- Eski adresler ---
// Panel /yonetim altındaydı ve adresleri Türkçeydi (/yonetim/yazilar?durum=taslak). Eski yer imleri, e-postalardaki
// bağlantılar ve veritabanında saklanmış adresler yenisine çevrilir (bkz. middleware).

export const LEGACY_ADMIN = '/yonetim';

const LEGACY_PAGES: Record<string, string> = {
  yazilar: 'posts', medya: 'entries', gorseller: 'media', kategoriler: 'categories', listeler: 'lists', sayfalar: 'pages',
  gelen: 'inbox', yorumlar: 'comments', mesajlar: 'messages', aboneler: 'subscribers', bulten: 'newsletter',
  baglantilar: 'links', istatistikler: 'stats', moduller: 'modules', diller: 'languages', sistem: 'system',
  guvenlik: 'security', giris: 'login', cikis: 'logout', 'bakim-onizleme': 'maintenance-preview',
};
/** Sayfanın (yeni adıyla) altındaki sabit adresler. */
const LEGACY_NESTED: Record<string, Record<string, string>> = {
  posts: { etiketler: 'tags', yeni: 'new' },
  entries: { aktar: 'import', paylas: 'share', silinenler: 'trash', yeni: 'new' },
  pages: { hakkimda: 'about', gizlilik: 'privacy', yeni: 'new' },
  lists: { yeni: 'new' },
  newsletter: { yeni: 'new' },
  modules: { 'e-bulten': 'newsletter', 'yapay-zeka': 'ai', 'bakim-modu': 'maintenance' },
};
const LEGACY_KEYS: Record<string, string> = {
  bolum: 'section', durum: 'status', kategori: 'category', gun: 'days', adim: 'step', kurulum: 'setup', dogrula: 'verify',
  kaydedildi: 'saved', silindi: 'deleted', tarih: 'date', kayit: 'entry', sec: 'selected', ara: 'q', dil: 'lang', sira: 'sort',
  sirala: 'sort', etiket: 'tag', gorunum: 'view', ay: 'month', f: 'filter', kime: 'to', kaynak: 'source', fav: 'favorites',
};
/** Sayfa ve (yeni) anahtara göre değerler: /yonetim/site?bolum=yayin → /admin/site?section=publishing */
const LEGACY_VALUES: Record<string, Record<string, string>> = {
  'site:section': { kimlik: 'identity', gorunum: 'appearance', duzen: 'layout', yayin: 'publishing', yorumlar: 'comments' },
  'seo:section': {
    genel: 'overview', konsol: 'search-console', yz: 'ai', toplu: 'bulk', basliklar: 'titles', sema: 'schema', dizin: 'indexing',
    dogrulama: 'verification', yonlendirmeler: 'redirects',
  },
  'system:section': { entegrasyonlar: 'integrations', yedek: 'backup', durum: 'status' },
  'subscribers:section': { aboneler: 'subscribers' },
  'posts:status': { tumu: 'all', taslak: 'draft', yayinda: 'published', cop: 'trash', ceviri: 'untranslated' },
  'inbox:status': { acik: 'open', tumu: 'all', yorum: 'comments', mesaj: 'messages' },
  'login:step': { kod: 'code', kurtarma: 'recovery' },
};

/** Eski panel adresinin bugünkü karşılığı (sorgusuyla): /yonetim/yazilar?durum=taslak → /admin/posts?status=draft.
 *  Eski adres değilse null. */
export function fromLegacyAdmin(pathname: string, search = ''): string | null {
  if (!under(pathname, LEGACY_ADMIN)) return null;
  const segs = pathname.slice(LEGACY_ADMIN.length).split('/').filter(Boolean);
  const page = segs[0] ? (LEGACY_PAGES[segs[0]] ?? segs[0]) : '';
  if (segs[0]) segs[0] = page;
  if (segs[1]) segs[1] = LEGACY_NESTED[page]?.[segs[1]] ?? segs[1];
  const query = new URLSearchParams();
  for (const [k, v] of new URLSearchParams(search)) {
    const key = LEGACY_KEYS[k] ?? k;
    query.append(key, LEGACY_VALUES[`${page}:${key}`]?.[v] ?? v);
  }
  const q = query.toString();
  return adminBase() + (segs.length ? `/${segs.join('/')}` : '') + (q ? `?${q}` : '');
}
