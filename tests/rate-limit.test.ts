// İstemci adresine göre hız sınırı: IPv6'da adres değiştirmek sınırı sıfırlamaz.
import './setup';
import { describe, expect, it, vi } from 'vitest';
import { loginLimitIp } from '../src/lib/server/auth-state';
import { hashIp, limitIp, rateLimit } from '../src/lib/server/security';
import { setBlocked, spamReason } from '../src/lib/server/spam';
import { db, schema } from '../src/db';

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

describe('sınırlar sıfırlanamaz', () => {
  it('bellekteki tablo taşırılınca parola denemeleri sayılmaya devam eder', () => {
    const ip = '2001:db8:7:1::1';
    const attempt = () => loginLimitIp('site-parola', ip, 3, 600_000, 4);
    expect([attempt(), attempt(), attempt(), attempt()]).toEqual([true, true, true, false]);
    for (let i = 0; i < 25_000; i++) rateLimit(`dolgu:${i}`, 1, 86_400_000);
    expect(attempt()).toBe(false);
  });

  it("dolmuş bir /48 yeni /64'lerle kayıt açamaz", () => {
    const from = (i: number) => loginLimitIp('kapi48', `2001:db8:8:${i.toString(16)}::1`, 1, 600_000, 4);
    for (let i = 0; i < 4; i++) expect(from(i)).toBe(true);
    const rows = () => db.select().from(schema.authState).all().length;
    const before = rows();
    for (let i = 4; i < 50; i++) expect(from(i)).toBe(false);
    expect(rows()).toBe(before);
  });

  it('süresi dolanlar, süren sınırlardan önce atılır', () => {
    vi.useFakeTimers({ now: Date.now() });
    try {
      rateLimit('suren', 1, 86_400_000);
      vi.advanceTimersByTime(61_000);
      for (let i = 0; i < 15_000; i++) rateLimit(`kisa:${i}`, 1, 1000);
      vi.advanceTimersByTime(2000);
      for (let i = 0; i < 6000; i++) rateLimit(`yeni:${i}`, 1, 86_400_000);
      expect(rateLimit('suren', 1, 86_400_000)).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('ziyaretçi özeti', () => {
  it("IPv6'da /64 ağını, IPv4'te adresi tanır", () => {
    const one = hashIp('2001:db8:1:2::1');
    expect(hashIp('2001:0DB8:1:2:ffff::9')).toBe(one);
    expect(hashIp('2001:db8:1:3::1')).not.toBe(one);
    expect(hashIp('203.0.113.1')).not.toBe(hashIp('203.0.113.2'));
  });

  it('engellenen kaynak aynı ağda adres değiştirince engelden çıkmaz', () => {
    setBlocked(hashIp('2001:db8:9:1::1'), true);
    expect(spamReason('Merhaba', hashIp('2001:db8:9:1:abcd::7'))).toBe('blocked');
    expect(spamReason('Merhaba', hashIp('2001:db8:9:2::1'))).toBeNull();
  });
});
