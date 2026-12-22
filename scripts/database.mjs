// Converts between a SQLite file and the portable backup format (.jsonl.gz). Used to restore a Cloudflare backup and to
// move a site between Docker and Cloudflare. See docs/operations.md.
//   node scripts/database.mjs export site.db backup.jsonl.gz
//   node scripts/database.mjs import backup.jsonl.gz site.db
//   BACKUP_PASSWORD=… node scripts/database.mjs decrypt site-<date>.db.gz.enc site-<date>.db.gz
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import Database from 'better-sqlite3';
import { decryptBackup, isEncrypted } from '../src/db/backup-crypto.ts';
import { dumpDatabase, loadDatabase } from '../src/db/dump.ts';

const [mode, from, to] = process.argv.slice(2);
if (!['export', 'import', 'decrypt'].includes(mode) || !from || !to) {
  console.error('Usage: node scripts/database.mjs export <site.db> <backup.jsonl.gz>\n       node scripts/database.mjs import <backup.jsonl.gz> <site.db>\n       BACKUP_PASSWORD=… node scripts/database.mjs decrypt <backup.enc> <backup>');
  process.exit(1);
}
const stop = (message) => {
  console.error(message);
  process.exit(1);
};
if (!existsSync(from)) stop(`Not found: ${from}`);
if (existsSync(to)) stop(`${to} already exists; nothing was changed.`);

if (mode === 'export') {
  const db = new Database(from, { readonly: true });
  // Tek işlem içinde okunur: site açıksa bile kopya tutarlıdır.
  const data = db.transaction(() => dumpDatabase(db))();
  writeFileSync(to, data, { mode: 0o600 });
} else if (mode === 'decrypt') {
  // Parola komut satırında değil ortam değişkeninde: süreç listesinde görünmesin.
  const data = readFileSync(from);
  if (!isEncrypted(data)) stop(`${from} is not an encrypted backup.`);
  if (!process.env.BACKUP_PASSWORD) stop('Set the backup password in BACKUP_PASSWORD.');
  const plain = decryptBackup(data, process.env.BACKUP_PASSWORD);
  if (!plain) stop('The backup password is wrong, or the file is damaged.');
  writeFileSync(to, plain, { mode: 0o600 });
} else {
  const db = new Database(to);
  try {
    loadDatabase(db, readFileSync(from));
    db.close();
  } catch (err) {
    db.close();
    rmSync(to, { force: true });
    stop(err.message);
  }
}
console.log(`Done: ${to}`);
