// Kod temaları (src/themes/*): her tema okunabilir, sayfa dosyaları sözleşmedeki adları taşır ve stilleri temanın çizmediği
// sayfalara sızmaz. Kılavuz: docs/code-themes.md.
import { existsSync, globSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

process.env.CODE_THEME_SAMPLES = '1';
const { CODE_PREFIX, codeThemeFiles } = await import('../src/lib/server/code-themes');
const { activateTheme, activeThemeId, deleteTheme, listThemes, readCodeTheme, siteTheme } = await import('../src/lib/server/themes');
const { FRAME_FILES, VIEW_FILES } = await import('../src/lib/theme-views');

const dirs = globSync('src/themes/*/').map((d) => d.split('/').at(-1)!);
const guide = readFileSync('docs/code-themes.md', 'utf8');

/** Temanın başka sayfalara sızan stilleri: derleyici bunları kapsamaz ve etkin olmasa da sayfaya bağlar. */
const leaks = (source: string) => [
  ...[...source.matchAll(/^\s*import\s+(?:[\w*{}\s,]+\s+from\s+)?['"]([^'"]+\.(?:css|scss|sass|less))['"]/gm)].map((m) => m[0].trim()),
  ...[...source.matchAll(/<style\b[^>]*\bis:global\b[^>]*>/g)].map((m) => m[0]),
  ...[...source.matchAll(/<style\b(?![^>]*\bis:inline\b)[^>]*>([\s\S]*?)<\/style>/g)].flatMap((m) => m[1]!.replace(/\/\*[\s\S]*?\*\//g, '').match(/(?:^|[{},;])\s*(?::root|:global\(|html|body)(?![\w-])[^{};]*\{/g) ?? []),
];

describe('kod temaları', () => {
  it('sızıntı denetimi yalnızca genel stilleri yakalar', () => {
    for (const bad of ["import './x.css';", '<style is:global>.a{}</style>', '<style>:root { --a: 1 }</style>', '<style>.a{} body { margin: 0 }</style>', '<style>:global(.x) { color: red }</style>']) expect(leaks(bad), bad).not.toEqual([]);
    for (const ok of ["import url from './x.css?url';", '<style>.a { color: red } .body { margin: 0 } .a :global(b) { color: red }</style>', '<style is:inline>:root{}</style>']) expect(leaks(ok), ok).toEqual([]);
  });

  for (const dir of dirs) {
    it(`${dir}: okunur, çerçevesi vardır ve dosyaları tanınır`, () => {
      const files = codeThemeFiles().find((t) => t.dir === dir);
      expect(dir).toMatch(/^_?[a-z0-9-]+$/);
      expect(files, 'theme.json yok').toBeTruthy();
      expect(readCodeTheme(files!).name).toBeTruthy();
      expect(existsSync(`src/themes/${dir}/Layout.astro`)).toBe(true);
      // Atlama bağlantısı ve betikler sayfanın gövdesini bu kimlikle bulur.
      expect(readFileSync(`src/themes/${dir}/Layout.astro`, 'utf8')).toContain('id="icerik"');
      const known = new Set<string>([...Object.values(VIEW_FILES), ...FRAME_FILES].map((n) => `${n}.astro`));
      expect(globSync('*.astro', { cwd: `src/themes/${dir}` }).filter((f) => !known.has(f)), 'parçalar alt klasörde durur').toEqual([]);
      expect(globSync(`src/themes/${dir}/**/*.astro`).flatMap((f) => leaks(readFileSync(f, 'utf8')).map((l) => `${f}: ${l}`))).toEqual([]);
    });
  }

  it('listelenir, etkinleşir ve silinemez', () => {
    const id = `${CODE_PREFIX}_starter`;
    expect(listThemes().find((t) => t.id === id)).toMatchObject({ name: 'Starter', builtIn: true, active: false });
    activateTheme(id);
    expect(activeThemeId()).toBe(id);
    expect(siteTheme()).toMatchObject({ id, bg: ['#ffffff', '#101010'], code: { dir: '_starter', siteCss: 'prose' } });
    expect(siteTheme()!.code!.vars).toContain('--bg:light-dark(#ffffff,#101010)');
    expect(() => deleteTheme(id)).toThrow();
    activateTheme(null);
    expect(() => activateTheme(`${CODE_PREFIX}yok`)).toThrow();
  });

  it('theme.json hataları alanın adını söyler', () => {
    const read = (manifest: Record<string, unknown>) => () => readCodeTheme({ dir: 'deneme', manifest: { name: 'D', version: '1', author: 'A', ...manifest }, css: null, preview: null });
    expect(read({})).not.toThrow();
    expect(read({ siteCss: 'yok' })).toThrow('siteCss');
    expect(read({ name: '' })).toThrow('name');
  });

  it('sitenin görünümleri stil dosyasını adresiyle bağlar', () => {
    // Doğrudan içe aktarılan CSS, kod temasının çizdiği sayfalara da yüklenirdi (bkz. layouts/Base.astro).
    const files = globSync(['src/views/*.astro', 'src/components/*.astro', 'src/components/home/*.astro', 'src/layouts/{Base,Document,Frame}.astro']);
    expect(files.length).toBeGreaterThan(40);
    expect(files.filter((f) => /^\s*import\s+['"][^'"]+\.css['"]/m.test(readFileSync(f, 'utf8')))).toEqual([]);
  });

  it('kılavuz her sayfayı ve dosyayı anlatır', () => {
    expect([...Object.values(VIEW_FILES), ...FRAME_FILES].filter((n) => !guide.includes(`\`${n}.astro\``))).toEqual([]);
  });
});
