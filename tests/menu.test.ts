// Menü bağlantılarının ve adlarının kuralları.
import { describe, expect, it } from 'vitest';
import { parseMenuLinks, parseMenuLooks, parseMenuNames, tidyUrl } from '@/lib/menu';

describe('menü', () => {
  it('yazılan adresi tamamlar, geçersiz olanı olduğu gibi bırakır', () => {
    expect(['ornek.com', 'ornek.com/cv?a=1', 'ad@ornek.com', 'https://x.com/a', '/yazilar', 'localhost', 'javascript:alert(1)', ''].map((u) => tidyUrl(u)))
      .toEqual(['https://ornek.com', 'https://ornek.com/cv?a=1', 'mailto:ad@ornek.com', 'https://x.com/a', '/yazilar', 'localhost', 'javascript:alert(1)', '']);
    expect(['Https://Ornek.com/A', '//ornek.com', 'https://ornek.com/a b', 'www.ornek.com/a b', 'my_site.ornek.com', 'xn--a.xn--p1ai'].map((u) => tidyUrl(u)))
      .toEqual(['https://Ornek.com/A', 'https://ornek.com', 'https://ornek.com/a%20b', 'https://www.ornek.com/a%20b', 'https://my_site.ornek.com', 'https://xn--a.xn--p1ai']);
    expect(tidyUrl('https://example.com/yazilar#son', 'example.com')).toBe('/yazilar#son');
    expect(tidyUrl('example.com/cv', 'example.com')).toBe('/cv');
    // Site adresinin ardına eklenen // dış adrese dönüşmez: kayıtta reddedilir.
    expect(parseMenuLinks(JSON.stringify([{ label: 'x', url: tidyUrl('https://example.com//kotu.test', 'example.com') }]), 'tr')).toEqual({ links: [], bad: true });
  });

  it('eski kayıtlar okunur; boş satır atılır, eksik ya da tehlikeli bağlantı bildirilir', () => {
    expect(parseMenuLinks(JSON.stringify([{ label: 'CV', url: '/cv' }, { label: '', url: '' }]), 'tr')).toEqual({ links: [{ label: 'CV', url: '/cv' }], bad: false });
    expect(parseMenuLinks(JSON.stringify([{ label: 'Kötü', url: 'javascript:alert(1)' }, { label: '', url: '/a' }]), 'tr')).toEqual({ links: [], bad: true });
    expect(parseMenuLinks(undefined, 'tr')).toEqual({ links: [], bad: false });
    expect(parseMenuLinks(JSON.stringify([{ names: { tr: ' Özgeçmiş ', en: 'Résumé' }, url: '/cv', newTab: true, off: true, kotu: 1 }]), 'tr').links)
      .toEqual([{ label: 'Özgeçmiş', url: '/cv', names: { tr: 'Özgeçmiş', en: 'Résumé' }, newTab: true, off: true }]);
  });

  it('görünüş: renk ve ikon denetlenir; SVG dışına taşan ikon ve bilinmeyen renk atılır', () => {
    const icon = { name: 'house', nodes: [['path', { d: 'M15 21v-8a1 1 0 0 0-1-1' }], ['circle', { cx: '4', cy: '4', r: '.5', fill: 'currentColor' }]] };
    const look = (v: unknown) => parseMenuLooks(JSON.stringify({ posts: v })).posts;
    expect(look({ tone: 'watch', icon, baska: 1 })).toEqual({ tone: 'watch', icon });
    expect(look({ tone: '#3654f5' })).toEqual({ tone: '#3654f5' });
    for (const tone of ['red', '#FFF', '#12345', '}</style>']) expect(look({ tone })).toBeUndefined();
    for (const nodes of [[['script', { d: 'x' }]], [['path', { onload: 'x' }]], [['path', { d: 'url(#a)' }]], [['path', { d: '"><script>' }]], [['path', { d: 1 }]], [], 'x', [null]]) expect(look({ icon: { name: 'a', nodes } })).toBeUndefined();
    expect(look({ icon: { ...icon, name: '"><b' } })).toBeUndefined();
    expect(parseMenuLinks(JSON.stringify([{ label: 'CV', url: '/cv', tone: '#112233', icon }]), 'tr').links).toEqual([{ label: 'CV', url: '/cv', tone: '#112233', icon }]);
  });

  it('adlar: boş ad ve bilinmeyen biçimdeki anahtar atılır', () => {
    expect(parseMenuNames(JSON.stringify({ posts: { tr: 'Günlük', en: ' ' }, k3: { tr: '' }, 'a b': { tr: 'x' } }))).toEqual({ posts: { tr: 'Günlük' } });
    expect(parseMenuNames('bozuk')).toEqual({});
  });
});
