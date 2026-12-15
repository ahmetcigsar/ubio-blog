// Boş veritabanıyla açılan ayrı bir sunucu: yeni kurulum ve kurulum sihirbazı testleri için.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export async function startFresh() {
  const dir = mkdtempSync(join(tmpdir(), 'ahmet-bio-fresh-'));
  const dbPath = join(dir, 'site.db');
  const port = await new Promise<number>((done) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const { port: p } = s.address() as { port: number };
      s.close(() => done(p));
    });
  });
  const url = `http://127.0.0.1:${port}`;
  const env = { ...process.env, NODE_ENV: 'production', HOST: '127.0.0.1', PORT: String(port), DATABASE_PATH: dbPath, MEDIA_DIR: join(dir, 'media'), SITE_URL: url, APP_SECRET: 'fresh-secret' };
  const server = spawn('node', ['dist/server/entry.mjs'], { env });
  let log = '';
  server.stdout.on('data', (d) => (log += d));
  for (let i = 0; i < 100 && !(await fetch(`${url}/saglik`).then((r) => r.ok, () => false)); i++) await new Promise((r) => setTimeout(r, 100));
  return {
    url, dbPath,
    log: () => log,
    stop: () => {
      server.kill();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
export type FreshServer = Awaited<ReturnType<typeof startFresh>>;
