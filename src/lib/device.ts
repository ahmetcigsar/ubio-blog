/** Tarayıcı kimliğinden (user agent) kısa ve okunur bir cihaz adı: "iPhone · Safari". */
export function deviceInfo(ua: string | null | undefined) {
  if (!ua) return { name: 'Bilinmeyen cihaz', kind: 'desktop' as const };
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Mac OS X|Macintosh/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : 'Cihaz';
  const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Tarayıcı';
  const kind = /iPad|Tablet/.test(ua) ? ('tablet' as const) : /iPhone|Android|Mobile/.test(ua) ? ('mobile' as const) : ('desktop' as const);
  return { name: `${os} · ${browser}`, kind };
}

const REGION = new Intl.DisplayNames(['tr'], { type: 'region' });

/** Ülke kodundan bayrak ve Türkçe ad: "🇹🇷 Türkiye". Tor (T1) ve tanınmayan kodlar için yalnızca ad ya da kod. */
export function countryLabel(code: string | null | undefined) {
  if (!code) return null;
  if (code === 'T1') return 'Tor ağı';
  if (!/^[A-Z]{2}$/.test(code)) return code;
  const flag = String.fromCodePoint(...[...code].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
  let name = code;
  try {
    name = REGION.of(code) ?? code;
  } catch {
    // Geçersiz bölge kodu: kodun kendisi gösterilir.
  }
  return `${flag} ${name}`;
}
