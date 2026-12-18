// İstemci adresine göre hız sınırı: IPv6'da adres değiştirmek sınırı sıfırlamaz.
import './setup';
import { describe, expect, it } from 'vitest';
import { limitIp } from '../src/lib/server/security';

const tries = (name: string, ips: string[], max: number, wide = 0) => ips.map((ip) => limitIp(name, ip, max, 60_000, wide));

describe('limitIp', () => {
  it('aynı /64 içindeki farklı IPv6 adresleri tek sınırı paylaşır', () => {
    const ips = Array.from({ length: 5 }, (_, i) => `2001:db8:1:2::${i + 1}`);
    expect(tries('t64', ips, 3)).toEqual([true, true, true, false, false]);
    // Başka bir /64 kendi sınırıyla başlar.
    expect(limitIp('t64', '2001:db8:1:3::1', 3, 60_000)).toBe(true);
  });

  it('geniş sınır, /48 içinde /64 değiştirerek yapılan denemeleri de durdurur', () => {
    const ips = Array.from({ length: 8 }, (_, i) => `2001:db8:5:${i}::1`);
    // Her /64 için 1, bütün /48 için 1 × 4 deneme.
    expect(tries('t48', ips, 1, 4)).toEqual([true, true, true, true, false, false, false, false]);
    expect(limitIp('t48', '2001:db8:6::1', 1, 60_000, 4)).toBe(true);
  });

  it('IPv4 adresleri tek tek sayılır', () => {
    expect(tries('t4', ['203.0.113.1', '203.0.113.1', '203.0.113.2'], 1)).toEqual([true, false, true]);
  });
});
