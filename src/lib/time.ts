// Sitenin saat dilimi ve ona göre gün/saat hesapları. Günlük sayaçlar, yıl özeti, zamanlanmış yazılar, haftalık
// bülten ve paneldeki tarih alanları bu dilime göre çalışır (Site → Kimlik → Saat dilimi).
// Dosya hem sunucuda hem paneldeki React adacıklarında kullanılır: sunucuya özgü bir şey içe aktarmaz.
//  - Sunucuda dilim ayarlardan okunur (bkz. lib/server/content: setTimeZoneSource).
//  - Tarayıcıda panel düzeninin <html data-tz="…"> özniteliğinden okunur.

/** Hiç seçilmemişken kullanılan dilim. Varsayılan dil (defaultLocale()) gibi, kurulumda seçilecek bir değerdir. */
export const DEFAULT_TIME_ZONE = 'Europe/Istanbul';

let source: (() => string | undefined) | undefined;
/** Sunucuda dilimin okunacağı yer (ayarlar tablosu). */
export const setTimeZoneSource = (fn: () => string | undefined) => { source = fn; };

export function isTimeZone(zone: string | undefined | null): zone is string {
  if (!zone) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** Sitenin saat dilimi (IANA adı: Europe/Istanbul, America/New_York…). */
export function timeZone(): string {
  const zone = source ? source() : typeof document !== 'undefined' ? document.documentElement.dataset.tz : undefined;
  return isTimeZone(zone) ? zone : DEFAULT_TIME_ZONE;
}

const partsFmt = new Map<string, Intl.DateTimeFormat>();
/** Bir anın sitenin dilimindeki duvar saati. */
export function zonedParts(d: Date, zone = timeZone()) {
  let f = partsFmt.get(zone);
  if (!f) partsFmt.set(zone, (f = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })));
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, Number(x.value)])) as Record<string, number>;
  return { year: p.year!, month: p.month!, day: p.day!, hour: p.hour!, minute: p.minute!, second: p.second! };
}

/** Dilimin o andaki UTC farkı (ms; UTC+3 için 10 800 000). */
export function zoneOffsetMs(d: Date = new Date(), zone = timeZone()) {
  const p = zonedParts(d, zone);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(d.getTime() / 1000) * 1000;
}

const pad = (n: number, len = 2) => String(n).padStart(len, '0');

/** Sitenin dilimine göre gün: 2026-12-10 */
export function zonedDay(d: Date = new Date(), zone = timeZone()) {
  const p = zonedParts(d, zone);
  return `${pad(p.year, 4)}-${pad(p.month)}-${pad(p.day)}`;
}
/** <input type="datetime-local"> değeri: 2026-12-10T09:30 */
export function zonedInput(d: Date, zone = timeZone()) {
  const p = zonedParts(d, zone);
  return `${zonedDay(d, zone)}T${pad(p.hour)}:${pad(p.minute)}`;
}
export const zonedYear = (d: Date = new Date(), zone = timeZone()) => zonedParts(d, zone).year;
/** Ay, 0–11. */
export const zonedMonth = (d: Date = new Date(), zone = timeZone()) => zonedParts(d, zone).month - 1;
export const zonedHour = (d: Date = new Date(), zone = timeZone()) => zonedParts(d, zone).hour;

/** Sitenin dilimindeki duvar saatini ana çevirir: "2026-12-10", "2026-12-10T09:30" ya da "2026-12-10T09:30:00".
 *  Yalnızca gün verilirse gece yarısıdır. Yaz saatine geçişte var olmayan saat bir sonraki geçerli ana kayar.
 *  Geçersiz metin için geçersiz Date döner. */
export function zoned(local: string, zone = timeZone()): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(local);
  if (!m) return new Date(NaN);
  const wall = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4] ?? 0), Number(m[5] ?? 0), Number(m[6] ?? 0));
  // Fark, aranan anın kendisine bağlıdır (yaz saati): iki adımda yakınsar.
  const first = wall - zoneOffsetMs(new Date(wall), zone);
  return new Date(wall - zoneOffsetMs(new Date(first), zone));
}

/** SQLite `date(sütun, 'unixepoch', …)` için fark: "+10800 seconds". Dilimin şu anki farkı kullanılır; yaz saati
 *  uygulayan dilimlerde geçiş gününün gece yarısına yakın kayıtları komşu güne sayılabilir. */
export const sqliteOffset = (zone = timeZone()) => {
  const s = Math.round(zoneOffsetMs(new Date(), zone) / 1000);
  return `${s < 0 ? '-' : '+'}${Math.abs(s)} seconds`;
};
