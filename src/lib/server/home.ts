// Ana sayfanın verisi: karoların ortak okuduğu bağlantılar ve temanın blok yerleşimi.
import type { Locale } from '../i18n';
import { t } from '../i18n';
import { slugify } from '../format';
import { describeLink, isSocial } from '../social';
import { HOME_SIZES, type HomeBlock } from '../theme';
import { listLinks, type PostRow } from './content';
import type { ReviewedPost } from './reviews';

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

// --- Temanın ana sayfa düzeni (theme.json → home) ---

interface Tag { slug: string; label: string }
export interface PlacedBlock extends HomeBlock {
  /** Geniş (12 sütun) ve orta (6 sütun) ekranda kapladığı sütun. */
  wide: number;
  mid: number;
  rows: PostRow[];
  topic: Tag | null;
  /** `reviews` bloğunun incelemeleri (rows ile aynı yazılar, inceleme bilgileriyle). */
  reviews?: ReviewedPost[];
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
export function placeBlocks(layout: HomeBlock[], data: { posts: PostRow[]; tags: Tag[]; topics: string[]; reviews?: ReviewedPost[]; empty?: HomeBlock['block'][] }): PlacedBlock[] {
  // Yazının kimliğiyle izlenir: inceleme satırı aynı yazının başka bir nesnesidir.
  const shown = new Set<number>();
  const left = (tag?: string) => data.posts.filter((r) => !shown.has(r.post.id) && (!tag || r.tr.tags.some((g) => slugify(g) === tag)));
  const take = <R extends PostRow>(rows: R[]) => {
    for (const r of rows) shown.add(r.post.id);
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
    if (b.block === 'reviews') {
      const reviews = take((data.reviews ?? []).filter((r) => !shown.has(r.post.id)).slice(0, b.count));
      return reviews.length ? [{ ...b, rows: reviews, reviews, topic: null }] : [];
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
