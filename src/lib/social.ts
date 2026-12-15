// Bağlantı adresinden platformu, kullanıcı adını ve ikonu çıkarır.
// Marka ikonları simple-icons (CC0) paketinden gelir; LinkedIn, e-posta ve genel bağlantı elle çizildi.
import { pt } from './pt';
import {
  siInstagram, siX, siYoutube, siGithub, siTiktok, siSpotify, siBluesky, siThreads,
  siLetterboxd, siGoodreads, siTwitch, siMedium, siFacebook, siBehance, siDribbble, siSubstack,
  siReddit, siPinterest, siDiscord, siTelegram, siWhatsapp, siSoundcloud, siVimeo, siImdb, siLastdotfm,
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
const LINK: Icon = {
  get title() { return pt('Link'); },
  hex: '',
  path: 'M10.6 13.4a1 1 0 0 1 0-1.4l4-4a1 1 0 1 1 1.4 1.4l-4 4a1 1 0 0 1-1.4 0Zm-1.8 5.8-.6.6a4.2 4.2 0 0 1-6-6l3.6-3.6a4.2 4.2 0 0 1 6 0 1 1 0 0 1-1.4 1.4 2.2 2.2 0 0 0-3.2 0L3.6 15.2a2.2 2.2 0 0 0 3.2 3.2l.6-.6a1 1 0 0 1 1.4 1.4Zm6.4-14.4.6-.6a4.2 4.2 0 0 1 6 6l-3.6 3.6a4.2 4.2 0 0 1-6 0 1 1 0 0 1 1.4-1.4 2.2 2.2 0 0 0 3.2 0l3.6-3.6a2.2 2.2 0 0 0-3.2-3.2l-.6.6a1 1 0 0 1-1.4-1.4Z',
};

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
};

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
  const seg = u.pathname.split('/').filter(Boolean);
  if (!seg.length) return null;
  const first = decodeURIComponent(seg[0]);
  if (platform === 'linkedin') return seg[1] ? decodeURIComponent(seg[1]) : null;
  if (platform === 'youtube') return first.startsWith('@') ? first : seg[1] ? decodeURIComponent(seg[1]) : null;
  if (platform === 'bluesky') return seg[1] ? `@${decodeURIComponent(seg[1])}` : null;
  if (['spotify', 'reddit', 'medium'].includes(platform)) return seg.at(-1) ? decodeURIComponent(seg.at(-1)!) : null;
  return first.startsWith('@') ? first : `@${first}`;
}

type LinkRow = { id: number; label: string; i18n?: Record<Locale, { label?: string }> | null; url: string; followers: number | null };

/** `emailName`: e-posta bağlantısının o dildeki adı (sunucuda t(locale).emailLabel). */
export function describeLink(link: LinkRow, locale: Locale, emailName = pt('Email')): Social {
  const label = localized(link, 'label', locale) || link.label;
  const base = { id: `l${link.id}`, url: link.url, label, followers: link.followers };
  if (link.url.startsWith('mailto:')) {
    return { ...base, platform: 'mail', name: emailName, icon: MAIL, color: null, handle: link.url.slice(7) };
  }
  let u: URL | null = null;
  try { u = new URL(link.url); } catch { /* geçersiz adres: genel bağlantı */ }
  const host = u?.hostname.replace(/^www\./, '') ?? '';
  const hit = HOSTS.find(([hosts]) => hosts.some((h) => host === h || host.endsWith(`.${h}`)));
  if (!hit || !u) return { ...base, platform: 'link', name: label, icon: LINK, color: null, handle: host || null };
  const [, platform, icon] = hit;
  return { ...base, platform, name: icon.title, icon, color: dark(icon.hex) ? null : `#${icon.hex}`, handle: handleOf(platform, u) };
}

/** Bilinen bir platforma ait bağlantılar sosyal hesap sayılır; gerisi düz bağlantıdır. */
export const isSocial = (s: Social) => s.platform !== 'link';

export const compact = (n: number, locale: Locale) =>
  new Intl.NumberFormat(intlTag(locale), { notation: 'compact', maximumFractionDigits: 1 }).format(n);

/** Takipçi sözcüğü; `words` o dilin sözlüğüdür (t(locale)). */
export const followerWord = (platform: string, n: number, words: { followersUnit: (v: { n: number }) => string; subscribersUnit: (v: { n: number }) => string }) =>
  platform === 'youtube' ? words.subscribersUnit({ n }) : words.followersUnit({ n });
