// Yayımlamadan önce yazıdaki site içi bağlantıların denetimi: taslağa, çöpteki ya da henüz yayımlanmamış bir yazıya,
// olmayan bir adrese giden ve yönlendirilen bağlantılar. Yazı adresleri veritabanından, diğerleri (kayıtlar, sayfalar)
// site taramasının yaptığı gibi sitenin kendisinden sorulur; bu istekler 404 izleyicisine yazılmaz.
import { pt } from '../pt';
import { eq } from 'drizzle-orm';
import { db, schema } from '../../db';
import type { Locale } from '../../db/schema';
import { locales, path } from '../i18n';
import { allPages, pageLive, pagePath, pageState, pageText } from './pages';
import { linksOf, ownPath, pool, probe } from './seo-scan';

export type LinkState = 'draft' | 'scheduled' | 'trash' | 'missing' | 'redirect' | 'error';
export interface LinkIssue {
  path: string;
  state: LinkState;
  /** Bağlantının geçtiği metnin dili. */
  locale: string;
  /** Hedef bir yazıysa başlığı. */
  title?: string;
  /** Yönlendirmede yeni adres. */
  to?: string;
}

/** Gövdedeki site içi adresler: Markdown/HTML bağlantıları ve kendi satırındaki (kart olarak gömülen) adresler. Görseller sayılmaz. */
export function ownLinks(body: string) {
  const urls = [...linksOf(body).filter((l) => !l.image).map((l) => l.url), ...[...body.matchAll(/^[ \t]*(https?:\/\/\S+)[ \t]*$/gm)].map((m) => m[1]!)];
  return [...new Set(urls.map(ownPath).filter((p): p is string => Boolean(p)))];
}

const MAX_PROBES = 40;

export async function checkBodyLinks(postId: number | null, bodies: { locale: string; body: string }[]): Promise<LinkIssue[]> {
  const { posts, postTranslations } = schema;
  const now = Date.now();
  const known = new Map<string, { id: number; title: string; state: 'live' | 'draft' | 'scheduled' | 'trash' }>();
  const rows = db
    .select({ id: posts.id, status: posts.status, publishedAt: posts.publishedAt, deletedAt: posts.deletedAt, locale: postTranslations.locale, slug: postTranslations.slug, title: postTranslations.title })
    .from(postTranslations)
    .innerJoin(posts, eq(posts.id, postTranslations.postId))
    .all();
  for (const r of rows) {
    const state = r.deletedAt ? 'trash' : r.status === 'draft' ? 'draft' : r.publishedAt && r.publishedAt.getTime() > now ? 'scheduled' : 'live';
    known.set(path(r.locale as Locale, 'posts', r.slug), { id: r.id, title: r.title, state });
  }

  // Panelden eklenen sayfalar: yazılarla karışmasın diye eksi kimlikle (sayfa düzenleyicisi de kendini böyle bildirir).
  for (const p of allPages()) {
    for (const l of locales()) {
      const at = pagePath(p, l);
      const state = p.deletedAt ? 'trash' : pageLive(p) ? 'live' : pageState(p) === 'scheduled' ? 'scheduled' : 'draft';
      if (state === 'live' || !known.has(at)) known.set(at, { id: -p.id, title: pageText(p, l)?.title ?? '', state });
    }
  }

  const where = new Map<string, string>();
  for (const { locale, body } of bodies.slice(0, 20)) for (const p of ownLinks(body)) if (!where.has(p)) where.set(p, locale);

  const issues: LinkIssue[] = [];
  const ask: string[] = [];
  for (const [p, locale] of where) {
    const k = known.get(p);
    if (!k) ask.push(p);
    else if (k.id !== postId && k.state !== 'live') issues.push({ path: p, state: k.state, title: k.title || pt('Untitled'), locale });
  }
  const list = ask.slice(0, MAX_PROBES);
  const results = await pool(list, 4, probe);
  list.forEach((p, i) => {
    const { status, location } = results[i]!;
    const locale = where.get(p)!;
    if (status === 404 || status === 410) issues.push({ path: p, state: 'missing', locale });
    else if (status >= 300 && status < 400) {
      const to = location ? (location.startsWith('/') ? location.split(/[?#]/)[0]! : (ownPath(location) ?? location)) : undefined;
      issues.push({ path: p, state: 'redirect', locale, ...(to ? { to } : {}) });
    } else if (status === 0 || status >= 500) issues.push({ path: p, state: 'error', locale });
  });
  return issues;
}
