// Panel metinlerinin denetimi: kaynaktaki her pt('…') metninin her dilde karşılığı vardır, kullanılmayan karşılık yoktur
// ve kodda Türkçe metin kalmamıştır. Eksik olunca dosyanın sonuna `"English": "çeviri"` eklemek yeterlidir (sıra önemsizdir).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fillText, pt, richParts, setPanelText } from '@/lib/pt';

const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : /\.(ts|tsx|astro)$/.test(e.name) ? [join(dir, e.name)] : []));
const files = walk('src').filter((f) => f !== join('src', 'lib', 'pt.ts'));
const keys = new Map<string, string>();
for (const f of files)
  for (const m of readFileSync(f, 'utf8').matchAll(/\bpt\('((?:[^'\\\n]|\\.)*)'/g)) keys.set(m[1]!.replace(/\\n/g, '\n').replace(/\\(.)/g, '$1'), f);

const catalogs = readdirSync('src/panel-text').map((f) => [f.replace('.json', ''), JSON.parse(readFileSync(join('src/panel-text', f), 'utf8')) as Record<string, string>] as const);
const vars = (s: string) => [...new Set([...s.matchAll(/\{(\w+)[|}]/g)].map((m) => m[1]))].sort();
const tags = (s: string) => [...s.matchAll(/<\/?\d+>/g)].map((m) => m[0]).sort();

describe('panel metinleri', () => {
  it('anahtarlar bulunur', () => expect(keys.size).toBeGreaterThan(2500));

  describe.each(catalogs)('%s', (locale, messages) => {
    it('eksik çeviri yok', () => expect([...keys.keys()].filter((k) => !messages[k])).toEqual([]));
    it('kullanılmayan çeviri yok', () => expect(Object.keys(messages).filter((k) => !keys.has(k))).toEqual([]));
    it('değişkenler ve etiketler aynıdır', () => {
      const wrong = Object.entries(messages).filter(([en, text]) => vars(text).some((v) => !vars(en).includes(v)) || vars(en).some((v) => !vars(text).includes(v)) || tags(en).join() !== tags(text).join());
      expect(wrong.map(([en]) => en)).toEqual([]);
    });
    it('çoğul biçimlerinin sayısı dile uyar', () => {
      // Tek biçim her dilde yazılabilir (sayıya göre değişmez); Arapçada altı, çoğulu olan diğer dillerde iki biçim.
      const allowed = [1, locale === 'ar' ? 6 : new Intl.PluralRules(locale).resolvedOptions().pluralCategories.length > 1 ? 2 : 1];
      const wrong = Object.values(messages).filter((text) => [...text.matchAll(/\{\w+\|([^{}]*)\}/g)].some((m) => !allowed.includes(m[1]!.split('|').length)));
      expect(wrong).toEqual([]);
    });
    it('baştaki ve sondaki boşluk korunur', () => {
      expect(Object.entries(messages).filter(([en, text]) => /^\s/.test(en) !== /^\s/.test(text) || /\s$/.test(en) !== /\s$/.test(text)).map(([en]) => en)).toEqual([]);
    });
  });

  it('kaynak metinler İngilizcedir', () => {
    expect([...keys.keys()].filter((k) => /[çğışöüÇĞİŞÖÜ]/.test(k.replace('Ateşman', '')))).toEqual([]);
  });

  it('panel sayfalarında ve bileşenlerinde Türkçe metin yok', () => {
    // İçeriğin dilindeki örnekler ve aramadaki harf çevirileri dışında.
    const allowed = /^(MarkdownPane\.tsx.*Başlık|SeoPanel\.tsx.*sinema salonu|site\.astro.*Yazılım|(?:highlight|quality)\.ts|\S+ (const (norm|fold) = .*)?s\.toLocaleLowerCase)/;
    const left: string[] = [];
    for (const f of files.filter((x) => /src\/(components\/admin|pages\/admin|pages\/api\/admin|layouts\/Admin)/.test(x.replaceAll('\\', '/')))) {
      const code = readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, ' '));
      code.split('\n').forEach((line, i) => {
        const text = line.replace(/(^|[\s;,{(])\/\/.*$/, '');
        const entry = `${f.split(/[\\/]/).at(-1)}:${i + 1} ${text.trim()}`;
        if (/[çğışöüÇĞİŞÖÜ]/.test(text) && !allowed.test(entry)) left.push(entry.slice(0, 160));
      });
    }
    expect(left).toEqual([]);
  });
});

describe('pt', () => {
  it('değişkenleri ve çoğulu doldurur', () => {
    expect(fillText('{n} {n|post|posts}', { n: 1 }, 'en')).toBe('1 post');
    expect(fillText('{n} {n|post|posts}', { n: '1,234' }, 'en')).toBe('1,234 posts');
    expect(fillText('{a}{b}', { a: 0, b: false }, 'en')).toBe('0');
    const ar = '{n|zero|one|two|few|many|other}';
    expect([0, 1, 2, 3, 11, 100].map((n) => fillText(ar, { n }, 'ar'))).toEqual(['zero', 'one', 'two', 'few', 'many', 'other']);
  });
  it('karşılığı olmayan metin İngilizce görünür, anlam eki gösterilmez', () => {
    setPanelText('tr', { Save: 'Kaydet' });
    expect([pt('Save'), pt('Light ##weight'), pt('{n} {n|post|posts}', { n: 2 })]).toEqual(['Kaydet', 'Light', '2 posts']);
  });
  it('öğeleri ayırır', () => {
    expect(richParts('See <0>Modules</0>.')).toEqual([{ tag: null, text: 'See ' }, { tag: 0, text: 'Modules' }, { tag: null, text: '.' }]);
  });
});
