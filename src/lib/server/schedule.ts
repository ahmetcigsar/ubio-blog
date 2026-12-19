// Bütün zamanlanmış işler. Nasıl çalıştırıldıkları ortama bağlıdır: Node'da zamanlayıcı, Cloudflare'de alarm
// (bkz. platform/schedule). Günlük ve haftalık işlere saatte bir bakılır; zamanı gelmemiş iş hemen döner.
import { runSchedule, type ScheduledJob } from '@platform/schedule';
import { backupTick } from './backup';
import { env } from './env';
import { followerTick } from './followers';
import { imageBackfillTick } from './images';
import { startDetailBackfill, startEnrichment } from './importer';
import { trackJob } from './jobs';
import { syncTick } from './media-sync';
import { newsletterTick } from './newsletter';
import { outboxTick } from './outbox';
import { startImageImport } from './post-importer';
import { pingGoneLive, trashTick } from './posts';
import { searchConsoleTick } from './search-console';
import { scoreTick } from './seo-audit';
import { seoReportTick } from './seo-report';
import { updateTick } from './updates';

const MIN = 60_000;
const HOUR = 60 * MIN;

/** Geliştirmede de çalışanlar. */
const always: ScheduledJob[] = [
  { name: 'import', everyMs: HOUR, firstMs: 5_000, run: startEnrichment },
  { name: 'post-images', everyMs: HOUR, firstMs: 15_000, run: startImageImport },
  { name: 'details', everyMs: 24 * HOUR, firstMs: 10_000, run: startDetailBackfill },
  { name: 'newsletter', everyMs: 5 * MIN, firstMs: 30_000, run: () => trackJob('bulten', newsletterTick).catch((err) => console.error('[newsletter]', err)) },
  { name: 'publish', everyMs: 5 * MIN, firstMs: 45_000, run: () => trackJob('yayin', () => pingGoneLive()).catch((err) => console.error('[publish run]', err)) },
  { name: 'outbox', everyMs: 5 * MIN, firstMs: 50_000, run: () => trackJob('giden', outboxTick).catch((err) => console.error('[outbox]', err)) },
  // Eski görsellerin taranması (üstveri, büyüklük, özet): bitince tur boş döner.
  { name: 'media-scan', everyMs: 5 * MIN, firstMs: 40_000, run: () => imageBackfillTick().catch((err) => console.error('[media scan]', err)) },
  // Hatalar iş içinde günlüğe yazılır.
  { name: 'trash', everyMs: HOUR, firstMs: MIN, run: () => trackJob('cop', trashTick).catch(() => {}) },
];
/** Dışarıya istek atan ya da yalnızca gerçek sitede anlamlı olanlar. */
const live: ScheduledJob[] = [
  { name: 'backup', everyMs: HOUR, firstMs: MIN, run: backupTick },
  { name: 'sync', everyMs: HOUR, firstMs: 4 * MIN, run: () => syncTick().catch((err) => console.error('[sync]', err)) },
  { name: 'updates', everyMs: HOUR, firstMs: 5 * MIN, run: () => updateTick() },
  { name: 'followers', everyMs: HOUR, firstMs: 90_000, run: followerTick },
  { name: 'search-console', everyMs: HOUR, firstMs: 2 * MIN, run: searchConsoleTick },
  { name: 'seo-score', everyMs: HOUR, firstMs: 150_000, run: scoreTick },
  { name: 'seo-report', everyMs: HOUR, firstMs: 3 * MIN, run: seoReportTick },
];

export const startSchedule = () => runSchedule(env.dev ? always : [...always, ...live]);
