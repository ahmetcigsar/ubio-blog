// Menünün sunucu ve panelde ortak kuralları: bağlantının biçimi, kabul edilen adresler ve yazılan adresin düzeltilmesi.

/** Dil koduna göre adlar: { tr: 'Özgeçmiş', en: 'Résumé' } */
export type Names = Record<string, string>;
/** SVG parçası: ['path', { d: '…' }] */
export type IconNode = [tag: string, attrs: Record<string, string>];
export interface MenuIcon { name: string; nodes: IconNode[] }
/** Ögenin menülerdeki görünüşü. Renk bir bölüm rengi (watch…) ya da #rrggbb; yazılmamışsa ögenin kendi rengi. */
export interface MenuLook { tone?: string; icon?: MenuIcon }
export interface MenuLink extends MenuLook {
  /** Adı yazılmamış dillerde görünen ad. */
  label: string;
  url: string;
  names?: Names;
  /** Yazılmamışsa dış adresler yeni sekmede, site içi adresler aynı sekmede açılır. */
  newTab?: boolean;
  /** Menüden gizli; silinmeden saklanır. */
  off?: boolean;
}
/** Ögenin renk sınıfı: bölüm rengi için `tone-write` (tokens.css), özel renk için `tone-x3654f5` (bkz. layouts/Document.astro). */
export const toneClass = (tone?: string) => (tone ? `tone-${tone.replace('#', 'x')}` : undefined);
export const MAX_MENU_LINKS = 10;
export const MAX_MENU_NAME = 40;

/** Menüde ve duyuruda kabul edilen adresler: site içi yol ya da http(s)/mailto. */
export const isSafeUrl = (u: string) => /^(https?:\/\/[^\s]+|mailto:[^\s]+|\/(?!\/)[^\s]*)$/.test(u.trim());
export const isExternal = (u: string) => /^(https?:|mailto:)/i.test(u);

/** Elle yazılan adresi tamamlar: ornek.com ve //ornek.com → https://ornek.com, Https://… → https://…, boşluk → %20, ad@ornek.com → mailto:…, sitenin kendi adresi → /yol. */
export function tidyUrl(raw: string, siteHost = ''): string {
  let u = raw.trim();
  if (!u) return '';
  if (/^[^\s@/:]+@[^\s@/]+\.[^\s@/]+$/.test(u)) return `mailto:${u}`;
  if (/^\/\/[^/\s]+\.[^/\s]/.test(u)) u = `https:${u}`;
  else if (/^[\p{L}\p{N}_-]+(\.[\p{L}\p{N}_-]+)*\.(\p{L}{2,}|xn--[a-z\d-]+)(:\d+)?([/?#].*)?$/iu.test(u)) u = `https://${u}`;
  u = u.replace(/^(https?|mailto):/i, (scheme) => scheme.toLowerCase());
  if (/^https?:\/\/\S+\.\S/.test(u)) u = u.replace(/\s/g, '%20');
  if (siteHost && /^https?:\/\//i.test(u)) {
    try {
      const parsed = new URL(u);
      if (parsed.host === siteHost) return parsed.pathname + parsed.search + parsed.hash;
    } catch {
      // Geçersiz adres olduğu gibi kalır; kayıtta denetlenir.
    }
  }
  return u;
}

export function cleanNames(input: unknown): Names {
  if (!input || typeof input !== 'object') return {};
  return Object.fromEntries(
    Object.entries(input).flatMap(([code, v]) => {
      const name = typeof v === 'string' ? v.trim().slice(0, MAX_MENU_NAME) : '';
      return /^[A-Za-z-]{2,20}$/.test(code) && name ? [[code, name]] : [];
    }),
  );
}

export const MENU_TONES = ['watch', 'read', 'listen', 'write', 'signal'] as const;
export const isHex = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/.test(v);
const TAGS = new Set(['path', 'rect', 'circle', 'line', 'ellipse', 'polyline', 'polygon']);
const ATTRS = new Set(['d', 'x', 'y', 'width', 'height', 'rx', 'ry', 'cx', 'cy', 'r', 'x1', 'x2', 'y1', 'y2', 'points', 'fill']);

/** Panelden gelen ikon sayfaya SVG olarak yazılır: yalnızca bilinen şekiller, sayılar ve yol komutları geçer. */
function cleanIcon(input: unknown): MenuIcon | null {
  const { name, nodes } = (input ?? {}) as Partial<MenuIcon>;
  if (typeof name !== 'string' || !/^[a-z0-9-]{1,60}$/.test(name) || !Array.isArray(nodes) || !nodes.length || nodes.length > 40) return null;
  const clean: IconNode[] = [];
  for (const node of nodes as unknown[]) {
    if (!Array.isArray(node) || !TAGS.has(node[0]) || !node[1] || typeof node[1] !== 'object') return null;
    const attrs = Object.entries(node[1] as Record<string, unknown>);
    if (attrs.some(([k, v]) => !ATTRS.has(k) || typeof v !== 'string' || v.length > 2000 || !/^[\w\s.,+-]*$/.test(v))) return null;
    clean.push([node[0], Object.fromEntries(attrs) as Record<string, string>]);
  }
  return { name, nodes: clean };
}

export function cleanLook(input: unknown): MenuLook {
  const { tone, icon } = (input ?? {}) as Record<string, unknown>;
  const svg = cleanIcon(icon);
  return { ...((isHex(tone) || MENU_TONES.some((t) => t === tone)) && { tone: tone as string }), ...(svg && { icon: svg }) };
}

/** Kayıtlı ya da formdan gelen bağlantılar; boş satırlar atılır, adı ya da adresi geçersiz olanlar `bad` sayılır. */
export function parseMenuLinks(raw: string | undefined, main: string): { links: MenuLink[]; bad: boolean } {
  let list: unknown;
  try {
    list = JSON.parse(raw || '[]');
  } catch {
    list = null;
  }
  if (!Array.isArray(list)) return { links: [], bad: true };
  const links: MenuLink[] = [];
  let bad = false;
  for (const x of list as Partial<MenuLink>[]) {
    const names = cleanNames(x?.names);
    const label = names[main] ?? ((typeof x?.label === 'string' && x.label.trim().slice(0, MAX_MENU_NAME)) || Object.values(names)[0] || '');
    const url = typeof x?.url === 'string' ? x.url.trim().slice(0, 500) : '';
    if (!label && !url) continue;
    if (!label || !isSafeUrl(url)) {
      bad = true;
      continue;
    }
    links.push({ label, url, ...(Object.keys(names).length && { names }), ...(typeof x.newTab === 'boolean' && { newTab: x.newTab }), ...(x.off === true && { off: true }), ...cleanLook(x) });
  }
  return { links: links.slice(0, MAX_MENU_LINKS), bad };
}

/** Ögelere göre tutulan ayar: { posts: …, k3: … }. Anahtar `posts`, bir sayfa ya da `k<kategori>`; boş değerler atılır. */
function parseByItem<T extends object>(raw: string | undefined, clean: (v: unknown) => T): Record<string, T> {
  try {
    const v = JSON.parse(raw || '{}');
    if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
    return Object.fromEntries(Object.entries(v).flatMap(([key, x]) => {
      const value = clean(x);
      return /^([a-z]{2,20}|k\d{1,9})$/.test(key) && Object.keys(value).length ? [[key, value]] : [];
    }));
  } catch {
    return {};
  }
}
/** Menüde verilen adlar: { posts: { tr: 'Günlük' } } */
export const parseMenuNames = (raw: string | undefined) => parseByItem(raw, cleanNames);
/** Menüdeki renkler ve ikonlar: { k3: { tone: 'watch', icon: … } } */
export const parseMenuLooks = (raw: string | undefined) => parseByItem(raw, cleanLook);
