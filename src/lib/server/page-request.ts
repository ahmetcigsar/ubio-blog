// Panelden eklenen sayfaların isteği: adres çözme, taslak önizlemesi, eski adresten yönlendirme ve parola adımı.
// Kök düzeyindeki sayfa ile alt sayfanın rotaları (src/pages/category) aynı akışı kullanır.
import type { AstroGlobal } from 'astro';
import { canPreviewPage, findPage, pageLive, pagePath, pageUnlocked, pageView, unlockPage, type PageView } from './pages';
import { loginLimitIp } from './auth-state';
import { submitDraftNote, type FormOutcome } from './forms';

export interface PageRequest { view: PageView; locked: boolean; error: 'password' | 'limited' | null; /** Gizli bağlantıyla açılmış taslakta not formunun durumu. */ note?: FormOutcome }

/** Gösterilecek sayfa; yönlendirme gerekiyorsa yanıt, sayfa yoksa null. */
export async function openPage(astro: AstroGlobal, segs: string[]): Promise<PageRequest | Response | null> {
  const { locale, admin, ip } = astro.locals;
  const hit = findPage(locale, segs);
  if (!hit) return null;
  const { page, exact } = hit;
  // Sayfanın başka dildeki (ya da çevirisi eklenmeden önceki) adresi: bu dildeki asıl adrese gider.
  if (!exact) return new Response(null, { status: 301, headers: { Location: pagePath(page, locale) + astro.url.search, 'Cache-Control': 'no-store' } });
  const live = pageLive(page);
  // ?onizleme=<belirteç>: panelden paylaşılan gizli bağlantı, taslağı oturum açmadan okutur.
  if (!live && !canPreviewPage(page, admin, astro.url.searchParams.get('onizleme'))) return null;
  const view = pageView(page, locale);
  if (!view) return null;
  if (!live || page.passwordHash) {
    // Kişiye özel sayfa: hiçbir yerde önbelleğe alınmaz, dizine girmez.
    astro.response.headers.set('Cache-Control', 'private, no-store');
    astro.response.headers.set('X-Robots-Tag', 'noindex, nofollow');
  }
  if (pageUnlocked(page, astro.cookies, admin)) {
    const token = astro.url.searchParams.get('onizleme');
    if (live || !canPreviewPage(page, false, token)) return { view, locked: false, error: null };
    let note: FormOutcome = { result: null, values: {} };
    if (astro.request.method === 'POST') {
      note = await submitDraftNote(astro, { pageId: page.id }, { title: view.text.title, locale: view.text.locale });
      if (note.result === 'ok') return astro.redirect(`${pagePath(page, locale)}?onizleme=${encodeURIComponent(token!)}&not=ok#taslak-notlari`, 303);
    }
    return { view, locked: false, error: null, note };
  }

  let error: PageRequest['error'] = null;
  if (astro.request.method === 'POST') {
    const password = (await astro.request.formData().catch(() => null))?.get('password');
    // Deneme sayısı kaynak başına 10 dakikada 10 ile sınırlı.
    if (!loginLimitIp('sayfa-kapi', ip, 10, 10 * 60_000, 4)) error = 'limited';
    else if (typeof password !== 'string' || !unlockPage(page, password, astro.cookies)) error = 'password';
    // Yenilenen sayfa formu yeniden göndermesin.
    else return astro.redirect(pagePath(page, locale) + astro.url.search, 303);
    astro.response.status = error === 'limited' ? 429 : 400;
  }
  return { view, locked: true, error };
}
