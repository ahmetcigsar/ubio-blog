// Ana sayfanın verisi: karoların ortak okuduğu bağlantılar ve kapak rafı.
import type { Locale } from '../i18n';
import { t } from '../i18n';
import { describeLink, isSocial } from '../social';
import { categoryTitle, listCategories, menuCategories } from './categories';
import { listLinks, listMedia } from './content';
import { moduleOn } from './modules';
import { appearance } from './site-settings';

/** Bağlantılar sayfasındaki hesaplar (marka kartları) ve elle eklenen diğer bağlantılar. */
export function homeLinks(locale: Locale) {
  const rows = listLinks();
  const links = rows.map((l) => describeLink(l, locale, t(locale).emailLabel));
  return {
    socials: links.filter(isSocial),
    others: links.filter((l) => !isSocial(l)),
    /** Sayıların ne kadar güncel olduğu: en son güncellenen hesabın tarihi. */
    followersAt: rows.reduce<Date | null>((a, l) => (l.followersUpdatedAt && (!a || l.followersUpdatedAt > a) ? l.followersUpdatedAt : a), null),
  };
}

const SLOTS = [
  { area: 'watch', icon: 'watched', sizes: '(min-width: 64rem) 19rem, (min-width: 40rem) 50vw, 33vw' },
  { area: 'listen', icon: 'listened', sizes: '(min-width: 40rem) 7rem, 33vw' },
  { area: 'read', icon: 'read', sizes: '(min-width: 40rem) 5.5rem, 33vw' },
] as const;
/** Kapak rafı: en çok üç kategori ve her birinin gösterilecek kaydı. */
export function shelfItems(locale: Locale) {
  // Üç medya karosu. Site → Düzen'de seçildiyse o kategoriler o sırayla; seçilmediyse menüdeki ilk üç kategori
  // (önce review kategorileri). İlki uzun afiş karosuna oturur; kendiliğinden seçimde kalan ikisinden kapakları kare
  // olan plak karosuna, diğeri kitap karosuna gider.
  // Yalnızca bazı yuvalar seçildiyse boş yuvalar ("Otomatik") seçilmemiş kategorilerle aynı sırayla dolar.
  const allCats = listCategories();
  const slots = appearance(locale).homeTiles.map((id) => (id ? allCats.find((c) => c.id === id) ?? null : null));
  const chosen = slots.filter((c): c is NonNullable<typeof c> => Boolean(c));
  const cats = menuCategories();
  const auto = [...cats.filter((c) => c.review), ...cats.filter((c) => !c.review)].filter((c) => !chosen.some((x) => x.id === c.id));
  const picked = slots.map((c) => c ?? auto.shift() ?? null).filter((c): c is NonNullable<typeof c> => Boolean(c));
  const [lead, ...rest] = picked;
  const small = !chosen.length && rest.length === 2 && rest[1]!.square && !rest[0]!.square ? [rest[1]!, rest[0]!] : rest;
  // Karo önce şu sıralar okunan/izlenen/dinlenen kaydı gösterir (site canlı görünsün), yoksa son biteni.
  return [lead, ...small].flatMap((c, i) => {
    if (!c) return [];
    const current = c.review && moduleOn('review') ? listMedia(c.id, { status: 'current', limit: 1 })[0] : undefined;
    return [{ ...SLOTS[i]!, category: c, row: current ?? listMedia(c.id, { limit: 1 })[0], current: Boolean(current), label: categoryTitle(c, locale) }];
  });
}
