// Ana sayfanın verisi: karoların ortak okuduğu bağlantılar ve kapak rafı.
import type { Locale } from '../i18n';
import { t } from '../i18n';
import { slugify } from '../format';
import { describeLink, isSocial } from '../social';
import { HOME_SIZES, type HomeBlock } from '../theme';
import { categoryTitle, listCategories, menuCategories } from './categories';
import { listLinks, listMedia, type PostRow } from './content';
import { moduleOn } from './modules';
import { appearance } from './site-settings';

/** Bağlantılar sayfasındaki hesaplar (marka kartları) ve elle eklenen diğer bağlantılar. */
export function homeLinks(locale: Locale) {
  const rows = listLinks('home');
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

// --- Temanın ana sayfa düzeni (theme.json → home) ---

interface Tag { slug: string; label: string }
export interface PlacedBlock extends HomeBlock {
  /** Geniş (12 sütun) ve orta (6 sütun) ekranda kapladığı sütun. */
  wide: number;
  mid: number;
  rows: PostRow[];
  topic: Tag | null;
}

/** Blokları yan yana dizer; satırın sonunda yer kalıyorsa son blok onu doldurur: ızgarada delik olmaz. */
export function fitRows(sizes: number[], columns: number) {
  const out = [...sizes];
  let used = 0;
  sizes.forEach((n, i) => {
    used += n;
    const next = sizes[i + 1];
    if (next !== undefined && used + next <= columns) return;
    out[i]! += columns - used;
    used = 0;
  });
  return out;
}

/** Düzenin bloklarına yazıları dağıtır: bir yazı sayfada yalnızca bir kez görünür, gösterecek bir şeyi olmayan blok çizilmez.
 *  `topics`: site sahibinin seçtiği etiketler, topic blokları sırasıyla. Boş, silinmiş ya da ikinci kez seçilmiş etiketin
 *  yerine, gösterilmemiş yazısı olan en kalabalık etiket gelir (`tags` yazı sayısına göre sıralıdır). */
export function placeBlocks(layout: HomeBlock[], data: { posts: PostRow[]; tags: Tag[]; topics: string[]; empty?: HomeBlock['block'][] }): PlacedBlock[] {
  const shown = new Set<PostRow>();
  const left = (tag?: string) => data.posts.filter((r) => !shown.has(r) && (!tag || r.tr.tags.some((g) => slugify(g) === tag)));
  const take = (rows: PostRow[]) => {
    for (const r of rows) shown.add(r);
    return rows;
  };
  // Öne çıkan yazı, bloğu aşağıda olsa da ona ayrılır.
  const lead = layout.some((b) => b.block === 'lead') ? take([data.posts.find((r) => r.post.featured) ?? data.posts[0]].filter((r) => r !== undefined)) : [];
  const chosen = data.topics.map((slug, i) => data.tags.find((x) => x.slug === slug && data.topics.indexOf(slug) === i) ?? null);
  const used = new Set(chosen.map((x) => x?.slug));
  let slot = 0;
  const kept = layout.flatMap((b): Omit<PlacedBlock, 'wide' | 'mid'>[] => {
    if (b.block === 'lead') return [{ ...b, rows: lead, topic: null }];
    if (b.block === 'posts') {
      const rows = take(left().slice(0, b.count));
      return rows.length ? [{ ...b, rows, topic: null }] : [];
    }
    if (b.block === 'topic') {
      const topic = chosen[slot++] ?? data.tags.find((x) => !used.has(x.slug) && left(x.slug).length > 0);
      if (!topic) return [];
      used.add(topic.slug);
      const rows = take(left(topic.slug).slice(0, b.count));
      return rows.length ? [{ ...b, rows, topic }] : [];
    }
    return data.empty?.includes(b.block) ? [] : [{ ...b, rows: [], topic: null }];
  });
  const wide = fitRows(kept.map((b) => HOME_SIZES[b.size]), 12);
  const mid = fitRows(kept.map((b) => (HOME_SIZES[b.size] > 6 ? 6 : 3)), 6);
  return kept.map((b, i) => ({ ...b, wide: wide[i]!, mid: mid[i]! }));
}
