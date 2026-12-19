// SEO → Genel bakış → Site taraması: içerikteki sorunlar. İstek üzerine çalışır (birkaç saniye sürebilir),
// sonuç `settings` tablosunda `seoScan` anahtarında saklanır.
// - Kırık ve yönlendirilen iç bağlantılar: yazılardaki site içi adresler sitenin kendisinden istenir.
// - Aynı arama başlığını ya da açıklamasını taşıyan yazılar.
// - Hiçbir yazıdan iç bağlantı almayan yazılar (yetim).
// - Alt metni olmayan ve açılmayan görseller (kütüphaneden silinmiş, sitede bulunamayan ya da dış sitede ölmüş).
// - Çelişen canonical ve noindex ayarları, site haritasında elle yönlendirilen adresler.
// - robots.txt'nin bütün siteyi kapatması.
import { selfFetch } from '@platform/runtime';
import { pt } from '../pt';
import { adm } from '../admin-path';
import { and, eq } from 'drizzle-orm';
import { db, schema } from '../../db';
import { defaultLocale, isLocale, locales, path } from '../i18n';
import { getSettings, listAllLinks, setSetting, siteIdentity } from './content';
import { env } from './env';
import { manualRedirect } from './redirects';
import { snapshotRevision } from './admin';
const saveRevision = (tr: { postId: number; locale: string }) => snapshotRevision(tr.postId, tr.locale);
import { renderTitle, robotsTxt, seoConfig } from './seo-config';
import { sitemapEntries } from './sitemap';
import { parseAlternates, robotsBlocksAll } from '../seo-rules';
import { checkExternal, externalStatusCode } from './external-links';
import { checkJsonLd, extractJsonLd } from '../schema-check';
import { imageIdsIn, imagesById } from './images';
export { robotsBlocksAll };

export type IssueKind = 'broken' | 'img-broken' | 'schema' | 'hreflang' | 'external' | 'redirected' | 'dup-title' | 'dup-desc' | 'orphan' | 'img-alt' | 'canonical' | 'sitemap-redirect' | 'robots';
/** `fix`: yönlendirilen bağlantı yazılarda yeni adresine çevrilebilir. `fresh`: önceki taramada yoktu. */
export interface ScanIssue { kind: IssueKind; severity: 'bad' | 'ok'; label: string; detail: string; href?: string; fix?: { from: string; to: string }; fresh?: boolean }
/** `resolved`: önceki taramada olup bu taramada görülmeyen sorun sayısı. `ignored`: yok sayılanlar (yalnızca okurken dolar). */
export interface ScanResult { at: string; ms: number; links: number; external?: number; schemaPages?: number; hreflang?: number; posts: number; issues: ScanIssue[]; resolved?: number; ignored?: ScanIssue[] }

export const ISSUE_LABEL: Record<IssueKind, string> = {
  get broken() { return pt('Broken internal link'); },
  get 'img-broken'() { return pt('Broken image'); },
  get external() { return pt('Broken external link'); },
  get schema() { return pt('Structured data problem'); },
  get hreflang() { return pt('Language counterpart (hreflang) problem'); },
  get redirected() { return pt('Redirected internal link'); },
  get 'dup-title'() { return pt('Same search title'); },
  get 'dup-desc'() { return pt('Same search description'); },
  get orphan() { return pt('Post with no internal links to it'); },
  get 'img-alt'() { return pt('Image without alt text'); },
  get canonical() { return pt('Canonical and noindex conflict'); },
  get 'sitemap-redirect'() { return pt('Redirected address in the sitemap'); },
  get robots() { return pt('robots.txt blocks the site'); },
};

/** Taramanın kendi isteği: 404 izleyiciye yazılmaz (bkz. redirects SCANNER). */
export const SCAN_AGENT = 'site-seo-tarama';
const KEY = 'seoScan';
const IGNORE_KEY = 'seoScanIgnored';
/** Sorunun taramalar arasında değişmeyen adı: yok sayma ve "yeni sorun" karşılaştırması bununla yapılır. */
export const issueKey = (i: Pick<ScanIssue, 'kind' | 'label'>) => `${i.kind}:${i.label}`;
const host = () => new URL(env.siteUrl).host;

/** Markdown gövdesindeki bağlantılar ve görseller (satır içi, başvuru tanımı ve HTML). */
export function linksOf(body: string) {
  const out: { url: string; image: boolean; alt: string }[] = [];
  for (const m of body.matchAll(/(!?)\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+["'(][^)]*)?\)/g)) out.push({ image: m[1] === '!', alt: m[2]!.trim(), url: m[3]! });
  for (const m of body.matchAll(/^\s{0,3}\[[^\]]+\]:\s*<?(\S+?)>?(?:\s|$)/gm)) out.push({ image: false, alt: '', url: m[1]! });
  for (const m of body.matchAll(/<a\s[^>]*href=["']([^"']+)["']/gi)) out.push({ image: false, alt: '', url: m[1]! });
  for (const m of body.matchAll(/<img\s[^>]*>/gi)) out.push({ image: true, alt: /\balt=["']([^"']+)["']/i.exec(m[0])?.[1]?.trim() ?? '', url: /\bsrc=["']([^"']+)["']/i.exec(m[0])?.[1] ?? '' });
  return out;
}

/** Sitenin kendi alan adına (www dahil) giden tam adres mi. */
const isOwn = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '') === new URL(env.siteUrl).hostname.replace(/^www\./, '');
  } catch {
    return false;
  }
};

/** Site içi bağlantının adresi (sorgu ve çapa olmadan); dış bağlantı ya da dosya ise null. */
export function ownPath(url: string): string | null {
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
  if (/^\/(_astro|_image|og|media|dev-media|api)\//.test(p) || /\.[a-z0-9]{2,5}$/i.test(p)) return null;
  try {
    return decodeURI(p) || '/';
  } catch {
    return p;
  }
}

/** Gövdedeki bir görselin nasıl denetleneceği: kütüphanedeki görsel kimliğiyle (dosya hangi depoda olursa olsun),
 *  sitenin kendi dosyası adresiyle, başka sitedeki görsel dış bağlantı gibi. Denetlenemeyenler (data:, göreli ad) null. */
export function imageTarget(url: string): { kind: 'library'; id: string } | { kind: 'own'; path: string } | { kind: 'external'; url: string } | null {
  const id = imageIdsIn(url)[0];
  if (id) return { kind: 'library', id };
  if (url.startsWith('/') && !url.startsWith('//')) return { kind: 'own', path: url.split('#')[0]! };
  if (!/^https?:\/\//i.test(url)) return null;
  if (!isOwn(url)) return { kind: 'external', url };
  try {
    const u = new URL(url);
    return { kind: 'own', path: u.pathname + u.search };
  } catch {
    return null;
  }
}

/** Site kendi kendine sorulur (bkz. platform/runtime); ulaşılamazsa tarama boyunca genel adres kullanılır. */
let via: 'self' | 'public' | null = null;
const ask = (p: string, ms: number, self = via === 'self') => {
  const init: RequestInit = { redirect: 'manual', headers: { 'user-agent': SCAN_AGENT }, signal: AbortSignal.timeout(ms) };
  return self ? selfFetch(encodeURI(p), init) : fetch(env.siteUrl + encodeURI(p), init);
};

async function request(p: string, self?: boolean) {
  const res = await ask(p, 8000, self);
  await res.body?.cancel();
  return { status: res.status, location: res.headers.get('location') };
}

/** Sayfanın HTML'i (yapılandırılmış veri denetimi için); alınamazsa null. Önce bir probe ile adres seçilmiş olmalı. */
async function fetchHtml(p: string): Promise<string | null> {
  try {
    const res = await ask(p, 10_000);
    if (res.ok) return await res.text();
    await res.body?.cancel();
    return null;
  } catch {
    return null;
  }
}

/** Tek bir sayfayı arama motoru gibi getirir (yönlendirme izlenmez): durum, yönlendirildiği yer, X-Robots-Tag ve
 *  HTML ise gövde. Önce sitenin kendisinden, olmazsa genel adresten istenir. Adres denetçisi kullanır. */
export async function fetchPage(p: string): Promise<{ status: number; location: string | null; robotsHeader: string | null; html: string | null }> {
  const get = async (self: boolean) => {
    const res = await ask(p, 10_000, self);
    const html = res.ok && /text\/html/i.test(res.headers.get('content-type') ?? '') ? await res.text() : (await res.body?.cancel(), null);
    return { status: res.status, location: res.headers.get('location'), robotsHeader: res.headers.get('x-robots-tag'), html };
  };
  try {
    return await get(true);
  } catch {
    try {
      return await get(false);
    } catch {
      return { status: 0, location: null, robotsHeader: null, html: null };
    }
  }
}

/** Yapılandırılmış veri denetlenecek sayfalar: site haritasındaki bütün sayfalar, kayıtlardan yalnızca en yeni 15'i
 *  (hepsi aynı şablondan çıkar). En çok 80 sayfa. */
function schemaSamples() {
  const fixed = [path(defaultLocale(), 'posts'), path(defaultLocale(), 'lists'), path(defaultLocale(), 'year')].map((x) => `${x}/`);
  const isRecord = (p: string) => p.split('/').length === 3 && !fixed.some((f) => p.startsWith(f));
  const all = [...new Set(sitemapEntries().map((e) => e.loc[defaultLocale()] ?? Object.values(e.loc)[0]).filter((p): p is string => Boolean(p)))];
  return [...all.filter((p) => !isRecord(p)), ...all.filter(isRecord).slice(-15)].slice(0, 80);
}

/** Adresin durumu (yönlendirme izlenmez). */
export async function probe(p: string): Promise<{ status: number; location: string | null }> {
  try {
    if (!via) {
      // İlk istekte iç adres denenir.
      try {
        const r = await request(p, true);
        via = 'self';
        return r;
      } catch {
        via ??= 'public';
      }
    }
    return await request(p);
  } catch {
    return { status: 0, location: null };
  }
}

/** Sınırlı eşzamanlılıkla çalıştırır. */
export async function pool<T, R>(items: T[], n: number, fn: (x: T) => Promise<R>) {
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
  via = null;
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
  const edit = (id: number) => adm(`/posts/${id}`);

  // Taranan metinler: yayındaki yazılar, Hakkımda gibi sabit sayfalar, yayındaki listelerin açıklamaları ve kayıt notları.
  type Source = { key: string; title: string; body: string; edit: string; postId?: number };
  const sources: Source[] = rows.map(({ post, tr }) => ({ key: `post:${post.id}`, title: tr.title, body: tr.body, edit: edit(post.id), postId: post.id }));
  for (const pg of db.select().from(schema.pages).all()) {
    if (isLocale(pg.locale) && pg.body.trim()) sources.push({ key: `page:${pg.key}`, title: `${pg.title || (pg.key === 'about' ? pt('About') : pg.key)} (${pg.locale.toUpperCase()})`, body: pg.body, edit: pg.key === 'about' ? adm('/site?section=hakkimda') : adm('/site') });
  }
  for (const l of db.select().from(schema.lists).where(eq(schema.lists.published, true)).all()) {
    const texts = [l.intro ?? '', ...Object.values(l.i18n ?? {}).map((x) => x?.intro ?? '')].filter(Boolean);
    if (texts.length) sources.push({ key: `list:${l.id}`, title: pt('List: {title}', { title: l.title }), body: texts.join('\n\n'), edit: adm(`/lists/${l.id}`) });
  }

  for (const m of db.select().from(schema.mediaItems).all()) {
    if (!m.slug) continue;
    const texts = [m.note ?? '', ...Object.values(m.i18n ?? {}).map((x) => x?.note ?? '')].filter((x) => x.trim());
    if (texts.length) sources.push({ key: `record:${m.id}`, title: pt('Entry: {title}', { title: m.title }), body: texts.join('\n\n'), edit: adm(`/entries/${m.id}`) });
  }

  // Bağlantılar ve görseller.
  const linksFrom = new Map<string, { key: string; title: string; edit: string }[]>();
  const incoming = new Map<string, Set<number>>();
  const external = new Map<string, { key: string; title: string; edit: string }[]>();
  const imagesFrom = new Map<string, { key: string; title: string; edit: string }[]>();
  for (const src of sources) {
    let noAlt = 0;
    for (const l of linksOf(src.body)) {
      if (l.image) {
        if (!l.alt) noAlt++;
        if (l.url) {
          const list = imagesFrom.get(l.url) ?? [];
          if (!list.some((x) => x.key === src.key)) list.push({ key: src.key, title: src.title, edit: src.edit });
          imagesFrom.set(l.url, list);
        }
        continue;
      }
      const p = ownPath(l.url);
      if (!p) {
        // Dış bağlantılar ayrıca denetlenir (bkz. external-links).
        if (/^https?:\/\//i.test(l.url) && !isOwn(l.url)) {
          const list = external.get(l.url) ?? [];
          if (!list.some((x) => x.key === src.key)) list.push({ key: src.key, title: src.title, edit: src.edit });
          external.set(l.url, list);
        }
        continue;
      }
      const list = linksFrom.get(p) ?? [];
      if (!list.some((x) => x.key === src.key)) list.push({ key: src.key, title: src.title, edit: src.edit });
      linksFrom.set(p, list);
      if (src.postId) incoming.set(p, (incoming.get(p) ?? new Set()).add(src.postId));
    }
    if (noAlt) issues.push({ kind: 'img-alt', severity: 'ok', label: src.title, detail: pt('{noAlt} {noAlt|image has|images have} no alt text.', { noAlt }), href: src.edit });
  }
  const whereOf = (from: { title: string }[]) => from.map((x) => x.title).slice(0, 3).join(', ') + (from.length > 3 ? pt(' and {v1} more {v1|page|pages}', { v1: from.length - 3 }) : '');
  const targets = [...linksFrom.keys()];
  const results = await pool(targets, 4, probe);
  targets.forEach((p, i) => {
    const { status, location } = results[i]!;
    const from = linksFrom.get(p)!;
    const where = whereOf(from);
    if (status === 404 || status === 410) issues.push({ kind: 'broken', severity: 'bad', label: p, detail: pt('Returned {status} · {where}', { status, where }), href: from[0]!.edit });
    else if (status >= 300 && status < 400) {
      // Yeni adres site içindeyse bağlantılar tek tıkla çevrilebilir.
      const to = location ? (location.startsWith('/') ? location.split(/[?#]/)[0]! : ownPath(location)) : null;
      issues.push({ kind: 'redirected', severity: 'ok', label: p, detail: pt('→ {location} ({status}) · {where}.', { location: location ?? '?', status, where }), href: from[0]!.edit, ...(to ? { fix: { from: p, to } } : {}) });
    }
    else if (status === 0 || status >= 500) issues.push({ kind: 'broken', severity: 'bad', label: p, detail: `${status ? pt('{status} error', { status }) : pt('No response')} · ${where}`, href: from[0]!.edit });
  });

  // Görseller: kütüphanedeki görsel hâlâ duruyor mu, sitedeki dosya açılıyor mu. Dış sitelerdeki görseller dış
  // bağlantılarla birlikte denetlenir (aşağıda).
  const imageTargets = [...imagesFrom.keys()].map((url) => ({ url, target: imageTarget(url) }));
  const libraryIds = [...new Set(imageTargets.flatMap((x) => (x.target?.kind === 'library' ? [x.target.id] : [])))];
  const inLibrary = new Set<string>();
  for (let i = 0; i < libraryIds.length; i += 500) for (const r of imagesById(libraryIds.slice(i, i + 500))) inLibrary.add(r.id);
  const ownImages = imageTargets.flatMap((x) => (x.target?.kind === 'own' ? [{ url: x.url, path: x.target.path }] : []));
  const ownStatus = await pool(ownImages, 4, (x) => probe(x.path));
  const externalImages = new Map<string, string>();
  const brokenImage = (url: string, detail: string) => {
    const from = imagesFrom.get(url)!;
    issues.push({ kind: 'img-broken', severity: 'bad', label: url, detail: `${detail} · ${whereOf(from)}`, href: from[0]!.edit });
  };
  for (const { url, target } of imageTargets) {
    if (target?.kind === 'library' && !inLibrary.has(target.id)) brokenImage(url, pt('The image is no longer in the library'));
    else if (target?.kind === 'external') externalImages.set(target.url, url);
  }
  ownImages.forEach((x, i) => {
    const { status } = ownStatus[i]!;
    if (status === 404 || status === 410) brokenImage(x.url, pt('Returned {code}', { code: status }));
    else if (status === 0 || status >= 500) brokenImage(x.url, status ? pt('{status} error', { status }) : pt('No response'));
  });

  // Yapılandırılmış veri: örnek sayfaların JSON-LD'si okunur ve zorunlu alanlar denetlenir.
  const samples = schemaSamples();
  await probe('/');
  const pages = await pool(samples, 4, fetchHtml);
  let schemaPages = 0;
  samples.forEach((p, i) => {
    const html = pages[i];
    if (!html) return;
    schemaPages++;
    const problems = checkJsonLd(extractJsonLd(html));
    for (const pr of problems) issues.push({ kind: 'schema', severity: pr.severity, label: p, detail: `${pr.type}: ${pr.message}`, href: adm('/seo?section=schema') });
  });

  // Dil karşılıkları (birden çok dil açıkken): her karşılık açılıyor mu ve geri bu sayfayı gösteriyor mu.
  let hreflangChecked = 0;
  if (locales().length > 1) {
    const cache = new Map<string, Promise<string | null>>();
    const html = (p: string) => cache.get(p) ?? (cache.set(p, fetchHtml(p)), cache.get(p)!);
    samples.forEach((p, i) => pages[i] && cache.set(p, Promise.resolve(pages[i]!)));
    const checks: Promise<void>[] = [];
    samples.forEach((p, i) => {
      const page = pages[i];
      if (!page) return;
      const self = env.siteUrl + p;
      const own = parseAlternates(page);
      const selfLang = own.find((a) => a.href === self)?.lang;
      for (const alt of own) {
        if (alt.lang === 'x-default' || alt.href === self) continue;
        const target = ownPath(alt.href);
        if (!target) {
          issues.push({ kind: 'hreflang', severity: 'bad', label: p, detail: pt('The {lang} counterpart points to another domain: {href}', { lang: alt.lang, href: alt.href }), href: adm('/languages') });
          continue;
        }
        hreflangChecked++;
        checks.push(html(target).then((other) => {
          if (!other) issues.push({ kind: 'hreflang', severity: 'bad', label: p, detail: pt('The {lang} counterpart ({target}) does not open.', { lang: alt.lang, target }), href: adm('/languages') });
          else if (selfLang && !parseAlternates(other).some((x) => x.href === self && x.lang === selfLang)) issues.push({ kind: 'hreflang', severity: 'ok', label: p, detail: pt('The {lang} counterpart ({target}) does not link back to this page; counterparts must point both ways.', { lang: alt.lang, target }), href: adm('/languages') });
        }));
      }
    });
    await Promise.all(checks);
  }

  // Bağlantılar sayfasındaki hesaplar ve düğmeler de denetlenir (gizlenenler dışında).
  for (const l of listAllLinks()) {
    if (l.hidden || !/^https?:\/\//i.test(l.url) || isOwn(l.url)) continue;
    const list = external.get(l.url) ?? [];
    list.push({ key: `link:${l.id}`, title: pt('Link: {label}', { label: l.label }), edit: adm('/links') });
    external.set(l.url, list);
  }

  // Dış bağlantılar: ölmüş (404, 410) ya da iki taramada üst üste ulaşılamayanlar.
  const ext =await checkExternal([...new Set([...external.keys(), ...externalImages.keys()])]);
  for (const [url, state] of ext) {
    if (state !== 'gone' && state !== 'error') continue;
    const code = externalStatusCode(url);
    if (externalImages.has(url)) brokenImage(externalImages.get(url)!, code ? pt('Returned {code}', { code }) : pt('Unreachable'));
    const from = external.get(url);
    if (!from) continue;
    const where = whereOf(from);
    issues.push({ kind: 'external', severity: 'ok', label: url, detail: pt('{v1} · {where}. Update or remove the link; you can also link to an archived copy (web.archive.org).', { v1: code ? pt('Returned {code}', { code }) : pt('Unreachable'), where }), href: from[0]!.edit });
  }

  // Yetim yazılar: başka hiçbir yazı bağlantı vermiyor.
  for (const { post, tr } of rows) {
    if (post.seoNoindex) continue;
    const self = path(tr.locale, 'posts', tr.slug);
    const from = [...(incoming.get(self) ?? [])].filter((id) => id !== post.id);
    if (!from.length && rows.length > 2) issues.push({ kind: 'orphan', severity: 'ok', label: tr.title, detail: pt('No other post links to it ({locale}). Link to it from a related post.', { locale: tr.locale.toUpperCase() }), href: edit(post.id) });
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
    if (r.post.seoNoindex) issues.push({ kind: 'canonical', severity: 'ok', label: r.tr.title, detail: pt('Both noindex and a different canonical address are set; choose one.'), href: edit(r.post.id) });
    const s = canonStatus[i];
    if (s && s.status !== 200) issues.push({ kind: 'canonical', severity: 'bad', label: r.tr.title, detail: pt('The canonical address {canonicalUrl} returns {v2}.', { canonicalUrl: r.tr.canonicalUrl, v2: s.status || pt('no response') }), href: edit(r.post.id) });
  });

  // Site haritasında elle yönlendirilmiş adres: harita yalnızca gerçek sayfaları göstermeli.
  for (const e of sitemapEntries()) {
    for (const p of Object.values(e.loc)) {
      const r = p ? manualRedirect(p) : null;
      if (r) issues.push({ kind: 'sitemap-redirect', severity: 'ok', label: p!, detail: pt('There is a manually added {code} redirect; the page is not shown on the site.', { code: r.code }), href: adm(`/seo?section=redirects&q=${encodeURIComponent(p!)}`) });
    }
  }

  if (robotsBlocksAll(robotsTxt(c))) {
    issues.push({ kind: 'robots', severity: 'bad', label: 'robots.txt', detail: pt('There is a “Disallow: /” for all crawlers: the site is closed to search engines.'), href: adm('/seo?section=indexing') });
  }

  // Önceki taramayla karşılaştırma: yeni çıkanlar işaretlenir, kapananlar sayılır.
  const before = readScan();
  const seen = new Set((before?.issues ?? []).map(issueKey));
  const now = new Set(issues.map(issueKey));
  if (before) for (const i of issues) if (!seen.has(issueKey(i))) i.fresh = true;
  const resolved = before ? [...seen].filter((k) => !now.has(k)).length : 0;
  // Artık görülmeyen sorunların "yok say" kaydı silinir: sorun yeniden çıkarsa yeniden gösterilir.
  const ignored = ignoredKeys();
  if (ignored.some((k) => !now.has(k))) setSetting(IGNORE_KEY, JSON.stringify(ignored.filter((k) => now.has(k))));

  const order: IssueKind[] = ['robots', 'broken', 'img-broken', 'schema', 'hreflang', 'dup-title', 'canonical', 'external', 'redirected', 'sitemap-redirect', 'dup-desc', 'img-alt', 'orphan'];
  issues.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
  const result: ScanResult = { at: new Date().toISOString(), ms: Date.now() - started, links: targets.length, external: external.size + externalImages.size, schemaPages, hreflang: hreflangChecked, posts: new Set(rows.map((r) => r.post.id)).size, issues: issues.slice(0, 500), resolved };
  setSetting(KEY, JSON.stringify(result));
  return visible(result);
}

/** Kayıtlı sonuç, yok sayılanlar dahil. */
function readScan(): ScanResult | null {
  try {
    const raw = getSettings()[KEY];
    return raw ? (JSON.parse(raw) as ScanResult) : null;
  } catch {
    return null;
  }
}

/** Yok sayılan sorunların adları (bkz. issueKey). */
export function ignoredKeys(): string[] {
  try {
    const raw = JSON.parse(getSettings()[IGNORE_KEY] ?? '[]') as unknown;
    return Array.isArray(raw) ? raw.filter((k): k is string => typeof k === 'string').slice(0, 500) : [];
  } catch {
    return [];
  }
}

/** Sonucu yok sayılanlardan ayırır: `issues` puana, rapora ve uyarılara giren sorunlardır. */
function visible(scan: ScanResult): ScanResult {
  const off = new Set(ignoredKeys());
  if (!off.size) return { ...scan, ignored: [] };
  return { ...scan, issues: scan.issues.filter((i) => !off.has(issueKey(i))), ignored: scan.issues.filter((i) => off.has(issueKey(i))) };
}

/** Son taramanın sonucu (yoksa null). Yok sayılan sorunlar `ignored` içindedir, `issues` içinde değil. */
export function lastScan(): ScanResult | null {
  const scan = readScan();
  return scan ? visible(scan) : null;
}

/** Bir sorunu yok sayar ya da geri alır: yok sayılan sorun puana, rapora ve uyarılara girmez. Yalnızca son taramada
 *  bulunan sorunlar yok sayılabilir. */
export function setIssueIgnored(key: string, ignored: boolean) {
  const known = new Set((readScan()?.issues ?? []).map(issueKey));
  const keys = new Set(ignoredKeys());
  if (ignored && known.has(key)) keys.add(key);
  else keys.delete(key);
  setSetting(IGNORE_KEY, JSON.stringify([...keys].slice(0, 500)));
}

/** Yazılardaki, sabit sayfalardaki, kayıt notlarındaki ve liste girişlerindeki `from` bağlantılarını `to` ile değiştirir
 *  (markdown, başvuru tanımı ve HTML; tam adresli olanlar da). Değişen her yazı çevirisi için önce bir sürüm saklanır.
 *  Değişen yazı ve sayfa sayısını döndürür. */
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
  // Hakkımda gibi sabit sayfalar da aynı bağlantıyı taşıyabilir.
  let pagesChanged = 0;
  for (const pg of db.select().from(schema.pages).all()) {
    const body = pg.body.replace(re, (_, lead: string) => lead + to);
    if (body === pg.body) continue;
    db.update(schema.pages).set({ body, updatedAt: new Date() }).where(and(eq(schema.pages.key, pg.key), eq(schema.pages.locale, pg.locale))).run();
    pagesChanged++;
  }
  // Kayıt notları ve liste girişleri (her dildeki metin): tarama bunlardaki bağlantıları da raporlar.
  const swap = (text: string | null | undefined) => (text ? text.replace(re, (_, lead: string) => lead + to) : text);
  for (const m of db.select().from(schema.mediaItems).all()) {
    const note = swap(m.note);
    const i18n = Object.fromEntries(Object.entries(m.i18n ?? {}).map(([l, v]) => [l, v?.note ? { ...v, note: swap(v.note)! } : v])) as typeof m.i18n;
    if (note === m.note && JSON.stringify(i18n) === JSON.stringify(m.i18n ?? {})) continue;
    db.update(schema.mediaItems).set({ note, i18n, updatedAt: new Date() }).where(eq(schema.mediaItems.id, m.id)).run();
    pagesChanged++;
  }
  for (const l of db.select().from(schema.lists).all()) {
    const intro = swap(l.intro);
    const i18n = Object.fromEntries(Object.entries(l.i18n ?? {}).map(([k, v]) => [k, v?.intro ? { ...v, intro: swap(v.intro)! } : v])) as typeof l.i18n;
    if (intro === l.intro && JSON.stringify(i18n) === JSON.stringify(l.i18n ?? {})) continue;
    db.update(schema.lists).set({ intro, i18n, updatedAt: new Date() }).where(eq(schema.lists.id, l.id)).run();
    pagesChanged++;
  }
  // Taramanın kayıtlı sonucundan bu sorun düşer.
  const scan = readScan();
  if (scan) setSetting(KEY, JSON.stringify({ ...scan, issues: scan.issues.filter((i) => !(i.kind === 'redirected' && i.fix?.from === from)) }));
  return changed.size + pagesChanged;
}
