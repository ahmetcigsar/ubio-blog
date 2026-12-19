// Panel için bağlantı satırları: tarihler metne çevrilir; takipçi sayısının otomatik gelip gelmediği, son 30 günün
// tıklamaları (günlük çizgi ve geldiği yerler), takipçi büyümesi ve site taramasının gördüğü durum eklenir.
import { toInputDate } from '../format';
import { isNewLink } from '../social';
import { getSettings, isLinkRow, linkWindow, listAllLinks, setSetting } from './content';
import { externalStates } from './external-links';
import { autoFollowers, followerTrends } from './followers';
import { imagesById, imageUrl } from './images';
import { embedOf } from './markdown';
import { clicksByLink, clicksByLinkDay, clicksBySource, dayOf, viewsOfRoute } from './traffic';

const DAY = 86_400_000;
/** Elle girilen takipçi sayısı bu kadar gün güncellenmediyse panel hatırlatır. */
const STALE_DAYS = 90;

export const linkRows = () => {
  const recent = clicksByLink(30);
  const daily = clicksByLinkDay(30);
  const sources = clicksBySource(30);
  const trends = followerTrends(30);
  const now = toInputDate(new Date(), true);
  const today = dayOf();
  const rows = listAllLinks();
  // Site taramasının son gördüğü durum: ölmüş ya da iki taramada üst üste açılmayan adres panelde işaretlenir.
  const states = externalStates(rows.map((l) => l.url));
  const pictures = new Map(imagesById(rows.flatMap((l) => (l.imageId ? [l.imageId] : []))).map((img) => [img.id, img]));
  return rows.map((l) => {
    const state = states.get(l.url);
    const auto = isLinkRow(l) && l.kind !== 'button' && autoFollowers(l.url, l.icon);
    const trend = trends.get(l.id);
    const picture = l.imageId ? pictures.get(l.imageId) : undefined;
    const age = l.followersUpdatedAt ? Math.floor((Date.now() - l.followersUpdatedAt.getTime()) / DAY) : 0;
    return {
      ...l,
      followersUpdatedAt: l.followersUpdatedAt?.toISOString() ?? null,
      auto,
      clicks30: recent.get(l.id) ?? 0,
      /** Son 30 günün günlük tıklamaları (eskiden yeniye); hiç tıklanmadıysa null. */
      spark: daily.get(l.id) ?? null,
      sources: sources.get(l.id) ?? {},
      window: linkWindow(l, now),
      broken: !l.hidden && (state === 'gone' || state === 'error'),
      image: picture ? imageUrl(picture, 160) : null,
      /** Takipçi sayısının `since` gününden bugüne değişimi. */
      growth: l.followers != null && trend?.base != null && trend.since && trend.since < today ? { delta: l.followers - trend.base, since: trend.since } : null,
      /** Elle girilen sayının yaşı (gün); güncelse null. */
      stale: !auto && l.followers != null && age >= STALE_DAYS ? age : null,
      isNew: isNewLink(l, today),
      /** Oynatıcının hizmeti (YouTube, Vimeo, Spotify). */
      service: l.kind === 'embed' ? (embedOf(l.url)?.service ?? null) : null,
    };
  });
};

export type LinkRow = ReturnType<typeof linkRows>[number];

/** Bağlantılar sayfasının son 30 günü: görüntülenme ve o sayfadan gelen tıklamalar (tıklama oranı için). */
export function linkPageStats() {
  const clicks = [...clicksBySource(30).values()].reduce((n, s) => n + (s.links ?? 0), 0);
  return { views: viewsOfRoute('links', 30), clicks };
}

/** Bağlantılar sayfasının seçenekleri: paylaşım satırı ve kartvizit (vCard) dosyası. */
export interface LinkPageOptions { share: boolean; vcard: boolean }
export function linkPageOptions(): LinkPageOptions {
  try {
    const v = JSON.parse(getSettings().linksPage ?? '{}') as Partial<LinkPageOptions>;
    return { share: v.share !== false, vcard: v.vcard === true };
  } catch {
    return { share: true, vcard: false };
  }
}
export const saveLinkPageOptions = (v: Partial<LinkPageOptions>) => setSetting('linksPage', JSON.stringify({ share: v.share !== false, vcard: v.vcard === true }));
