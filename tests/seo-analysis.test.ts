// Yazı ve kayıt SEO analizi: isteğe bağlı odak kelime, okunabilirlik; 404 önerisi ve yönlendirme CSV'si.
import { describe, expect, it } from 'vitest';
import { analyzeItemSeo, analyzeSeo, readabilityStats, type SeoInput } from '../src/lib/seo-analysis';
import { parseRedirectCsv, suggestTarget } from '../src/lib/seo-rules';

const base: SeoInput = {
  locale: 'tr', siteName: 'Ahmet', host: 'ahmet.bio', keyword: '', title: 'Sinemaya dair kısa bir not', seoTitle: '', seoDescription: '',
  excerpt: '', slug: 'sinemaya-dair', path: '/yazilar/sinemaya-dair', body: 'Kısa bir metin. '.repeat(40), tags: ['sinema'], cover: null,
};
const ids = (r: ReturnType<typeof analyzeSeo>) => r.groups.flatMap((g) => g.checks.map((c) => c.id));

describe('analyzeSeo: odak kelime isteğe bağlı', () => {
  it('kelime yoksa kelime denetimleri listeden ve puandan çıkar', () => {
    const r = analyzeSeo(base);
    expect(ids(r)).not.toContain('kw-title');
    expect(ids(r)).not.toContain('density');
    const kwSet = r.groups[0]!.checks.find((c) => c.id === 'kw-set')!;
    expect(kwSet.weight).toBe(0);
    expect(kwSet.status).toBe('ok');
  });

  it('kelime yazılınca denetimler geri gelir ve eksikler puanı düşürür', () => {
    const without = analyzeSeo(base);
    const withKw = analyzeSeo({ ...base, keyword: 'kuantum fiziği' });
    expect(ids(withKw)).toContain('kw-title');
    expect(withKw.score).toBeLessThan(without.score);
  });
});

describe('analyzeSeo: kısa metin', () => {
  it('boş yazı zayıf puan alır; kısa metinde anlamı olmayan denetimler sayılmaz', () => {
    const empty = analyzeSeo({ ...base, title: '', body: '', tags: [] });
    expect(empty.score).toBeLessThan(50);
    for (const id of ['sentences', 'headings', 'paragraphs', 'geo-intro', 'geo-questions', 'geo-facts', 'geo-structure']) expect(ids(empty)).not.toContain(id);
    expect(empty.groups.flatMap((g) => g.checks).find((c) => c.id === 'social-title')!.status).toBe('bad');
  });

  it('metin uzadıkça denetimler geri gelir', () => {
    const long = analyzeSeo({ ...base, body: 'Kısa bir metin burada duruyor. '.repeat(120) });
    for (const id of ['sentences', 'headings', 'geo-intro', 'geo-questions', 'geo-structure']) expect(ids(long)).toContain(id);
  });
});

describe('okunabilirlik', () => {
  it('Ateşman puanı kısa cümlelerde yüksek, uzun cümlelerde düşük', () => {
    const easy = readabilityStats('Kedi geldi. Su içti. Gitti. Yine geldi. Uyudu.', 'tr');
    const hard = readabilityStats(`${'Değerlendirilmesi gerekebilecek karmaşıklaştırılmış önermelerin '.repeat(8)}sonuçlandırılmasıdır.`, 'tr');
    expect(easy.atesman!).toBeGreaterThan(70);
    expect(hard.atesman!).toBeLessThan(30);
    expect(hard.longShare).toBe(1);
  });

  it('Türkçe yazıda Ateşman denetimi eklenir, diğer dillerde eklenmez', () => {
    expect(ids(analyzeSeo(base))).toContain('atesman');
    expect(ids(analyzeSeo({ ...base, locale: 'en' }))).not.toContain('atesman');
  });
});

describe('analyzeItemSeo', () => {
  const item = { kind: 'record' as const, locale: 'tr', serpTitle: 'Stalker (1979) — İzlediklerim — Ahmet', description: '', customDescription: false, text: '', image: true, noindex: false };
  it('notsuz kayıt zayıf, notlu kayıt güçlü çıkar', () => {
    const bare = analyzeItemSeo(item);
    const noted = analyzeItemSeo({ ...item, text: 'Tarkovski’nin bu filmi üzerine düşünceler. '.repeat(12), description: 'Bir filme dair kısa bir not ve neden yeniden izlediğim üzerine birkaç cümle.', customDescription: true });
    expect(bare.groups[0]!.checks.find((c) => c.id === 'note')!.status).toBe('bad');
    expect(noted.score).toBeGreaterThan(bare.score);
  });
  it('listede öğe sayısı ve giriş metni denetlenir', () => {
    const r = analyzeItemSeo({ ...item, kind: 'list', items: 2 });
    expect(r.groups[0]!.checks.map((c) => c.id)).toEqual(expect.arrayContaining(['intro', 'items']));
  });
});

describe('suggestTarget (404 önerisi)', () => {
  const pages = ['/yazilar/sinemaya-dair-notlar', '/yazilar/kitap-okumak', '/izlediklerim/stalker-1979', '/hakkimda'];
  it('yazım hatalı ya da kısalmış adrese en yakın sayfayı önerir', () => {
    expect(suggestTarget('/yazilar/sinemaya-dair-notar', pages)).toBe('/yazilar/sinemaya-dair-notlar');
    expect(suggestTarget('/izlediklerim/stalker', pages)).toBe('/izlediklerim/stalker-1979');
  });
  it('benzeri yoksa öneri vermez', () => {
    expect(suggestTarget('/wp-login.php', pages)).toBeNull();
    expect(suggestTarget('/yazilar/tamamen-baska-bir-konu', pages)).toBeNull();
  });
});

describe('parseRedirectCsv', () => {
  it('başlığı atlar, ayracı tanır, tırnaklı alanı ve boş türü okur', () => {
    expect(parseRedirectCsv('kaynak;hedef;tur\n/eski;/yeni;302\n"/a,b";/c;\n')).toEqual([
      { from: '/eski', to: '/yeni', code: '302' },
      { from: '/a,b', to: '/c', code: '301' },
    ]);
    expect(parseRedirectCsv('/x\t\t410')).toEqual([{ from: '/x', to: '', code: '410' }]);
  });
});
