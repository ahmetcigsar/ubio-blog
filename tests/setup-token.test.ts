// Cloudflare kurulumunun verdiği bağlantı: ortamdaki belirteçle, süresi içinde ve bir kez çalışır.
import './setup';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const load = async (token: string) => {
  vi.resetModules();
  vi.stubEnv('SETUP_TOKEN', token);
  return import('../src/lib/server/setup');
};
beforeEach(() => void vi.unstubAllEnvs());

describe('ortamdan gelen kurulum belirteci', () => {
  it('bir kez çalışır; site yeniden açılsa da ikinci kez kullanılamaz', async () => {
    const token = `${Date.now() + 60_000}.gizli`;
    let s = await load(token);
    expect(s.announceSetupLink()).toBeNull();
    expect(s.useSetupToken(`${Date.now() + 60_000}.baska`)).toBe(false);
    s = await load(token);
    expect(s.useSetupToken(token)).toBe(true);
    expect(s.useSetupToken(token)).toBe(false);
    s = await load(token);
    expect(s.useSetupToken(token)).toBe(false);
    const next = `${Date.now() + 60_000}.yeni`;
    expect((await load(next)).useSetupToken(next)).toBe(true);
  });

  it('süresi dolan ya da bitiş anı olmayan belirteç çalışmaz', async () => {
    for (const token of [`${Date.now() - 1}.gizli`, 'gizli']) expect((await load(token)).useSetupToken(token)).toBe(false);
  });
});
