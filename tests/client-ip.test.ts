// İstemci adresi: başlıklara yalnızca Cloudflare ya da yerel vekil üzerinden gelen istekte güvenilir.
import { describe, expect, it } from 'vitest';
import { clientCountry, clientIp, ipNetwork, isCloudflareIp, normalizeIp } from '../src/lib/server/client-ip';
import { countryLabel } from '../src/lib/device';

const h = (o: Record<string, string>) => new Headers(o);

describe('clientIp', () => {
  it('doğrudan bağlanan ziyaretçinin yazdığı başlıklar yok sayılır', () => {
    expect(clientIp(h({ 'cf-connecting-ip': '1.2.3.4', 'x-forwarded-for': '5.6.7.8' }), '203.0.113.7')).toBe('203.0.113.7');
  });
  it('Traefik arkasında X-Forwarded-For sağdan okunur', () => {
    expect(clientIp(h({ 'x-forwarded-for': '9.9.9.9, 203.0.113.7' }), '172.18.0.2')).toBe('203.0.113.7');
    expect(clientIp(h({ 'x-forwarded-for': '203.0.113.7, 10.0.0.4' }), '::ffff:172.18.0.2')).toBe('203.0.113.7');
  });
  it('istek Cloudflare üzerinden geldiyse cf-connecting-ip okunur', () => {
    expect(clientIp(h({ 'cf-connecting-ip': '198.51.100.20', 'x-forwarded-for': '1.1.1.1, 162.158.10.10' }), '172.18.0.2')).toBe('198.51.100.20');
    expect(clientIp(h({ 'cf-connecting-ip': '2001:db8::1' }), '2606:4700::1')).toBe('2001:db8::1');
  });
  it('Cloudflare dışından gelen cf-connecting-ip yok sayılır', () => {
    expect(clientIp(h({ 'cf-connecting-ip': '198.51.100.20', 'x-forwarded-for': '203.0.113.7' }), '127.0.0.1')).toBe('203.0.113.7');
  });
  it('başlık yoksa bağlantının adresi kullanılır', () => {
    expect(clientIp(h({}), '::1')).toBe('::1');
    expect(clientIp(h({}), undefined)).toBe('unknown');
  });
  it('yardımcılar', () => {
    expect(normalizeIp('::ffff:127.0.0.1')).toBe('127.0.0.1');
    expect(normalizeIp('çöp')).toBe('');
    expect(isCloudflareIp('104.16.1.1')).toBe(true);
    expect(isCloudflareIp('8.8.8.8')).toBe(false);
  });
});

describe('clientCountry', () => {
  it('ülke başlığı yalnızca Cloudflare üzerinden gelen istekte okunur', () => {
    expect(clientCountry(h({ 'cf-ipcountry': 'tr' }), '162.158.10.10')).toBe('TR');
    expect(clientCountry(h({ 'cf-ipcountry': 'TR', 'x-forwarded-for': '162.158.10.10' }), '172.18.0.2')).toBe('TR');
    expect(clientCountry(h({ 'cf-ipcountry': 'TR' }), '203.0.113.7')).toBeNull();
    expect(clientCountry(h({ 'cf-ipcountry': 'TR', 'x-forwarded-for': '203.0.113.7' }), '127.0.0.1')).toBeNull();
  });
  it('bilinmeyen ve bozuk değerler yok sayılır', () => {
    expect(clientCountry(h({ 'cf-ipcountry': 'XX' }), '162.158.10.10')).toBeNull();
    expect(clientCountry(h({ 'cf-ipcountry': '<script>' }), '162.158.10.10')).toBeNull();
    expect(clientCountry(h({ 'cf-ipcountry': 'T1' }), '162.158.10.10')).toBe('T1');
  });
  it('ülke adı bayrakla Türkçe yazılır', () => {
    expect(countryLabel('TR')).toBe('🇹🇷 Türkiye');
    expect(countryLabel('DE')).toBe('🇩🇪 Almanya');
    expect(countryLabel('T1')).toBe('Tor ağı');
    expect(countryLabel(null)).toBeNull();
  });
});

describe('ipNetwork', () => {
  it('IPv6 adresinin ağını kısaltılmış ya da açık yazımdan aynı biçimde verir', () => {
    expect(ipNetwork('2001:db8:1:2:aaaa:bbbb:cccc:dddd', 64)).toBe('2001:db8:1:2::/64');
    expect(ipNetwork('2001:0DB8:0001:0002::1', 64)).toBe('2001:db8:1:2::/64');
    expect(ipNetwork('2001:db8:1:2::ffff', 48)).toBe('2001:db8:1::/48');
    expect(ipNetwork('2001:db8::', 64)).toBe('2001:db8:0:0::/64');
    expect(ipNetwork('::1', 64)).toBe('0:0:0:0::/64');
    expect(ipNetwork('fe80::1%eth0', 64)).toBe('fe80:0:0:0::/64');
    expect(ipNetwork('64:ff9b::192.0.2.33', 112)).toBe('64:ff9b:0:0:0:0:c000::/112');
  });
  it('IPv4 ve geçersiz değer olduğu gibi döner', () => {
    expect(ipNetwork('203.0.113.7', 64)).toBe('203.0.113.7');
    expect(ipNetwork('unknown', 64)).toBe('unknown');
  });
});
