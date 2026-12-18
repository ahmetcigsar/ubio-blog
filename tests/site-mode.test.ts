// Bakım modu ve parolalı site: süresi geçen bakım kendiliğinden açılınca site bakımdan önceki durumuna döner.
import './setup';
import { describe, expect, it } from 'vitest';
import { setSetting } from '../src/lib/server/content';
import { saveMaintenancePage, setSiteMode, siteMode } from '../src/lib/server/site-settings';
import { MAINTENANCE_DEFAULTS } from '../src/lib/maintenance';

const expired = () => saveMaintenancePage({ ...MAINTENANCE_DEFAULTS, until: new Date(Date.now() - 60_000).toISOString(), autoOpen: true });

describe('bakımın kendiliğinden açılması', () => {
  it('parolalı site yeniden parolalı olur', () => {
    setSetting('sitePassword', 'parola-ozeti');
    setSiteMode('password');
    setSiteMode('maintenance');
    expired();
    expect(siteMode()).toBe('password');
  });

  it('açık site açık kalır', () => {
    setSiteMode('open');
    setSiteMode('maintenance');
    expired();
    expect(siteMode()).toBe('open');
  });
});
