// İstemci adresi: başlıklara yalnızca Cloudflare ya da yerel vekil üzerinden gelen istekte güvenilir.
import { describe, expect, it } from 'vitest';
import { clientIp, isCloudflareIp, normalizeIp } from '../src/lib/server/client-ip';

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
    expect(clientIp(h({}), undefined)).toBe('bilinmiyor');
  });
  it('yardımcılar', () => {
    expect(normalizeIp('::ffff:127.0.0.1')).toBe('127.0.0.1');
    expect(normalizeIp('çöp')).toBe('');
    expect(isCloudflareIp('104.16.1.1')).toBe(true);
    expect(isCloudflareIp('8.8.8.8')).toBe(false);
  });
});
