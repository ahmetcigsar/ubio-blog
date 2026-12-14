import { describe, expect, it } from 'vitest';
import { familyStack, familyWeights, googleFamilies, parseTypography, serializeTypography } from '../src/lib/fonts';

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
    const t = parseTypography(JSON.stringify({ head: { family: 'inter', weight: 700, size: 110 }, sub: { family: 'inter' }, ui: { family: 'system' } }));
    expect(JSON.parse(serializeTypography(t))).toEqual({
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
});
