// @ts-check
import { defineConfig } from 'astro/config';
import node from '@astrojs/node';
import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  site: 'https://ahmet.bio',
  output: 'server',
  adapter: node({ mode: 'standalone' }),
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
    ssr: { external: ['better-sqlite3'] },
  },
});
