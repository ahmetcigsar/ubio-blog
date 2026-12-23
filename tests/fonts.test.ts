import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  applyPair, defaultTypography, familyOf, familyStack, familyWeights, fitWeights, FONTS, googleFamilies, PAIRS, pairOf, parseTypography, ROLES, roleVars, searchFonts, serializeTypography, weightSteps,
} from '../src/lib/fonts';
import widths from '../src/lib/font-names.json';

describe('yazı tipi ayarları', () => {
  it('boş ya da bozuk kayıt her rolü varsayılanda bırakır', () => {
    for (const raw of [undefined, '', '{', '[]', '{"head":5}']) {
      const t = parseTypography(raw);
      expect(t.head).toEqual({ family: 'default', weight: null, size: 100 });
      expect(serializeTypography(t)).toBe('{}');
    }
  });

  it('tanınmayan aileyi, aileye uymayan kalınlığı ve aralık dışı boyutu düzeltir', () => {
    const t = parseTypography(JSON.stringify({
      head: { family: 'space-grotesk', weight: 900, size: 400 },
      body: { family: 'comic-sans', weight: 400, size: 10 },
      code: { family: 'anton', weight: 400, size: 'x' },
    }));
    expect(t.head).toEqual({ family: 'space-grotesk', weight: null, size: 150 });
    expect(t.body).toEqual({ family: 'default', weight: 400, size: 70 });
    expect(t.code).toEqual({ family: 'anton', weight: 400, size: 100 });
  });

  it('yalnızca değişen rolleri saklar ve indirilecek aileleri bir kez sayar', () => {
    const t = parseTypography(JSON.stringify({ v: 2, head: { family: 'inter', weight: 700, size: 110 }, sub: { family: 'inter' }, ui: { family: 'system' } }));
    expect(JSON.parse(serializeTypography(t))).toEqual({
      v: 2,
      head: { family: 'inter', weight: 700, size: 110 },
      sub: { family: 'inter', weight: null, size: 100 },
      ui: { family: 'system', weight: null, size: 100 },
    });
    expect(googleFamilies(t)).toEqual(['inter']);
  });

  it('kalınlıkları ve yedek yazı tiplerini aileye göre verir', () => {
    expect(familyWeights('space-grotesk')).toEqual([300, 400, 500, 600, 700]);
    expect(familyWeights('space-mono')).toEqual([400, 700]);
    expect(familyStack('newsreader')).toMatch(/^"Newsreader", .*serif$/);
    expect(familyStack('default')).toBeNull();
  });

  it('ailesi seçilmeyen rol başlığı ya da yazıyı izler, kod izlemez', () => {
    const t = parseTypography(JSON.stringify({ v: 2, head: { family: 'lora' }, body: { family: 'inter' }, meta: { family: 'own' } }));
    expect(Object.fromEntries(ROLES.map((r) => [r.key, familyOf(t, r.key)]))).toEqual({ head: 'lora', sub: 'lora', brand: 'lora', body: 'inter', quote: 'inter', ui: 'inter', meta: 'own', code: 'default' });
    const vars = roleVars(t, (id) => id !== 'inter');
    expect(vars['--f-sub']).toBe(familyStack('lora'));
    // Dosyası hazır olmayan aile ve sitenin kendi yazı tipi yazılmaz.
    expect([vars['--f-body'], vars['--f-ui'], vars['--f-meta'], vars['--f-code']]).toEqual([null, null, null, null]);
    // Alıntı metnin yazı tipini devralır: kendi yazı tipinde kalması açıkça yazılır.
    expect(roleVars(parseTypography('{"v":2,"body":{"family":"inter"},"quote":{"family":"own"}}'), () => true)['--f-quote']).toBe('var(--font)');
  });

  it('izleme gelmeden önce kaydedilmiş site aynı görünür', () => {
    const t = parseTypography(JSON.stringify({ head: { family: 'lora', weight: null, size: 100 }, ui: { family: 'inter', weight: 600, size: 100 } }));
    expect(Object.fromEntries(Object.entries(roleVars(t, () => true)).filter(([, v]) => v !== null))).toEqual({ '--f-head': familyStack('lora'), '--f-ui': familyStack('inter'), '--w-ui': '600' });
    // Yeni biçimde yeniden kaydedilince de.
    expect(parseTypography(serializeTypography(t))).toEqual(t);
  });

  it('izlenen aile değişince ona uymayan kalınlık bırakılır', () => {
    const t = parseTypography(JSON.stringify({ v: 2, sub: { weight: 900 } }));
    expect(t.sub.weight).toBe(900);
    expect(fitWeights({ ...t, head: { ...t.head, family: 'lora' } }).sub.weight).toBeNull();
  });

  it('eşleşme yalnızca aileleri değiştirir ve seçili olduğu anlaşılır', () => {
    for (const p of PAIRS) for (const id of [p.head, p.body]) expect(id === 'default' || FONTS.some((f) => f.id === id), id).toBe(true);
    expect(pairOf(defaultTypography())?.key).toBe('own');
    const before = parseTypography(JSON.stringify({ v: 2, head: { size: 125 }, ui: { family: 'system' }, code: { family: 'fira-code' } }));
    expect(pairOf(before)).toBeUndefined();
    const after = applyPair(before, PAIRS[1]!);
    expect(pairOf(after)).toBe(PAIRS[1]);
    expect([after.head.size, after.ui.family, after.code.family]).toEqual([125, 'default', 'fira-code']);
  });

  it('ince ve kalın seçenekleri yalnızca ailede varsa sunulur', () => {
    const head = (family: string) => weightSteps(parseTypography(JSON.stringify({ v: 2, head: { family } })), 'head');
    expect(head('default')).toEqual({ light: 500, bold: 900 });
    expect(head('space-grotesk')).toEqual({ light: 500, bold: undefined });
    expect(head('anton')).toEqual({ light: undefined, bold: undefined });
  });

  it('arama ada ve türe bakar, büyük harf ve aksan ayırmaz', () => {
    const names = (q: string, kind: Parameters<typeof searchFonts>[1] = null) => searchFonts(q, kind).map((f) => f.name);
    expect(names('roboto')).toEqual(['Roboto', 'Roboto Serif', 'Roboto Mono']);
    expect(names('MONO ROBOTO')).toEqual(['Roboto Mono']);
    // Adı aranan yazıyla başlayanlar önce gelir.
    expect(names('display')[0]).not.toBe('Playfair Display');
    expect(names('playfair d')).toEqual(['Playfair Display']);
    expect(names('İnter', 'sans')).toEqual(['Inter', 'Inter Tight']);
    expect(names('El Yazisi')).toEqual(names('', 'hand'));
    expect(names('yok böyle')).toEqual([]);
  });

  it('katalogda aynı aile iki kez yazılmaz ve kimlik addan gelir', () => {
    expect(new Set(FONTS.map((f) => f.id)).size).toBe(FONTS.length);
    for (const f of FONTS) expect(f.id).toBe(f.name.toLowerCase().replace(/ /g, '-'));
  });

  it('her ailenin adının çizimi vardır (değişince: node scripts/font-names.mjs)', () => {
    const drawn = [...readFileSync('src/assets/fonts/names.svg', 'utf8').matchAll(/<symbol id="([\w-]+)"/g)].map((m) => m[1]);
    expect(drawn).toEqual(FONTS.map((f) => f.id));
    expect(Object.keys(widths)).toEqual(drawn);
  });
});
