// Bakım sayfasının panel önizlemesi: Modüller → Bakım modu sayfasındaki çerçeve bunu gösterir.
// Kaydedilmemiş değerler adresle gelir (?s=<json>): { page, head, text, cta, locale }. Gelmeyen alan kayıtlı değeri alır.
// Yalnızca oturum açıkken açılır (ara katman /yonetim altını korur).
import type { APIRoute } from 'astro';
import { DEFAULT_LOCALE, languages, t, type Locale } from '../../lib/i18n';
import { MAINTENANCE_LIMITS, normalizeMaintenance } from '../../lib/maintenance';
import { maintenanceContent, maintenanceHtml, PREVIEW_CSP } from '../../lib/server/maintenance-page';
import { siteMode } from '../../lib/server/site-settings';

export const GET: APIRoute = ({ url }) => {
  let draft: { page?: unknown; head?: unknown; text?: unknown; cta?: unknown; locale?: unknown } = {};
  try {
    draft = JSON.parse(url.searchParams.get('s') ?? '{}');
  } catch {
    /* bozuk önizleme adresi: kayıtlı hâli gösterilir */
  }
  const locale = (languages().find((l) => l.code === draft.locale)?.code ?? DEFAULT_LOCALE) as Locale;
  const saved = maintenanceContent(locale);
  const page = normalizeMaintenance(draft.page, saved.page);
  // Taslakta gelen alan (boş da olsa) kayıtlıdan önce gelir: boş başlık sitenin varsayılan metnini gösterir.
  const str = (v: unknown, max: number, saved: string, fallback: string) => (typeof v === 'string' ? v.trim().slice(0, max) || fallback : saved);
  const d = t(locale);
  // Site bakımda değilken ilerleme çubuğu boş görünmesin: önizlemede sürenin üçte birinin geçtiği varsayılır.
  let since = siteMode() === 'maintenance' ? saved.since : null;
  const sample = !since;
  if (!since && page.until) {
    const until = Date.parse(page.until);
    if (until > Date.now()) since = new Date(Date.now() - (until - Date.now()) / 2).toISOString();
  }
  const html = maintenanceHtml(locale, {
    page,
    head: str(draft.head, MAINTENANCE_LIMITS.head, saved.head, d.maintenanceTitle),
    text: str(draft.text, MAINTENANCE_LIMITS.text, saved.text, d.maintenanceText),
    cta: str(draft.cta, MAINTENANCE_LIMITS.cta, saved.cta, ''),
    since,
    sample,
  }, { preview: true });
  return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': PREVIEW_CSP } });
};
