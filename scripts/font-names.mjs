// Yazı tipi seçicisindeki ad örnekleri: katalogdaki her ailenin adını kendi harfleriyle çizgiye çevirir. Panel listeyi
// gösterirken yazı tipi dosyası indirmez, Google'a bağlanmaz. Katalog (src/lib/fonts.ts) değişince elle çalıştırılır:
//   node scripts/font-names.mjs
// Çıktı: src/assets/fonts/names.svg (her aile bir <symbol>) ve src/lib/font-names.json (adların em cinsinden genişliği).
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Resvg } from '@resvg/resvg-js';

/** Çizimin em'i. Panelde adlar 20 piksel kadardır: 400 birim iki kat yoğun ekranda da pürüzsüzdür. */
const SIZE = 400;
/** Satır kutusu: 1,3 em; harflerin oturduğu çizgi üstten 0,95 em. */
const [HEIGHT, BASE] = [SIZE * 1.3, SIZE * 0.95];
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
  // usvg yalnızca mutlak M, L, Q, C ve Z yazar. Noktalar tam sayıya yuvarlanır ve öncekine göre yazılır: dosya yarıya iner.
  const xs = [];
  let path = '';
  let [x, y] = [0, 0];
  let start = [0, 0];
  for (const [, command, args] of [...svg.matchAll(/ d="([^"]+)"/g)].map((m) => m[1]).join(' ').matchAll(/([A-Za-z])([^A-Za-z]*)/g)) {
    if (command === 'Z') {
      path += 'z';
      [x, y] = start;
      continue;
    }
    if (!'MLQC'.includes(command)) throw new Error(`${name}: beklenmeyen komut ${command}`);
    const points = args.trim().split(/[\s,]+/).map((n) => Math.round(Number(n)));
    xs.push(...points.filter((_, k) => k % 2 === 0));
    // İlk M mutlak başlangıçtır; (0, 0)'dan göreli yazılınca da aynıdır.
    path += command.toLowerCase() + points.map((n, k) => n - (k % 2 ? y : x)).join(' ').replace(/ -/g, '-');
    [x, y] = points.slice(-2);
    if (command === 'M') start = [x, y];
  }
  if (!path) throw new Error(`${name}: çizilemedi`);
  const [left, right] = [Math.min(...xs), Math.max(...xs)];
  return { id, width: right - left, symbol: `<symbol id="${id}" viewBox="${left} 0 ${right - left} ${HEIGHT}"><path d="${path}"/></symbol>` };
}

try {
  const names = await Promise.all(fonts.map(draw));
  writeFileSync('src/assets/fonts/names.svg', `<svg xmlns="http://www.w3.org/2000/svg">\n${names.map((n) => n.symbol).join('\n')}\n</svg>\n`);
  writeFileSync('src/lib/font-names.json', `${JSON.stringify(Object.fromEntries(names.map((n) => [n.id, Math.round((n.width / SIZE) * 1000) / 1000])), null, 2)}\n`);
  console.log(`${names.length} aile çizildi.`);
} finally {
  rmSync(folder, { recursive: true, force: true });
}
