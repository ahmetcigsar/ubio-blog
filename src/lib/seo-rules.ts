// SEO modülünün yan etkisiz kuralları: veritabanına dokunmaz, testlerde doğrudan çağrılır.

/** Adres kalıplardan biriyle eşleşiyor mu (satır başına bir kalıp; `*` her şeyle eşleşir; büyük/küçük harf ayrımı yok). */
/** robots.txt'deki gruplar: art arda gelen User-agent satırları aynı kuralları paylaşır. */
function robotsGroups(txt: string) {
  const groups: { agents: string[]; rules: { allow: boolean; pattern: string }[] }[] = [];
  let current: (typeof groups)[number] | null = null;
  let open = false;
  for (const raw of txt.split('\n')) {
    const line = raw.replace(/#.*$/, '').trim();
    const m = line.match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
    if (!m) continue;
    const key = m[1]!.toLowerCase(), value = m[2]!.trim();
    if (key === 'user-agent') {
      if (!current || !open) groups.push((current = { agents: [], rules: [] }));
      current.agents.push(value.toLowerCase());
      open = true;
    } else if ((key === 'allow' || key === 'disallow') && current) {
      open = false;
      // Boş Disallow "her şey serbest" demektir; kural sayılmaz.
      if (value) current.rules.push({ allow: key === 'allow', pattern: value });
    } else if (current) open = false;
  }
  return groups;
}

/** robots.txt kalıbı adresle eşleşiyor mu: `*` her şeyle eşleşir, sondaki `$` adresin bittiği yeri gösterir. */
function robotsPatternMatches(pattern: string, path: string) {
  const anchored = pattern.endsWith('$');
  const body = (anchored ? pattern.slice(0, -1) : pattern).split('*').map((x) => x.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*');
  return new RegExp(`^${body}${anchored ? '$' : ''}`).test(path);
}

/** Bir bot bir adresi tarayabilir mi (Google'ın yorumu: botun adına en uzun uyan grup, yoksa `*`; grupta en uzun
 *  eşleşen kural kazanır, eşitlikte Allow). `rule`: kararı veren satır; kural yoksa null (serbest). */
export function robotsAllows(txt: string, agent: string, path: string): { allowed: boolean; rule: string | null; group: string | null } {
  const name = agent.toLowerCase();
  const groups = robotsGroups(txt);
  let best: { agent: string; rules: (typeof groups)[number]['rules'] } | null = null;
  for (const g of groups) {
    for (const a of g.agents) {
      if (a !== '*' && !name.includes(a)) continue;
      const better = !best || (best.agent === '*' && a !== '*') || (a !== '*' && a.length > best.agent.length);
      if (better) best = { agent: a, rules: [] };
      // Aynı bot için birden çok grup varsa kuralları birleşir.
      if (best && best.agent === a) best.rules = [...best.rules, ...g.rules];
    }
  }
  if (!best) return { allowed: true, rule: null, group: null };
  let hit: { allow: boolean; pattern: string } | null = null;
  for (const r of best.rules) {
    if (!robotsPatternMatches(r.pattern, path)) continue;
    if (!hit || r.pattern.length > hit.pattern.length || (r.pattern.length === hit.pattern.length && r.allow && !hit.allow)) hit = r;
  }
  return { allowed: hit ? hit.allow : true, rule: hit ? `${hit.allow ? 'Allow' : 'Disallow'}: ${hit.pattern}` : null, group: best.agent };
}

/** Fediverse (Mastodon) hesabı: `@ad@sunucu` biçimine getirir; geçersizse boş. */
export function cleanFediverse(raw: unknown) {
  const m = typeof raw === 'string' ? raw.trim().match(/^@?([A-Za-z0-9_.-]{1,64})@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)$/) : null;
  return m ? `@${m[1]}@${m[2]!.toLowerCase()}` : '';
}

/** Profil adresinden fediverse hesabı: yalnızca `https://sunucu/@ad` biçimi (Mastodon ve uyumlu yazılımlar). */
export function fediverseHandle(url: string) {
  try {
    const u = new URL(url);
    const m = u.protocol === 'https:' ? u.pathname.match(/^\/@([A-Za-z0-9_.-]{1,64})\/?$/) : null;
    return m ? cleanFediverse(`${m[1]}@${u.hostname}`) || null : null;
  } catch {
    return null;
  }
}

/** Sitenin kendi yazdığı meta etiketleri: elle eklenenler bunları ezemez (bkz. cleanMetaTags). */
const OWN_META = /^(robots|googlebot|description|viewport|charset|theme-color|color-scheme|author|generator|referrer|google-site-verification|msvalidate\.01|yandex-verification|p:domain_verify|baidu-site-verification)$|^(og|twitter|article|fediverse):/i;

/** Elle eklenen doğrulama etiketleri: satır başına bir `<meta name="…" content="…">`. Yalnızca `name` ve `content`
 *  alınır; sitenin kendi yazdığı etiketler, tekrarlar ve geçersiz adlar atılır. En çok 10 etiket. */
export function parseMetaTags(raw: unknown): { name: string; content: string }[] {
  const out: { name: string; content: string }[] = [];
  for (const line of typeof raw === 'string' ? raw.split('\n') : []) {
    const name = line.match(/\bname\s*=\s*["']([^"']+)["']/i)?.[1]?.trim() ?? '';
    const content = (line.match(/\bcontent\s*=\s*"([^"]*)"/i)?.[1] ?? line.match(/\bcontent\s*=\s*'([^']*)'/i)?.[1] ?? '').replace(/[<>"]/g, '').trim().slice(0, 300);
    if (!/^[A-Za-z0-9:._-]{1,60}$/.test(name) || !content || OWN_META.test(name)) continue;
    if (out.some((x) => x.name.toLowerCase() === name.toLowerCase())) continue;
    out.push({ name, content });
    if (out.length === 10) break;
  }
  return out;
}
export const cleanMetaTags = (raw: unknown) => parseMetaTags(raw).map((m) => `<meta name="${m.name}" content="${m.content}">`).join('\n');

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

/** Özel, yerel ya da ayrılmış ağ adresi mi (IPv4 ve IPv6). Dış bağlantı denetimi bunlara istek atmaz:
 *  sunucu kendi iç ağını ya da bulut sağlayıcının yönetim adresini (169.254.169.254) yoklamasın. */
/** IPv6 adresini 16 bayta çevirir (sondaki noktalı IPv4 biçimi dahil); geçersizse null. */
function ipv6Bytes(input: string): number[] | null {
  let s = input;
  let tail: number[] = [];
  const dotted = /(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (dotted) {
    tail = dotted[1]!.split('.').map(Number);
    if (tail.some((x) => !Number.isInteger(x) || x > 255)) return null;
    s = `${s.slice(0, -dotted[1]!.length)}0:0`;
  }
  const halves = s.split('::');
  if (halves.length > 2) return null;
  const words = (x: string) => (x ? x.split(':').map((h) => (/^[0-9a-f]{1,4}$/.test(h) ? parseInt(h, 16) : NaN)) : []);
  const head = words(halves[0]!);
  const back = halves.length === 2 ? words(halves[1]!) : [];
  if ([...head, ...back].some(Number.isNaN)) return null;
  const fill = halves.length === 2 ? 8 - head.length - back.length : 0;
  if (fill < 0 || (halves.length === 1 && head.length !== 8)) return null;
  const all = [...head, ...Array<number>(fill).fill(0), ...back];
  const bytes = all.flatMap((w) => [w >> 8, w & 255]);
  if (tail.length) bytes.splice(12, 4, ...tail);
  return bytes;
}

/** İç ağ, yerel ya da özel kullanım adresi mi (SSRF koruması). IPv6 içine gömülü IPv4 adresleri de çözülür:
 *  IPv4-eşlemeli (::ffff:7f00:1 ve ::ffff:127.0.0.1), NAT64 (64:ff9b::/96) ve 6to4 (2002::/16). */
export function isPrivateAddress(ip: string): boolean {
  const a = ip.replace(/^\[|\]$/g, '').replace(/%.*$/, '').toLowerCase();
  if (a.includes(':')) {
    const b = ipv6Bytes(a);
    if (!b) return true; // çözülemeyen adres güvenli sayılmaz
    const zero = (from: number, to: number) => b.slice(from, to).every((x) => x === 0);
    const v4 = (at: number) => isPrivateAddress(b.slice(at, at + 4).join('.'));
    if (zero(0, 15) && (b[15] === 0 || b[15] === 1)) return true; // :: ve ::1
    if (zero(0, 10) && b[10] === 255 && b[11] === 255) return v4(12); // IPv4-eşlemeli
    if (zero(0, 12)) return v4(12); // eski IPv4-uyumlu biçim
    if (b[0] === 0x00 && b[1] === 0x64 && b[2] === 0xff && b[3] === 0x9b) return v4(12); // NAT64
    if (b[0] === 0x20 && b[1] === 0x02) return v4(2); // 6to4
    if ((b[0]! & 0xfe) === 0xfc) return true; // fc00::/7 (benzersiz yerel)
    if (b[0] === 0xfe && (b[1]! & 0xc0) >= 0x80) return true; // fe80::/10 ve eski fec0::/10
    if (b[0] === 0xff) return true; // çok noktaya yayın
    if (b[0] === 0x20 && b[1] === 0x01 && b[2] === 0x0d && b[3] === 0xb8) return true; // belgelendirme
    return false;
  }
  const p = a.split('.').map(Number);
  if (p.length !== 4 || p.some((x) => !Number.isInteger(x) || x < 0 || x > 255)) return false;
  const [x, y, z] = p as [number, number, number, number];
  return (
    x === 0 || x === 10 || x === 127 || (x === 169 && y === 254) || (x === 172 && y >= 16 && y <= 31) || (x === 192 && y === 168) ||
    (x === 100 && y >= 64 && y <= 127) || (x === 192 && y === 0 && z === 0) || (x === 198 && (y === 18 || y === 19)) || x >= 224
  );
}

/** Sayfadaki dil karşılıkları: `<link rel="alternate" hreflang="en" href="…">` (x-default dahil). */
export function parseAlternates(html: string) {
  const out: { lang: string; href: string }[] = [];
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    const tag = m[0];
    if (!/\brel=["']alternate["']/i.test(tag)) continue;
    const lang = /\bhreflang=["']([^"']+)["']/i.exec(tag)?.[1];
    const href = /\bhref=["']([^"']+)["']/i.exec(tag)?.[1];
    if (lang && href) out.push({ lang, href: href.replace(/&amp;/g, '&') });
  }
  return out;
}

/** İki metnin benzerliği (0–1): Levenshtein uzaklığının uzun olana oranı. */
function similarity(a: string, b: string) {
  if (a === b) return 1;
  if (!a || !b) return 0;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return 1 - prev[b.length]! / Math.max(a.length, b.length);
}

/** Bulunamayan adres için sitedeki en yakın adres (404 izleyicideki yönlendirme önerisi). Son parçalar karşılaştırılır:
 *  kelimelerin ortaklığı ve harf benzerliğinin büyüğü; aynı bölümdeki (/yazilar/…) adaya küçük bir artı. Yeterince
 *  benzer aday yoksa null: yanlış bir öneri, öneri olmamasından kötüdür. */
export function suggestTarget(missing: string, candidates: string[]): string | null {
  const parts = (p: string) => decodeURIComponent(p).toLowerCase().replace(/\.(html?|php)$/, '').split('/').filter(Boolean);
  const m = parts(missing);
  const last = m.at(-1);
  if (!last) return null;
  const words = new Set(last.split(/[-_]+/).filter((w) => w.length > 1));
  let best: { path: string; score: number } | null = null;
  for (const c of candidates) {
    const cp = parts(c);
    const cl = cp.at(-1);
    if (!cl || c === missing) continue;
    const cw = cl.split(/[-_]+/).filter((w) => w.length > 1);
    const common = cw.filter((w) => words.has(w)).length;
    const overlap = common / Math.max(words.size, cw.length, 1);
    // Harf benzerliği pahalıdır: yalnızca ortak kelimesi olan ya da aynı harfle başlayan adaylarda hesaplanır.
    const close = common > 0 || cl[0] === last[0] ? similarity(last, cl) : 0;
    const score = Math.max(overlap, close) + (cp[0] === m[0] && cp.length === m.length ? 0.1 : 0);
    if (!best || score > best.score) best = { path: c, score };
  }
  return best && best.score >= 0.6 ? best.path : null;
}

/** Yönlendirme CSV'si: satır başına "kaynak, hedef, tür". Ayraç virgül, noktalı virgül ya da sekme olabilir; tırnaklı
 *  alanlar desteklenir. Başlık satırı ("kaynak", "source", "from" ile başlayan) ve boş satırlar atlanır; tür boşsa 301.
 *  Rank Math, Redirection ve Yoast'ın dışa aktardığı ilk üç sütun bu sıradadır. */
export function parseRedirectCsv(text: string, max = 2000): { from: string; to: string; code: string }[] {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
  const sep = (lines[0] ?? '').includes('\t') ? '\t' : (lines[0] ?? '').split(';').length > (lines[0] ?? '').split(',').length ? ';' : ',';
  const cells = (line: string) => {
    const out: string[] = [];
    let cur = '', quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i]!;
      if (quoted) {
        if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
        else if (ch === '"') quoted = false;
        else cur += ch;
      } else if (ch === '"' && !cur) quoted = true;
      else if (ch === sep) { out.push(cur.trim()); cur = ''; }
      else cur += ch;
    }
    out.push(cur.trim());
    return out;
  };
  return lines
    .map(cells)
    .filter(([from], i) => !(i === 0 && /^(kaynak|source|from|url)/i.test(from ?? '')))
    .filter(([from]) => from)
    .slice(0, max)
    .map(([from = '', to = '', code = '']) => ({ from, to, code: /^(301|302|307|410)$/.test(code) ? code : '301' }));
}
