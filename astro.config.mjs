// @ts-check
import { defineConfig } from 'astro/config';
import node from '@astrojs/node';
import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';
import { lucide } from './scripts/vite-lucide.mjs';
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Sürüm bilgisi (Sistem → Sürüm): commit derleme ortamından (SOURCE_COMMIT, Docker'da build argümanı) ya da yerel
// git deposundan okunur; ikisi de yoksa boş kalır.
let commit = process.env.SOURCE_COMMIT?.trim() || null;
if (!commit) {
  try {
    commit = execSync('git rev-parse HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    commit = null;
  }
}
// Sürüm numarası package.json'dan okunur (bkz. CHANGELOG.md).
const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
const BUILD = { version, commit, at: new Date().toISOString() };

// Sitenin adresi çalışma anında SITE_URL'den okunur (bkz. src/lib/server/env.ts). Derleme sırasında da tanımlıysa
// Astro'ya bildirilir: istek adresi (Astro.url) o alan adını taşır. Tanımlı değilse (hazır imaj) Astro isteği
// localhost sayar; site buna dayanmaz: bağlantılar, canonical ve köken denetimi SITE_URL'i kullanır.
let siteUrl = null;
try {
  siteUrl = process.env.SITE_URL?.trim() ? new URL(process.env.SITE_URL.trim()) : null;
} catch {
  siteUrl = null;
}
const hosts = siteUrl ? [siteUrl.hostname, siteUrl.hostname.startsWith('www.') ? siteUrl.hostname.slice(4) : `www.${siteUrl.hostname}`] : [];

// Hedef: Node sunucusu (varsayılan; Docker) ya da Cloudflare (pnpm build:cloudflare). Ortama bağlı kod src/platform
// altındadır; `@platform` seçilen hedefin klasörünü gösterir.
const CLOUDFLARE = process.env.TARGET === 'cloudflare';
const platform = fileURLToPath(new URL(`./src/platform/${CLOUDFLARE ? 'cloudflare' : 'node'}`, import.meta.url));
const adapter = CLOUDFLARE
  ? (await import('@astrojs/cloudflare')).default({ imageService: 'passthrough' })
  : // Gövde sınırı: en büyük gönderim yönetimdeki dosya yüklemesi (İndirmeler, 2 GB; bkz. platform/node/runtime → UPLOAD_LIMIT).
    // Yönetici olmayan gönderimler middleware'de ayrıca sınırlıdır: oturumsuz hiçbir istek 64 KB'tan (anahtarlı API'de 1 MB'tan) büyük gövde taşıyamaz.
    node({ mode: 'standalone', bodySizeLimit: 2 * 1024 * 1024 * 1024 + 1024 * 1024 });

export default defineConfig({
  site: siteUrl?.origin,
  output: 'server',
  adapter,
  ...(CLOUDFLARE ? { outDir: './dist/cloudflare', session: false } : {}),
  // React ve Tailwind yalnızca yönetim panelinde kullanılır; ziyaretçi sayfaları bunları yüklemez.
  integrations: [react()],
  security: {
    // Köken denetimi ara katmanda, çalışma anındaki SITE_URL'e göre yapılır (bkz. src/lib/server/origin.ts):
    // yerleşik denetim derleme anındaki alan adına bağlıdır.
    checkOrigin: false,
    // Ters vekil arkasında X-Forwarded-Host'a yalnızca sitenin kendi alan adı için güvenilir.
    allowedDomains: siteUrl ? hosts.map((hostname) => ({ hostname, protocol: siteUrl.protocol.replace(':', '') })) : [],
  },
  vite: {
    resolve: { alias: { '@platform': platform, ...(CLOUDFLARE ? { 'better-sqlite3': `${platform}/sqlite.ts` } : {}) } },
    plugins: [tailwindcss(), lucide()],
    // Kod temalarının küçük dosyaları da ayrı dosya kalır: data: adresine gömülen yazı tipini güvenlik başlığı (font-src 'self') engeller.
    build: { assetsInlineLimit: (file) => (file.includes('/src/themes/') ? false : undefined) },
    define: { __BUILD__: JSON.stringify(BUILD) },
    ssr: CLOUDFLARE ? {} : { external: ['better-sqlite3'] },
  },
});
