// Bağlantı adresinden platformu, kullanıcı adını ve ikonu çıkarır.
// Marka ikonları simple-icons (CC0) paketinden gelir; LinkedIn, e-posta ve genel bağlantı elle çizildi.
import { pt } from './pt';
import {
  siInstagram, siX, siYoutube, siGithub, siTiktok, siSpotify, siBluesky, siThreads,
  siLetterboxd, siGoodreads, siTwitch, siMedium, siFacebook, siBehance, siDribbble, siSubstack,
  siReddit, siPinterest, siDiscord, siTelegram, siWhatsapp, siSoundcloud, siVimeo, siImdb, siLastdotfm,
  siMastodon, siPatreon, siKofi, siBuymeacoffee, siGitlab, siCodeberg, siStackoverflow, siStrava, siBandcamp, siTrakt,
  siSteam, siSnapchat, siSignal, siApplepodcasts, siApplemusic, siTumblr, siFlickr, siUnsplash, siKick, siPixelfed,
  siOrcid, siGooglescholar, siPaypal, siRss,
} from 'simple-icons';
import { intlTag, localized, type Locale } from './locale';

type Icon = { title: string; hex: string; path: string };

const LINKEDIN: Icon = {
  title: 'LinkedIn',
  hex: '0A66C2',
  path: 'M20.45 20.45h-3.56v-5.57c0-1.33-.02-3.04-1.85-3.04-1.85 0-2.14 1.45-2.14 2.94v5.67H9.35V9h3.41v1.56h.05c.48-.9 1.64-1.85 3.37-1.85 3.6 0 4.27 2.37 4.27 5.46v6.28ZM5.34 7.43a2.06 2.06 0 1 1 0-4.13 2.06 2.06 0 0 1 0 4.13ZM7.12 20.45H3.56V9h3.56v11.45ZM22.22 0H1.77C.79 0 0 .77 0 1.73v20.54C0 23.23.79 24 1.77 24h20.45c.98 0 1.78-.77 1.78-1.73V1.73C24 .77 23.2 0 22.22 0Z',
};
const MAIL: Icon = {
  get title() { return pt('Email'); },
  hex: '',
  path: 'M3 4h18a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm0 2.4V18h18V6.4l-9 6.3-9-6.3ZM4.6 6l7.4 5.2L19.4 6H4.6Z',
};
const PHONE: Icon = {
  get title() { return pt('Phone'); },
  hex: '',
  path: 'M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Zm0 2v13h8V4H8Zm4 14.5a1 1 0 1 0 0 2 1 1 0 0 0 0-2Z',
};
const MESSAGE: Icon = {
  get title() { return pt('Text message'); },
  hex: '',
  path: 'M4 3h16a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H9l-5 4v-4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm0 2v11h2v1.8L8.3 16H20V5H4Z',
};
const LINK: Icon = {
  get title() { return pt('Link'); },
  hex: '',
  path: 'M10.6 13.4a1 1 0 0 1 0-1.4l4-4a1 1 0 1 1 1.4 1.4l-4 4a1 1 0 0 1-1.4 0Zm-1.8 5.8-.6.6a4.2 4.2 0 0 1-6-6l3.6-3.6a4.2 4.2 0 0 1 6 0 1 1 0 0 1-1.4 1.4 2.2 2.2 0 0 0-3.2 0L3.6 15.2a2.2 2.2 0 0 0 3.2 3.2l.6-.6a1 1 0 0 1 1.4 1.4Zm6.4-14.4.6-.6a4.2 4.2 0 0 1 6 6l-3.6 3.6a4.2 4.2 0 0 1-6 0 1 1 0 0 1 1.4-1.4 2.2 2.2 0 0 0 3.2 0l3.6-3.6a2.2 2.2 0 0 0-3.2-3.2l-.6.6a1 1 0 0 1-1.4-1.4Z',
};

/** Bağlantılar sayfasındaki RSS satırının simgesi. */
export const RSS_ICON: Icon = siRss;
/** Paylaşım düğmelerinde kullanılan ağ simgeleri (bkz. components/Share.astro). */
export const SHARE_ICONS = { x: siX, bluesky: siBluesky, whatsapp: siWhatsapp, linkedin: LINKEDIN };

/** Alan adı → platform. Alt alan adları (www., m., music.) da eşleşir. */
const HOSTS: [string[], string, Icon][] = [
  [['instagram.com'], 'instagram', siInstagram],
  [['x.com', 'twitter.com'], 'x', siX],
  [['youtube.com', 'youtu.be'], 'youtube', siYoutube],
  [['github.com'], 'github', siGithub],
  [['linkedin.com'], 'linkedin', LINKEDIN],
  [['tiktok.com'], 'tiktok', siTiktok],
  [['spotify.com'], 'spotify', siSpotify],
  [['bsky.app'], 'bluesky', siBluesky],
  [['threads.net', 'threads.com'], 'threads', siThreads],
  [['letterboxd.com'], 'letterboxd', siLetterboxd],
  [['goodreads.com'], 'goodreads', siGoodreads],
  [['twitch.tv'], 'twitch', siTwitch],
  [['medium.com'], 'medium', siMedium],
  [['facebook.com', 'fb.com'], 'facebook', siFacebook],
  [['behance.net'], 'behance', siBehance],
  [['dribbble.com'], 'dribbble', siDribbble],
  [['substack.com'], 'substack', siSubstack],
  [['reddit.com'], 'reddit', siReddit],
  [['pinterest.com'], 'pinterest', siPinterest],
  [['discord.gg', 'discord.com'], 'discord', siDiscord],
  [['t.me', 'telegram.me'], 'telegram', siTelegram],
  [['wa.me', 'whatsapp.com'], 'whatsapp', siWhatsapp],
  [['soundcloud.com'], 'soundcloud', siSoundcloud],
  [['vimeo.com'], 'vimeo', siVimeo],
  [['imdb.com'], 'imdb', siImdb],
  [['last.fm'], 'lastfm', siLastdotfm],
  // Mastodon'un her sunucusu ayrı bir alan adıdır: yalnızca en büyükleri adresten tanınır.
  [['mastodon.social', 'mastodon.online', 'mstdn.social', 'mas.to', 'hachyderm.io', 'fosstodon.org', 'infosec.exchange', 'mastodon.world', 'indieweb.social', 'mastodon.art'], 'mastodon', siMastodon],
  [['patreon.com'], 'patreon', siPatreon],
  [['ko-fi.com'], 'kofi', siKofi],
  [['buymeacoffee.com'], 'buymeacoffee', siBuymeacoffee],
  [['paypal.me', 'paypal.com'], 'paypal', siPaypal],
  [['gitlab.com'], 'gitlab', siGitlab],
  [['codeberg.org'], 'codeberg', siCodeberg],
  [['stackoverflow.com'], 'stackoverflow', siStackoverflow],
  [['strava.com'], 'strava', siStrava],
  [['bandcamp.com'], 'bandcamp', siBandcamp],
  [['trakt.tv'], 'trakt', siTrakt],
  [['steamcommunity.com'], 'steam', siSteam],
  [['snapchat.com'], 'snapchat', siSnapchat],
  [['signal.me'], 'signal', siSignal],
  [['podcasts.apple.com'], 'applepodcasts', siApplepodcasts],
  [['music.apple.com'], 'applemusic', siApplemusic],
  [['tumblr.com'], 'tumblr', siTumblr],
  [['flickr.com'], 'flickr', siFlickr],
  [['unsplash.com'], 'unsplash', siUnsplash],
  [['kick.com'], 'kick', siKick],
  [['pixelfed.social'], 'pixelfed', siPixelfed],
  [['orcid.org'], 'orcid', siOrcid],
  [['scholar.google.com'], 'scholar', siGooglescholar],
];

export type Social = {
  id: string;
  platform: string;
  name: string;
  icon: Icon;
  /** Markanın rengi; çok koyu markalarda (X, GitHub…) boş kalır ve metin rengi kullanılır. */
  color: string | null;
  handle: string | null;
  url: string;
  label: string;
  followers: number | null;
  /** Hesap mı (simgeyle gösterilir), düğme mi: sahibi seçmediyse adresten anlaşılır. */
  social: boolean;
  /** Düğmenin altındaki kısa açıklama. */
  note: string | null;
  /** Düğmenin küçük görseli (görsel kimliği). */
  imageId: string | null;
  featured: boolean;
  /** "Yeni" rozetinin göründüğü son gün. */
  badgeUntil: string | null;
};

/** Simgesi elle seçilebilen platformlar (panelde "Simge"): anahtar ve ad. */
export const platformOptions = () => HOSTS.map(([, key, icon]) => ({ key, name: icon.title })).sort((a, b) => a.name.localeCompare(b.name));

const dark = (hex: string) => {
  if (!hex) return true;
  const n = parseInt(hex, 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.03;
};

function handleOf(platform: string, u: URL) {
  // Sanatçı sayfası alt alan adıdır: ad.bandcamp.com
  if (platform === 'bandcamp') return u.hostname.split('.').length > 2 ? u.hostname.split('.')[0]! : null;
  const seg = u.pathname.split('/').filter(Boolean);
  if (!seg.length) return null;
  const first = decodeURIComponent(seg[0]);
  if (platform === 'linkedin') return seg[1] ? decodeURIComponent(seg[1]) : null;
  if (platform === 'youtube') return first.startsWith('@') ? first : seg[1] ? decodeURIComponent(seg[1]) : null;
  if (platform === 'bluesky') return seg[1] ? `@${decodeURIComponent(seg[1])}` : null;
  if (['spotify', 'reddit', 'medium'].includes(platform)) return seg.at(-1) ? decodeURIComponent(seg.at(-1)!) : null;
  // Mastodon'da kullanıcı adı sunucuyla birlikte yazılır: @ad@sunucu.
  if (platform === 'mastodon' || platform === 'pixelfed') return `@${first.replace(/^@/, '')}@${u.hostname.replace(/^www\./, '')}`;
  // /users/<sayı>/<ad>, /users/<ad>, /id/<ad>, /c/<ad>, /athletes/<sayı>, /people/<ad>, /photos/<ad>
  if (['users', 'id', 'c', 'u', 'athletes', 'people', 'photos', 'add', 'profiles'].includes(first)) {
    const rest = seg.slice(1).map((x) => decodeURIComponent(x));
    const named = rest.find((x) => !/^\d+$/.test(x)) ?? rest[0];
    return named ? `@${named.replace(/^@/, '')}` : null;
  }
  // Tek bir kişiyi göstermeyen adresler (ORCID numarası, podcast ya da albüm sayfası, PayPal bağlantısı).
  if (['orcid', 'scholar', 'applepodcasts', 'applemusic', 'signal'].includes(platform)) return null;
  if (platform === 'paypal') return first === 'paypalme' && seg[1] ? `@${decodeURIComponent(seg[1])}` : u.hostname.includes('paypal.me') ? `@${first}` : null;
  return first.startsWith('@') ? first : `@${first}`;
}

type LinkRow = {
  id: number; label: string; url: string; followers: number | null;
  i18n?: Record<Locale, { label?: string; note?: string; url?: string }> | null;
  kind?: string | null; icon?: string | null; note?: string | null; imageId?: string | null; featured?: boolean | null; badgeUntil?: string | null;
};

/** Bağlantının bir dildeki adresi: o dil için ayrı bir adres yazıldıysa o (yedek dile düşmeden), yoksa asıl adres. */
export const linkUrl = (link: Pick<LinkRow, 'url' | 'i18n'>, locale: Locale) => link.i18n?.[locale]?.url?.trim() || link.url;

/** `emailName`: e-posta bağlantısının o dildeki adı (sunucuda t(locale).emailLabel). */
export function describeLink(link: LinkRow, locale: Locale, emailName = pt('Email')): Social {
  const label = localized(link, 'label', locale) || link.label;
  const url = linkUrl(link, locale);
  const seen = detect(url, label, emailName, link.icon ?? null);
  // Sahibi seçtiyse o: bir YouTube videosu düğme, tanınmayan bir alan adındaki hesap simge olabilir.
  const social = link.kind === 'social' ? true : link.kind === 'button' ? false : seen.platform !== 'link';
  return {
    id: `l${link.id}`, url, label, followers: link.followers, ...seen, social,
    note: localized(link, 'note', locale) || null, imageId: link.imageId ?? null, featured: link.featured === true, badgeUntil: link.badgeUntil ?? null,
  };
}

function detect(url: string, label: string, emailName: string, iconKey: string | null): Pick<Social, 'platform' | 'name' | 'icon' | 'color' | 'handle'> {
  if (url.startsWith('mailto:')) return { platform: 'mail', name: emailName, icon: MAIL, color: null, handle: url.slice(7).split('?')[0]! };
  // Telefon ve kısa mesaj: simgeyle gösterilir, adı sahibinin yazdığı addır.
  if (/^(tel|sms):/.test(url)) {
    const phone = url.startsWith('tel:');
    return { platform: phone ? 'phone' : 'sms', name: label || (phone ? PHONE : MESSAGE).title, icon: phone ? PHONE : MESSAGE, color: null, handle: url.slice(4).split('?')[0]! };
  }
  // Sitenin kendi sayfası (/ozgecmis): düz bağlantı, aynı sekmede açılır.
  if (isInternal(url)) return { platform: 'link', name: label, icon: LINK, color: null, handle: url };
  let u: URL | null = null;
  try { u = new URL(url); } catch { /* geçersiz adres: genel bağlantı */ }
  const host = u?.hostname.replace(/^www\./, '') ?? '';
  // Simge elle seçildiyse platform odur (kendi alan adındaki Mastodon hesabı gibi); yoksa alan adından bulunur.
  const hit = (iconKey ? HOSTS.find(([, key]) => key === iconKey) : undefined) ?? HOSTS.find(([hosts]) => hosts.some((h) => host === h || host.endsWith(`.${h}`)));
  if (!hit || !u) return { platform: 'link', name: label, icon: LINK, color: null, handle: host || null };
  const [, platform, icon] = hit;
  return { platform, name: icon.title, icon, color: dark(icon.hex) ? null : `#${icon.hex}`, handle: handleOf(platform, u) };
}

/** Sitenin kendi sayfasına giden adres: tek eğik çizgiyle başlar (//alan.adi başka bir sitedir). */
export const isInternal = (url: string) => /^\/(?![/\\])/.test(url);

/** Bağlantının kabul edilen adres biçimleri: web adresi, e-posta, telefon, kısa mesaj ve site içi yol. */
export const validLinkUrl = (url: string) => /^https?:\/\/[^\s/]\S*$/.test(url) || /^mailto:[^\s@]+@[^\s@]+$/.test(url) || /^(tel|sms):\+?[\d\s().-]{3,}$/.test(url) || (isInternal(url) && !/\s/.test(url));

/** Bağlantının <a> öznitelikleri: başka siteye giden yeni sekmede açılır ve "bu da benim" (rel=me) der; e-posta,
 *  telefon ve site içi sayfa aynı sekmede kalır. */
export const linkAttrs = (url: string): { rel?: string; target?: string } => (/^https?:\/\//.test(url) ? { rel: 'me noopener', target: '_blank' } : {});

/** Hesap mı (simge), düğme mi: sahibi seçmediyse bilinen bir platforma ait bağlantı hesap sayılır (bkz. describeLink). */
export const isSocial = (s: Social) => s.social;

/** "Yeni" rozeti bugün gösterilir mi (`today`: 2026-12-10). */
export const isNewLink = (s: Pick<Social, 'badgeUntil'>, today: string) => Boolean(s.badgeUntil && s.badgeUntil >= today);

export const compact = (n: number, locale: Locale) =>
  new Intl.NumberFormat(intlTag(locale), { notation: 'compact', maximumFractionDigits: 1 }).format(n);

/** Takipçi sözcüğü; `words` o dilin sözlüğüdür (t(locale)). */
export const followerWord = (platform: string, n: number, words: { followersUnit: (v: { n: number }) => string; subscribersUnit: (v: { n: number }) => string }) =>
  platform === 'youtube' ? words.subscribersUnit({ n }) : words.followersUnit({ n });
