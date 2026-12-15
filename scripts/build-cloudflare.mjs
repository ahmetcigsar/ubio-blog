// Cloudflare derlemesi: dist/cloudflare/worker (Worker ve ayarı) ile dist/cloudflare/client (derlenmiş dosyalar).
//
// Astro'nun çıktısı ikinci kez, tek dosya olarak paketlenir. Workers bir modül yüklenirken veritabanına erişilmesine izin
// vermez; sitenin modülleri ise yüklenirken veritabanını açar. Tek dosyada, dinamik yüklenen modüller çağrıldıkları anda
// çalışan işlevlere sarılır: hepsi Durable Object açılırken, onun bağlamında çalışır (bkz. platform/cloudflare/worker.ts).
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { builtinModules } from 'node:module';
import { basename, dirname, resolve } from 'node:path';
import { rolldown } from 'rolldown';

const OUT = 'dist/cloudflare';
execFileSync(process.execPath, ['node_modules/astro/bin/astro.mjs', 'build'], {
  stdio: 'inherit',
  // Geliştiricinin .env ve .dev.vars dosyasındaki gizli değerler derlemeye karışmasın.
  env: { ...process.env, TARGET: 'cloudflare', CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: 'false' } });

const config = JSON.parse(readFileSync(`${OUT}/server/wrangler.json`, 'utf8'));
rmSync(`${OUT}/worker`, { recursive: true, force: true });
mkdirSync(`${OUT}/worker`, { recursive: true });

const bundle = await rolldown({
  input: `${OUT}/server/${config.main}`,
  external: [/^cloudflare:/, /^node:/],
  plugins: [
    {
      name: 'workers-modules',
      resolveId(id, from) {
        if (builtinModules.includes(id)) return { id: `node:${id}`, external: true };
        if (!id.endsWith('.wasm')) return null;
        const file = resolve(dirname(from), id);
        cpSync(file, `${OUT}/worker/${basename(file)}`);
        return { id: `./${basename(file)}`, external: true };
      },
    },
  ],
});
await bundle.write({
  file: `${OUT}/worker/index.mjs`, format: 'esm', codeSplitting: false, minify: true, keepNames: true,
  // CommonJS paketleri yerleşik modülleri require ile ister (require('fs') gibi); Workers modüllerinde require yoktur.
  banner: "import { createRequire as __createRequire } from 'node:module';\nconst require = __createRequire('/');",
});
await bundle.close();

rmSync(`${OUT}/server`, { recursive: true });
writeFileSync(`${OUT}/worker/wrangler.json`, JSON.stringify({ ...config, main: 'index.mjs', assets: { ...config.assets, directory: '../client' } }, null, 2));
console.log(`[cloudflare] ready: ${OUT}/worker`);
