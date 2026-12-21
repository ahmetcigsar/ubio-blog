// Şu anda sitede olanlar: sayı, son 30 dakika, gelinen site ve ülke (bkz. lib/server/live.ts).
import { beforeEach, describe, expect, it } from 'vitest';
import { liveVisitors, markGone, markPresent, MINUTES, resetLive, sourceOf } from '@/lib/server/live';

const T = Date.UTC(2026, 11, 21, 12, 0, 10);
const min = 60_000;

describe('şu anda sitede', () => {
  beforeEach(() => resetLive());

  it('aynı ziyaretçi bir sayılır, ayrılınca düşer ama son 30 dakikada kalır', () => {
    markPresent('1.1.1.1', 'Firefox', '/', {}, T);
    markPresent('1.1.1.1', 'Firefox', '/', {}, T + 1000);
    markPresent('2.2.2.2', 'iPhone Mobile', '/', {}, T);
    expect(liveVisitors(T + 2000)).toMatchObject({ total: 2, phones: 1, recent: 2 });
    markGone('1.1.1.1', 'Firefox', '/');
    const live = liveVisitors(T + 3000);
    expect(live.total).toBe(1);
    expect(live.recent).toBe(2);
    expect(live.perMinute).toHaveLength(MINUTES);
  });

  it('dakikada bir gelen haberlerle aradaki dakikalar boş kalmaz; 30 dakikadan eskisi silinir', () => {
    markPresent('1.1.1.1', 'Firefox', '/', {}, T);
    markPresent('1.1.1.1', 'Firefox', '/', {}, T + 2 * min - 5000);
    const live = liveVisitors(T + 2 * min);
    expect(live.perMinute.slice(-3)).toEqual([1, 1, 1]);
    const later = liveVisitors(T + 40 * min);
    expect(later).toMatchObject({ total: 0, recent: 0 });
    expect(later.perMinute.every((v) => v === 0)).toBe(true);
  });

  it('gelinen site ilk sayfada alınır ve sitede gezinirken korunur; ülke sayılır', () => {
    markPresent('1.1.1.1', 'Firefox', '/', { source: 'https://www.google.com/search', country: 'TR' }, T);
    markPresent('1.1.1.1', 'Firefox', '/', {}, T + min);
    markPresent('2.2.2.2', 'Safari', '/', { country: 'TR' }, T);
    const live = liveVisitors(T + min);
    expect(live.sources).toEqual([{ label: 'google.com', n: 1 }, { label: null, n: 1 }]);
    expect(live.countries).toHaveLength(1);
    expect(live.countries[0]!.n).toBe(2);
  });

  it('gelinen site yalnızca alan adı ya da kısa bir utm_source olabilir', () => {
    expect(sourceOf('https://news.example.com/a?b=c')).toBe('news.example.com');
    expect(sourceOf('Newsletter')).toBe('newsletter');
    expect(sourceOf('<script>')).toBeNull();
    expect(sourceOf(42)).toBeNull();
  });
});
