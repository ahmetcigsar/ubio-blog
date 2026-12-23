// Yazı tipi seçicisindeki ad örnekleri: katalogdaki her ailenin adını kendi harfleriyle çizgiye çevirir. Panel listeyi
// gösterirken yazı tipi dosyası indirmez, Google'a bağlanmaz. Katalog (src/lib/fonts.ts) değişince elle çalıştırılır:
//   node scripts/font-names.mjs
// Çıktı: src/assets/fonts/names.svg (her aile bir <symbol>) ve src/lib/font-names.json (adların em cinsinden genişliği).
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Resvg } from '@resvg/resvg-js';

const SIZE = 1000;
/** Satır kutusu: 1,3 em; harflerin oturduğu çizgi üstten 0,95 em. */
const [HEIGHT, BASE] = [1300, 950];
const source = readFileSync('src/lib/fonts.ts', 'utf8');
const fonts = [...source.matchAll(/^ {2}([vs])\('([\w-]+)', '([^']+)', '\w+', (?:\[([\d, ]+)\]|(\d+), (\d+))\)/gm)].map(([, kind, id, name, list, min, max]) => {
  const weights = kind === 's' ? list.split(',').map(Number) : null;
  return { id, name, weight: weights ? (weights.includes(600) ? 600 : weights.at(-1)) : Math.min(Math.max(600, Number(min)), Number(max)) };
});

const folder = mkdtempSync(join(tmpdir(), 'yazi-adlari-'));
async function draw({ id, name, weight }) {
  // Sade bir istemciye Google tek dosya (TrueType) verir; &text yalnızca adın harflerini ister.
  const css = await (await fetch(`https://fonts.googleapis.com/css2?family=${encodeURIComponent(name)}:wght@${weight}&text=${encodeURIComponent(name)}`)).text();
  const url = /url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\) format\('truetype'\)/.exec(css)?.[1];
  if (!url) throw new Error(`${name}: dosya bulunamadı`);
  const file = join(folder, `${id}.ttf`);
  writeFileSync(file, Buffer.from(await (await fetch(url)).arrayBuffer()));
  const svg = new Resvg(
    `<svg xmlns="http://www.w3.org/2000/svg" width="20000" height="${HEIGHT}"><text x="0" y="${BASE}" font-size="${SIZE}" font-family="${name}" font-weight="${weight}">${name}</text></svg>`,
    { font: { fontFiles: [file], loadSystemFonts: false } },
  ).toString();
  const path = [...svg.matchAll(/ d="([^"]+)"/g)].map((m) => m[1]).join(' ')
    .replace(/-?\d+(\.\d+)?/g, (n) => String(Math.round(Number(n))))
    .replace(/\s*([A-Z])\s*/g, '$1').replace(/ -/g, '-');
  if (!path) throw new Error(`${name}: çizilemedi`);
  // Yatay uçlar: komutların mutlak noktaları sırayla x ve y'dir (M, L, Q, C, Z).
  const xs = [...path.matchAll(/[MLQC]([^A-Z]+)/g)].flatMap((m) => m[1].match(/-?\d+/g).map(Number).filter((_, i) => i % 2 === 0));
  const [left, right] = [Math.min(...xs), Math.max(...xs)];
  return { id, width: right - left, symbol: `<symbol id="${id}" viewBox="${left} 0 ${right - left} ${HEIGHT}"><path d="${path}"/></symbol>` };
}

try {
  const names = await Promise.all(fonts.map(draw));
  writeFileSync('src/assets/fonts/names.svg', `<svg xmlns="http://www.w3.org/2000/svg">\n${names.map((n) => n.symbol).join('\n')}\n</svg>\n`);
  writeFileSync('src/lib/font-names.json', `${JSON.stringify(Object.fromEntries(names.map((n) => [n.id, n.width / SIZE])), null, 2)}\n`);
  console.log(`${names.length} aile çizildi.`);
} finally {
  rmSync(folder, { recursive: true, force: true });
}
