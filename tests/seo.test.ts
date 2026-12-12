// SEO modülünün yan etkisiz kuralları. Çalıştırmak için: pnpm test
import { describe, expect, it } from 'vitest';
import { renderTitle } from '../src/lib/seo-title';
import { cleanPath, matchesPattern, robotsBlocksAll, wildcardMatches, wildcardTarget } from '../src/lib/seo-rules';
import { cleanItemSeo } from '../src/lib/item-seo';

describe('renderTitle', () => {
  it('değişkenleri ve ayracı doldurur', () => {
    expect(renderTitle('%title% %sep% %site%', { title: 'Stalker', site: 'Ahmet' }, '—')).toBe('Stalker — Ahmet');
  });
  it('boş kalan parçanın ayracını ve boş parantezi siler', () => {
    expect(renderTitle('%title% (%year%) %sep% %category% %sep% %site%', { title: 'Stalker', year: null, category: '', site: 'Ahmet' }, '|')).toBe('Stalker | Ahmet');
  });
  it('yılı olan kayıtta parantezi korur', () => {
    expect(renderTitle('%title% (%year%) %sep% %site%', { title: 'Paris, Texas', year: 1984, site: 'Ahmet' }, '·')).toBe('Paris, Texas (1984) · Ahmet');
  });
  it('bilinmeyen değişkeni boş sayar', () => {
    expect(renderTitle('%title% %sep% %yok%', { title: 'A' }, '—')).toBe('A');
  });
});

describe('matchesPattern (404 yok sayma)', () => {
  const patterns = ['*.php', '/wp-*', '/.env*', '/tam-adres'].join('\n');
  it.each([
    ['/wp-login.php', true],
    ['/wp-admin/setup', true],
    ['/.env.local', true],
    ['/WP-LOGIN', true],
    ['/tam-adres', true],
    ['/tam-adres/alt', false],
    ['/yazilar/php-dersleri', false],
    ['/yazilar', false],
  ])('%s → %s', (path, expected) => {
    expect(matchesPattern(path, patterns)).toBe(expected);
  });
  it('kalıptaki düzenli ifade karakterlerini düz okur', () => {
    expect(matchesPattern('/a+b', '/a+b')).toBe(true);
    expect(matchesPattern('/aab', '/a+b')).toBe(false);
  });
});

describe('robotsBlocksAll', () => {
  it('yalnızca * grubundaki "Disallow: /" bütün siteyi kapatır', () => {
    expect(robotsBlocksAll('User-agent: *\nDisallow: /yonetim')).toBe(false);
    expect(robotsBlocksAll('User-agent: GPTBot\nDisallow: /')).toBe(false);
    expect(robotsBlocksAll('User-agent: *\nDisallow: /yonetim\n\nUser-agent: *\nDisallow: /')).toBe(true);
  });
});

describe('cleanPath (yönlendirme kaynağı)', () => {
  it.each([
    ['eski-adres/', '/eski-adres'],
    ['https://ahmet.bio/eski?x=1#a', '/eski'],
    ['/eski/*', '/eski/*'],
    ['/es*ki/*', '/eski/*'],
    ['/es*ki', '/eski'],
    ['/', '/'],
  ])('%s → %s', (raw, expected) => {
    expect(cleanPath(raw)).toBe(expected);
  });
});

describe('önek yönlendirmesi', () => {
  it('kapsadığı adresleri bulur', () => {
    expect(wildcardMatches('/eski/*', '/eski/a/b')).toBe(true);
    expect(wildcardMatches('/eski/*', '/eski')).toBe(true);
    expect(wildcardMatches('/eski/*', '/eskiler')).toBe(false);
    expect(wildcardMatches('/eski', '/eski/a')).toBe(false);
  });
  it('hedefe adresin geri kalanını taşır', () => {
    expect(wildcardTarget('/eski/*', '/yeni/*', '/eski/a/b')).toBe('/yeni/a/b');
    expect(wildcardTarget('/eski/*', '/yeni/*', '/eski')).toBe('/yeni');
    expect(wildcardTarget('/eski/*', '/yeni', '/eski/a')).toBe('/yeni');
    expect(wildcardTarget('/blog/*', '/*', '/blog/yazi')).toBe('/yazi');
    expect(wildcardTarget('/blog/*', '/*', '/blog')).toBe('/');
  });
});

describe('cleanItemSeo', () => {
  it('boş alanları atar, noindex yalnızca true ise tutulur', () => {
    expect(cleanItemSeo({ noindex: false, title: { tr: '  ', en: 'Title' }, description: {} })).toEqual({ title: { en: 'Title' } });
  });
  it('JSON metnini okur ve bilinmeyen dilleri atar', () => {
    expect(cleanItemSeo('{"noindex":true,"title":{"tr":"Başlık","xx-1":"x"}}', ['tr', 'en'])).toEqual({ noindex: true, title: { tr: 'Başlık' } });
  });
  it('bozuk girişte boş döner', () => {
    expect(cleanItemSeo('{bozuk')).toEqual({});
  });
});
