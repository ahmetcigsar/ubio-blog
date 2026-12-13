// Uçtan uca testlerin sunucusu: geçici veritabanını hazırlar, örnek içeriği ekler, siteyi derler (E2E_SKIP_BUILD=1
// ile atlanır) ve derlenmiş sunucuyu boş bir portta açar. Testler adresi `inject('url')` ile alır.
import { execSync, spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestProject } from 'vitest/node';

declare module 'vitest' {
  export interface ProvidedContext { url: string; dbPath: string; token: string }
}

const freePort = () =>
  new Promise<number>((done) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address() as { port: number };
      s.close(() => done(port));
    });
  });

let server: ChildProcess | null = null;
let dir = '';

export default async function setup(project: TestProject) {
  dir = mkdtempSync(join(tmpdir(), 'ahmet-bio-e2e-'));
  const dbPath = join(dir, 'e2e.db');
  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;
  const token = randomBytes(24).toString('base64url');
  const env = { ...process.env, E2E_SESSION_TOKEN: token, NODE_ENV: 'production', HOST: '127.0.0.1', PORT: String(port), DATABASE_PATH: dbPath, SITE_URL: url, APP_SECRET: 'e2e-secret', GSC_SERVICE_ACCOUNT: '', CF_EMAIL_API_TOKEN: '', TURNSTILE_SITE_KEY: '', TURNSTILE_SECRET_KEY: '', TURNSTILE_OFF: '1' };

  // Örnek içerik: göçler veritabanı açılınca uygulanır.
  execSync('node --experimental-strip-types tests/e2e/seed.ts', { env, stdio: 'inherit' });
  if (!process.env.E2E_SKIP_BUILD) execSync('pnpm astro build', { env: { ...env, NODE_ENV: 'production' }, stdio: 'ignore' });

  server = spawn('node', ['dist/server/entry.mjs'], { env, stdio: 'ignore' });
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`${url}/saglik`)).ok) break;
    } catch {
      /* henüz açılmadı */
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  project.provide('url', url);
  project.provide('dbPath', dbPath);
  project.provide('token', token);
  return () => {
    server?.kill();
    rmSync(dir, { recursive: true, force: true });
  };
}
