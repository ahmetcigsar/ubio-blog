// Deploys the site to Cloudflare. See docs/cloudflare.md.
//   pnpm cloudflare:setup    creates the buckets, deploys the site and prints the setup link
//   pnpm cloudflare:deploy   builds and deploys a new version
//   pnpm cloudflare:link     prints a new setup link (while there is no passkey)
// Ayarlar cloudflare.json'da, gizli değerler .env.cloudflare'dedir (git'e girmez). wrangler.jsonc şablondur, değişmez.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { parseArgs, parseEnv } from 'node:util';

const CONFIG = 'cloudflare.json';
const SECRETS = '.env.cloudflare';
const WORKER = 'dist/cloudflare/worker';
const LINK_MINUTES = 60;

const HELP = `Usage:
  node scripts/cloudflare.mjs setup --name <name> [--domain <example.com>] [--account <id>] [--yes]
  node scripts/cloudflare.mjs deploy
  node scripts/cloudflare.mjs link

  --name      Name of the Worker; the buckets are called <name>-media and <name>-backup
  --domain    Your domain, if it is on Cloudflare. Without it the site gets a workers.dev address
  --account   Account ID, if you have access to more than one
  --yes       Do not ask for confirmation
  --no-wait   Do not wait until the site answers`;

class Stop extends Error {}
const stop = (message) => {
  throw new Stop(message);
};
const save = (c) => writeFileSync(CONFIG, JSON.stringify(c, null, 2) + '\n');
const secrets = () => (existsSync(SECRETS) ? parseEnv(readFileSync(SECRETS, 'utf8')) : {});

/** wrangler'ı çalıştırır; `show` verilmezse çıktısı gösterilmez, döndürülür. Soru sormaz. */
function wrangler(args, { account, input = '', show = false, env = {} } = {}) {
  const r = spawnSync(process.execPath, ['node_modules/wrangler/bin/wrangler.js', ...args], {
    input,
    encoding: 'utf8',
    stdio: ['pipe', show ? 'inherit' : 'pipe', show ? 'inherit' : 'pipe'],
    env: { ...process.env, WRANGLER_HIDE_BANNER: 'true', CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: 'false', ...(account ? { CLOUDFLARE_ACCOUNT_ID: account } : {}), ...env },
  });
  const text = `${r.stdout ?? ''}${r.stderr ?? ''}`;
  return { ok: r.status === 0, out: r.stdout ?? '', text };
}
const tail = (text) => text.trim().split('\n').slice(-12).join('\n');

function chooseAccount(wanted) {
  const r = wrangler(['whoami', '--json']);
  let me = null;
  try {
    me = JSON.parse(r.out);
  } catch {
    // Aşağıda "oturum yok" sayılır.
  }
  if (!r.ok || !me?.loggedIn) stop('You are not signed in to Cloudflare. Run this first, then start again:\n\n  pnpm wrangler login');
  const accounts = me.accounts ?? [];
  const id = wanted ?? process.env.CLOUDFLARE_ACCOUNT_ID;
  if (id) return accounts.find((a) => a.id === id) ?? { id, name: id };
  if (accounts.length === 1) return accounts[0];
  return stop(`Choose an account with --account:\n\n${accounts.map((a) => `  ${a.id}  ${a.name}`).join('\n')}`);
}

/** Worker hesapta var mı. Yanıt belirsizse durulur: yanlışlıkla "yok" sayılırsa APP_SECRET yeniden üretilir ve var olan
 *  sitenin kayıtlı anahtarları okunamaz olurdu. */
function workerExists(name, account) {
  const r = wrangler(['secret', 'list', '--name', name, '--format', 'json'], { account });
  if (r.ok) return true;
  if (/\b(10007|10090)\b|does not exist|not found/i.test(r.text)) return false;
  return stop(`Cloudflare could not be asked about the Worker "${name}":\n\n${tail(r.text)}`);
}

function createBucket(name, account) {
  const r = wrangler(['r2', 'bucket', 'create', name], { account });
  if (r.ok) return console.log(`  created ${name}`);
  if (/\b10004\b|already (exists|own)/i.test(r.text)) return console.log(`  ${name} already exists`);
  if (/\b10042\b|enable R2/i.test(r.text)) stop('R2 is not turned on for this account. Open "R2 Object Storage" in the Cloudflare dashboard, turn it on and start again. Cloudflare asks for a payment method; small sites stay within the free tier.');
  return stop(`The bucket "${name}" could not be created:\n\n${tail(r.text)}`);
}

/** Derlemenin ayarına bu sitenin adını, adresini ve depolarını yazar, sonra yükler. Sitenin adresini döndürür. */
function upload(c, values) {
  const built = JSON.parse(readFileSync(`${WORKER}/wrangler.json`, 'utf8'));
  const url = c.domain ? `https://${c.domain}` : c.url;
  const config = {
    ...built,
    name: c.name,
    vars: { ...c.vars, SITE_URL: url ?? 'https://setup.invalid' },
    r2_buckets: built.r2_buckets.map((b) => ({ ...b, bucket_name: b.bucket_name.replace(/^my-site/, c.name) })),
    // Alan adı varsa site yalnızca oradan açılır.
    ...(c.domain ? { routes: [{ pattern: c.domain, custom_domain: true }], workers_dev: false, preview_urls: false } : { workers_dev: true, preview_urls: false }),
  };
  writeFileSync(`${WORKER}/wrangler.deploy.json`, JSON.stringify(config, null, 2));
  const dir = mkdtempSync(join(tmpdir(), 'site-deploy-'));
  try {
    const report = join(dir, 'report.ndjson');
    const args = ['deploy', '-c', `${WORKER}/wrangler.deploy.json`];
    if (Object.keys(values).length) {
      // JSON: .env biçiminde wrangler "$" işaretini değişken sayar. Dosya yalnızca bu kullanıcıya açıktır ve hemen silinir.
      writeFileSync(join(dir, 'secrets.json'), JSON.stringify(values), { mode: 0o600 });
      args.push('--secrets-file', join(dir, 'secrets.json'));
    }
    if (!wrangler(args, { account: c.account, show: true, env: { WRANGLER_OUTPUT_FILE_PATH: report } }).ok) stop('The deployment failed; see the message above.');
    if (url) return url;
    const targets = readFileSync(report, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).flatMap((e) => e.targets ?? []);
    const found = targets.map((t) => String(t).match(/https:\/\/[^\s/]+\.workers\.dev/)?.[0]).find(Boolean);
    return found ?? stop('The site was deployed but its workers.dev address could not be read. Add it to cloudflare.json as "url" (https://…) and run pnpm cloudflare:deploy.');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const build = () => {
  if (spawnSync(process.execPath, ['scripts/build-cloudflare.mjs'], { stdio: 'inherit' }).status !== 0) stop('The build failed; nothing was deployed.');
};

async function waitFor(url) {
  process.stdout.write('Waiting for the site to answer');
  for (let i = 0; i < 45; i++) {
    const ok = await fetch(`${url}/saglik`, { signal: AbortSignal.timeout(10_000) }).then((r) => r.ok, () => false);
    if (ok) return console.log(' ready.'), true;
    process.stdout.write('.');
    await new Promise((r) => setTimeout(r, 2000));
  }
  console.log('');
  return false;
}

/** Tek kullanımlık kurulum bağlantısı: belirteç gizli değer olarak gönderilir (bkz. lib/server/setup). */
async function setupLink(c, wait) {
  const url = c.domain ? `https://${c.domain}` : c.url;
  const token = `${Date.now() + LINK_MINUTES * 60_000}.${randomBytes(32).toString('base64url')}`;
  const r = wrangler(['secret', 'put', 'SETUP_TOKEN', '--name', c.name], { account: c.account, input: token });
  if (!r.ok) stop(`The setup link could not be created:\n\n${tail(r.text)}`);
  if (wait && !(await waitFor(url))) console.log('The site does not answer yet. A new domain can take a few minutes; if it stays like this, look at the log: pnpm wrangler tail ' + c.name);
  console.log(`\nOpen this link to set up your site (valid for ${LINK_MINUTES} minutes, works once):\n\n${url}/admin/setup?token=${token}\n\nFor a new link: pnpm cloudflare:link`);
}

const readConfig = () => (existsSync(CONFIG) ? JSON.parse(readFileSync(CONFIG, 'utf8')) : stop('cloudflare.json was not found. Run pnpm cloudflare:setup first.'));

async function setup(o) {
  const known = existsSync(CONFIG) ? readConfig() : null;
  const tty = process.stdin.isTTY && process.stdout.isTTY;
  const rl = tty ? createInterface({ input: process.stdin, output: process.stdout }) : null;
  try {
    let name = known?.name ?? o.name;
    let domain = known ? known.domain : o.domain;
    if (!name && rl) {
      name = (await rl.question('Name of the site on Cloudflare (letters, digits and dashes): ')).trim();
      domain ??= (await rl.question('Your domain, if it is on Cloudflare (leave empty for a workers.dev address): ')).trim() || undefined;
    }
    if (!name) stop(`--name is missing.\n\n${HELP}`);
    if (known && o.name && o.name !== known.name) stop(`cloudflare.json already belongs to "${known.name}". Remove that file to set up another site.`);
    if (!/^[a-z0-9]([a-z0-9-]{0,48}[a-z0-9])?$/.test(name)) stop('The name can contain lowercase letters, digits and dashes (at most 50 characters).');
    domain = domain?.toLowerCase().replace(/^https?:\/\//, '').replace(/\/$/, '');
    if (domain && !/^([a-z0-9-]+\.)+[a-z][a-z0-9-]+$/.test(domain)) stop('The domain must look like example.com or blog.example.com.');

    const account = chooseAccount(o.account ?? known?.account);
    const exists = workerExists(name, account.id);
    if (exists && !known) stop(`There is already a Worker named "${name}" in this account. Choose another name.`);

    console.log(`\nAccount: ${account.name}\nThis creates or updates:\n  Worker         ${name} (with a Durable Object that holds the database)\n  R2 buckets     ${name}-media, ${name}-backup\n  Address        ${domain ? `https://${domain} (a DNS record is added)` : 'workers.dev'}\n`);
    if (!o.yes) {
      if (!rl) stop('Nothing was changed. Run the same command with --yes to go ahead.');
      if (!/^y(es)?$/i.test((await rl.question('Go ahead? (y/N) ')).trim())) stop('Nothing was changed.');
    }

    build();
    console.log('\nBuckets:');
    createBucket(`${name}-media`, account.id);
    createBucket(`${name}-backup`, account.id);

    // Yeni sitede APP_SECRET üretilir. Geri okunamadığı için bir kopyası burada kalır: taşırken ve geri yüklerken gerekir.
    if (!exists && !secrets().APP_SECRET) {
      const old = existsSync(SECRETS) ? readFileSync(SECRETS, 'utf8').replace(/\n*$/, '\n') : '';
      writeFileSync(SECRETS, `${old}APP_SECRET=${randomBytes(32).toString('hex')}\n`, { mode: 0o600 });
      console.log(`\nAPP_SECRET was written to ${SECRETS}. Keep a copy of that file in a safe place; it is needed to move or restore the site.`);
    }
    const c = { name, account: account.id, ...(domain ? { domain } : {}), ...(known?.url ? { url: known.url } : {}), vars: known?.vars ?? {} };
    save(c);
    const url = upload(c, secrets());
    if (!domain && c.url !== url) {
      // workers.dev adresi ancak ilk yüklemeden sonra bellidir; site kendi adresini bilmek zorundadır.
      c.url = url;
      save(c);
      upload(c, {});
    }
    await setupLink(c, !o['no-wait']);
  } finally {
    rl?.close();
  }
}

try {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { name: { type: 'string' }, domain: { type: 'string' }, account: { type: 'string' }, yes: { type: 'boolean' }, 'no-wait': { type: 'boolean' }, help: { type: 'boolean' } } });
  const command = positionals[0];
  if (values.help || !['setup', 'deploy', 'link'].includes(command)) console.log(HELP);
  else if (command === 'setup') await setup(values);
  else if (command === 'link') await setupLink(readConfig(), !values['no-wait']);
  else {
    const c = readConfig();
    build();
    const url = upload(c, secrets());
    if (!values['no-wait'] && !(await waitFor(url))) stop(`${url} does not answer. Look at the log: pnpm wrangler tail ${c.name}`);
    console.log(`Deployed: ${url}`);
  }
} catch (err) {
  console.error(`\n${err instanceof Stop || err.code?.startsWith('ERR_PARSE_ARGS') ? err.message : err.stack}`);
  process.exitCode = 1;
}
