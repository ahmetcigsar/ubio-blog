// SEO → Genel bakış: sitenin SEO durumu (Rank Math'in "SEO Analyzer"ı gibi). Denetimler, yazıların puanları ve sayılar.
import { panelLocale, pt } from '../pt';
import { adm } from '../admin-path';
import { and, asc, count, eq, gte, isNotNull, isNull, notInArray, or, sql } from 'drizzle-orm';
import { db, memo, schema } from '../../db';
import { locales, path, settingKey, type Locale } from '../i18n';
import { analyzeSeo, scoreTone, type CheckStatus } from '../seo-analysis';
import { focusKeywordPool } from './admin';
import { getSettings, siteIdentity } from './content';
import { env } from './env';
import { toInputDate } from '../format';
import { mediaSeo } from './media';
import { moduleOn } from './modules';
import { postTitleOptions, seoConfig } from './seo-config';
import { sitemapEntries } from './sitemap';
import { lastScan, robotsBlocksAll } from './seo-scan';
import { robotsTxt } from './seo-config';
import { gscStatus } from './search-console';
import { indexNowAccepted, indexNowLog, indexNowProblem } from './indexnow';

const { posts, postTranslations, images, mediaItems, redirects, notFoundLog, seoScores } = schema;

export interface AuditCheck { id: string; status: CheckStatus; label: string; detail: string; href?: string; weight: number }
export interface PostScore { id: number; locale: Locale; title: string; score: number; keyword: string; description: number; noindex: boolean }

const DAY = 86_400_000;

/** Yayındaki yazıların SEO puanları (düzenleyicideki analizle aynı hesap). */
export function postScores(): PostScore[] {
  const rows = db
    .select({ post: posts, tr: postTranslations, cover: images })
    .from(posts)
    .innerJoin(postTranslations, eq(postTranslations.postId, posts.id))
    .leftJoin(images, eq(images.id, posts.coverImageId))
    .where(eq(posts.status, 'published'))
    .all();
  const open = new Set(locales());
  const host = new URL(env.siteUrl).hostname;
  const pool = focusKeywordPool();
  const titles = postTitleOptions();
  return rows
    .filter((r) => open.has(r.tr.locale))
    .map(({ post, tr, cover }) => {
      const l = tr.locale;
      const kw = (tr.focusKeyword ?? '').split(',')[0]?.trim().toLocaleLowerCase(l) ?? '';
      const { score } = analyzeSeo({
        ...titles,
        locale: l, siteName: siteIdentity(l).name, host, keyword: tr.focusKeyword ?? '', title: tr.title, seoTitle: tr.seoTitle ?? '',
        seoDescription: tr.seoDescription ?? '', excerpt: tr.excerpt ?? '', summary: tr.summary ?? '', slug: tr.slug, path: path(l, 'posts', tr.slug),
        body: tr.body, tags: tr.tags, cover: cover ? { alt: cover.alt ?? '' } : null,
        usedElsewhere: kw ? pool.filter((k) => k.postId !== post.id && k.locale === l && k.keyword.toLocaleLowerCase(l) === kw).map((k) => k.title) : [],
      });
      return { id: post.id, locale: l, title: tr.title, score, keyword: tr.focusKeyword ?? '', description: (tr.seoDescription ?? '').trim().length, noindex: post.seoNoindex };
    })
    .sort((a, b) => a.score - b.score);
}

/** Son site taramasının özeti: kırık bağlantı ve aynı başlık en ağır sorunlardır. */
function scanCheck(): AuditCheck {
  const scan = lastScan();
  const href = adm('/seo?section=overview#tarama');
  if (!scan) return { id: 'scan', status: 'ok', label: pt('Site scan'), detail: pt('Not run yet: it finds broken links and duplicate titles.'), href, weight: 3 };
  const bad = scan.issues.filter((i) => i.severity === 'bad').length;
  const ok = scan.issues.length - bad;
  const age = Math.floor((Date.now() - new Date(scan.at).getTime()) / DAY);
  return {
    id: 'scan',
    status: bad ? 'bad' : ok ? 'ok' : 'good',
    label: pt('Site scan'),
    detail: pt('{v1}{v2} · scanned {v3}.', { v1: bad ? pt('{bad} serious {bad|problem|problems}', { bad }) : pt('No serious problems'), v2: ok ? pt(' · {ok} {ok|suggestion|suggestions}', { ok }) : '', v3: age ? pt('{age} {age|day|days} ago', { age }) : pt('today') }),
    href,
    weight: 3,
  };
}

function computeOverview() {
  const c = seoConfig();
  const on = moduleOn('seo');
  const s = getSettings();
  const langs = locales();
  const scores = postScores();
  const average = scores.length ? Math.round(scores.reduce((a, p) => a + p.score, 0) / scores.length) : null;
  const weak = scores.filter((p) => p.score < 50).length;
  const noKeyword = scores.filter((p) => !p.keyword.trim()).length;
  const noDescription = scores.filter((p) => !p.description).length;
  const postNoindex = new Set(scores.filter((p) => p.noindex).map((p) => p.id)).size;
  const noCover = db.select({ n: count() }).from(posts).where(and(eq(posts.status, 'published'), isNull(posts.coverImageId))).get()?.n ?? 0;
  // Kayıt afişleri sayılmaz: sitede alt metinleri kaydın adıdır.
  const posters = db.select({ id: mediaItems.imageId }).from(mediaItems).where(isNotNull(mediaItems.imageId));
  const noAlt = db.select({ n: count() }).from(images).where(and(notInArray(images.id, posters), or(isNull(images.alt), eq(images.alt, '')))).get()?.n ?? 0;
  const imageTotal = db.select({ n: count() }).from(images).where(notInArray(images.id, posters)).get()?.n ?? 0;
  const records = db.select({ note: mediaItems.note, i18n: mediaItems.i18n, status: mediaItems.status, seo: mediaItems.seo }).from(mediaItems).all();
  const indexableRecords = records.filter((r) => mediaSeo(r).indexable).length;
  const urls = sitemapEntries().reduce((a, e) => a + Object.keys(e.loc).length, 0);
  const redirectTotal = db.select({ n: count() }).from(redirects).get()?.n ?? 0;
  const redirectManual = db.select({ n: count() }).from(redirects).where(eq(redirects.manual, true)).get()?.n ?? 0;
  const since = new Date(Date.now() - 30 * DAY);
  const recent404 = db.select({ n: count(), hits: sql<number>`coalesce(sum(${notFoundLog.hits}), 0)` }).from(notFoundLog).where(gte(notFoundLog.lastSeenAt, since)).get();
  const missingMeta = langs.filter((l) => !(s[settingKey('meta', l)] ?? '').trim());
  const homeTitles = langs.map((l) => siteIdentity(l).homeTitle || '').filter(Boolean);
  const longHome = homeTitles.some((x) => x.length > 60);
  // Alan adı mülkü DNS kaydıyla doğrulanır ve meta etiketi gerektirmez: Search Console verisi sorunsuz çekiliyorsa
  // site Google'da doğrulanmış demektir.
  const gsc = gscStatus();
  const gscVerified = gsc.configured && Boolean(gsc.lastRun) && !gsc.lastError;
  const google = Boolean(c.verify.google) || gscVerified;
  const verifiedNames = [...(google ? ['Google'] : []), ...(c.verify.bing ? ['Bing'] : []), ...(c.verify.yandex ? ['Yandex'] : [])];
  const tagline = langs.filter((l) => !(s[settingKey('meta', l)] ?? '').trim() && siteIdentity(l).tagline);

  const lastPing = indexNowLog()[0];

  const checks: AuditCheck[] = [
    { id: 'module', status: on ? 'good' : 'bad', label: pt('SEO module'), detail: on ? pt('On: the settings are applied on the site.') : pt('Off: the site runs on defaults.'), href: adm('/modules'), weight: 2 },
    {
      id: 'verify',
      status: google ? (verifiedNames.length > 1 ? 'good' : 'ok') : 'bad',
      label: pt('Search engine verification'),
      detail: google
        ? pt('Verified: {v1}{v2}.{v3}', { v1: verifiedNames.join(', '), v2: gscVerified && !c.verify.google ? pt(' (Google, through the Search Console connection)') : '', v3: verifiedNames.length > 1 ? '' : pt(' You can add a code for Bing Webmaster Tools too.') })
        : pt('Google is not verified: enter the verification code or set up the Search Console connection.'),
      href: adm('/seo?section=verification'),
      weight: 3,
    },
    {
      id: 'meta',
      // Açıklaması yazılmamış dilde tanıtım cümlesi kullanılır: kabul edilebilir bir yedek, eksik sayılmaz.
      status: missingMeta.length === 0 ? 'good' : missingMeta.length === tagline.length ? 'ok' : 'bad',
      label: pt('Site description'),
      detail: missingMeta.length
        ? missingMeta.length === tagline.length
          ? pt('{languages}: the tagline is used; a description written for search would be better.', { languages: missingMeta.map((l) => l.toUpperCase()).join(', ') })
          : pt('{languages}: there is no description and no tagline.', { languages: missingMeta.map((l) => l.toUpperCase()).join(', ') })
        : pt('Written in every language.'),
      href: adm('/seo?section=titles'),
      weight: 2,
    },
    { id: 'home-title', status: longHome ? 'ok' : 'good', label: pt('Home page title'), detail: longHome ? pt('Longer than 60 characters: it may be cut off in search results.') : homeTitles.length ? pt('The length is fine.') : pt('Generated from the name and tagline.'), href: adm('/seo?section=titles'), weight: 1 },
    { id: 'posts', status: average === null ? 'ok' : scoreTone(average), label: pt('SEO score of posts'), detail: average === null ? pt('No published posts.') : pt('Average {average} / 100{v2}.', { average, v2: weak ? pt(' · {weak} weak {weak|post|posts}', { weak }) : '' }), href: adm('/seo?section=overview#yazilar'), weight: 4 },
    // Odak kelime isteğe bağlıdır: bilgi olarak gösterilir, puanı etkilemez.
    { id: 'keyword', status: noKeyword === 0 ? 'good' : 'ok', label: pt('Focus keyword'), detail: noKeyword ? pt('Missing in {noKeyword} {noKeyword|post|posts} (optional; add one to posts that target a particular search).', { noKeyword }) : pt('Every post has one.'), href: adm('/posts?status=published'), weight: 0 },
    { id: 'description', status: noDescription === 0 ? 'good' : 'ok', label: pt('Search description'), detail: noDescription ? pt('Missing in {noDescription} {noDescription|post|posts} (the excerpt or the start of the post is used).', { noDescription }) : pt('Every post has one.'), href: adm('/posts?status=published'), weight: 1 },
    { id: 'cover', status: noCover === 0 ? 'good' : 'ok', label: pt('Share image'), detail: noCover ? pt('{noCover} {noCover|post has|posts have} no cover (the automatic card is used).', { noCover }) : pt('Every post has a cover.'), href: adm('/posts?status=published'), weight: 1 },
    { id: 'alt', status: noAlt === 0 ? 'good' : noAlt <= imageTotal / 4 ? 'ok' : 'bad', label: pt('Image descriptions (alt)'), detail: noAlt ? pt('{noAlt} of {imageTotal} {imageTotal|image|images} without alt text.', { noAlt, imageTotal }) : pt('Every image has one.'), href: adm('/seo?section=bulk&type=images&missing=1'), weight: 2 },
    { id: 'sitemap', status: urls > 0 ? 'good' : 'bad', label: pt('Sitemap'), detail: pt('{n} {n|address|addresses} · /sitemap.xml', { n: urls }), href: adm('/seo?section=indexing#harita'), weight: 2 },
    robotsBlocksAll(robotsTxt(c))
      ? { id: 'robots', status: 'bad', label: 'robots.txt', detail: pt('“Disallow: /” closes the whole site to search engines.'), href: adm('/seo?section=indexing'), weight: 4 }
      : { id: 'robots', status: 'good', label: 'robots.txt', detail: pt('The site is open; the admin panel and API are closed.'), href: adm('/seo?section=indexing'), weight: 1 },
    // GEO: yapay zekâ araması ve kullanıcı botları engelliyse site asistanların yanıtlarında kaynak olarak görünmez.
    {
      id: 'ai-access',
      status: c.ai.block.search ? 'bad' : c.ai.block.user ? 'ok' : 'good',
      label: pt('AI access'),
      detail: c.ai.block.search
        ? pt('AI search bots are blocked: the site does not appear as a source in ChatGPT, Claude and Perplexity answers.')
        : c.ai.block.user
          ? pt('Search is allowed, but bots that read at a user’s request are blocked: an assistant cannot open a shared link.')
          : pt('AI search is allowed{v1}.', { v1: c.ai.block.training ? pt(' · training crawlers are blocked') : '' }),
      href: adm('/seo?section=ai'),
      weight: 2,
    },
    scanCheck(),
    // Son bildirim reddedildiyse (anahtar doğrulanamadı, adres siteye ait değil…) bildirimler boşa gidiyordur.
    lastPing && c.indexNow && !indexNowAccepted(lastPing.status)
      ? { id: 'indexnow', status: 'bad', label: 'IndexNow', detail: indexNowProblem(lastPing.status), href: adm('/seo?section=verification'), weight: 1 }
      : { id: 'indexnow', status: c.indexNow ? 'good' : 'ok', label: 'IndexNow', detail: c.indexNow ? pt('Published posts are reported to Bing and Yandex right away.') : pt('Off.'), href: adm('/seo?section=verification'), weight: 1 },
    { id: '404', status: !c.monitor404 ? 'ok' : (recent404?.n ?? 0) === 0 ? 'good' : (recent404?.n ?? 0) <= 10 ? 'ok' : 'bad', label: pt('Pages not found'), detail: !c.monitor404 ? pt('The 404 monitor is off.') : recent404?.n ? pt('{n} {n|address|addresses}, {hits} {hits|request|requests} in the last 30 days.', { n: recent404.n, hits: recent404.hits }) : pt('None in the last 30 days.'), href: adm('/seo?section=404'), weight: 2 },
  ];
  const total = checks.reduce((a, x) => a + x.weight, 0);
  const score = Math.round((checks.reduce((a, x) => a + (x.status === 'good' ? x.weight : x.status === 'ok' ? x.weight / 2 : 0), 0) / total) * 100);
  return {
    score,
    checks,
    scores,
    stats: { posts: new Set(scores.map((p) => p.id)).size, average, postNoindex, records: records.length, indexableRecords, urls, redirectTotal, redirectManual, notFound: recent404?.n ?? 0 },
  };
}

// --- Puan geçmişi ---

type Overview = ReturnType<typeof computeOverview>;
const overviewCache = new Map<string, { stamp: string; at: number; value: Overview }>();

/** Sitenin SEO durumu. Hesap pahalıdır (her yazının analizi, site haritası): veri değişene kadar, en çok bir dakika
 *  aynı sonuç döner. Metinler panelin dilinde olduğundan önbellek dile göre ayrıdır. */
export function seoOverview(): Overview {
  const overview = memo(overviewCache, panelLocale(), computeOverview, 60_000);
  recordScore(overview);
  return overview;
}

/** Bugünün puanını yazar (gün başına bir satır; gün içinde son hesap kalır). Değer değişmediyse yazmaz: sayfayı
 *  açmak veritabanını değiştirmesin ve okuma önbelleklerini boşaltmasın. */
function recordScore(o: Overview) {
  const day = toInputDate(new Date());
  const v = { score: o.score, postAverage: o.stats.average, urls: o.stats.urls, notFound: o.stats.notFound };
  const row = db.select().from(seoScores).where(eq(seoScores.day, day)).get();
  if (row && row.score === v.score && row.postAverage === v.postAverage && row.urls === v.urls && row.notFound === v.notFound) return;
  db.insert(seoScores).values({ day, ...v }).onConflictDoUpdate({ target: seoScores.day, set: v }).run();
}

/** Son `days` günün puanları, eskiden yeniye. */
export const scoreHistory = (days = 90) =>
  db.select().from(seoScores).where(gte(seoScores.day, toInputDate(new Date(Date.now() - days * DAY)))).orderBy(asc(seoScores.day)).all();

/** Panel açılmasa da puan her gün kaydedilsin: saatte bir bakılır, bugünün satırı yoksa hesaplanır. */
export function scoreTick() {
  const day = toInputDate(new Date());
  if (db.select({ day: seoScores.day }).from(seoScores).where(eq(seoScores.day, day)).get()) return;
  try {
    seoOverview();
  } catch (err) {
    console.error('[seo score] could not be calculated:', err);
  }
}
