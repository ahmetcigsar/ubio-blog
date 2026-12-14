// Sitenin saat dilimi: gün, tarih girişi ve zamanlama hesapları seçilen dilime göre yapılır.
import './setup';
import { describe, expect, it } from 'vitest';
import { getSettings, setSetting, yearOf } from '../src/lib/server/content';
import { fromInputDate, toInputDate } from '../src/lib/format';
import { inputToUntil, untilToInput } from '../src/lib/maintenance';
import { nextDigestAt } from '../src/lib/server/newsletter';
import { dayOf } from '../src/lib/server/traffic';
import { DEFAULT_TIME_ZONE, isTimeZone, sqliteOffset, timeZone, zoned, zonedDay, zonedInput, zoneOffsetMs } from '../src/lib/time';

const NY = 'America/New_York';

describe('saat dilimi yardımcıları', () => {
  it('duvar saatini ana çevirir (sabit farklı dilim)', () => {
    expect(zoned('2026-12-10T09:30', 'Europe/Istanbul').toISOString()).toBe('2026-12-10T06:30:00.000Z');
    expect(zoned('2026-12-10', 'Europe/Istanbul').toISOString()).toBe('2026-12-09T21:00:00.000Z');
    expect(zoned('2026-12-10T09:30:15', 'UTC').toISOString()).toBe('2026-12-10T09:30:15.000Z');
    expect(Number.isNaN(zoned('yarın').getTime())).toBe(true);
  });

  it('yaz saati uygulayan dilimde kış ve yaz farkını ayrı hesaplar', () => {
    expect(zoned('2026-01-15T12:00', NY).toISOString()).toBe('2026-01-15T17:00:00.000Z');
    expect(zoned('2026-07-15T12:00', NY).toISOString()).toBe('2026-07-15T16:00:00.000Z');
    // Geçiş günleri: 8 Mart 2026 (ileri), 1 Kasım 2026 (geri).
    expect(zoned('2026-03-08T12:00', NY).toISOString()).toBe('2026-03-08T16:00:00.000Z');
    expect(zoned('2026-11-01T12:00', NY).toISOString()).toBe('2026-11-01T17:00:00.000Z');
    expect(zoneOffsetMs(new Date('2026-07-15T12:00:00Z'), NY)).toBe(-4 * 3_600_000);
  });

  it('günü ve tarih alanı değerini dilime göre verir', () => {
    const at = new Date('2026-12-10T22:30:00Z');
    expect(zonedDay(at, 'Europe/Istanbul')).toBe('2026-12-11');
    expect(zonedDay(at, NY)).toBe('2026-12-10');
    expect(zonedInput(at, 'Asia/Tokyo')).toBe('2026-12-11T07:30');
    // Gidiş-dönüş: alan değeri aynı ana çözülür.
    for (const z of ['Europe/Istanbul', NY, 'Asia/Kolkata', 'UTC']) expect(zoned(zonedInput(at, z), z).toISOString()).toBe(at.toISOString());
  });

  it('geçersiz dilim adını tanır', () => {
    expect(isTimeZone('Europe/Berlin')).toBe(true);
    expect(isTimeZone('Mars/Olympus')).toBe(false);
    expect(isTimeZone('')).toBe(false);
  });
});

describe('sitenin saat dilimi ayarı', () => {
  it('seçilmemişken varsayılan dilim kullanılır', () => {
    expect(getSettings().timeZone).toBeUndefined();
    expect(timeZone()).toBe(DEFAULT_TIME_ZONE);
    expect(sqliteOffset()).toBe('+10800 seconds');
    // Önceki davranış: Pazartesi 09.00 İstanbul = 06.00 UTC.
    expect(nextDigestAt(new Date('2026-12-14T05:00:00Z'), 1).toISOString()).toBe('2026-12-14T06:00:00.000Z');
  });

  it('ayar değişince gün, yıl, tarih alanları ve haftalık özet o dilime göre çalışır', () => {
    setSetting('timeZone', NY);
    expect(timeZone()).toBe(NY);
    const at = new Date('2027-01-01T03:00:00Z'); // New York'ta hâlâ 31 Aralık 2026, 22.00
    expect(dayOf(at)).toBe('2026-12-31');
    expect(yearOf(at)).toBe(2026);
    expect(toInputDate(at, true)).toBe('2026-12-31T22:00');
    expect(fromInputDate('2026-12-31T22:00')!.toISOString()).toBe(at.toISOString());
    expect(fromInputDate('2026-07-04')!.toISOString()).toBe('2026-07-04T16:00:00.000Z');
    expect(untilToInput(at.toISOString())).toBe('2026-12-31T22:00');
    expect(inputToUntil('2026-12-31T22:00')).toBe(at.toISOString());
    expect(sqliteOffset()).toMatch(/^-(14400|18000) seconds$/);
    // Pazartesi 09.00 New York: kışın 14.00 UTC, yazın 13.00 UTC.
    expect(nextDigestAt(new Date('2026-12-14T05:00:00Z'), 1).toISOString()).toBe('2026-12-14T14:00:00.000Z');
    expect(nextDigestAt(new Date('2026-12-14T14:00:00Z'), 1).toISOString()).toBe('2026-12-21T14:00:00.000Z');
    // Yaz saatine geçilen hafta (8 Mart 2026 Pazar): Pazartesi özeti yine yerel 09.00'da.
    expect(nextDigestAt(new Date('2026-03-07T20:00:00Z'), 1).toISOString()).toBe('2026-03-09T13:00:00.000Z');
  });

  it('bozuk ayar varsayılana düşer', () => {
    setSetting('timeZone', 'Yok/Boyle');
    expect(timeZone()).toBe(DEFAULT_TIME_ZONE);
  });
});
