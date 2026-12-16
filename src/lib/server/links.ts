// Panel için bağlantı satırları: tarihler metne çevrilir, takipçi sayısının otomatik gelip gelmediği eklenir.
import { linkWindow, listAllLinks } from './content';
import { autoFollowers } from './followers';
import { clicksByLink, dayOf } from './traffic';

export const linkRows = () => {
  const recent = clicksByLink(30);
  const today = dayOf();
  return listAllLinks().map((l) => ({ ...l, followersUpdatedAt: l.followersUpdatedAt?.toISOString() ?? null, auto: autoFollowers(l.url), clicks30: recent.get(l.id) ?? 0, window: linkWindow(l, today) }));
};

export type LinkRow = ReturnType<typeof linkRows>[number];
