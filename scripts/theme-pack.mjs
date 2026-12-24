// Bir tema klasörünü panelden yüklenecek .zip dosyasına çevirir: pnpm theme:pack themes/starter [çıktı klasörü]
// Paket burada denetlenmez; panel yüklerken denetler ve hatayı satırıyla söyler.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { zip } from '../src/lib/server/zip.ts';

const [dir, out = 'dist-themes'] = process.argv.slice(2);
if (!dir) {
  console.error('Usage: pnpm theme:pack <theme folder> [output folder]');
  process.exit(1);
}
let manifest;
try {
  manifest = JSON.parse(readFileSync(join(dir, 'theme.json'), 'utf8'));
} catch (e) {
  console.error(`theme.json could not be read: ${e.message}`);
  process.exit(1);
}
const safe = (v) => String(v).replace(/[^\w.-]/g, '-');
const root = resolve(dir);
const files = readdirSync(root, { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile() && !f.name.startsWith('.'))
  .map((f) => ({ name: relative(root, join(f.parentPath, f.name)).split(sep).join('/'), data: readFileSync(join(f.parentPath, f.name)) }));
mkdirSync(out, { recursive: true });
const target = join(out, `${safe(manifest.id)}-${safe(manifest.version)}.zip`);
writeFileSync(target, zip(files));
console.log(`${target} (${files.length} files)`);
