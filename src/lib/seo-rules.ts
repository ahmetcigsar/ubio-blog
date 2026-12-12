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

/** Arama sorgusunu karşılaştırmak için sadeleştirir: Türkçe kurallarıyla küçültür, noktalı ve noktasız i'yi
 *  (İ, I, ı, i) aynı sayar, kesme işaretlerini ve boşlukları birleştirir. "Işık" ile "isik" değil, "ışık" ile "işik" eşleşir. */
export const foldQuery = (s: string) =>
  s.normalize('NFC').toLocaleLowerCase('tr').replace(/ı/g, 'i').replace(/i̇/g, 'i').replace(/[’'`]/g, "'").replace(/\s+/g, ' ').trim();

/** Sıraya göre beklenen tıklanma oranı için genel eğri (sektör ortalamalarına yakın): 1. sıra ~%28, 10. sıra ~%2. */
export const BASE_CTR = [0.28, 0.15, 0.1, 0.07, 0.05, 0.04, 0.03, 0.025, 0.02, 0.018];
/** Sıranın kovası: 1–10 ayrı, 11–20 tek kova (10), sonrası (11). */
export const ctrBucket = (position: number) => (position < 10.5 ? Math.max(0, Math.round(position) - 1) : position <= 20 ? 10 : 11);
const baseFor = (b: number) => BASE_CTR[b] ?? (b === 10 ? 0.01 : 0.003);

/** Sitenin kendi verisinden beklenen tıklanma oranı eğrisi: yeterli gösterimi (200+) olan kovada sitenin kendi oranı,
 *  olmayanda genel eğri. `rows`: sorgu–sayfa çiftlerinin toplamları. */
export function ctrCurve(rows: { clicks: number; impressions: number; position: number }[]) {
  const sum = new Map<number, { c: number; i: number }>();
  for (const r of rows) {
    const b = ctrBucket(r.position);
    const s = sum.get(b) ?? { c: 0, i: 0 };
    sum.set(b, { c: s.c + r.clicks, i: s.i + r.impressions });
  }
  return (position: number) => {
    const b = ctrBucket(position);
    const s = sum.get(b);
    return s && s.i >= 200 ? s.c / s.i : baseFor(b);
  };
}
