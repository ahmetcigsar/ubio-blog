/** Tarayıcı kimliğinden (user agent) kısa ve okunur bir cihaz adı: "iPhone · Safari". */
export function deviceInfo(ua: string | null | undefined) {
  if (!ua) return { name: 'Bilinmeyen cihaz', kind: 'desktop' as const };
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Mac OS X|Macintosh/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : 'Cihaz';
  const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Tarayıcı';
  const kind = /iPad|Tablet/.test(ua) ? ('tablet' as const) : /iPhone|Android|Mobile/.test(ua) ? ('mobile' as const) : ('desktop' as const);
  return { name: `${os} · ${browser}`, kind };
}
