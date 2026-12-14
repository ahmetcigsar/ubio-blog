// @ts-check
import { defineConfig } from 'astro/config';
import node from '@astrojs/node';
import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';
import { execSync } from 'node:child_process';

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
const BUILD = { commit, at: new Date().toISOString() };

export default defineConfig({
  site: 'https://ahmet.bio',
  output: 'server',
  // Gövde sınırı: en büyük gönderim yönetimdeki görsel yüklemesi (25 MB). Ziyaretçi formları middleware'de ayrıca 64 KB ile sınırlıdır.
  adapter: node({ mode: 'standalone', bodySizeLimit: 30 * 1024 * 1024 }),
  // React ve Tailwind yalnızca yönetim panelinde kullanılır; ziyaretçi sayfaları bunları yüklemez.
  integrations: [react()],
  security: {
    checkOrigin: true,
    // Traefik (Dokploy) arkasında X-Forwarded-Host'a yalnızca bu alan adları için güvenilir.
    allowedDomains: [
      { hostname: 'ahmet.bio', protocol: 'https' },
      { hostname: 'www.ahmet.bio', protocol: 'https' },
    ],
  },
  vite: {
    plugins: [tailwindcss()],
    define: { __BUILD__: JSON.stringify(BUILD) },
    ssr: { external: ['better-sqlite3'] },
  },
});
