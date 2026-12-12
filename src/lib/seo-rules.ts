// SEO modülünün yan etkisiz kuralları: veritabanına dokunmaz, testlerde doğrudan çağrılır.

/** Adres kalıplardan biriyle eşleşiyor mu (satır başına bir kalıp; `*` her şeyle eşleşir; büyük/küçük harf ayrımı yok). */
export function matchesPattern(path: string, patterns: string) {
  const p = path.toLowerCase();
  return patterns.split('\n').some((raw) => {
    const x = raw.trim().toLowerCase();
    if (!x) return false;
    if (!x.includes('*')) return p === x;
    const re = new RegExp(`^${x.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`);
    return re.test(p);
  });
}

/** robots.txt'de "User-agent: *" grubunda "Disallow: /" var mı (bütün site kapalı). */
export function robotsBlocksAll(txt: string) {
  let star = false;
  for (const line of txt.split('\n').map((x) => x.trim())) {
    if (/^user-agent:/i.test(line)) star = /^user-agent:\s*\*$/i.test(line);
    else if (star && /^disallow:\s*\/\s*$/i.test(line)) return true;
  }
  return false;
}

/** Yönlendirme kaynağı: alan adı, sorgu ve çapa atılır; baştaki / eklenir, sondaki / kaldırılır.
 *  Sondaki `*` (önek yönlendirmesi) korunur; başka yerdeki `*` atılır. */
export function cleanPath(raw: string) {
  let s = raw.trim();
  try {
    if (/^https?:\/\//.test(s)) s = new URL(s).pathname;
  } catch {
    /* adres değilse olduğu gibi */
  }
  s = s.split(/[?#]/)[0]!.trim();
  if (!s.startsWith('/')) s = `/${s}`;
  if (s.endsWith('*')) return `${s.slice(0, -1).replace(/\*/g, '')}*`.slice(0, 500);
  return s.replace(/\*/g, '').replace(/(.)\/+$/, '$1').slice(0, 500);
}

/** Önek yönlendirmesi (`/eski/*`) bu adresi kapsıyor mu. `/eski/*` adresin kendisini (`/eski`) de kapsar. */
export function wildcardMatches(from: string, pathname: string) {
  if (!from.endsWith('*')) return false;
  const prefix = from.slice(0, -1);
  return pathname.startsWith(prefix) || (prefix.endsWith('/') && pathname === prefix.slice(0, -1));
}

/** Önek yönlendirmesinin hedefi: hedef `*` ile bitiyorsa kaynağın eşleşmeyen kısmı eklenir. */
export function wildcardTarget(from: string, to: string, pathname: string) {
  if (!to.endsWith('*')) return to;
  const rest = pathname.slice(from.length - 1).replace(/^\/+/, '');
  const head = to.slice(0, -1);
  return rest ? `${head.replace(/\/?$/, '/')}${rest}` : head.replace(/(.)\/$/, '$1') || '/';
}
