// Boş veritabanıyla açılan ayrı bir sunucu: yeni kurulum ve kurulum sihirbazı testleri için.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startSite } from './target';

export async function startFresh() {
  const dir = mkdtempSync(join(tmpdir(), 'ahmet-bio-fresh-'));
  const site = await startSite(dir, { APP_SECRET: 'fresh-secret' });
  return {
    ...site,
    stop: async () => {
      await site.stop();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
export type FreshServer = Awaited<ReturnType<typeof startFresh>>;
