// Siteyle gelen diller: çeviri dosyalarının bütünlüğü ve Latin dışı yazılarda adres, kelime sayısı ve tarih.
import { readdirSync, readFileSync } from 'node:fs';
import { IntlMessageFormat } from 'intl-messageformat';
import { describe, expect, it } from 'vitest';
import { formatDate, readingMinutes, slugify } from '../src/lib/format';
import { countWords, splitList } from '../src/lib/words';

type Nested = { [k: string]: string | Nested };
const flat = (o: Nested, p = ''): [string, string][] => Object.entries(o).flatMap(([k, v]) => (typeof v === 'string' ? [[p + k, v] as [string, string]] : flat(v, `${p}${k}.`)));
const codes = readdirSync('src/locales').map((f) => f.replace(/\.json$/, ''));
const load = (code: string) => Object.fromEntries(flat(JSON.parse(readFileSync(`src/locales/${code}.json`, 'utf8'))));
const en = load('en');

type Ast = ReturnType<IntlMessageFormat['getAst']>;
const parse = (message: string) => new IntlMessageFormat(message, 'en').getAst();
/** İletideki değişken adları (çoğul dallarının içindekiler dahil). Öğe türleri: 0 düz metin, 7 çoğuldaki # işareti. */
function variables(els: Ast, out = new Set<string>()) {
  for (const e of els) {
    if (e.type !== 0 && e.type !== 7) out.add((e as { value: string }).value);
    if ('options' in e) for (const o of Object.values(e.options)) variables(o.value, out);
  }
  return out;
}

describe('çeviri dosyaları', () => {
  it('siteyle gelen sekiz dil vardır ve hepsi yerleşik dil olarak tanınır', async () => {
    const { BUILTIN_LOCALES, allLanguages, dirOf } = await import('../src/lib/i18n');
    expect([...codes].sort()).toEqual(['ar', 'en', 'es', 'ja', 'ko', 'th', 'tr', 'zh-Hans']);
    expect([...BUILTIN_LOCALES].sort()).toEqual([...codes].sort());
    expect(allLanguages().map((l) => l.code).sort()).toEqual([...codes].sort());
    expect(dirOf('ar')).toBe('rtl');
    // Yeni diller kapalı gelir.
    expect(allLanguages().filter((l) => l.enabled).map((l) => l.code).sort()).toEqual(['en', 'tr']);
  });

  it.each(codes)('%s: bütün iletiler çevrilmiş, söz dizimi ve değişkenleri doğru', (code) => {
    const m = load(code);
    expect(Object.keys(m).sort()).toEqual(Object.keys(en).sort());
    for (const [k, v] of Object.entries(m)) {
      expect(v.trim(), k).not.toBe('');
      const extra = [...variables(parse(v))].filter((x) => !variables(parse(en[k]!)).has(x));
      expect(extra, k).toEqual([]);
      // Sayıya göre değişmeyen birimlerde {n} gerekmez; ad, adres gibi değişkenler düşürülemez.
      const lost = [...variables(parse(en[k]!))].filter((x) => x !== 'n' && !variables(parse(v)).has(x));
      expect(lost, k).toEqual([]);
    }
  });

  it.each(codes)('%s: adres sözcükleri yalın ve birbirinden farklı', (code) => {
    const routes = Object.entries(load(code)).filter(([k]) => k.startsWith('routes.') && k !== 'routes.page').map(([, v]) => v);
    for (const r of routes) expect(r).toMatch(/^[a-z0-9-]+$/);
    expect(new Set(routes).size).toBe(routes.length);
  });

  it('çoğul biçimler dilin kurallarına uyar', async () => {
    const { t } = await import('../src/lib/i18n');
    expect([1, 2, 5, 11, 100].map((n) => t('ar').searchCount({ n }))).toEqual(['نتيجة واحدة', 'نتيجتان', '5 نتائج', '11 نتيجة', '100 نتيجة']);
    expect([1, 2].map((n) => t('es').searchCount({ n }))).toEqual(['1 resultado', '2 resultados']);
    expect(t('zh-Hans').searchCount({ n: 3 })).toBe('3 条结果');
  });
});

describe('Latin dışı yazılar', () => {
  it('adres harfleri korunur, Latin adresler eskisi gibi kalır', () => {
    expect(slugify('Çalışırken Dinlediklerim: İlk Ağaç')).toBe('calisirken-dinlediklerim-ilk-agac');
    expect(slugify('Café déjà vu — ñandú & Straße')).toBe('cafe-deja-vu-nandu-strasse');
    expect(slugify('日本語のタイトル、ガギグ！')).toBe('日本語のタイトル-ガギグ');
    expect(slugify('좋은 글 2026')).toBe('좋은-글-2026');
    expect(slugify('مُقَدِّمة في السينما')).toBe('مقدمة-في-السينما');
    expect(slugify('หนังที่ดูแล้ว')).toBe('หนังที่ดูแล้ว');
    expect(slugify('我喜欢的电影')).toBe('我喜欢的电影');
    expect(slugify('!!! ???')).toBe('');
    for (const s of ['좋은-글', '日本語-ガ', 'مقدمة-في', 'calisirken-x']) expect(slugify(s)).toBe(s);
  });

  it('kelimeler boşluk olmadan da sayılır', () => {
    expect(countWords('Bir iki üç, dört.')).toBe(4);
    expect(countWords('')).toBe(0);
    expect(countWords('좋은 글 하나')).toBe(3);
    expect(countWords('我喜欢看电影')).toBeGreaterThan(2);
    expect(countWords('ฉันชอบดูหนัง')).toBeGreaterThan(2);
    expect(readingMinutes('私は映画を見るのが好きです。'.repeat(200))).toBeGreaterThan(5);
  });
  it('liste Arapça, Çince ve Japonca virgülle de bölünür', () => {
    expect(splitList('a, b，c、 d، e,,')).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('tarihler dilin yazısıyla, miladi takvim ve Latin rakamlarıyla yazılır', () => {
    const d = new Date('2026-12-15T12:00:00Z');
    expect(formatDate(d, 'ja')).toBe('2026年12月15日');
    for (const l of ['ar', 'th', 'zh-Hans', 'ko', 'es']) expect(formatDate(d, l), l).toContain('2026');
  });
});
