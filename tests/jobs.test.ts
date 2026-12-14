// Zamanlanmış işlerin izlenmesi: son tur ve hatası Sistem sayfasında görünür.
import { describe, expect, it } from 'vitest';
import { lastRun, trackJob } from '../src/lib/server/jobs';

describe('trackJob', () => {
  it('başarılı turu süresiyle kaydeder ve değeri döndürür', async () => {
    expect(await trackJob('cop', () => 42)).toBe(42);
    expect(lastRun('cop')).toMatchObject({ ok: true });
  });
  it('hatalı turu kaydeder ve hatayı yeniden fırlatır', async () => {
    await expect(trackJob('bulten', async () => { throw new Error('SMTP kapalı'); })).rejects.toThrow('SMTP kapalı');
    expect(lastRun('bulten')).toMatchObject({ ok: false, error: 'SMTP kapalı' });
    expect(lastRun('yayin')).toBeNull();
  });
});
