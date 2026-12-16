// Yeni sürüm bildirimi: sürüm karşılaştırması, günde bir bakma, kapatma.
import './setup';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setSetting } from '../src/lib/server/content';
import { availableUpdate, checkForUpdate, isNewer, setUpdateCheck, updateTick } from '../src/lib/server/updates';

afterEach(() => vi.unstubAllGlobals());

describe('sürüm bildirimi', () => {
  it('sürümleri sayı olarak karşılaştırır', () => {
    expect(isNewer('v1.10.0', '1.9.2')).toBe(true);
    expect(isNewer('v1.4.0', '1.4.0')).toBe(false);
    expect(isNewer('1.3.9', '1.4.0')).toBe(false);
    expect(isNewer('1.5.0-beta', '1.4.0')).toBe(false);
  });
  it('son yayını saklar; istekte siteye ait bilgi yoktur', async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => Response.json({ tag_name: 'v9.0.0' }));
    vi.stubGlobal('fetch', fetchMock);
    await checkForUpdate();
    expect(availableUpdate('1.4.0')).toMatchObject({ version: '9.0.0' });
    expect(availableUpdate('9.0.0')).toBeNull();
    expect(Object.keys(fetchMock.mock.calls[0]![1]!.headers as object)).toEqual(['Accept', 'User-Agent']);
    await updateTick();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it('kapatılınca sorulmaz ve gösterilmez', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    setUpdateCheck(false);
    setSetting('updateCheckedAt', '0');
    await updateTick();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(availableUpdate('1.4.0')).toBeNull();
  });
});
