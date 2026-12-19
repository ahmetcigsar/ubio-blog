// SEO modülünün yan etkisiz kuralları. Çalıştırmak için: pnpm test
import { describe, expect, it } from 'vitest';
import { renderTitle } from '../src/lib/seo-title';
import { cleanFediverse, cleanMetaTags, cleanPath, fediverseHandle, foldQuery, isPrivateAddress, matchesPattern, parseAlternates, robotsBlocksAll, wildcardMatches, wildcardTarget } from '../src/lib/seo-rules';
import { cleanItemSeo } from '../src/lib/item-seo';
import { ownAddress, parsePage } from '../src/lib/seo-inspect';
import { robotsAllows } from '../src/lib/seo-rules';

describe('renderTitle', () => {
  it('değişkenleri ve ayracı doldurur', () => {
    expect(renderTitle('%title% %sep% %site%', { title: 'Stalker', site: 'Ahmet' }, '—')).toBe('Stalker — Ahmet');
  });
  it('boş kalan parçanın ayracını ve boş parantezi siler', () => {
    expect(renderTitle('%title% (%year%) %sep% %category% %sep% %site%', { title: 'Stalker', year: null, category: '', site: 'Ahmet' }, '|')).toBe('Stalker | Ahmet');
  });
  it('yılı olan kayıtta parantezi korur', () => {
    expect(renderTitle('%title% (%year%) %sep% %site%', { title: 'Paris, Texas', year: 1984, site: 'Ahmet' }, '·')).toBe('Paris, Texas (1984) · Ahmet');
  });
  it('bilinmeyen değişkeni boş sayar', () => {
    expect(renderTitle('%title% %sep% %yok%', { title: 'A' }, '—')).toBe('A');
  });
});

describe('matchesPattern (404 yok sayma)', () => {
  const patterns = ['*.php', '/wp-*', '/.env*', '/tam-adres'].join('\n');
  it.each([
    ['/wp-login.php', true],
    ['/wp-admin/setup', true],
    ['/.env.local', true],
    ['/WP-LOGIN', true],
    ['/tam-adres', true],
    ['/tam-adres/alt', false],
    ['/yazilar/php-dersleri', false],
    ['/yazilar', false],
  ])('%s → %s', (path, expected) => {
    expect(matchesPattern(path, patterns)).toBe(expected);
  });
  it('kalıptaki düzenli ifade karakterlerini düz okur', () => {
    expect(matchesPattern('/a+b', '/a+b')).toBe(true);
    expect(matchesPattern('/aab', '/a+b')).toBe(false);
  });
});

describe('robotsBlocksAll', () => {
  it('yalnızca * grubundaki "Disallow: /" bütün siteyi kapatır', () => {
    expect(robotsBlocksAll('User-agent: *\nDisallow: /admin')).toBe(false);
    expect(robotsBlocksAll('User-agent: GPTBot\nDisallow: /')).toBe(false);
    expect(robotsBlocksAll('User-agent: *\nDisallow: /admin\n\nUser-agent: *\nDisallow: /')).toBe(true);
  });
});

describe('cleanPath (yönlendirme kaynağı)', () => {
  it.each([
    ['eski-adres/', '/eski-adres'],
    ['https://ahmet.bio/eski?x=1#a', '/eski'],
    ['/eski/*', '/eski/*'],
    ['/es*ki/*', '/eski/*'],
    ['/es*ki', '/eski'],
    ['/', '/'],
  ])('%s → %s', (raw, expected) => {
    expect(cleanPath(raw)).toBe(expected);
  });
});

describe('önek yönlendirmesi', () => {
  it('kapsadığı adresleri bulur', () => {
    expect(wildcardMatches('/eski/*', '/eski/a/b')).toBe(true);
    expect(wildcardMatches('/eski/*', '/eski')).toBe(true);
    expect(wildcardMatches('/eski/*', '/eskiler')).toBe(false);
    expect(wildcardMatches('/eski', '/eski/a')).toBe(false);
  });
  it('hedefe adresin geri kalanını taşır', () => {
    expect(wildcardTarget('/eski/*', '/yeni/*', '/eski/a/b')).toBe('/yeni/a/b');
    expect(wildcardTarget('/eski/*', '/yeni/*', '/eski')).toBe('/yeni');
    expect(wildcardTarget('/eski/*', '/yeni', '/eski/a')).toBe('/yeni');
    expect(wildcardTarget('/blog/*', '/*', '/blog/yazi')).toBe('/yazi');
    expect(wildcardTarget('/blog/*', '/*', '/blog')).toBe('/');
  });
});

describe('cleanItemSeo', () => {
  it('boş alanları atar, noindex yalnızca true ise tutulur', () => {
    expect(cleanItemSeo({ noindex: false, title: { tr: '  ', en: 'Title' }, description: {} })).toEqual({ title: { en: 'Title' } });
  });
  it('JSON metnini okur ve bilinmeyen dilleri atar', () => {
    expect(cleanItemSeo('{"noindex":true,"title":{"tr":"Başlık","xx-1":"x"}}', ['tr', 'en'])).toEqual({ noindex: true, title: { tr: 'Başlık' } });
  });
  it('bozuk girişte boş döner', () => {
    expect(cleanItemSeo('{bozuk')).toEqual({});
  });
});

describe('foldQuery (Türkçe kelime eşleşmesi)', () => {
  it.each([
    ['Işık', 'ışık'],
    ['İstanbul', 'istanbul'],
    ['ISTANBUL', 'istanbul'],
    ['ışıklar  sönmeden', 'işiklar sönmeden'],
    ['Ahmet’in', "ahmet'in"],
  ])('%s ≡ %s', (a, b) => {
    expect(foldQuery(a)).toBe(foldQuery(b));
  });
  it('farklı harfleri ayrı tutar', () => {
    expect(foldQuery('ışık')).not.toBe(foldQuery('isik'));
    expect(foldQuery('göz')).not.toBe(foldQuery('goz'));
  });
});

describe('checkJsonLd (yapılandırılmış veri)', async () => {
  const { checkJsonLd, extractJsonLd } = await import('../src/lib/schema-check');
  const html = (o: unknown) => `<script type="application/ld+json">${typeof o === 'string' ? o : JSON.stringify(o)}</script>`;
  it('eksiksiz yazı ve kırıntı yolunda sorun bulmaz', () => {
    const page = html({ '@context': 'https://schema.org', '@graph': [
      { '@type': 'BlogPosting', headline: 'Başlık', image: 'https://x/y.jpg', datePublished: '2026-01-01', author: { '@type': 'Person', name: 'Ahmet' } },
      { '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Ana sayfa', item: 'https://x/' }, { '@type': 'ListItem', position: 2, name: 'Yazı' }] },
    ] });
    expect(checkJsonLd(extractJsonLd(page))).toEqual([]);
  });
  it('bozuk JSON, eksik görsel ve aralık dışı puanı bulur', () => {
    const page = html('{ bozuk') + html({ '@type': 'BlogPosting', headline: 'A', datePublished: '2026' }) + html({ '@type': 'Review', author: { '@id': '#k' }, itemReviewed: { '@type': 'Movie', name: 'Stalker' }, reviewRating: { '@type': 'Rating', ratingValue: 6, bestRating: 5, worstRating: 0.5 } });
    const problems = checkJsonLd(extractJsonLd(page)).filter((p) => p.severity === 'bad').map((p) => p.message);
    expect(problems.some((m) => m.includes('okunamıyor'))).toBe(true);
    expect(problems.some((m) => m.includes('image'))).toBe(true);
    expect(problems.some((m) => m.includes('aralığının dışında'))).toBe(true);
  });
});

describe('checkJsonLd: iç içe yazı özetleri', async () => {
  const { checkJsonLd, extractJsonLd } = await import('../src/lib/schema-check');
  it('blog listesindeki yazı özetlerini makale gibi denetlemez', () => {
    const page = `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': [{ '@type': 'Blog', name: 'Yazılar', blogPost: [{ '@type': 'BlogPosting', headline: 'A', url: 'https://x/a' }] }] })}</script>`;
    expect(checkJsonLd(extractJsonLd(page))).toEqual([]);
  });
});

describe('ctrCurve (beklenen tıklanma oranı)', async () => {
  const { ctrCurve, ctrBucket } = await import('../src/lib/seo-rules');
  it('veri azken genel eğriyi kullanır', () => {
    const e = ctrCurve([{ clicks: 1, impressions: 10, position: 1 }]);
    expect(e(1)).toBeCloseTo(0.28);
    expect(e(15)).toBeCloseTo(0.01);
  });
  it('yeterli veride sitenin kendi oranını kullanır', () => {
    const e = ctrCurve([{ clicks: 100, impressions: 1000, position: 1.2 }, { clicks: 20, impressions: 500, position: 0.8 }]);
    expect(e(1)).toBeCloseTo(120 / 1500);
  });
  it('sırayı kovaya koyar', () => {
    expect([ctrBucket(1), ctrBucket(3.4), ctrBucket(10.4), ctrBucket(12), ctrBucket(25)]).toEqual([0, 2, 9, 10, 11]);
  });
});

describe('parsePagespeed', async () => {
  const { parsePagespeed } = await import('../src/lib/server/pagespeed');
  it('Lighthouse yanıtından puanı ve ölçüleri okur', () => {
    const json = { lighthouseResult: { categories: { performance: { score: 0.87 } }, audits: { 'largest-contentful-paint': { numericValue: 2345.6 }, 'cumulative-layout-shift': { numericValue: 0.0234 }, 'total-blocking-time': { numericValue: 120.4 } } } };
    expect(parsePagespeed(json)).toEqual({ score: 87, lcp: 2346, cls: 0.023, tbt: 120 });
  });
  it('hatalı yanıtta null döner', () => {
    expect(parsePagespeed({ error: { message: 'x' } })).toBeNull();
  });
});

describe('isPrivateAddress', () => {
  it.each([
    ['127.0.0.1', true], ['10.1.2.3', true], ['172.16.0.1', true], ['172.32.0.1', false], ['192.168.1.1', true],
    ['169.254.169.254', true], ['100.64.0.1', true], ['0.0.0.0', true], ['8.8.8.8', false], ['93.184.216.34', false],
    ['::1', true], ['[::1]', true], ['fd00::1', true], ['fe80::1', true], ['::ffff:10.0.0.1', true], ['2606:4700::1111', false],
    // Gömülü IPv4 biçimleri ve özel kullanım aralıkları
    ['::ffff:7f00:1', true], ['::ffff:0a00:0001', true], ['::ffff:808:808', false], ['64:ff9b::7f00:1', true], ['64:ff9b::808:808', false],
    ['2002:7f00:1::', true], ['198.18.0.1', true], ['192.0.0.8', true], ['::', true], ['ff02::1', true], ['zzz::1', true],
  ])('%s → %s', (ip, expected) => {
    expect(isPrivateAddress(ip)).toBe(expected);
  });
});

describe('parseAlternates', () => {
  it('dil karşılıklarını okur, RSS gibi hreflang olmayanları atlar', () => {
    const html = '<link rel="alternate" type="application/rss+xml" href="/rss.xml"><link rel="alternate" hreflang="en" href="https://x/en/a?b=1&amp;c=2" /><link hreflang="x-default" rel="alternate" href="https://x/a">';
    expect(parseAlternates(html)).toEqual([{ lang: 'en', href: 'https://x/en/a?b=1&c=2' }, { lang: 'x-default', href: 'https://x/a' }]);
  });
});

describe('fediverse hesabı', () => {
  it('@ad@sunucu biçimine getirir, geçersizi atar', () => {
    expect(cleanFediverse('ada@Mastodon.Social')).toBe('@ada@mastodon.social');
    expect(cleanFediverse(' @ada@mastodon.social ')).toBe('@ada@mastodon.social');
    expect(cleanFediverse('@ada')).toBe('');
    expect(cleanFediverse('ada@sunucu')).toBe('');
    expect(cleanFediverse(null)).toBe('');
  });
  it('yalnızca /@ad biçimli profil adresini tanır', () => {
    expect(fediverseHandle('https://mastodon.social/@ada')).toBe('@ada@mastodon.social');
    expect(fediverseHandle('https://sosyal.example/@ada/')).toBe('@ada@sosyal.example');
    expect(fediverseHandle('https://mastodon.social/@ada/123')).toBeNull();
    expect(fediverseHandle('https://ornek.com/ada')).toBeNull();
    expect(fediverseHandle('mailto:ada@ornek.com')).toBeNull();
  });
});

describe('elle eklenen meta etiketleri', () => {
  it('ad ve içeriği alır; sitenin kendi etiketlerini, tekrarı ve bozuk satırı atar', () => {
    const raw = [
      '<meta name="naver-site-verification" content="abc123" />',
      "<meta content='xyz' name='facebook-domain-verification'>",
      '<meta name="robots" content="noindex">',
      '<meta name="og:title" content="x">',
      '<meta name="naver-site-verification" content="ikinci">',
      '<meta name="bad name" content="x">',
      '<script>alert(1)</script>',
      '<meta name="bos" content="">',
    ].join('\n');
    expect(cleanMetaTags(raw)).toBe('<meta name="naver-site-verification" content="abc123">\n<meta name="facebook-domain-verification" content="xyz">');
  });
  it('içerikteki açılı ayraçları ve tırnağı siler, en çok 10 etiket tutar', () => {
    expect(cleanMetaTags(`<meta name="a" content='x"><script>'>`)).toBe('<meta name="a" content="xscript">');
    expect(cleanMetaTags(Array.from({ length: 12 }, (_, i) => `<meta name="k${i}" content="v">`).join('\n')).split('\n')).toHaveLength(10);
  });
});

describe('robotsAllows', () => {
  const txt = ['User-agent: *', 'Disallow: /admin', 'Disallow: /api/', 'Allow: /api/acik', 'Disallow: /*.pdf$', '', 'User-agent: GPTBot', 'User-agent: ClaudeBot', 'Disallow: /', '', '# yorum', 'User-agent: Googlebot-Image', 'Disallow: /ozel/', 'Sitemap: https://x.test/sitemap.xml'].join('\n');
  it('en uzun eşleşen kural kazanır, eşitlikte Allow', () => {
    expect(robotsAllows(txt, 'Googlebot', '/yazilar/a')).toEqual({ allowed: true, rule: null, group: '*' });
    expect(robotsAllows(txt, 'Googlebot', '/admin/seo').allowed).toBe(false);
    expect(robotsAllows(txt, 'Googlebot', '/api/acik/x')).toMatchObject({ allowed: true, rule: 'Allow: /api/acik' });
    expect(robotsAllows(txt, 'Googlebot', '/api/gizli').rule).toBe('Disallow: /api/');
  });
  it('yıldızı ve sondaki $ işaretini okur', () => {
    expect(robotsAllows(txt, 'Bingbot', '/dosya/a.pdf').allowed).toBe(false);
    expect(robotsAllows(txt, 'Bingbot', '/dosya/a.pdf?x=1').allowed).toBe(true);
  });
  it('botun kendi grubu genel grubun önündedir; birden çok ad aynı kuralları paylaşır', () => {
    expect(robotsAllows(txt, 'Mozilla/5.0 (compatible; GPTBot/1.2)', '/yazilar/a')).toMatchObject({ allowed: false, group: 'gptbot' });
    expect(robotsAllows(txt, 'ClaudeBot', '/').allowed).toBe(false);
    // Kendi grubu olan bot genel gruptaki yasaklara bağlı değildir.
    expect(robotsAllows(txt, 'Googlebot-Image', '/admin')).toMatchObject({ allowed: true, group: 'googlebot-image' });
    expect(robotsAllows(txt, 'Googlebot-Image', '/ozel/a').allowed).toBe(false);
  });
  it('boş dosyada ve boş Disallow satırında her şey serbesttir', () => {
    expect(robotsAllows('', 'Googlebot', '/a').allowed).toBe(true);
    expect(robotsAllows('User-agent: *\nDisallow:', 'Googlebot', '/a').allowed).toBe(true);
  });
});

describe('adres denetçisi: sayfa ayrıştırma', () => {
  const html = `<!doctype html><html lang="tr"><head><title>Ba&#39;şlık &amp; Site</title>
    <meta name="description" content="Kısa açıklama">
    <meta content="noindex, follow" name="robots">
    <link rel="canonical" href="https://x.test/yazilar/a">
    <link rel="alternate" hreflang="en" href="https://x.test/en/posts/a"><link rel="alternate" type="application/rss+xml" href="/rss.xml">
    <meta property="og:title" content="Kart"><meta property="og:image" content="https://x.test/og/a.png">
    <script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"BlogPosting","author":{"@type":"Person","name":"A"}},{"@type":"BreadcrumbList"}]}</script>
    </head><body><script>var x = "<h1>sahte</h1>";</script><h1 class="t">Asıl <em>başlık</em></h1></body></html>`;
  it('arama motorunun okuduğu alanları çıkarır', () => {
    const f = parsePage(html);
    expect(f.lang).toBe('tr');
    expect(f.title).toBe("Ba'şlık & Site");
    expect(f.description).toBe('Kısa açıklama');
    expect(f.robots).toBe('noindex, follow');
    expect(f.canonical).toBe('https://x.test/yazilar/a');
    expect(f.alternates).toEqual([{ lang: 'en', href: 'https://x.test/en/posts/a' }]);
    expect(f.h1).toEqual(['Asıl başlık']);
    expect(f.og).toMatchObject({ title: 'Kart', image: 'https://x.test/og/a.png', description: null });
    expect(f.schemaTypes).toEqual(['BlogPosting', 'Person', 'BreadcrumbList']);
  });
  it('eksik alanları null bırakır', () => {
    const f = parsePage('<html><head></head><body></body></html>');
    expect([f.title, f.description, f.robots, f.canonical, f.lang]).toEqual([null, null, null, null, null]);
    expect(f.h1).toEqual([]);
  });
  it('yalnızca sitenin kendi adresini kabul eder', () => {
    expect(ownAddress('/yazilar/a?x=1', 'https://x.test')).toBe('/yazilar/a?x=1');
    expect(ownAddress('https://www.x.test/yazilar/%C3%A7ay#b', 'https://x.test')).toBe('/yazilar/çay');
    expect(ownAddress('yazilar/a', 'https://x.test')).toBe('/yazilar/a');
    expect(ownAddress('https://baska.test/a', 'https://x.test')).toBeNull();
    expect(ownAddress('//baska.test/a', 'https://x.test')).toBeNull();
    expect(ownAddress('  ', 'https://x.test')).toBeNull();
  });
});
