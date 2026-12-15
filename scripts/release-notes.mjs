// Sürüm yayımlama yardımcısı (bkz. .github/workflows/ci.yml → release işi).
//   node scripts/release-notes.mjs version        package.json'daki sürümü yazar
//   node scripts/release-notes.mjs notes [sürüm]  CHANGELOG.md'de o sürümün bölümünü yazar (varsayılan: package.json'daki)
// Bölüm yoksa, tarihi yoksa ya da boşsa hata koduyla çıkar: yayın işi durur, sürüm notsuz yayımlanmaz.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const SEMVER = /^\d+\.\d+\.\d+$/;

/** CHANGELOG metninden bir sürümün bölümü: "## 0.8.0 - 2026-12-15" başlığından sonraki "## " başlığına kadar.
 *  Bölüm bulunamazsa null döner; başlığı tarihsiz olan (ya da "Unreleased") bölüm sürüm sayılmaz. */
export function releaseNotes(changelog, version) {
  if (!SEMVER.test(version)) return null;
  const lines = changelog.split(/\r?\n/);
  const heading = new RegExp(`^## \\[?${version.replaceAll('.', '\\.')}\\]? - \\d{4}-\\d{2}-\\d{2}\\s*$`);
  const start = lines.findIndex((l) => heading.test(l));
  if (start === -1) return null;
  let end = lines.findIndex((l, i) => i > start && /^## /.test(l));
  if (end === -1) end = lines.length;
  // Dosyanın sonundaki bağlantı tanımları ([0.8.0]: https://…) nota girmez.
  const body = lines.slice(start + 1, end).filter((l) => !/^\[[^\]]+\]:\s/.test(l)).join('\n').trim();
  return body || null;
}

export const packageVersion = (root = new URL('..', import.meta.url)) => JSON.parse(readFileSync(new URL('package.json', root), 'utf8')).version;

function main([command, arg]) {
  const root = new URL('..', import.meta.url);
  const version = arg ?? packageVersion(root);
  if (command === 'version') {
    if (!SEMVER.test(version)) throw new Error(`package.json'daki sürüm X.Y.Z biçiminde değil: ${version}`);
    console.log(version);
    return;
  }
  if (command === 'notes') {
    const notes = releaseNotes(readFileSync(new URL('CHANGELOG.md', root), 'utf8'), version);
    if (!notes) throw new Error(`CHANGELOG.md'de "## ${version} - YYYY-AA-GG" başlıklı, içi dolu bir bölüm yok.`);
    console.log(notes);
    return;
  }
  throw new Error('Kullanım: node scripts/release-notes.mjs version | notes [sürüm]');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2));
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}
