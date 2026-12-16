// Telefondan "Paylaş" ile gelen bağlantıyı yorumlar: hangi bölüme, hangi kaynakla, neyle aranacak.
export type ShareIntent =
  | { tur: 'film' | 'book' | 'music' | 'game'; kaynak?: 'spotify' | 'youtube'; q: string }
  /** Film, kitap ya da müzik sitesi olmayan bağlantı (makale, video…): yazı fikri olarak saklanır. */
  | { tur: 'idea'; title: string; url: string };

const firstUrl = (s: string) => s.match(/https?:\/\/\S+/)?.[0] ?? null;
const words = (slug: string) => decodeURIComponent(slug).replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();

export function interpretShare(p: { url?: string | null; text?: string | null; title?: string | null }): ShareIntent {
  const text = [p.text, p.title].filter(Boolean).join(' ').trim();
  const url = p.url || firstUrl(text) || '';
  // Paylaşım metninden bağlantıyı ve "Letterboxd'da …" gibi ekleri ayıklanmış başlık
  const plain = (p.title || text.replace(/https?:\/\/\S+/g, '')).replace(/\s+on (Letterboxd|Goodreads)\b.*$/i, '').trim();
  let u: URL | null = null;
  try { u = url ? new URL(url) : null; } catch { u = null; }
  const host = u?.hostname.replace(/^www\.|^m\./, '') ?? '';
  const seg = u?.pathname.split('/').filter(Boolean) ?? [];

  if (host.endsWith('spotify.com') || host === 'spotify.link') return { tur: 'music', kaynak: 'spotify', q: url };
  if (host.endsWith('youtube.com') || host === 'youtu.be' || host === 'music.youtube.com') return { tur: 'music', kaynak: 'youtube', q: url };
  if (host === 'themoviedb.org' && /^(movie|tv)$/.test(seg[0] ?? '')) return { tur: 'film', q: `${seg[0]}/${(seg[1] ?? '').split('-')[0]}` };
  if (host === 'imdb.com' && seg[0] === 'title' && /^tt\d+$/.test(seg[1] ?? '')) return { tur: 'film', q: seg[1]! };
  if (host === 'letterboxd.com' || host === 'boxd.it') {
    const i = seg.indexOf('film');
    // letterboxd.com/film/yedinci-muhur/ ya da letterboxd.com/kullanici/film/the-seventh-seal/
    const slug = i >= 0 ? seg[i + 1] : null;
    return { tur: 'film', q: plain || (slug ? words(slug.replace(/-\d{4}$/, '')) : '') };
  }
  if (host === 'goodreads.com' && seg[0] === 'book') {
    const slug = (seg[2] ?? '').replace(/^\d+[.-]?/, '');
    return { tur: 'book', q: plain || words(slug) };
  }
  if (host === 'igdb.com' && seg[0] === 'games') return { tur: 'game', q: url };
  if (host === 'openlibrary.org') return { tur: 'book', q: plain || words(seg.at(-1) ?? '') };
  if (/^(amazon\.|kitapyurdu\.com|idefix\.com|dr\.com\.tr|bkmkitap\.com)/.test(host)) return { tur: 'book', q: plain };
  // Tanınmayan bir sitenin bağlantısı film araması değil, sonra yazılacak bir yazı fikridir.
  if (u && /^https?:$/.test(u.protocol)) return { tur: 'idea', title: plain || host, url };
  return { tur: 'film', q: plain || url };
}
