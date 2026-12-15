// Kurulum komutu: gerçek wrangler, sahte bir Cloudflare API sunucusuna karşı çalışır. Gerçek hesaba hiçbir istek gitmez.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CLOUDFLARE } from './target';

interface Upload { name: string; bindings: { name: string; type: string; text?: string; bucket_name?: string }[]; keep?: string[] }
let api: Server;
let base = '';
let cwd = '';
let state: { workers: Map<string, Set<string>>; buckets: Set<string>; uploads: Upload[]; token?: string; domains: string[]; unknown: string[]; accounts: number; down: boolean };

const ACCOUNT = 'a'.repeat(32);
const json = (result: unknown) => ({ success: true, errors: [], messages: [], result });
const fail = (code: number, message: string) => ({ success: false, errors: [{ code, message }], messages: [], result: null });

async function answer(method: string, path: string, body: Buffer, type: string): Promise<[number, unknown]> {
  const account = { id: ACCOUNT, name: 'Test account' };
  const all = [account, { id: 'b'.repeat(32), name: 'Second' }].slice(0, state.accounts);
  const of = `/accounts/${ACCOUNT}`;
  if (path === '/user/tokens/verify') return [200, json({ id: 't', status: 'active' })];
  if (path === '/user') return [200, json({ id: 'u', email: 'owner@example.com' })];
  if (path === '/memberships') return [200, json(all.map((a) => ({ id: a.id, account: a })))];
  if (path === '/accounts') return [200, json(all)];
  if (path === `${of}/workers/subdomain`) return [200, json({ subdomain: 'test-account' })];
  if (path === `${of}/r2/buckets`) {
    if (method === 'POST') {
      const { name } = JSON.parse(body.toString());
      if (state.buckets.has(name)) return [409, fail(10004, 'The bucket you tried to create already exists, and you own it.')];
      state.buckets.add(name);
      return [200, json({ name })];
    }
    return [200, json({ buckets: [...state.buckets].map((name) => ({ name, creation_date: '2026-01-01' })) })];
  }
  const bucket = path.match(/\/r2\/buckets\/([^/]+)$/)?.[1];
  if (bucket) return state.buckets.has(bucket) ? [200, json({ name: bucket })] : [404, fail(10006, 'The specified bucket does not exist.')];
  const worker = path.match(/\/workers\/workers\/([^/]+)$/)?.[1];
  if (worker) return state.workers.has(worker) ? [200, json({ id: worker, name: worker, subdomain: { enabled: false, previews_enabled: false } })] : [404, fail(10007, 'This Worker does not exist on your account.')];
  const script = path.match(/\/workers\/(?:scripts|services)\/([^/]+)(.*)$/);
  if (script) {
    const [, name, rest] = script as unknown as [string, string, string];
    if (state.down) return [500, fail(10000, 'Internal error')];
    if (rest === '/assets-upload-session') return [200, json({ jwt: 'done', buckets: [] })];
    const secrets = state.workers.get(name);
    if (method === 'PUT' && (rest === '' || rest === '/versions')) {
      const form = await new Response(body as BodyInit, { headers: { 'content-type': type } }).formData();
      const meta = JSON.parse(String(form.get('metadata')));
      state.uploads.push({ name, bindings: meta.bindings, keep: meta.keep_bindings });
      const kept = secrets ?? new Set<string>();
      for (const b of meta.bindings) if (b.type === 'secret_text') kept.add(b.name);
      state.workers.set(name, kept);
      return [200, json({ id: name, deployment_id: 'd', pipeline_hash: 'p', mutable_pipeline_id: 'm', startup_time_ms: 20, tag: 't', default_environment: { environment: 'production', script: {} } })];
    }
    if (!secrets) return [404, fail(10007, 'This Worker does not exist on your account.')];
    if (rest === '/secrets') {
      if (method === 'PUT') {
        const s = JSON.parse(body.toString());
        secrets.add(s.name);
        if (s.name === 'SETUP_TOKEN') state.token = s.text;
        return [200, json({ name: s.name, type: 'secret_text' })];
      }
      return [200, json([...secrets].map((n) => ({ name: n, type: 'secret_text' })))];
    }
    if (rest === '/deployments') return [200, json({ deployments: [{ id: 'd', source: 'wrangler', strategy: 'percentage', created_on: '2026-01-01T00:00:00Z', versions: [{ version_id: 'v', percentage: 100 }] }] })];
    if (rest === '/versions/v') return [200, json({ id: 'v', metadata: {}, resources: { bindings: [], script: {}, script_runtime: {} } })];
    if (rest === '/settings') return [200, json({ bindings: [] })];
    if (rest === '/subdomain') return [200, json({ enabled: true, previews_enabled: false })];
    if (rest.startsWith('/domains/changeset')) return [200, json({ added: [], removed: [], updated: [], conflicting: [] })];
    if (rest.startsWith('/domains/records')) {
      state.domains = JSON.parse(body.toString()).origins.map((o: { hostname: string }) => o.hostname);
      return [200, json([])];
    }
    if (rest === '') return [200, json({ id: name, default_environment: { environment: 'production', script: { last_deployed_from: 'wrangler' } } })];
  }
  state.unknown.push(`${method} ${path}`);
  return [404, fail(7003, 'Not found')];
}

beforeAll(async () => {
  api = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const [status, body] = await answer(req.method!, new URL(req.url!, 'http://x').pathname.replace('/client/v4', ''), Buffer.concat(chunks), req.headers['content-type'] ?? '');
    res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
  }).listen(0, '127.0.0.1');
  await new Promise((r) => api.once('listening', r));
  base = `http://127.0.0.1:${(api.address() as AddressInfo).port}/client/v4`;
});
afterAll(() => void api?.close());

beforeEach(() => {
  state = { workers: new Map(), buckets: new Set(), uploads: [], domains: [], unknown: [], accounts: 1, down: false };
  if (cwd) rmSync(cwd, { recursive: true, force: true });
  cwd = mkdtempSync(join(tmpdir(), 'ubio-blog-setup-'));
  for (const d of ['node_modules', 'dist']) symlinkSync(resolve(d), join(cwd, d));
  // Derleme testin başında yapılmıştır.
  mkdirSync(join(cwd, 'scripts'));
  writeFileSync(join(cwd, 'scripts/build-cloudflare.mjs'), '');
});
afterAll(() => cwd && rmSync(cwd, { recursive: true, force: true }));

const run = (...args: string[]) =>
  new Promise<{ code: number | null; out: string }>((done) => {
    const env = { PATH: process.env.PATH, HOME: cwd, XDG_CONFIG_HOME: cwd, CLOUDFLARE_API_TOKEN: 'fake', CLOUDFLARE_API_BASE_URL: base, WRANGLER_SEND_METRICS: 'false' };
    const p = spawn(process.execPath, [resolve('scripts/cloudflare.mjs'), ...args, '--no-wait'], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (out += d));
    p.once('exit', (code) => done({ code, out }));
  });
const read = (f: string) => readFileSync(join(cwd, f), 'utf8');
const value = (u: Upload, name: string) => u.bindings.find((b) => b.name === name);

describe.runIf(CLOUDFLARE)('Cloudflare kurulum komutu', { timeout: 120_000 }, () => {
  it('onay verilmeden hiçbir şey oluşturmaz', async () => {
    const r = await run('setup', '--name', 'blog');
    expect(r.code).toBe(1);
    expect(r.out).toContain('--yes');
    expect([state.buckets.size, state.uploads.length, existsSync(join(cwd, 'cloudflare.json'))]).toEqual([0, 0, false]);
  });

  it('workers.dev: depoları açar, siteyi adresiyle yükler ve bağlantıyı verir; ikinci çalıştırma anahtarı değiştirmez', async () => {
    const r = await run('setup', '--name', 'blog', '--yes');
    expect(r.out, r.out).toContain('https://blog.test-account.workers.dev/admin/setup?token=');
    expect(r.code).toBe(0);
    expect(state.unknown).toEqual([]);
    expect([...state.buckets]).toEqual(['blog-media', 'blog-backup']);
    const last = state.uploads.at(-1)!;
    expect(value(last, 'SITE_URL')?.text).toBe('https://blog.test-account.workers.dev');
    expect([value(last, 'MEDIA')?.bucket_name, value(last, 'BACKUPS')?.bucket_name]).toEqual(['blog-media', 'blog-backup']);
    // Gizli değer yalnızca ilk yüklemede gider; sonrakinde korunması istenir.
    const secret = value(state.uploads[0]!, 'APP_SECRET')!.text;
    expect(secret).toMatch(/^[0-9a-f]{64}$/);
    expect(last.keep).toContain('secret_text');
    expect(read('.env.cloudflare')).toContain(secret);
    expect(statSync(join(cwd, '.env.cloudflare')).mode & 0o077).toBe(0);
    expect(r.out).not.toContain(secret);
    expect(r.out).toContain(state.token!);
    expect(Number(state.token!.split('.')[0])).toBeGreaterThan(Date.now());

    const again = await run('setup', '--yes');
    expect(again.code, again.out).toBe(0);
    expect(value(state.uploads.at(-1)!, 'APP_SECRET')!.text).toBe(secret);
    expect(read('cloudflare.json')).not.toContain(secret);
  });

  it('alan adı, ek ayarlar ve $ içeren gizli değer aynen gider', async () => {
    writeFileSync(join(cwd, '.env.cloudflare'), "APP_SECRET=eski-deger\nSMTP_PASS='a$b$HOME'\n");
    expect((await run('setup', '--name', 'blog', '--domain', 'https://Blog.Example.com/', '--yes')).code).toBe(0);
    expect(state.domains).toEqual(['blog.example.com']);
    expect(state.uploads).toHaveLength(1);
    expect(value(state.uploads[0]!, 'APP_SECRET')?.text).toBe('eski-deger');
    expect(value(state.uploads[0]!, 'SMTP_PASS')?.text).toBe('a$b$HOME');

    const c = JSON.parse(read('cloudflare.json'));
    writeFileSync(join(cwd, 'cloudflare.json'), JSON.stringify({ ...c, vars: { SITE_OBJECT: 'site-2' } }));
    const r = await run('deploy');
    expect(r.code, r.out).toBe(0);
    expect(value(state.uploads.at(-1)!, 'SITE_OBJECT')?.text).toBe('site-2');
    expect(value(state.uploads.at(-1)!, 'SITE_URL')?.text).toBe('https://blog.example.com');
  });

  it('var olan başka bir Worker’ın üzerine yazmaz; API yanıt vermezse ve hesap belirsizse durur', async () => {
    state.workers.set('blog', new Set(['X']));
    expect((await run('setup', '--name', 'blog', '--yes')).out).toContain('already a Worker');
    state.workers.clear();
    state.down = true;
    expect((await run('setup', '--name', 'blog', '--yes')).code).toBe(1);
    state.down = false;
    state.accounts = 2;
    expect((await run('setup', '--name', 'blog', '--yes')).out).toContain('--account');
    expect([state.buckets.size, state.uploads.length]).toEqual([0, 0]);
  });
});
