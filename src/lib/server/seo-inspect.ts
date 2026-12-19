// SEO → Adres denetçisi: tek bir adresi arama motoru gibi getirir ve dizine girmesini etkileyen her şeyi tek listede
// gösterir (yanıt, robots, başlık, açıklama, canonical, hreflang, H1, paylaşım kartı, yapılandırılmış veri, site haritası
// ve Search Console bağlıysa Google'ın dizin durumu). Parçaların çoğu site taramasıyla ortaktır.
import { pt } from '../pt';
import { parsePage } from '../seo-inspect';
import { checkJsonLd } from '../schema-check';
import { robotsAllows } from '../seo-rules';
import { DESC_MAX, TITLE_MAX } from '../seo-analysis';
import { env } from './env';
import { gscAccount, indexStatusOf, VERDICT_LABEL } from './search-console';
import { robotsTxt, seoConfig } from './seo-config';
import { fetchPage, ownPath } from './seo-scan';
import { sitemapEntries } from './sitemap';

export type RowStatus = 'good' | 'ok' | 'bad' | 'info';
export interface InspectRow { id: string; status: RowStatus; label: string; value: string; notes: string[] }
export interface Inspection {
  path: string;
  status: number;
  /** Yönlendirme site içindeyse hedefin adresi ("hedefi denetle" bağlantısı için). */
  target: string | null;
  rows: InspectRow[];
}

const row = (id: string, status: RowStatus, label: string, value: string, ...notes: (string | null | undefined | false)[]): InspectRow =>
  ({ id, status, label, value, notes: notes.filter((n): n is string => Boolean(n)) });

/** `path`: sitenin kendi adresi (bkz. ownAddress). `crawledAt`: son tarama tarihini biçimleyen işlev (panelin dili). */
export async function inspectAddress(path: string, formatDay: (d: Date) => string): Promise<Inspection> {
  const plain = path.split('?')[0]!;
  const page = await fetchPage(path);
  const rows: InspectRow[] = [];
  let target: string | null = null;

  if (page.status >= 300 && page.status < 400) {
    const to = page.location ?? '?';
    target = page.location ? (page.location.startsWith('/') ? page.location.split('#')[0]! : ownPath(page.location)) : null;
    rows.push(row('response', 'ok', pt('Response'), `${page.status} → ${to}`, pt('The address redirects; visitors and search engines never see a page here.')));
  } else if (page.status === 200) rows.push(row('response', 'good', pt('Response'), '200'));
  else rows.push(row('response', 'bad', pt('Response'), page.status ? String(page.status) : pt('No response'), pt('The page does not open.')));

  const facts = page.html ? parsePage(page.html) : null;
  const robots = robotsAllows(robotsTxt(seoConfig()), 'Googlebot', plain);
  const noindex = /noindex/.test(facts?.robots ?? '') || /noindex/i.test(page.robotsHeader ?? '');
  if (!robots.allowed) rows.push(row('indexing', 'bad', pt('Indexing'), 'robots.txt', pt('robots.txt blocks this address ({rule}): crawlers cannot read the page.', { rule: robots.rule })));
  else if (facts && noindex) rows.push(row('indexing', 'ok', pt('Indexing'), 'noindex', pt('Marked noindex: search engines are asked not to list this page.')));
  else if (facts) rows.push(row('indexing', 'good', pt('Indexing'), facts.robots ?? 'index, follow'));

  if (facts) {
    const tl = facts.title?.length ?? 0;
    rows.push(facts.title
      ? row('title', tl >= 30 && tl <= TITLE_MAX ? 'good' : 'ok', pt('Search title'), facts.title, pt('Title length: {len} characters', { len: tl }))
      : row('title', 'bad', pt('Search title'), '—', pt('No title.')));
    const dl = facts.description?.length ?? 0;
    rows.push(facts.description
      ? row('description', dl >= 50 && dl <= DESC_MAX ? 'good' : 'ok', pt('Search description'), facts.description, pt('Description length: {dl} characters', { dl }))
      : row('description', 'bad', pt('Search description'), '—', pt('No description')));

    const self = [env.siteUrl + path, env.siteUrl + plain, env.siteUrl + encodeURI(plain)];
    rows.push(!facts.canonical
      ? row('canonical', 'bad', pt('Canonical address'), '—', pt('No canonical address.'))
      : self.includes(facts.canonical)
        ? row('canonical', 'good', pt('Canonical address'), facts.canonical)
        : row('canonical', 'ok', pt('Canonical address'), facts.canonical, pt('Points to another address: search engines are asked to index that one instead of this page.')));

    rows.push(row('hreflang', facts.alternates.length ? 'good' : 'info', pt('Language counterparts (hreflang)'), facts.alternates.length ? facts.alternates.map((a) => a.lang).join(', ') : '—'));

    rows.push(facts.h1.length === 1
      ? row('h1', 'good', pt('Main heading (H1)'), facts.h1[0]!)
      : facts.h1.length === 0
        ? row('h1', 'bad', pt('Main heading (H1)'), '—', pt('No H1 heading.'))
        : row('h1', 'ok', pt('Main heading (H1)'), facts.h1[0]!, pt('There are {n} H1 headings; a page should have one.', { n: facts.h1.length })));

    rows.push(row('share', facts.og.title && facts.og.image ? 'good' : 'ok', pt('Share card'), facts.og.title ?? '—', facts.og.description, facts.og.image ?? pt('No share image (og:image).')));

    const problems = checkJsonLd(facts.jsonLd);
    rows.push(row(
      'schema',
      problems.some((p) => p.severity === 'bad') ? 'bad' : problems.length || !facts.schemaTypes.length ? 'ok' : 'good',
      pt('Structured data'),
      facts.schemaTypes.join(', ') || '—',
      !facts.schemaTypes.length && !problems.length && pt('No structured data.'),
      ...problems.map((p) => `${p.type}: ${p.message}`),
    ));
  }

  const inMap = sitemapEntries().some((e) => Object.values(e.loc).includes(plain));
  const indexable = Boolean(facts) && robots.allowed && !noindex;
  rows.push(inMap
    ? facts && noindex
      ? row('sitemap', 'bad', pt('Sitemap'), '/sitemap.xml', pt('In the sitemap although the page is noindex.'))
      : row('sitemap', 'good', pt('Sitemap'), '/sitemap.xml', pt('In the sitemap.'))
    : row('sitemap', indexable ? 'ok' : 'info', pt('Sitemap'), '—', pt('Not in the sitemap.')));

  if (gscAccount()) {
    const g = indexStatusOf([plain])[0];
    rows.push(g
      ? row('google', g.verdict === 'PASS' ? 'good' : g.verdict === 'FAIL' ? 'bad' : 'ok', pt('Index status'), VERDICT_LABEL[g.verdict ?? 'VERDICT_UNSPECIFIED'] ?? g.verdict ?? '—', g.error ?? g.coverage, g.lastCrawlAt && pt('Last crawl: {when}', { when: formatDay(g.lastCrawlAt) }))
      : row('google', 'info', pt('Index status'), '—', pt('Not checked yet.')));
  }
  return { path, status: page.status, target, rows };
}
