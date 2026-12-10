// Panel için bağlantı satırları: tarihler metne çevrilir, takipçi sayısının otomatik gelip gelmediği eklenir.
import { listAllLinks } from './content';
import { autoFollowers } from './followers';
import { clicksByLink } from './traffic';

export const linkRows = () => {
  const recent = clicksByLink(30);
  return listAllLinks().map((l) => ({ ...l, followersUpdatedAt: l.followersUpdatedAt?.toISOString() ?? null, auto: autoFollowers(l.url), clicks30: recent.get(l.id) ?? 0 }));
};

export type LinkRow = ReturnType<typeof linkRows>[number];
