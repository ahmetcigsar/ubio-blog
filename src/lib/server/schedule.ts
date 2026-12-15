// Bütün zamanlanmış işler. Nasıl çalıştırıldıkları ortama bağlıdır: Node'da zamanlayıcı, Cloudflare'de alarm
// (bkz. platform/schedule). Günlük ve haftalık işlere saatte bir bakılır; zamanı gelmemiş iş hemen döner.
import { runSchedule, type ScheduledJob } from '@platform/schedule';
import { backupTick } from './backup';
import { env } from './env';
import { followerTick } from './followers';
import { startDetailBackfill, startEnrichment } from './importer';
import { trackJob } from './jobs';
import { newsletterTick } from './newsletter';
import { pingGoneLive, trashTick } from './posts';
import { searchConsoleTick } from './search-console';
import { scoreTick } from './seo-audit';
import { seoReportTick } from './seo-report';

const MIN = 60_000;
const HOUR = 60 * MIN;

/** Geliştirmede de çalışanlar. */
const always: ScheduledJob[] = [
  { name: 'import', everyMs: HOUR, firstMs: 5_000, run: startEnrichment },
  { name: 'details', everyMs: 24 * HOUR, firstMs: 10_000, run: startDetailBackfill },
  { name: 'newsletter', everyMs: 5 * MIN, firstMs: 30_000, run: () => trackJob('bulten', newsletterTick).catch((err) => console.error('[newsletter]', err)) },
  { name: 'publish', everyMs: 5 * MIN, firstMs: 45_000, run: () => trackJob('yayin', () => pingGoneLive()).catch((err) => console.error('[publish run]', err)) },
  // Hatalar iş içinde günlüğe yazılır.
  { name: 'trash', everyMs: HOUR, firstMs: MIN, run: () => trackJob('cop', trashTick).catch(() => {}) },
];
/** Dışarıya istek atan ya da yalnızca gerçek sitede anlamlı olanlar. */
const live: ScheduledJob[] = [
  { name: 'backup', everyMs: HOUR, firstMs: MIN, run: backupTick },
  { name: 'followers', everyMs: HOUR, firstMs: 90_000, run: followerTick },
  { name: 'search-console', everyMs: HOUR, firstMs: 2 * MIN, run: searchConsoleTick },
  { name: 'seo-score', everyMs: HOUR, firstMs: 150_000, run: scoreTick },
  { name: 'seo-report', everyMs: HOUR, firstMs: 3 * MIN, run: seoReportTick },
];

export const startSchedule = () => runSchedule(env.dev ? always : [...always, ...live]);
