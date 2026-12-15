// İki hedef (Node ve Cloudflare) aynı koddan çalışır: ortama bağlı paketler yalnızca src/platform altında kullanılır ve
// Node klasörünün dışa aktardığı her ad Cloudflare klasöründe de vardır.
import { globSync, readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { describe, expect, it } from 'vitest';

const imports = (file: string) => [...readFileSync(file, 'utf8').matchAll(/(?:from\s+|import\(\s*|^import\s+)'([^']+)'/gm)].map((m) => m[1]!);
const names = (file: string) => [...readFileSync(file, 'utf8').matchAll(/^export (?:async )?(?:const|function|class|interface|type) (\w+)/gm)].map((m) => m[1]!).sort();

describe('platform', () => {
  it('ortama bağlı paketler ortak kodda kullanılmaz', () => {
    const NATIVE = /^(better-sqlite3|sharp|@resvg\/.*|cloudflare:.*|(node:)?(fs|fs\/promises|child_process|worker_threads|http|https))$/;
    const found = globSync('src/**/*.{ts,tsx,astro}')
      .filter((f) => !f.startsWith('src/platform/'))
      .flatMap((f) => imports(f).filter((i) => NATIVE.test(i)).map((i) => `${f}: ${i}`));
    expect(found.sort()).toEqual([
      // Yalnızca tür.
      'src/db/site-locale.ts: better-sqlite3',
      // Yalnızca veritabanı dosyasının eski adına bakar; dosya yoksa varsayılana döner.
      'src/lib/server/env.ts: node:fs',
    ]);
  });

  it('Node modüllerinin dışa aktardığı her ad Cloudflare’de de vardır', () => {
    const files = globSync('src/platform/node/*.ts').map((f) => basename(f));
    expect(files.length).toBeGreaterThan(4);
    for (const f of files) expect(names(`src/platform/cloudflare/${f}`), f).toEqual(expect.arrayContaining(names(`src/platform/node/${f}`)));
  });

  it('Cloudflare sınırı: göçlerde birleşik SELECT en çok 5 parça', () => {
    for (const f of globSync('drizzle/*.sql'))
      for (const s of readFileSync(f, 'utf8').split('--> statement-breakpoint')) expect((s.match(/\bUNION\b/gi) ?? []).length, f).toBeLessThan(5);
  });
});
