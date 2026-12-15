// SEO → Genel bakış: sitenin SEO durumu (Rank Math'in "SEO Analyzer"ı gibi). Denetimler, yazıların puanları ve sayılar.
import { adm } from '../admin-path';
import { and, asc, count, eq, gte, isNotNull, isNull, notInArray, or, sql } from 'drizzle-orm';
import { db, schema } from '../../db';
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
  if (!scan) return { id: 'scan', status: 'ok', label: 'Site taraması', detail: 'Henüz çalıştırılmadı: kırık bağlantıları ve kopya başlıkları bulur.', href, weight: 3 };
  const bad = scan.issues.filter((i) => i.severity === 'bad').length;
  const ok = scan.issues.length - bad;
  const age = Math.floor((Date.now() - new Date(scan.at).getTime()) / DAY);
  return {
    id: 'scan',
    status: bad ? 'bad' : ok ? 'ok' : 'good',
    label: 'Site taraması',
    detail: `${bad ? `${bad} önemli sorun` : 'Önemli sorun yok'}${ok ? ` · ${ok} öneri` : ''} · ${age ? `${age} gün önce` : 'bugün'} tarandı.`,
    href,
    weight: 3,
  };
}

export function seoOverview() {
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

  const checks: AuditCheck[] = [
    { id: 'module', status: on ? 'good' : 'bad', label: 'SEO modülü', detail: on ? 'Etkin: ayarlar sitede uygulanıyor.' : 'Pasif: site varsayılanlarla çalışıyor.', href: adm('/modules'), weight: 2 },
    {
      id: 'verify',
      status: google ? (verifiedNames.length > 1 ? 'good' : 'ok') : 'bad',
      label: 'Arama motoru doğrulaması',
      detail: google
        ? `Doğrulanan: ${verifiedNames.join(', ')}${gscVerified && !c.verify.google ? ' (Google, Search Console bağlantısıyla)' : ''}.${verifiedNames.length > 1 ? '' : ' Bing Webmaster Tools için de kod ekleyebilirsiniz.'}`
        : 'Google doğrulanmamış: doğrulama kodu girin ya da Search Console bağlantısını kurun.',
      href: adm('/seo?section=verification'),
      weight: 3,
    },
    {
      id: 'meta',
      // Açıklaması yazılmamış dilde tanıtım cümlesi kullanılır: kabul edilebilir bir yedek, eksik sayılmaz.
      status: missingMeta.length === 0 ? 'good' : missingMeta.length === tagline.length ? 'ok' : 'bad',
      label: 'Site açıklaması',
      detail: missingMeta.length
        ? `${missingMeta.map((l) => l.toUpperCase()).join(', ')}: ${missingMeta.length === tagline.length ? 'tanıtım cümlesi kullanılıyor; aramaya özel bir açıklama daha iyi olur' : 'açıklama da tanıtım cümlesi de yok'}.`
        : 'Bütün dillerde yazılmış.',
      href: adm('/seo?section=titles'),
      weight: 2,
    },
    { id: 'home-title', status: longHome ? 'ok' : 'good', label: 'Ana sayfa başlığı', detail: longHome ? '60 karakterden uzun: arama sonucunda kesilebilir.' : homeTitles.length ? 'Uzunluk uygun.' : 'Ad ve tanıtım cümlesinden üretiliyor.', href: adm('/seo?section=titles'), weight: 1 },
    { id: 'posts', status: average === null ? 'ok' : scoreTone(average), label: 'Yazıların SEO puanı', detail: average === null ? 'Yayında yazı yok.' : `Ortalama ${average} / 100${weak ? ` · ${weak} yazı zayıf` : ''}.`, href: adm('/seo?section=overview#yazilar'), weight: 4 },
    // Odak kelime isteğe bağlıdır: bilgi olarak gösterilir, puanı etkilemez.
    { id: 'keyword', status: noKeyword === 0 ? 'good' : 'ok', label: 'Odak anahtar kelime', detail: noKeyword ? `${noKeyword} yazıda yok (isteğe bağlı; belli bir aramayı hedefleyen yazılara yazın).` : 'Her yazıda var.', href: adm('/posts?status=published'), weight: 0 },
    { id: 'description', status: noDescription === 0 ? 'good' : 'ok', label: 'Arama açıklaması', detail: noDescription ? `${noDescription} yazıda yok (özet ya da yazının başı kullanılıyor).` : 'Her yazıda var.', href: adm('/posts?status=published'), weight: 1 },
    { id: 'cover', status: noCover === 0 ? 'good' : 'ok', label: 'Paylaşım görseli', detail: noCover ? `${noCover} yazının kapağı yok (otomatik kart kullanılıyor).` : 'Her yazının kapağı var.', href: adm('/posts?status=published'), weight: 1 },
    { id: 'alt', status: noAlt === 0 ? 'good' : noAlt <= imageTotal / 4 ? 'ok' : 'bad', label: 'Görsel açıklamaları (alt)', detail: noAlt ? `${noAlt} / ${imageTotal} görselin alt metni yok.` : 'Bütün görsellerde var.', href: adm('/seo?section=bulk&type=images&missing=1'), weight: 2 },
    { id: 'sitemap', status: urls > 0 ? 'good' : 'bad', label: 'Site haritası', detail: `${urls} adres · /sitemap.xml`, href: adm('/seo?section=indexing#harita'), weight: 2 },
    robotsBlocksAll(robotsTxt(c))
      ? { id: 'robots', status: 'bad', label: 'robots.txt', detail: '“Disallow: /” bütün siteyi arama motorlarına kapatıyor.', href: adm('/seo?section=indexing'), weight: 4 }
      : { id: 'robots', status: 'good', label: 'robots.txt', detail: 'Site açık; yönetim ve API kapalı.', href: adm('/seo?section=indexing'), weight: 1 },
    // GEO: yapay zekâ araması ve kullanıcı botları engelliyse site asistanların yanıtlarında kaynak olarak görünmez.
    {
      id: 'ai-access',
      status: c.ai.block.search ? 'bad' : c.ai.block.user ? 'ok' : 'good',
      label: 'Yapay zekâ erişimi',
      detail: c.ai.block.search
        ? 'Yapay zekâ arama botları engelli: site ChatGPT, Claude ve Perplexity yanıtlarında kaynak olarak görünmez.'
        : c.ai.block.user
          ? 'Arama açık, ama kullanıcının isteğiyle okuyan botlar engelli: asistan, paylaşılan bağlantıyı açamaz.'
          : `Yapay zekâ araması açık${c.ai.block.training ? ' · eğitim tarayıcıları engelli' : ''}.`,
      href: adm('/seo?section=ai'),
      weight: 2,
    },
    scanCheck(),
    { id: 'indexnow', status: c.indexNow ? 'good' : 'ok', label: 'IndexNow', detail: c.indexNow ? 'Yayımlanan yazılar Bing ve Yandex’e hemen bildiriliyor.' : 'Kapalı.', href: adm('/seo?section=verification'), weight: 1 },
    { id: '404', status: !c.monitor404 ? 'ok' : (recent404?.n ?? 0) === 0 ? 'good' : (recent404?.n ?? 0) <= 10 ? 'ok' : 'bad', label: 'Bulunamayan sayfalar', detail: !c.monitor404 ? '404 izleyici kapalı.' : recent404?.n ? `Son 30 günde ${recent404.n} adres, ${recent404.hits} istek.` : 'Son 30 günde yok.', href: adm('/seo?section=404'), weight: 2 },
  ];
  const total = checks.reduce((a, x) => a + x.weight, 0);
  const score = Math.round((checks.reduce((a, x) => a + (x.status === 'good' ? x.weight : x.status === 'ok' ? x.weight / 2 : 0), 0) / total) * 100);
  recordScore({ score, postAverage: average, urls, notFound: recent404?.n ?? 0 });
  return {
    score,
    checks,
    scores,
    stats: { posts: new Set(scores.map((p) => p.id)).size, average, postNoindex, records: records.length, indexableRecords, urls, redirectTotal, redirectManual, notFound: recent404?.n ?? 0 },
  };
}

// --- Puan geçmişi ---

/** Bugünün puanını yazar (gün başına bir satır; gün içinde son hesap kalır). */
function recordScore(v: { score: number; postAverage: number | null; urls: number; notFound: number }) {
  const day = toInputDate(new Date());
  db.insert(seoScores).values({ day, ...v }).onConflictDoUpdate({ target: seoScores.day, set: v }).run();
}

/** Son `days` günün puanları, eskiden yeniye. */
export const scoreHistory = (days = 90) =>
  db.select().from(seoScores).where(gte(seoScores.day, toInputDate(new Date(Date.now() - days * DAY)))).orderBy(asc(seoScores.day)).all();

/** Panel açılmasa da puan her gün kaydedilsin: saatte bir bakılır, bugünün satırı yoksa hesaplanır. */
export function startScoreSchedule() {
  const g = globalThis as { __seoScoreTimer?: NodeJS.Timeout };
  if (g.__seoScoreTimer || env.dev) return;
  const tick = () => {
    const day = toInputDate(new Date());
    if (db.select({ day: seoScores.day }).from(seoScores).where(eq(seoScores.day, day)).get()) return;
    try {
      seoOverview();
    } catch (err) {
      console.error('[seo puanı] hesaplanamadı:', err);
    }
  };
  g.__seoScoreTimer = setInterval(tick, 3600_000);
  g.__seoScoreTimer.unref();
  setTimeout(tick, 150_000).unref();
}
