// @ts-check
import { defineConfig } from 'astro/config';
import node from '@astrojs/node';

export default defineConfig({
  site: 'https://ahmet.bio',
  output: 'server',
  adapter: node({ mode: 'standalone' }),
  security: {
    checkOrigin: true,
    // Traefik (Dokploy) arkasında X-Forwarded-Host'a yalnızca bu alan adları için güvenilir.
    allowedDomains: [
      { hostname: 'ahmet.bio', protocol: 'https' },
      { hostname: 'www.ahmet.bio', protocol: 'https' },
    ],
  },
  vite: {
    ssr: { external: ['better-sqlite3'] },
  },
});
