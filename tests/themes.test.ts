// Stil temaları: paketin denetimi, kaydı ve siteye giden CSS. Paketi yabancılar hazırlar; kötü niyetli örnekler de buradadır.
import { globSync, readdirSync, readFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import { setSetting } from '@/lib/server/content';
import { ownAccent } from '@/lib/server/site-settings';
import { checkCss, hexOf, isSafeValue, variablesCss } from '@/lib/server/theme-css';
import { activateTheme, activeThemeId, deleteTheme, installTheme, listThemes, readTheme, siteTheme, THEME_LIMITS, themeFile } from '@/lib/server/themes';
import { zip } from '@/lib/server/zip';
import { HOME_BLOCKS, HOME_SIZES, HOME_STYLES, THEME_CLASSES, THEME_COLORS, THEME_FIXED_COLORS, THEME_VALUES } from '@/lib/theme';

const WEBP = Buffer.from('RIFF\x24\0\0\0WEBPVP8 ', 'latin1');
const WOFF2 = Buffer.from('wOF2\0\x01\0\0', 'latin1');
const base = { format: 1, id: 'orman', name: 'Orman', version: '1.0', author: 'Deneme' };
const pack = (manifest: object = {}, files: Record<string, string | Buffer> = {}) =>
  zip([{ name: 'theme.json', data: JSON.stringify({ ...base, ...manifest }) }, ...Object.entries(files).map(([name, data]) => ({ name, data }))]);

/** Without the code themes that come with the software. */
const uploaded = () => listThemes().filter((t) => !t.builtIn);

afterEach(() => {
  activateTheme(null);
  for (const t of uploaded()) deleteTheme(t.id);
});

describe('tema paketi', () => {
  it('geçerli paketi okur; klasörle sıkıştırılmış olabilir, README saklanmaz', () => {
    const files = { 'orman/theme.json': JSON.stringify({ ...base, colors: { bg: ['#def', '#010'], 'code-bg': '#111' }, values: { r: '4px' } }), 'orman/theme.css': '.tile { background: url(images/a.webp) }', 'orman/images/a.webp': WEBP, 'orman/README.md': 'x' };
    const t = readTheme(zip(Object.entries(files).map(([name, data]) => ({ name, data }))));
    expect(t.files.map((f) => [f.name, f.type])).toEqual([['images/a.webp', 'image/webp']]);
    expect(t.css).toContain(':root{--bg:light-dark(#def,#010);--code-bg:#111;--r:4px}');
    expect(t.css).toContain("html:root{--bg:#def;--code-bg:#111}");
    expect(t.css.endsWith('.tile { background: url(images/a.webp) }')).toBe(true);
  });

  it.each<[string, Record<string, string | Buffer>]>([
    ['betik', { 'fx.js': 'alert(1)' }],
    ['sayfa', { 'index.html': '<p>' }],
    ['SVG', { 'images/a.svg': '<svg/>' }],
    ['klasör dışına çıkan ad', { 'images\\..\\a.webp': WEBP }],
    ['alt klasör', { 'images/x/a.webp': WEBP }],
    ['görsel kılığında sayfa', { 'images/a.webp': '<!doctype html><script>alert(1)</script>' }],
    ['uzantısı başka türde dosya', { 'images/a.png': WEBP }],
    ['yazı tipi kılığında görsel', { 'fonts/a.woff2': WEBP }],
    ['sınırı aşan dosya', { 'images/a.webp': Buffer.concat([WEBP, Buffer.alloc(THEME_LIMITS.file)]) }],
    ['sınırı aşan CSS', { 'theme.css': ' '.repeat(THEME_LIMITS.css + 1) }],
    ['metin olmayan CSS', { 'theme.css': Buffer.from([0xff, 0xfe, 0x00]) }],
  ])('%s reddedilir', (_, files) => expect(() => readTheme(pack({}, files))).toThrow());

  it('gizli ve klasör dışına çıkan yollar yok sayılır', () => {
    expect(readTheme(pack({}, { '../a.webp': WEBP, 'images/../../a.webp': WEBP, '.DS_Store': 'x' })).files).toEqual([]);
  });

  it('zip bombası ve bozuk arşiv açılmaz', () => {
    const bomb = pack({}, { 'images/a.webp': Buffer.alloc(80 * 1024 * 1024) });
    expect(bomb.length).toBeLessThan(THEME_LIMITS.zip);
    expect(() => readTheme(bomb)).toThrow(/ZIP/);
    expect(() => readTheme(deflateRawSync('x'))).toThrow(/ZIP/);
    const broken = pack();
    broken.writeUInt32LE(0xfffffff0, broken.length - 6);
    expect(() => readTheme(broken)).toThrow(/ZIP/);
  });

  it.each([
    [{ format: 3 }], [{ format: undefined }], [{ id: '../x' }], [{ id: '' }], [{ name: '' }], [{ name: 5 }], [{ version: 'yeni' }], [{ url: 'javascript:alert(1)' }],
    [{ colors: { zemin: '#fff' } }], [{ colors: { constructor: '#fff' } }], [{ colors: { bg: 'red;}body{display:none' } }], [{ colors: { bg: ['#fff'] } }], [{ colors: { bg: 'url(https://kotu.test)' } }],
    [{ values: { sheen: 'none' } }], [{ values: { r: '4px;--bg:red' } }], [{ values: { font: '"Ad' } }], [{ values: 'x' }],
  ])('geçersiz theme.json reddedilir: %j', (m) => expect(() => readTheme(pack(m))).toThrow());

  it('ana sayfa düzenini okur; yazılmayan alanlar varsayılanı alır', () => {
    const home = (v: unknown, format = 2) => readTheme(pack({ format, home: v })).manifest.home;
    expect(home([{ block: 'lead', size: 'two-thirds' }, { block: 'topic', style: 'cards', count: 3 }, { block: 'topic' }])).toEqual([
      { block: 'lead', size: 'two-thirds', style: 'list', count: 4 },
      { block: 'topic', size: 'full', style: 'cards', count: 3 },
      { block: 'topic', size: 'full', style: 'list', count: 4 },
    ]);
    expect(readTheme(pack({ format: 2 })).manifest.home).toBeUndefined();
    expect(() => home([{ block: 'lead' }], 1)).toThrow(/format/);
    for (const [bad, at] of [
      [[], 'home'], [{}, 'home'], [Array(13).fill({ block: 'posts' }), 'home'], [['lead'], 'home[0]'], [[{ block: 'lead' }, { block: 'html' }], 'home[1].block'], [[{ block: 'posts', size: 'constructor' }], 'home[0].size'],
      [[{ block: 'posts', style: 'x' }], 'home[0].style'], [[{ block: 'posts', count: 0 }], 'home[0].count'], [[{ block: 'posts', count: '4' }], 'home[0].count'], [[{ block: 'lead', count: 2 }], 'home[0].count'],
      [[{ block: 'posts', html: '<b>' }], 'home[0].html'], [[{ block: 'year' }, { block: 'year' }], 'year'],
    ] as const) expect(() => home(bad), JSON.stringify(bad)).toThrow(at);
  });

  it('okunması zor renkleri bildirir, yüklemeyi engellemez', () => {
    expect(readTheme(pack({ colors: { ink: ['#111111', '#222222'] } })).warnings).toEqual([expect.stringContaining('Koyu görünüm'), expect.stringContaining('Koyu görünüm')]);
    expect(readTheme(pack()).warnings).toEqual([]);
    expect(hexOf('#AbC')).toBe('#aabbcc');
    expect(hexOf('rgb(0 0 0 / 0.5)')).toBeNull();
  });
});

describe('tema CSS’i', () => {
  const files = new Set(['images/a.webp', 'fonts/a.woff2']);
  it.each([
    '@font-face { font-family: "A"; src: local("A"), url("fonts/a.woff2") format("woff2") }',
    '.a { background: url(./images/a.webp) } /* https://ornek.com */',
    '@media (width > 40rem) { .tile:hover { color: oklch(0.7 0.1 200) } }',
    '.tile::before { content: "https://ornek.com url(x)" }',
    '.tile { & h2 { color: red } }',
    '@view-transition { navigation: auto }',
    '@position-try --alt { inset-area: bottom }',
    '@font-palette-values --koyu { font-family: "A"; base-palette: 1 }',
  ])('izin verilir: %s', (css) => expect(() => checkCss(css, files)).not.toThrow());

  it.each([
    '.a { background: url(https://kotu.test/x.png) }',
    '.a { background: url("//kotu.test/x.png") }',
    '.a { background: URL( "https://kotu.test/x.png" ) }',
    '.a { background: \\75 rl(https://kotu.test/x.png) }',
    '.a { background: \\000075\\000072\\00006c("https://kotu.test") }',
    '.a { background: url(/**/"https://kotu.test") }',
    '.a { background: url(\\68ttps://kotu.test) }',
    '.a { background: url(/api/admin/x) }',
    '.a { background: url(../../../api) }',
    '.a { background: url(images/yok.webp) }',
    '.a { background: url(data:image/svg+xml,x) }',
    '.a { background: url() }',
    '.a { background: image-set("https://kotu.test" 1x) }',
    '.a { --u: "https://kotu.test"; background: -webkit-im\\61ge-set(var(--u) 1x) }',
    '.a { background: src("https://kotu.test") }',
    '@import "https://kotu.test/x.css";',
    '@\\69mport "https://kotu.test/x.css";',
    '@IMPORT url(images/a.webp);',
    '@namespace "https://kotu.test";',
    '.a { background: url(https://kotu.test/ x) }',
    '.a { content: "kapanmamış\n}',
  ])('reddedilir: %s', (css) => expect(() => checkCss(css, files)).toThrow(/theme\.css/));

  it('hatada satır numarası vardır', () => expect(() => checkCss('.a {\n color: red;\n background: url(https://kotu.test)\n}', files)).toThrow(/3\. satır/));

  it('değer bildirimin dışına çıkamaz', () => {
    for (const ok of ['4px', 'clamp(1rem, 2vw, 2rem)', '"Ad Soyad", ui-sans-serif, sans-serif', '0 1px 2px rgb(0 0 0 / 0.2)', 'cubic-bezier(0.2, 0.8, 0.2, 1)', 'var(--r)']) expect(isSafeValue(ok), ok).toBe(true);
    for (const bad of ['', '4px;', 'a}b', '{', 'x !important', '"açık', 'x\\', '"a\\"', 'f(', ')', '/* x', 'url(images/a.webp)', 'src("x")', '</style>;']) expect(isSafeValue(bad), bad).toBe(false);
  });

  it('değişken yoksa CSS de yoktur', () => expect(variablesCss({}, {})).toBe(''));
});

describe('yüklü temalar', () => {
  it('yüklenir, etkinleşir, güncellenir ve silinir', () => {
    expect(siteTheme()).toBeNull();
    const first = installTheme(pack({ colors: { bg: ['#ffffff', '#000000'] } }, { 'preview.webp': WEBP, 'fonts/a.woff2': WOFF2 }));
    expect(first).toMatchObject({ replaced: false, manifest: { id: 'orman' } });
    expect(siteTheme()).toBeNull();

    activateTheme('orman');
    const theme = siteTheme()!;
    expect(theme).toMatchObject({ id: 'orman', bg: ['#ffffff', '#000000'], ownFont: false });
    const [, , , hash] = theme.css!.split('/');
    expect(uploaded()).toEqual([expect.objectContaining({ id: 'orman', active: true, preview: `/theme-files/orman/${hash}/preview.webp` })]);
    expect(themeFile('orman', hash!, 'fonts/a.woff2')).toMatchObject({ type: 'font/woff2', current: true });
    expect(themeFile('orman', hash!, 'theme.json')).toBeNull();
    expect(() => deleteTheme('orman')).toThrow();

    // Aynı kimlikle yeni sürüm: eski dosyalar kalmaz, adres değişir, eski adres kısa süreliğine yanıt verir.
    expect(installTheme(pack({ version: '2' }, { 'theme.css': '.tile{color:red}' }))).toMatchObject({ replaced: true });
    expect(siteTheme()!.css).not.toBe(theme.css);
    expect(themeFile('orman', hash!, 'theme.css')).toMatchObject({ data: '.tile{color:red}', current: false });
    expect(themeFile('orman', hash!, 'fonts/a.woff2')).toBeNull();

    activateTheme(null);
    expect(activeThemeId()).toBeNull();
    deleteTheme('orman');
    expect(uploaded()).toEqual([]);
  });

  it('yüklü olmayan tema etkinleşmez; kaydı silinmiş tema siteyi bozmaz', () => {
    expect(() => activateTheme('yok')).toThrow();
    setSetting('activeTheme', 'yok');
    expect(siteTheme()).toBeNull();
  });

  it('özel vurgu rengi temanın zeminine göre okunaklı kalır', () => {
    const plain = ownAccent('#3654f5');
    installTheme(pack({ colors: { bg: '#101418' } }));
    activateTheme('orman');
    // Açık düzende de koyu zemin: ton koyulaşmaz, açılır.
    expect(parseInt(ownAccent('#3654f5').light.slice(5), 16)).toBeGreaterThanOrEqual(parseInt(plain.light.slice(5), 16));
    expect(ownAccent('#222222').light).not.toBe('#000000');
  });
});

describe('depodaki temalar', () => {
  for (const dir of readdirSync('themes')) {
    it(`${dir} kurulabilir`, () => {
      const files = globSync('**/*.*', { cwd: `themes/${dir}` }).map((name) => ({ name, data: readFileSync(`themes/${dir}/${name}`) }));
      const t = readTheme(zip(files));
      expect(t.manifest.id).toBe(dir);
    });
  }

  it('kılavuz temalara açılan her adı anlatır', () => {
    const guide = readFileSync('docs/themes.md', 'utf8');
    const names = [...Object.keys(THEME_COLORS), ...HOME_BLOCKS, ...Object.keys(HOME_SIZES), ...HOME_STYLES, ...THEME_FIXED_COLORS, ...THEME_VALUES, ...THEME_CLASSES.map((c) => `.${c}`)];
    expect(names.filter((n) => !guide.includes(`\`${n}\``))).toEqual([]);
  });
});
