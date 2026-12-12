// SEO → Genel bakış: sitenin SEO durumu (Rank Math'in "SEO Analyzer"ı gibi). Denetimler, yazıların puanları ve sayılar.
import { and, count, eq, gte, isNull, or, sql } from 'drizzle-orm';
import { db, schema } from '../../db';
import { locales, path, settingKey, type Locale } from '../i18n';
import { analyzeSeo, scoreTone, type CheckStatus } from '../seo-analysis';
import { focusKeywordPool } from './admin';
import { getSettings, siteIdentity } from './content';
import { env } from './env';
import { mediaSeo } from './media';
import { moduleOn } from './modules';
import { postTitleOptions, seoConfig } from './seo-config';
import { sitemapEntries } from './sitemap';

const { posts, postTranslations, images, mediaItems, redirects, notFoundLog } = schema;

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
        seoDescription: tr.seoDescription ?? '', excerpt: tr.excerpt ?? '', slug: tr.slug, path: path(l, 'posts', tr.slug),
        body: tr.body, tags: tr.tags, cover: cover ? { alt: cover.alt ?? '' } : null,
        usedElsewhere: kw ? pool.filter((k) => k.postId !== post.id && k.locale === l && k.keyword.toLocaleLowerCase(l) === kw).map((k) => k.title) : [],
      });
      return { id: post.id, locale: l, title: tr.title, score, keyword: tr.focusKeyword ?? '', description: (tr.seoDescription ?? '').trim().length, noindex: post.seoNoindex };
    })
    .sort((a, b) => a.score - b.score);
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
  const noAlt = db.select({ n: count() }).from(images).where(or(isNull(images.alt), eq(images.alt, ''))).get()?.n ?? 0;
  const imageTotal = db.select({ n: count() }).from(images).get()?.n ?? 0;
  const records = db.select({ note: mediaItems.note, i18n: mediaItems.i18n, status: mediaItems.status }).from(mediaItems).all();
  const indexableRecords = records.filter((r) => mediaSeo(r).indexable).length;
  const urls = sitemapEntries().reduce((a, e) => a + Object.keys(e.loc).length, 0);
  const redirectTotal = db.select({ n: count() }).from(redirects).get()?.n ?? 0;
  const redirectManual = db.select({ n: count() }).from(redirects).where(eq(redirects.manual, true)).get()?.n ?? 0;
  const since = new Date(Date.now() - 30 * DAY);
  const recent404 = db.select({ n: count(), hits: sql<number>`coalesce(sum(${notFoundLog.hits}), 0)` }).from(notFoundLog).where(gte(notFoundLog.lastSeenAt, since)).get();
  const missingMeta = langs.filter((l) => !(s[settingKey('meta', l)] ?? '').trim());
  const homeTitles = langs.map((l) => siteIdentity(l).homeTitle || '').filter(Boolean);
  const longHome = homeTitles.some((x) => x.length > 60);
  const verified = (['google', 'bing', 'yandex'] as const).filter((k) => c.verify[k]);

  const checks: AuditCheck[] = [
    { id: 'module', status: on ? 'good' : 'bad', label: 'SEO modülü', detail: on ? 'Etkin: ayarlar sitede uygulanıyor.' : 'Pasif: site varsayılanlarla çalışıyor.', href: '/yonetim/moduller', weight: 2 },
    { id: 'verify', status: c.verify.google ? (verified.length > 1 ? 'good' : 'ok') : 'bad', label: 'Arama motoru doğrulaması', detail: verified.length ? `Doğrulanan: ${verified.map((v) => ({ google: 'Google', bing: 'Bing', yandex: 'Yandex' })[v]).join(', ')}.` : 'Google Search Console doğrulama kodu girilmemiş.', href: '/yonetim/seo?bolum=dogrulama', weight: 3 },
    { id: 'meta', status: missingMeta.length === 0 ? 'good' : missingMeta.length < langs.length ? 'ok' : 'bad', label: 'Site açıklaması', detail: missingMeta.length ? `Eksik dil: ${missingMeta.map((l) => l.toUpperCase()).join(', ')} (tanıtım cümlesi kullanılıyor).` : 'Bütün dillerde yazılmış.', href: '/yonetim/seo?bolum=basliklar', weight: 2 },
    { id: 'home-title', status: longHome ? 'ok' : 'good', label: 'Ana sayfa başlığı', detail: longHome ? '60 karakterden uzun: arama sonucunda kesilebilir.' : homeTitles.length ? 'Uzunluk uygun.' : 'Ad ve tanıtım cümlesinden üretiliyor.', href: '/yonetim/seo?bolum=basliklar', weight: 1 },
    { id: 'posts', status: average === null ? 'ok' : scoreTone(average), label: 'Yazıların SEO puanı', detail: average === null ? 'Yayında yazı yok.' : `Ortalama ${average} / 100${weak ? ` · ${weak} yazı zayıf` : ''}.`, href: '/yonetim/seo?bolum=genel#yazilar', weight: 4 },
    { id: 'keyword', status: noKeyword === 0 ? 'good' : noKeyword <= 2 ? 'ok' : 'bad', label: 'Odak anahtar kelime', detail: noKeyword ? `${noKeyword} yazıda odak kelime yok.` : 'Her yazıda var.', href: '/yonetim/yazilar?durum=yayinda', weight: 2 },
    { id: 'description', status: noDescription === 0 ? 'good' : 'ok', label: 'Arama açıklaması', detail: noDescription ? `${noDescription} yazıda yok (özet ya da yazının başı kullanılıyor).` : 'Her yazıda var.', href: '/yonetim/yazilar?durum=yayinda', weight: 1 },
    { id: 'cover', status: noCover === 0 ? 'good' : 'ok', label: 'Paylaşım görseli', detail: noCover ? `${noCover} yazının kapağı yok (otomatik kart kullanılıyor).` : 'Her yazının kapağı var.', href: '/yonetim/yazilar?durum=yayinda', weight: 1 },
    { id: 'alt', status: noAlt === 0 ? 'good' : noAlt <= imageTotal / 4 ? 'ok' : 'bad', label: 'Görsel açıklamaları (alt)', detail: noAlt ? `${noAlt} / ${imageTotal} görselin alt metni yok.` : 'Bütün görsellerde var.', weight: 2 },
    { id: 'sitemap', status: urls > 0 ? 'good' : 'bad', label: 'Site haritası', detail: `${urls} adres · /sitemap.xml`, href: '/yonetim/seo?bolum=harita', weight: 2 },
    { id: 'robots', status: 'good', label: 'robots.txt', detail: c.robots.blockAi ? 'Yönetim kapalı · yapay zekâ tarayıcıları engelli.' : 'Yönetim ve API kapalı, site açık.', href: '/yonetim/seo?bolum=dizin', weight: 1 },
    { id: 'indexnow', status: c.indexNow ? 'good' : 'ok', label: 'IndexNow', detail: c.indexNow ? 'Yayımlanan yazılar Bing ve Yandex’e hemen bildiriliyor.' : 'Kapalı.', href: '/yonetim/seo?bolum=dogrulama', weight: 1 },
    { id: '404', status: !c.monitor404 ? 'ok' : (recent404?.n ?? 0) === 0 ? 'good' : (recent404?.n ?? 0) <= 10 ? 'ok' : 'bad', label: 'Bulunamayan sayfalar', detail: !c.monitor404 ? '404 izleyici kapalı.' : recent404?.n ? `Son 30 günde ${recent404.n} adres, ${recent404.hits} istek.` : 'Son 30 günde yok.', href: '/yonetim/seo?bolum=404', weight: 2 },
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
