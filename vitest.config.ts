import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { alias: { '@platform': new URL('./src/platform/node', import.meta.url).pathname, '@': new URL('./src', import.meta.url).pathname } },
  test: {
    include: ['tests/**/*.test.ts'],
    // Uçtan uca testler ayrı çalışır (pnpm test:e2e; bkz. vitest.e2e.config.ts).
    exclude: ['tests/e2e/**', 'node_modules/**'],
    // Her test dosyası kendi geçici veritabanıyla çalışır (bkz. tests/setup.ts).
    setupFiles: ['tests/setup.ts'],
  },
});
