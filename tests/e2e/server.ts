// Uçtan uca testlerin sunucusu: siteyi derler (E2E_SKIP_BUILD=1 ile atlanır), geçici veritabanına örnek içeriği ekler ve
// derlenmiş siteyi boş bir portta açar. Testler adresi `inject('url')` ile alır. Hedef: bkz. target.ts.
import { execSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestProject } from 'vitest/node';
import { CLOUDFLARE, startSite } from './target';

declare module 'vitest' {
  export interface ProvidedContext { url: string; dbPath: string; token: string }
}

export default async function setup(project: TestProject) {
  const dir = mkdtempSync(join(tmpdir(), 'ubio-blog-e2e-'));
  const seed = join(dir, 'e2e.db');
  const token = randomBytes(24).toString('base64url');
  if (!process.env.E2E_SKIP_BUILD) execSync(CLOUDFLARE ? 'node scripts/build-cloudflare.mjs' : 'pnpm astro build', { env: { ...process.env, NODE_ENV: 'production' }, stdio: 'ignore' });
  // Örnek içerik: göçler veritabanı açılınca uygulanır.
  execSync('node --experimental-strip-types tests/e2e/seed.ts', { env: { ...process.env, DATABASE_PATH: seed, E2E_SESSION_TOKEN: token }, stdio: 'inherit' });

  const site = await startSite(dir, { APP_SECRET: 'e2e-secret', GSC_SERVICE_ACCOUNT: '', CF_EMAIL_API_TOKEN: '', TURNSTILE_SITE_KEY: '', TURNSTILE_SECRET_KEY: '', TURNSTILE_OFF: '1', CODE_THEME_SAMPLES: '1' }, seed);
  project.provide('url', site.url);
  project.provide('dbPath', site.dbPath);
  project.provide('token', token);
  return async () => {
    await site.stop();
    rmSync(dir, { recursive: true, force: true });
  };
}
