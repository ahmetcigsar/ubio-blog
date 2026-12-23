// Giriş sayfası görünümünün okunması, saklanması ve sayfaya çizilecek hâli (bkz. lib/login-look).
import { greetByName } from '../greeting';
import { DEFAULT_FAMILY } from '../fonts';
import { defaultLocale } from '../i18n';
import { normalizeLoginLook, photoOfDay, type LoginLook } from '../login-look';
import { accentTones } from '../maintenance';
import { signature } from '../signature';
import { zonedDay } from '../time';
import { countPosts, getAvatar, getSettings, listPosts, setSetting, siteName } from './content';
import { siteHost } from './env';
import { siteFonts, typography } from './fonts';
import { focusOf, imagesById, imageUrl, type ImageRow } from './images';
import { appearance, siteMode } from './site-settings';
import { hexOf } from './theme-css';
import { siteTheme } from './themes';

const KEY = 'loginLook';

export function loginLook(): LoginLook {
  try {
    const saved = getSettings()[KEY];
    // Zemin seçimi gelmeden önceki kayıtlarda bu alan yoktur; onların zemini düzdü.
    return saved ? normalizeLoginLook({ ground: 'flat', ...JSON.parse(saved) }) : normalizeLoginLook({});
  } catch {
    return normalizeLoginLook({});
  }
}
export const saveLoginLook = (look: LoginLook) => setSetting(KEY, JSON.stringify(look));

const isPicture = (img: ImageRow) => img.kind === 'image' || img.kind === 'svg';

/** Arka plan görselleri, seçildikleri sırayla. Kütüphaneden silinenler atlanır. */
export function loginPhotos(look: LoginLook) {
  const rows = new Map(imagesById(look.photos.map((p) => p.id)).filter(isPicture).map((r) => [r.id, r]));
  return look.photos.flatMap((p) => {
    const img = rows.get(p.id);
    return img ? [{ ...p, wide: imageUrl(img, 2000), small: imageUrl(img, 960) }] : [];
  });
}

/** İlk adımın başlığı. */
export const loginHeading = (look: LoginLook) => (look.heading === 'greet' ? greetByName(getSettings().name?.trim().split(/\s+/)[0]) : look.heading === 'own' ? look.title : '');

/** Sayfanın tek rengi: sitenin vurgusu olan bölüm rengi ya da kendi tonları; bölüm renkleri seçiliyse null. */
function toneOf(look: LoginLook): { key: string; light?: string; dark?: string } | null {
  if (look.tone === 'sections') return null;
  const own = (color: string) => ({ key: 'custom', ...accentTones({ accent: 'custom', customColor: color }, '#ffffff', '#171a26') });
  if (look.tone === 'custom') return own(look.color);
  const site = appearance(defaultLocale());
  if (site.accent === 'custom') return own(getSettings().accentColor ?? '');
  // Yüklü tema o bölümün rengini değiştirmiş olabilir.
  const themed = hexOf(siteTheme()?.colors[site.accent]?.[0] ?? '');
  return themed ? own(themed) : { key: site.accent };
}

export interface LoginTile { image?: string; position?: string | null; title?: string; count?: number }
/** Mozaikteki karolar: son yazılar, yazı sayısı ve profil görseli. Giriş sayfası herkese açıktır: yalnızca yayımlanmış
 *  içerik kullanılır, site kapalıyken (bakım, parola) hiçbiri. Boş karoda bölümün simgesi görünür. */
function loginTiles(look: LoginLook): LoginTile[] {
  if (!look.live || siteMode() !== 'open') return [];
  const locale = defaultLocale();
  const posts = listPosts(locale, { stream: true }).slice(0, 3).map(({ tr, cover }): LoginTile => ({
    title: tr.title,
    ...(cover && isPicture(cover) ? { image: imageUrl(cover, 960), position: focusOf(cover) } : {}),
  }));
  const face = getAvatar();
  // Sıra Mosaic'teki karolarla aynıdır: yazı, izleme, okuma, favori, dinleme, yorum.
  return [posts[0] ?? {}, posts[1] ?? {}, posts[2] ?? {}, {}, face ? { image: imageUrl(face, 480), position: focusOf(face) } : {}, posts.length ? { count: countPosts(locale) } : {}];
}

/** Sayfaya çizilecek her şey. `photo`: önizlemede gösterilecek görselin sırası; verilmezse günün görseli. */
export function loginView(look: LoginLook, photo?: number) {
  const photos = look.design === 'photo' ? loginPhotos(look) : [];
  const face = look.brand === 'avatar' ? getAvatar() : null;
  const iconVersion = getSettings().siteIconV;
  return {
    // Görselleri silinmiş "Fotoğraf" tasarımı sade görünür.
    design: look.design === 'photo' && !photos.length ? ('plain' as const) : look.design,
    photo: photos[photo ?? photoOfDay(photos.length, zonedDay())] ?? photos[0] ?? null,
    tone: toneOf(look),
    name: look.brand === 'host' ? siteHost : siteName(),
    /** Adın yanındaki resim: site simgesi ya da profil görseli (yoksa null). */
    mark: look.brand === 'icon' ? { src: `/favicon.svg${iconVersion ? `?v=${iconVersion}` : ''}`, face: false } : face ? { src: imageUrl(face, 480), face: true, position: focusOf(face) } : null,
    /** Başlık, sitede başlıklar için seçilen yazı tipiyle yazılır. */
    fontCss: typography().head.family !== DEFAULT_FAMILY ? siteFonts().css : '',
    signature: look.design === 'leaves' && look.leaves.includes('writing') ? signature(look.signature, defaultLocale()) : null,
    tiles: look.design === 'mosaic' ? loginTiles(look) : [],
  };
}
