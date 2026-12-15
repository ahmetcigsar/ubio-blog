// Panelin metinleri (kurulum sihirbazı): dosyaların bütünlüğü ve tarayıcıdan dil seçimi.
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fill, PANEL_LOCALES, preferredPanelLocale } from '../src/lib/panel-i18n';

type Nested = { [k: string]: string | Nested };
const flat = (o: Nested, p = ''): [string, string][] => Object.entries(o).flatMap(([k, v]) => (typeof v === 'string' ? [[p + k, v] as [string, string]] : flat(v, `${p}${k}.`)));
const codes = readdirSync('src/panel-locales').map((f) => f.replace(/\.json$/, ''));
const load = (code: string) => Object.fromEntries(flat(JSON.parse(readFileSync(`src/panel-locales/${code}.json`, 'utf8'))));
const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('panel metinleri', () => {
  it('sekiz dilin hepsi seçilebilir', () => {
    expect(PANEL_LOCALES.map((l) => l.code).sort()).toEqual([...codes].sort());
    expect(codes).toHaveLength(8);
  });
  it.each(codes)('%s: anahtarlar ve değişkenler İngilizce dosyayla aynı', (code) => {
    const en = load('en');
    const m = load(code);
    expect(Object.keys(m)).toEqual(Object.keys(en));
    for (const [k, v] of Object.entries(m)) {
      expect(v.trim(), k).not.toBe('');
      expect(vars(v), k).toEqual(vars(en[k]!));
    }
  });
  it('tarayıcı dilinden çevirisi olan ilk dil seçilir, yoksa İngilizce', () => {
    const cases: [string | null, string][] = [
      ['tr-TR,tr;q=0.9,en;q=0.8', 'tr'], ['fr-FR,fr;q=0.9', 'en'], ['fr,es;q=0.5,de;q=0.7', 'es'], ['en;q=0.4,ko;q=0.9', 'ko'], ['zh-CN,zh;q=0.9', 'zh-Hans'],
      ['zh-TW,ja;q=0.8', 'ja'], ['zh-Hant-HK', 'en'], ['ar;q=0,th', 'th'], ['*', 'en'], ['', 'en'], [null, 'en'],
    ];
    for (const [header, want] of cases) expect(preferredPanelLocale(header), String(header)).toBe(want);
    expect(fill('{n}/{total} {x}', { n: 1, total: 4 })).toBe('1/4 {x}');
  });
});
