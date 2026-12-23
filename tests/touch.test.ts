// Dokunma ve taşma kuralları (AGENTS.md → Design rules): telefonda her düğme en az 40 piksel, geniş bir tablo ya da çizelge
// sayfayı yana kaydırmaz, listeler ve bölümler ortak parçalardan kurulur. Kaynak üzerinden denetlenir; tarayıcı gerekmez.
import { globSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (f: string) => readFileSync(f, 'utf8');
const css = read('src/styles/admin.css');
const files = globSync(['src/components/admin/**/*.{tsx,astro}', 'src/pages/admin/**/*.astro', 'src/layouts/Admin.astro']);
const px = (rem: string) => Number(rem) * 16;

/** data-kucuk kullanabilen dosyalar: Medya'da seçim işareti küçüktür, çünkü görselin tamamı da dokununca seçilir. */
const SMALL_ALLOWED = ['src/components/admin/gorseller/AssetGrid.tsx'];

/** Dokunmatikte 40 pikselin altında bırakılan yükseklik: pointer-coarse:h-9 gibi. */
const tooSmall = (text: string) => [...text.matchAll(/pointer-coarse:(?:min-)?(?:h|size)-(\d+(?:\.\d+)?)(?![\w./])/g)].filter((m) => Number(m[1]) * 4 < 40).map((m) => m[0]);

/** Telefona sığmayan en küçük genişlik (22rem = 352 piksel); kırılma noktası ya da yana kayan bir kap olmadan. */
const tooWide = (text: string) => {
  const lines = text.split('\n');
  return lines.flatMap((line, i) =>
    [...line.matchAll(/(?<![\w:-])min-w-\[(\d+(?:\.\d+)?)rem\]/g)]
      .filter((m) => px(m[1]!) > 352 && !/overflow-x-auto/.test(`${lines[i - 2] ?? ''}${lines[i - 1] ?? ''}${line}`))
      .map((m) => m[0]));
};

describe('dokunma alanları', () => {
  it('ortak stil küçük düğmeleri dokunmatikte 40 piksele çıkarır', () => {
    const rule = css.match(/:is\(button, a, summary, \[role='button'\]\):not\(\[data-kucuk\]\):is\(([^)]*)\)\s*\{\s*min-height:\s*([\d.]+)rem/);
    expect(rule, 'admin.css içindeki dokunma kuralı bulunamadı').toBeTruthy();
    for (const c of ['.h-5', '.h-6', '.h-7', '.h-8', '.h-9', '.size-5', '.size-6', '.size-7', '.size-8', '.size-9']) expect(rule![1]).toContain(c);
    expect(px(rule![2]!)).toBeGreaterThanOrEqual(40);
  });

  it('sekme, süzgeç ve düğme sınıfları dokunmatikte en az 40 pikseldir', () => {
    for (const name of ['.btn.small', '.tabs button', '.seg label', '.filters a']) {
      const body = css.split('\n').find((l) => l.trim().startsWith(`${name} {`));
      expect(Number(body?.match(/pointer-coarse:h-(\d+)/)?.[1] ?? 0) * 4, name).toBeGreaterThanOrEqual(40);
    }
  });

  it('hiçbir bileşen dokunmatikte 40 pikselin altına inmez', () => {
    expect(tooSmall('pointer-coarse:h-9 pointer-coarse:h-10 pointer-coarse:size-5')).toEqual(['pointer-coarse:h-9', 'pointer-coarse:size-5']);
    // Onay kutusu, anahtar ve simge gibi kendisi dokunma alanı olmayan parçalar sayılmaz: düğme ve bağlantılara bakılır.
    const bad = files.flatMap((f) => [...read(f).matchAll(/<(?:button|a|summary|Button)\b[^>]*>/g)].flatMap((m) => tooSmall(m[0]).map((x) => `${f}: ${x}`)));
    expect(bad).toEqual([]);
  });

  it('data-kucuk yalnızca bilinen yerlerde kullanılır', () => {
    expect(files.filter((f) => /\bdata-kucuk\b/.test(read(f)) && !SMALL_ALLOWED.includes(f))).toEqual([]);
  });
});

describe('telefonda taşma', () => {
  it('geniş içerik yana kayan bir kabın içindedir ya da yalnızca geniş ekranda geniştir', () => {
    expect(tooWide('<table class="min-w-[56rem]">')).toEqual(['min-w-[56rem]']);
    expect(tooWide('<div class="overflow-x-auto">\n<table class="min-w-[56rem]">')).toEqual([]);
    expect(tooWide('<table class="md:min-w-[56rem]">')).toEqual([]);
    expect(files.flatMap((f) => tooWide(read(f)).map((x) => `${f}: ${x}`))).toEqual([]);
  });

  it('toplu SEO düzenleme telefonda karttır', () => {
    const bulk = read('src/components/admin/seo/Bulk.astro');
    expect(bulk.match(/<table /g)?.length).toBe(bulk.match(/<table class="kart-tablo /g)?.length);
  });
});

describe('ortak düzen', () => {
  it('listeler aynı arama ve süzgeç satırını kullanır', () => {
    for (const f of ['post/PostList', 'pages/PageList', 'gorseller/AssetLibrary', 'downloads/DownloadManager', 'inbox/Inbox']) expect(read(`src/components/admin/${f}.tsx`), f).toContain('<ListBar');
  });

  it('bölümlü sayfalar aynı bölüm gezinmesini kullanır', () => {
    for (const f of ['site', 'appearance', 'seo', 'system', 'subscribers']) expect(read(`src/pages/admin/${f}.astro`), f).toContain('<Sections');
  });

  it('yazı ve sayfa düzenleyicileri aynı ayar bölmesini kullanır', () => {
    for (const f of ['post/PostEditor', 'pages/PageEditor']) expect(read(`src/components/admin/${f}.tsx`), f).toContain('<EditorSettings');
  });
});
