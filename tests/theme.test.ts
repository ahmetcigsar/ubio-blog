// Temalara açılan adlar (src/lib/theme.ts) bir sözdür: değişken ya da sınıf silinirse yüklenen temalar bozulur.
import { globSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { THEME_CLASSES, THEME_COLORS, THEME_FIXED_COLORS, THEME_VALUES } from '../src/lib/theme';

const bare = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const sheets = ['tokens', 'common', 'global', 'prose'].map((n) => `src/styles/${n}.css`);
const css = sheets.map((f) => bare(readFileSync(f, 'utf8'))).join('\n');
const pages = [...globSync('src/views/*.astro'), ...globSync('src/components/*.astro'), ...globSync('src/components/home/*.astro'), ...globSync('src/layouts/{Base,Document,Frame}.astro')];
/** `--ad: değer;` tanımlarının tümü, dosyadaki sırayla. */
const values = (name: string) => [...css.matchAll(new RegExp(`(?<![\\w-])--${name}:\\s*([^;]+);`, 'g'))].map((m) => m[1]!.trim());

describe('tema', () => {
  it('renkler tokens.css ile aynıdır; eski tarayıcı yedeği de aynı değerleri taşır', () => {
    for (const [name, [light, dark]] of Object.entries(THEME_COLORS)) {
      const found = values(name);
      expect(found, name).toHaveLength(4);
      expect(found, name).toContain(`light-dark(${light}, ${dark})`);
      // Yedek: açık, sistem koyu, elle seçilmiş koyu.
      expect(found.filter((v) => !v.startsWith('light-dark(')), name).toEqual([light, dark, dark]);
    }
  });

  it('diğer değişkenler tanımlıdır ve kullanılır', () => {
    const all = css + pages.map((f) => readFileSync(f, 'utf8')).join('\n');
    for (const name of [...THEME_FIXED_COLORS, ...THEME_VALUES]) {
      expect(values(name).length, name).toBeGreaterThan(0);
      expect(all.includes(`var(--${name})`), `${name} kullanılmıyor`).toBe(true);
    }
  });

  it('sınıflar sayfalarda durur', () => {
    const markup = pages.map((f) => readFileSync(f, 'utf8').replace(/<style[\s\S]*?<\/style>/g, '')).join('\n');
    for (const name of THEME_CLASSES) {
      const used = new RegExp(`class(?:Name)?(?::list)?=(?:"[^"]*|\\{[^}]*)(?<![\\w-])${name}(?![\\w-])`);
      expect(used.test(markup), `.${name} hiçbir sayfada yok`).toBe(true);
    }
  });

  it('ziyaretçi sayfalarında sabit renk yoktur', () => {
    // Temadan bağımsız kalanlar: plak ve kitap gibi nesneler, pencere arkası karartma, büyütülmüş görsel, yönetici rozeti.
    const ALLOWED = /\.disc\b|\.read |::backdrop|dialog\.zoom|\.admin-bakim/;
    const COLOR = /#[0-9a-f]{3,8}\b|\b(?:rgb|hsl)a?\(|\b(?:white|black)\b(?!-)/i;
    const found: string[] = [];
    const scan = (file: string, text: string) => {
      for (const [, selector, body] of bare(text).matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        if (ALLOWED.test(selector!)) continue;
        for (const d of body!.split(';').map((x) => x.trim())) {
          // Değişken tanımları rengin asıl yeridir; maskelerde renk yalnızca saydamlık demektir.
          if (/^(--|(-webkit-)?mask)/.test(d) || !COLOR.test(d)) continue;
          found.push(`${file}: ${selector!.trim()} { ${d} }`);
        }
      }
    };
    for (const f of sheets) scan(f, bare(readFileSync(f, 'utf8')));
    scan('src/styles/home.css', readFileSync('src/styles/home.css', 'utf8'));
    for (const f of pages) for (const [, text] of readFileSync(f, 'utf8').matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)) if (!text!.includes('${')) scan(f, text!);
    expect(found).toEqual([]);
  });
});

describe('yazı tipi dosyaları', () => {
  it('"ı" ana latin dosyasından gelir: Türkçe alt kümesinde bu harf yoktur', () => {
    for (const file of ['src/styles/fonts.css', 'src/lib/server/maintenance-page.ts']) {
      const ranges = [...readFileSync(file, 'utf8').matchAll(/unicode-range:([^;}]+)/g)].map((m) => m[1]!);
      const withI = ranges.filter((r) => r.includes('U+0131') || r.includes('U+0130-0131'));
      expect(withI, file).toHaveLength(1);
      expect(withI[0], file).toContain('U+0000-00FF');
    }
  });
});

describe('sağdan sola düzen', () => {
  it('yön gösteren simgelerin hepsi çevrilir', () => {
    const rule = css.match(/\[dir='rtl'\] :is\((.+)\) \{ scale: -1 1; \}/)?.[1] ?? '';
    for (const s of ['.arrow svg', '.go svg', '.back-link svg', '.pager-btn svg', '.tile-h', '.sheet-row .nav-ic:last-child', '.foot-fold > summary .nav-ic']) expect(rule, s).toContain(s);
  });
});
