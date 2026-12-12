// SEO → Genel bakış → Site taraması: içerikteki sorunlar. İstek üzerine çalışır (birkaç saniye sürebilir),
// sonuç `settings` tablosunda `seoScan` anahtarında saklanır.
// - Kırık ve yönlendirilen iç bağlantılar: yazılardaki site içi adresler sitenin kendisinden istenir.
// - Aynı arama başlığını ya da açıklamasını taşıyan yazılar.
// - Hiçbir yazıdan iç bağlantı almayan yazılar (yetim).
// - Alt metni olmayan yazı içi görseller.
// - Çelişen canonical ve noindex ayarları, site haritasında elle yönlendirilen adresler.
// - robots.txt'nin bütün siteyi kapatması.
import { and, eq } from 'drizzle-orm';
import { db, schema } from '../../db';
import { isLocale, path } from '../i18n';
import { getSettings, setSetting, siteIdentity } from './content';
import { env } from './env';
import { manualRedirect } from './redirects';
import { snapshotRevision } from './admin';
const saveRevision = (tr: { postId: number; locale: string }) => snapshotRevision(tr.postId, tr.locale);
import { renderTitle, robotsTxt, seoConfig } from './seo-config';
import { sitemapEntries } from './sitemap';
import { robotsBlocksAll } from '../seo-rules';
export { robotsBlocksAll };

export type IssueKind = 'broken' | 'redirected' | 'dup-title' | 'dup-desc' | 'orphan' | 'img-alt' | 'canonical' | 'sitemap-redirect' | 'robots';
/** `fix`: yönlendirilen bağlantı yazılarda yeni adresine çevrilebilir. */
export interface ScanIssue { kind: IssueKind; severity: 'bad' | 'ok'; label: string; detail: string; href?: string; fix?: { from: string; to: string } }
export interface ScanResult { at: string; ms: number; links: number; posts: number; issues: ScanIssue[] }

export const ISSUE_LABEL: Record<IssueKind, string> = {
  broken: 'Kırık iç bağlantı',
  redirected: 'Yönlendirilen iç bağlantı',
  'dup-title': 'Aynı arama başlığı',
  'dup-desc': 'Aynı arama açıklaması',
  orphan: 'İç bağlantı almayan yazı',
  'img-alt': 'Alt metni olmayan görsel',
  canonical: 'Canonical ve noindex çelişkisi',
  'sitemap-redirect': 'Site haritasında yönlendirilen adres',
  robots: 'robots.txt siteyi kapatıyor',
};

/** Taramanın kendi isteği: 404 izleyiciye yazılmaz (bkz. redirects SCANNER). */
export const SCAN_AGENT = 'ahmet-bio-seo-tarama';
const KEY = 'seoScan';
const host = () => new URL(env.siteUrl).host;

/** Markdown gövdesindeki bağlantılar ve görseller (satır içi, başvuru tanımı ve HTML). */
function linksOf(body: string) {
  const out: { url: string; image: boolean; alt: string }[] = [];
  for (const m of body.matchAll(/(!?)\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+["'(][^)]*)?\)/g)) out.push({ image: m[1] === '!', alt: m[2]!.trim(), url: m[3]! });
  for (const m of body.matchAll(/^\s{0,3}\[[^\]]+\]:\s*<?(\S+?)>?(?:\s|$)/gm)) out.push({ image: false, alt: '', url: m[1]! });
  for (const m of body.matchAll(/<a\s[^>]*href=["']([^"']+)["']/gi)) out.push({ image: false, alt: '', url: m[1]! });
  for (const m of body.matchAll(/<img\s[^>]*>/gi)) out.push({ image: true, alt: /\balt=["']([^"']+)["']/i.exec(m[0])?.[1]?.trim() ?? '', url: /\bsrc=["']([^"']+)["']/i.exec(m[0])?.[1] ?? '' });
  return out;
}

/** Site içi bağlantının adresi (sorgu ve çapa olmadan); dış bağlantı ya da dosya ise null. */
function ownPath(url: string): string | null {
  let p: string;
  if (url.startsWith('/') && !url.startsWith('//')) p = url;
  else if (/^https?:\/\//i.test(url)) {
    try {
      const u = new URL(url);
      if (u.host !== host()) return null;
      p = u.pathname;
    } catch {
      return null;
    }
  } else return null;
  p = p.split(/[?#]/)[0]!;
  // Görseller, beslemeler ve dosyalar sayfa değildir.
  if (/^\/(_astro|_image|og|dev-media|api)\//.test(p) || /\.[a-z0-9]{2,5}$/i.test(p)) return null;
  try {
    return decodeURI(p) || '/';
  } catch {
    return p;
  }
}

/** Sunucunun kendi iç adresi: istek dışarı çıkıp CDN'den (önbellek, bot koruması) geri dönmesin.
 *  INTERNAL_URL ile değiştirilebilir; iç adrese ulaşılamazsa sitenin genel adresi kullanılır. */
const INTERNAL = (process.env.INTERNAL_URL || `http://127.0.0.1:${process.env.PORT || 4321}`).replace(/\/$/, '');
let base: string | null = null;

async function request(origin: string, p: string) {
  const res = await fetch(origin + encodeURI(p), { redirect: 'manual', headers: { 'user-agent': SCAN_AGENT }, signal: AbortSignal.timeout(8000) });
  await res.body?.cancel();
  return { status: res.status, location: res.headers.get('location') };
}

/** Adresin durumu (yönlendirme izlenmez). */
async function probe(p: string): Promise<{ status: number; location: string | null }> {
  try {
    if (!base) {
      // İlk istekte iç adres denenir; bağlantı kurulamazsa tarama boyunca genel adres kullanılır.
      try {
        const r = await request(INTERNAL, p);
        base = INTERNAL;
        return r;
      } catch {
        base = env.siteUrl;
      }
    }
    return await request(base, p);
  } catch {
    return { status: 0, location: null };
  }
}

/** Sınırlı eşzamanlılıkla çalıştırır. */
async function pool<T, R>(items: T[], n: number, fn: (x: T) => Promise<R>) {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) {
      const k = i++;
      out[k] = await fn(items[k]!);
    }
  }));
  return out;
}

export async function runScan(): Promise<ScanResult> {
  const started = Date.now();
  base = null;
  const c = seoConfig();
  const { posts, postTranslations } = schema;
  const rows = db
    .select({ post: posts, tr: postTranslations })
    .from(posts)
    .innerJoin(postTranslations, eq(postTranslations.postId, posts.id))
    .where(eq(posts.status, 'published'))
    .all()
    .filter((r) => isLocale(r.tr.locale));
  const issues: ScanIssue[] = [];
  const edit = (id: number) => `/yonetim/yazilar/${id}`;

  // Bağlantılar ve görseller.
  const linksFrom = new Map<string, { id: number; title: string }[]>();
  const incoming = new Map<string, Set<number>>();
  for (const { post, tr } of rows) {
    let noAlt = 0;
    for (const l of linksOf(tr.body)) {
      if (l.image) {
        if (!l.alt) noAlt++;
        continue;
      }
      const p = ownPath(l.url);
      if (!p) continue;
      const list = linksFrom.get(p) ?? [];
      if (!list.some((x) => x.id === post.id)) list.push({ id: post.id, title: tr.title });
      linksFrom.set(p, list);
      incoming.set(p, (incoming.get(p) ?? new Set()).add(post.id));
    }
    if (noAlt) issues.push({ kind: 'img-alt', severity: 'ok', label: tr.title, detail: `${noAlt} görselin alt metni yok (${tr.locale.toUpperCase()}).`, href: edit(post.id) });
  }
  const targets = [...linksFrom.keys()];
  const results = await pool(targets, 4, probe);
  targets.forEach((p, i) => {
    const { status, location } = results[i]!;
    const from = linksFrom.get(p)!;
    const where = from.map((x) => x.title).slice(0, 3).join(', ') + (from.length > 3 ? ` ve ${from.length - 3} yazı daha` : '');
    if (status === 404 || status === 410) issues.push({ kind: 'broken', severity: 'bad', label: p, detail: `${status} döndü · ${where}`, href: edit(from[0]!.id) });
    else if (status >= 300 && status < 400) {
      // Yeni adres site içindeyse bağlantılar tek tıkla çevrilebilir.
      const to = location ? (location.startsWith('/') ? location.split(/[?#]/)[0]! : ownPath(location)) : null;
      issues.push({ kind: 'redirected', severity: 'ok', label: p, detail: `→ ${location ?? '?'} (${status}) · ${where}.`, href: edit(from[0]!.id), ...(to ? { fix: { from: p, to } } : {}) });
    }
    else if (status === 0 || status >= 500) issues.push({ kind: 'broken', severity: 'bad', label: p, detail: `${status ? `${status} hatası` : 'Yanıt alınamadı'} · ${where}`, href: edit(from[0]!.id) });
  });

  // Yetim yazılar: başka hiçbir yazı bağlantı vermiyor.
  for (const { post, tr } of rows) {
    if (post.seoNoindex) continue;
    const self = path(tr.locale, 'posts', tr.slug);
    const from = [...(incoming.get(self) ?? [])].filter((id) => id !== post.id);
    if (!from.length && rows.length > 2) issues.push({ kind: 'orphan', severity: 'ok', label: tr.title, detail: `Başka bir yazıdan bağlantı almıyor (${tr.locale.toUpperCase()}). İlgili bir yazıdan bağlantı verin.`, href: edit(post.id) });
  }

  // Aynı arama başlığı ve açıklaması (aynı dilde, dizine giren yazılar).
  const indexable = rows.filter((r) => !r.post.seoNoindex && !r.tr.canonicalUrl);
  const group = (key: (r: (typeof rows)[number]) => string) => {
    const m = new Map<string, (typeof rows)[number][]>();
    for (const r of indexable) {
      const k = key(r);
      if (!k.split('\u0001')[1]?.trim()) continue;
      m.set(k, [...(m.get(k) ?? []), r]);
    }
    return [...m.values()].filter((g) => new Set(g.map((r) => r.post.id)).size > 1);
  };
  const fullTitle = (r: (typeof rows)[number]) => renderTitle(c.titles.post, { title: r.tr.seoTitle || r.tr.title, site: siteIdentity(r.tr.locale).name }, c.separator);
  for (const g of group((r) => `${r.tr.locale}\u0001${fullTitle(r).toLocaleLowerCase(r.tr.locale)}`)) {
    issues.push({ kind: 'dup-title', severity: 'bad', label: fullTitle(g[0]!), detail: g.map((r) => r.tr.title).join(' · '), href: edit(g[0]!.post.id) });
  }
  for (const g of group((r) => `${r.tr.locale}\u0001${(r.tr.seoDescription || r.tr.excerpt || '').trim().toLocaleLowerCase(r.tr.locale)}`)) {
    issues.push({ kind: 'dup-desc', severity: 'ok', label: (g[0]!.tr.seoDescription || g[0]!.tr.excerpt || '').slice(0, 90), detail: g.map((r) => r.tr.title).join(' · '), href: edit(g[0]!.post.id) });
  }

  // Canonical: başka adresi gösteren yazı noindex de ise ya da canonical yönlendirilen/bulunamayan bir adrese gidiyorsa.
  const canon = rows.filter((r) => r.tr.canonicalUrl);
  const canonPaths = canon.map((r) => ownPath(r.tr.canonicalUrl!));
  const canonStatus = await pool(canonPaths, 4, (p) => (p ? probe(p) : Promise.resolve(null)));
  canon.forEach((r, i) => {
    if (r.post.seoNoindex) issues.push({ kind: 'canonical', severity: 'ok', label: r.tr.title, detail: 'Hem noindex hem başka bir canonical adres verilmiş; ikisinden birini seçin.', href: edit(r.post.id) });
    const s = canonStatus[i];
    if (s && s.status !== 200) issues.push({ kind: 'canonical', severity: 'bad', label: r.tr.title, detail: `Canonical adres ${r.tr.canonicalUrl} ${s.status || 'yanıtsız'} döndürüyor.`, href: edit(r.post.id) });
  });

  // Site haritasında elle yönlendirilmiş adres: harita yalnızca gerçek sayfaları göstermeli.
  for (const e of sitemapEntries()) {
    for (const p of Object.values(e.loc)) {
      const r = p ? manualRedirect(p) : null;
      if (r) issues.push({ kind: 'sitemap-redirect', severity: 'ok', label: p!, detail: `Elle eklenen ${r.code} yönlendirmesi var; sayfa sitede görünmüyor.`, href: `/yonetim/seo?bolum=yonlendirmeler&ara=${encodeURIComponent(p!)}` });
    }
  }

  if (robotsBlocksAll(robotsTxt(c))) {
    issues.push({ kind: 'robots', severity: 'bad', label: 'robots.txt', detail: 'Bütün tarayıcılar için “Disallow: /” var: site arama motorlarına kapalı.', href: '/yonetim/seo?bolum=dizin' });
  }

  const order: IssueKind[] = ['robots', 'broken', 'dup-title', 'canonical', 'redirected', 'sitemap-redirect', 'dup-desc', 'img-alt', 'orphan'];
  issues.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
  const result: ScanResult = { at: new Date().toISOString(), ms: Date.now() - started, links: targets.length, posts: new Set(rows.map((r) => r.post.id)).size, issues: issues.slice(0, 500) };
  setSetting(KEY, JSON.stringify(result));
  return result;
}

/** Son taramanın sonucu (yoksa null). */
export function lastScan(): ScanResult | null {
  try {
    const raw = getSettings()[KEY];
    return raw ? (JSON.parse(raw) as ScanResult) : null;
  } catch {
    return null;
  }
}

/** Yazılardaki `from` bağlantılarını `to` ile değiştirir (markdown, başvuru tanımı ve HTML; tam adresli olanlar da).
 *  Değişen her çeviri için önce bir sürüm saklanır. Değişen yazı sayısını döndürür. */
export function rewriteLinks(from: string, to: string) {
  if (!from.startsWith('/') || !to.startsWith('/') || from === to) return 0;
  const { posts, postTranslations } = schema;
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const variants = [from, encodeURI(from), env.siteUrl + from, env.siteUrl + encodeURI(from)].map(esc).join('|');
  // Adresin hemen ardından ) " ' > boşluk ? ya da # gelmeli: /yazilar/a, /yazilar/ab'yi değiştirmesin.
  const re = new RegExp(`(\\]\\(\\s*<?|^\\s{0,3}\\[[^\\]]+\\]:\\s*<?|href=["'])(?:${variants})(?=[)\\s"'>?#]|$)`, 'gm');
  const changed = new Set<number>();
  for (const tr of db.select().from(postTranslations).all()) {
    const body = tr.body.replace(re, (_, lead: string) => lead + to);
    if (body === tr.body) continue;
    saveRevision(tr);
    db.update(postTranslations).set({ body }).where(and(eq(postTranslations.postId, tr.postId), eq(postTranslations.locale, tr.locale))).run();
    changed.add(tr.postId);
  }
  for (const id of changed) db.update(posts).set({ updatedAt: new Date() }).where(eq(posts.id, id)).run();
  // Taramanın kayıtlı sonucundan bu sorun düşer.
  const scan = lastScan();
  if (scan) setSetting(KEY, JSON.stringify({ ...scan, issues: scan.issues.filter((i) => !(i.kind === 'redirected' && i.fix?.from === from)) }));
  return changed.size;
}
