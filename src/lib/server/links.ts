// Panel için bağlantı satırları: tarihler metne çevrilir, takipçi sayısının otomatik gelip gelmediği eklenir.
import { listLinks } from './content';
import { autoFollowers } from './followers';

export const linkRows = () =>
  listLinks().map((l) => ({ ...l, followersUpdatedAt: l.followersUpdatedAt?.toISOString() ?? null, auto: autoFollowers(l.url) }));

export type LinkRow = ReturnType<typeof linkRows>[number];
