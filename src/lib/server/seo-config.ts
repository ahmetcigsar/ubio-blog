// SEO modülünün ayarları: başlık şablonları, dizin kuralları, robots.txt, site haritası, bağlantılar, şema,
// sosyal kartlar, doğrulama kodları, 404 izleyici ve IndexNow. `settings` tablosunda `seo` anahtarında JSON olarak durur.
// Modül (Panel → Modüller) pasifken site varsayılanlarla çalışır; yalnızca doğrulama kodları ve yönlendirmeler etkin kalır
// (doğrulama kodu kalkarsa Search Console sahipliği düşer, yönlendirme kalkarsa eski bağlantılar kırılır).
import { pt } from '../pt';
import { adm, isCustomAdmin } from '../admin-path';
import { eq } from 'drizzle-orm';
import { db, schema } from '../../db';
import { moduleOn } from './modules';
import { env } from './env';
import { splitList } from '../words';
export { renderTitle } from '../seo-title';
export { matchesPattern } from '../seo-rules';
import { cleanFediverse, cleanMetaTags, parseMetaTags } from '../seo-rules';

/** Başlık şablonu kullanan sayfa türleri. Ana sayfanın başlığı dile göre ayrıca girilir. */
export type TitleKind = 'post' | 'page' | 'record' | 'category' | 'tag' | 'list';
export type ImagePreview = 'large' | 'standard' | 'none';
export type EntityType = 'Person' | 'Organization';
export type ArticleType = 'BlogPosting' | 'Article';

export interface SeoConfig {
  /** Başlıklardaki ayraç (%sep%). */
  separator: string;
  titles: Record<TitleKind, string>;
  /** true: o tür sayfa dizine girmez (noindex) ve site haritasından çıkar. */
  noindex: {
    /** Notu olmayan kayıtlar (yalnızca kapak, ad ve puan: "ince içerik"). */
    thinRecords: boolean;
    /** Tek yazılı etiket sayfaları. */
    sparseTags: boolean;
    tags: boolean;
    /** Sayfalamanın 2. ve sonraki sayfaları. */
    paginated: boolean;
    categories: boolean;
    lists: boolean;
    years: boolean;
  };
  robots: {
    imagePreview: ImagePreview;
    /** Arama sonucundaki metnin en çok uzunluğu; -1 sınırsız. */
    snippet: number;
    /** robots.txt'nin sonuna eklenen satırlar. */
    extra: string;
  };
  /** Site haritasına girecek bölümler (dizine girmeyen sayfalar zaten girmez). */
  sitemap: { posts: boolean; categories: boolean; records: boolean; lists: boolean; tags: boolean; years: boolean; pages: boolean };
  links: { externalNofollow: boolean; externalNewTab: boolean };
  schema: {
    entity: EntityType;
    /** Boşsa site adı. */
    name: string;
    article: ArticleType;
    /** Bilgi grafiğinin ek alanları (virgülle ayrılmış): uzmanlık konuları, çalışılan yer, mezun olunan okullar. */
    knowsAbout: string;
    worksFor: string;
    worksForUrl: string;
    alumniOf: string;
  };
  /** /llms.txt: yapay zekâ asistanları için sitenin özeti ve yazıların listesi (llmstxt.org). */
  llmsTxt: boolean;
  /** Yapay zekâ (GEO): botların erişimi ve asistanların siteyi okuyabileceği biçimler (bkz. SEO → Yapay zekâ). */
  ai: {
    /** robots.txt'de engellenecek bot grupları (bkz. AI_BOT_GROUPS). Eğitimi engellemek görünürlüğü etkilemez;
     *  arama ve kullanıcı gruplarını engellemek siteyi ChatGPT, Claude ve Perplexity yanıtlarından çıkarır. */
    block: Record<AiBotGroup, boolean>;
    /** /llms-full.txt: yazıların tam metni tek Markdown dosyasında. */
    llmsFull: boolean;
    /** Her yazının Markdown sürümü (/yazilar/x.md) ve sayfada ona giden <link rel="alternate">. */
    markdown: boolean;
    /** Yazının "kısa yanıtı" sitede yazının başında da gösterilsin (her zaman .md, llms-full ve şemada yer alır). */
    showSummary: boolean;
  };
  social: {
    /** X hesabı (@ad); boşsa Bağlantılar'daki X hesabı. */
    twitter: string;
    /** Fediverse (Mastodon) hesabı (@ad@sunucu): yazılarda fediverse:creator olarak yazılır; boşsa Bağlantılar'daki
     *  Mastodon biçimli adres. */
    fediverse: string;
  };
  /** `custom`: listede olmayan hizmetler için elle eklenen `<meta name content>` etiketleri (satır başına bir). */
  verify: { google: string; bing: string; yandex: string; pinterest: string; baidu: string; custom: string };
  monitor404: boolean;
  /** 404 izleyicinin kaydetmeyeceği adresler: satır başına bir kalıp, `*` her şeyle eşleşir (örn. `*.php`, `/wp-*`). */
  ignore404: string;
  indexNow: boolean;
  /** E-posta: haftalık SEO raporu ve önemli sorunlarda (kırık bağlantı, siteyi kapatan robots.txt, Search Console
   *  hatası) hemen uyarı. Yöneticinin adresine (ADMIN_EMAIL) gider. */
  reports: { weekly: boolean; alerts: boolean };
  /** Search Console mülkü: `sc-domain:ornek.com` ya da `https://ornek.com/`. Boşsa alan adı mülkü varsayılır. */
  searchConsole: string;
}

export const SEPARATORS = ['—', '–', '-', '·', '•', '|', '/', '»'] as const;
export const TITLE_VARS: Record<string, string> = {
  get '%title%'() { return pt('The page’s title'); },
  get '%site%'() { return pt('Site name'); },
  get '%sep%'() { return pt('Divider'); },
  get '%category%'() { return pt('The entry’s section (on entry pages)'); },
  get '%creator%'() { return pt('Director, author, artist… (on entry pages)'); },
  get '%year%'() { return pt('The year of the work (on entry pages)'); },
  get '%tagline%'() { return pt('Tagline'); },
};
/** Yapay zekâ botları üç gruptadır: model eğitimi için tarayanlar, yapay zekâ aramasının dizinini kuranlar
 *  (yanıtta kaynak gösterilen sayfalar buradan gelir) ve bir kullanıcının sorusu üzerine sayfayı o an okuyanlar.
 *  Google-Extended ve Applebot-Extended siteyi ayrıca taramaz; robots.txt'deki adlarıyla yalnızca izin işaretidir. */
export type AiBotGroup = 'training' | 'search' | 'user';
export const AI_BOT_GROUPS: Record<AiBotGroup, string[]> = {
  training: ['GPTBot', 'ClaudeBot', 'anthropic-ai', 'CCBot', 'Google-Extended', 'Applebot-Extended', 'Bytespider', 'meta-externalagent', 'Amazonbot', 'cohere-ai', 'cohere-training-data-crawler'],
  search: ['OAI-SearchBot', 'Claude-SearchBot', 'PerplexityBot', 'DuckAssistBot'],
  user: ['ChatGPT-User', 'Claude-User', 'Perplexity-User', 'MistralAI-User', 'meta-externalfetcher'],
};
export const AI_GROUP_ORDER: AiBotGroup[] = ['training', 'search', 'user'];

const DEFAULT_TITLE = '%title% %sep% %site%';
export const SEO_DEFAULTS: SeoConfig = {
  separator: '—',
  titles: { post: DEFAULT_TITLE, page: DEFAULT_TITLE, record: DEFAULT_TITLE, category: DEFAULT_TITLE, tag: DEFAULT_TITLE, list: DEFAULT_TITLE },
  noindex: { thinRecords: true, sparseTags: true, tags: false, paginated: false, categories: false, lists: false, years: false },
  robots: { imagePreview: 'large', snippet: -1, extra: '' },
  sitemap: { posts: true, categories: true, records: true, lists: true, tags: true, years: true, pages: true },
  links: { externalNofollow: false, externalNewTab: true },
  schema: { entity: 'Person', name: '', article: 'BlogPosting', knowsAbout: '', worksFor: '', worksForUrl: '', alumniOf: '' },
  llmsTxt: true,
  ai: { block: { training: false, search: false, user: false }, llmsFull: true, markdown: true, showSummary: false },
  social: { twitter: '', fediverse: '' },
  verify: { google: '', bing: '', yandex: '', pinterest: '', baidu: '', custom: '' },
  monitor404: true,
  ignore404: ['*.php', '*.asp*', '/wp-*', '/.env*', '/.git*', '/cgi-bin/*', '/xmlrpc*', '/vendor/*', '*.sql', '*.bak', '/phpmyadmin*'].join('\n'),
  indexNow: true,
  searchConsole: '',
  reports: { weekly: false, alerts: false },
};

const str = (v: unknown, max: number, fallback: string) => (typeof v === 'string' ? v.trim().slice(0, max) : fallback);
const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);
const pick = <T extends string>(v: unknown, list: readonly T[], fallback: T) => (list.includes(v as T) ? (v as T) : fallback);
/** Virgülle ayrılmış liste: boşlukları ve tekrarları temizler. */
const list = (v: string) => [...new Set(splitList(v))].slice(0, 20).join(', ');
const obj = (v: unknown) => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});
/** Doğrulama kodu: etiketin tamamı yapıştırılırsa yalnızca content değeri alınır. */
export const cleanVerify = (v: unknown) => {
  const s = typeof v === 'string' ? v.trim() : '';
  return (s.match(/content=["']([^"']+)["']/)?.[1] ?? s).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 120);
};

/** 404 yok sayma kalıpları: yalnızca `/` ya da `*` ile başlayan satırlar, tekrarsız, en çok 200. */
const cleanPatterns = (v: string) =>
  [...new Set(v.split('\n').map((x) => x.trim().slice(0, 200)).filter((x) => /^[/*]/.test(x)))].slice(0, 200).join('\n');

/** Kayıtlı (ya da formdan gelen) değeri tanımlı biçime oturtur; eksik alanlar `base`'den, o da yoksa varsayılandan gelir. */
export function normalizeSeo(raw: unknown, base: SeoConfig = SEO_DEFAULTS): SeoConfig {
  const r = obj(raw);
  const t = obj(r.titles), n = obj(r.noindex), ro = obj(r.robots), sm = obj(r.sitemap), l = obj(r.links), sc = obj(r.schema), so = obj(r.social), v = obj(r.verify);
  const title = (k: TitleKind) => str(t[k], 120, base.titles[k]) || SEO_DEFAULTS.titles[k];
  const snippet = Number(ro.snippet ?? base.robots.snippet);
  return {
    separator: pick(r.separator, SEPARATORS, base.separator as (typeof SEPARATORS)[number]),
    titles: { post: title('post'), page: title('page'), record: title('record'), category: title('category'), tag: title('tag'), list: title('list') },
    noindex: {
      thinRecords: bool(n.thinRecords, base.noindex.thinRecords),
      sparseTags: bool(n.sparseTags, base.noindex.sparseTags),
      tags: bool(n.tags, base.noindex.tags),
      paginated: bool(n.paginated, base.noindex.paginated),
      categories: bool(n.categories, base.noindex.categories),
      lists: bool(n.lists, base.noindex.lists),
      years: bool(n.years, base.noindex.years),
    },
    robots: {
      imagePreview: pick(ro.imagePreview, ['large', 'standard', 'none'] as const, base.robots.imagePreview),
      snippet: Number.isInteger(snippet) && snippet >= -1 && snippet <= 1000 ? snippet : base.robots.snippet,
      // Yalnızca robots.txt yönergeleri: her satır "Ad: değer" ya da yorum.
      extra: str(ro.extra, 4000, base.robots.extra).split('\n').map((x) => x.trimEnd()).filter((x) => x === '' || /^#|^[A-Za-z-]+\s*:/.test(x)).join('\n').trim(),
    },
    sitemap: {
      posts: bool(sm.posts, base.sitemap.posts),
      categories: bool(sm.categories, base.sitemap.categories),
      records: bool(sm.records, base.sitemap.records),
      lists: bool(sm.lists, base.sitemap.lists),
      tags: bool(sm.tags, base.sitemap.tags),
      years: bool(sm.years, base.sitemap.years),
      pages: bool(sm.pages, base.sitemap.pages),
    },
    links: { externalNofollow: bool(l.externalNofollow, base.links.externalNofollow), externalNewTab: bool(l.externalNewTab, base.links.externalNewTab) },
    schema: {
      entity: pick(sc.entity, ['Person', 'Organization'] as const, base.schema.entity),
      name: str(sc.name, 120, base.schema.name),
      article: pick(sc.article, ['BlogPosting', 'Article'] as const, base.schema.article),
      knowsAbout: list(str(sc.knowsAbout, 500, base.schema.knowsAbout)),
      worksFor: str(sc.worksFor, 120, base.schema.worksFor),
      worksForUrl: ((u) => (/^https?:\/\/\S+$/i.test(u) ? u : ''))(str(sc.worksForUrl, 300, base.schema.worksForUrl)),
      alumniOf: list(str(sc.alumniOf, 300, base.schema.alumniOf)),
    },
    llmsTxt: bool(r.llmsTxt, base.llmsTxt),
    ai: (() => {
      const a = obj(r.ai), b = obj(a.block);
      // Eski tek düğme (robots.blockAi) eğitim engeline taşınır: arama ve kullanıcı botları açık kalır.
      const legacy = typeof ro.blockAi === 'boolean' ? ro.blockAi : base.ai.block.training;
      return {
        block: { training: bool(b.training, legacy), search: bool(b.search, base.ai.block.search), user: bool(b.user, base.ai.block.user) },
        llmsFull: bool(a.llmsFull, base.ai.llmsFull),
        markdown: bool(a.markdown, base.ai.markdown),
        showSummary: bool(a.showSummary, base.ai.showSummary),
      };
    })(),
    social: {
      twitter: (str(so.twitter, 40, base.social.twitter).match(/[A-Za-z0-9_]{1,15}/)?.[0] ?? ''),
      fediverse: 'fediverse' in so ? cleanFediverse(so.fediverse) : base.social.fediverse,
    },
    verify: {
      google: 'google' in v ? cleanVerify(v.google) : base.verify.google,
      bing: 'bing' in v ? cleanVerify(v.bing) : base.verify.bing,
      yandex: 'yandex' in v ? cleanVerify(v.yandex) : base.verify.yandex,
      pinterest: 'pinterest' in v ? cleanVerify(v.pinterest) : base.verify.pinterest,
      baidu: 'baidu' in v ? cleanVerify(v.baidu) : base.verify.baidu,
      custom: 'custom' in v ? cleanMetaTags(v.custom) : cleanMetaTags(base.verify.custom),
    },
    monitor404: bool(r.monitor404, base.monitor404),
    ignore404: cleanPatterns(typeof r.ignore404 === 'string' ? r.ignore404 : base.ignore404),
    indexNow: bool(r.indexNow, base.indexNow),
    reports: { weekly: bool(obj(r.reports).weekly, base.reports.weekly), alerts: bool(obj(r.reports).alerts, base.reports.alerts) },
    searchConsole: (() => {
      const v = str(r.searchConsole, 200, base.searchConsole);
      if (/^sc-domain:[a-z0-9.-]+$/i.test(v)) return v.toLowerCase();
      if (/^https?:\/\/[^\s/]+(\/[^\s]*)?$/i.test(v)) return v.endsWith('/') ? v : `${v}/`;
      return '';
    })(),
  };
}

// Her sayfada okunur: bellekte tutulur, kayıtta tazelenir.
let stored: SeoConfig | null = null;
const listeners = new Set<() => void>();
/** Ayar değişince önbelleğini boşaltması gerekenler (örn. markdown çıktısı) buradan haber alır. */
export const onSeoChange = (fn: () => void) => void listeners.add(fn);

const get = (key: string) => db.select().from(schema.settings).where(eq(schema.settings.key, key)).get()?.value;

/** Kayıtlı ayarlar (modül pasif olsa da): SEO sayfası bunları gösterir. */
export function storedSeo(): SeoConfig {
  if (stored) return stored;
  let raw: unknown = {};
  try {
    raw = JSON.parse(get('seo') ?? '{}');
  } catch {
    /* bozuk kayıt: varsayılanlar */
  }
  // Doğrulama kodları SEO modülünden önce Site → Arama'da ayrı anahtarlardaydı.
  const legacy = { ...SEO_DEFAULTS, verify: { ...SEO_DEFAULTS.verify, google: get('googleVerify') ?? '', bing: get('bingVerify') ?? '' } };
  return (stored = normalizeSeo(raw, legacy));
}

/** Sitenin uyguladığı ayarlar: modül pasifse varsayılanlar (doğrulama kodları korunur). */
export const seoConfig = (): SeoConfig => (moduleOn('seo') ? storedSeo() : { ...SEO_DEFAULTS, verify: storedSeo().verify });

export function saveSeo(patch: unknown) {
  const next = normalizeSeo(patch, storedSeo());
  const value = JSON.stringify(next);
  db.insert(schema.settings).values({ key: 'seo', value }).onConflictDoUpdate({ target: schema.settings.key, set: { value } }).run();
  stored = null;
  seoChanged();
  return next;
}

/** Modül açılıp kapandığında da çağrılır (bkz. lib/server/modules). */
export function seoChanged() {
  for (const fn of listeners) fn();
}

/** Elle eklenen doğrulama etiketleri (SEO → Doğrulama): modül pasifken de sayfada kalır. */
export const customMeta = (c: SeoConfig = seoConfig()) => parseMetaTags(c.verify.custom);

/** robots meta etiketi. */
export function robotsMeta(noindex: boolean, c: SeoConfig = seoConfig()) {
  if (noindex) return 'noindex, follow';
  return ['index, follow', `max-image-preview:${c.robots.imagePreview}`, `max-snippet:${c.robots.snippet}`, 'max-video-preview:-1'].join(', ');
}

/** Engellenen yapay zekâ botları (robots.txt'deki adlarıyla). */
export const blockedAiBots = (c: SeoConfig = seoConfig()) => AI_GROUP_ORDER.filter((g) => c.ai.block[g]).flatMap((g) => AI_BOT_GROUPS[g]);

/** robots.txt: API her zaman kapalı, panel varsayılan adresindeyken kapalı (değiştirilmiş adres burada yazılmaz: herkes okur;
 *  panel sayfaları zaten X-Robots-Tag: noindex taşır); seçilen yapay zekâ bot grupları engellenir, ek satırlar sona eklenir. */
export function robotsTxt(c: SeoConfig = seoConfig()) {
  const parts = [`User-agent: *\n${isCustomAdmin() ? '' : `Disallow: ${adm()}\n`}Disallow: /api/`];
  const blocked = blockedAiBots(c);
  if (blocked.length) parts.push(blocked.map((b) => `User-agent: ${b}`).join('\n') + '\nDisallow: /');
  if (c.robots.extra) parts.push(c.robots.extra);
  parts.push(`Sitemap: ${env.siteUrl}/sitemap.xml`);
  return parts.join('\n\n') + '\n';
}

/** Yazı SEO analizinin arama başlığı için şablon ve ayraç (düzenleyici, yazı listesi ve SEO özeti aynı hesabı yapsın). */
export const postTitleOptions = () => {
  const c = seoConfig();
  return { titleTemplate: c.titles.post, separator: c.separator };
};
