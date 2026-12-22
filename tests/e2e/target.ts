// Testlerin sunucusunu açar: Node (varsayılan) ya da Cloudflare'in yerel çalışma ortamı (E2E_TARGET=cloudflare).
// Yerel ortamda Durable Object'in veritabanı da diskte bir SQLite dosyasıdır; testler iki hedefte de onu okur.
import { spawn, type ChildProcess } from 'node:child_process';
import { copyFileSync, globSync, openSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';

export const CLOUDFLARE = process.env.E2E_TARGET === 'cloudflare';

export const freePort = () =>
  new Promise<number>((done) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address() as { port: number };
      s.close(() => done(port));
    });
  });

export interface Running { url: string; dbPath: string; log: () => string; stop: () => Promise<void> }

const ended = (p: ChildProcess) => new Promise<void>((done) => (p.exitCode !== null || p.signalCode !== null ? done() : p.once('exit', () => done())));

async function waitFor(url: string) {
  for (let i = 0; i < 300; i++) {
    if (await fetch(`${url}/saglik`).then((r) => r.ok, () => false)) return true;
    await new Promise((r) => setTimeout(r, 100));
  }
  return false;
}

/** `vars`: uygulamanın ortam değişkenleri. `seed`: hazır bir veritabanı dosyası; yoksa site boş veritabanıyla açılır. */
export async function startSite(dir: string, given: Record<string, string>, seed?: string): Promise<Running> {
  // Testler dışarıya istek atmaz: sızmış parola denetimi kapalıdır.
  const vars: Record<string, string> = { PASSWORD_LEAK_CHECK: '0', ...given };
  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;
  const logFile = join(dir, 'server.log');
  const out = openSync(logFile, 'a');
  const log = () => readFileSync(logFile, 'utf8');
  const fail = () => new Error(`The site did not start:\n${log().slice(-3000)}`);

  if (!CLOUDFLARE) {
    const dbPath = seed ?? join(dir, 'site.db');
    const env = { ...process.env, NODE_ENV: 'production', HOST: '127.0.0.1', PORT: String(port), DATABASE_PATH: dbPath, MEDIA_DIR: join(dir, 'media'), SITE_URL: url, ...vars };
    const server = spawn('node', ['dist/server/entry.mjs'], { env, stdio: ['ignore', out, out] });
    if (!(await waitFor(url))) throw fail();
    return { url, dbPath, log, stop: async () => { server.kill(); await ended(server); } };
  }

  const open = async () => {
    const args = ['dev', '-c', 'dist/cloudflare/worker/wrangler.json', '--local', '--ip', '127.0.0.1', '--port', String(port), '--inspector-port', '0', '--persist-to', join(dir, 'state'), '--show-interactive-dev-session=false'];
    for (const [k, v] of Object.entries({ SITE_URL: url, ...vars })) if (v) args.push('--var', `${k}:${v}`);
    // Ayrı süreç grubu: wrangler çalışma ortamını alt süreç olarak açar, ikisi birlikte kapatılır.
    const server = spawn('node_modules/.bin/wrangler', args, { env: { ...process.env, WRANGLER_SEND_METRICS: 'false' }, stdio: ['ignore', out, out], detached: true });
    const stop = async () => {
      try {
        process.kill(-server.pid!, 'SIGTERM');
      } catch {
        /* zaten kapanmış */
      }
      await ended(server);
    };
    if (await waitFor(url)) return stop;
    await stop();
    throw fail();
  };
  let stop = await open();
  const dbPath = globSync(join(dir, 'state/v3/do/*/*.sqlite')).find((f) => !f.endsWith('metadata.sqlite'))!;
  if (seed) {
    // Dosyanın yeri ancak nesne bir kez açılınca bellidir: kapatılır, hazır veritabanı yerine konur, yeniden açılır.
    await stop();
    for (const x of ['-wal', '-shm']) rmSync(dbPath + x, { force: true });
    copyFileSync(seed, dbPath);
    stop = await open();
  }
  return { url, dbPath, log, stop: () => stop() };
}
