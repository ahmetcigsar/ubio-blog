// Yeni kurulum kişiye özel bir varsayılanla açılmaz.
import './setup';
import { describe, expect, it } from 'vitest';
import { setSetting, siteIdentity, siteName } from '../src/lib/server/content';
import { siteHost } from '../src/lib/server/env';

describe('site adı', () => {
  it('girilmemişse sitenin alan adıdır; girilince o kullanılır', () => {
    expect(siteName()).toBe(siteHost);
    expect(siteIdentity('tr').name).toBe(siteHost);
    setSetting('name', '  ');
    expect(siteName()).toBe(siteHost);
    setSetting('name', 'Deniz Yılmaz');
    expect(siteName()).toBe('Deniz Yılmaz');
    expect(siteIdentity('en').name).toBe('Deniz Yılmaz');
  });
});
