import { defineConfig } from 'vitest/config';

// Uçtan uca testler: site derlenir, geçici veritabanıyla gerçek sunucu açılır ve sayfalar istenir (pnpm test:e2e).
export default defineConfig({
  test: {
    include: ['tests/e2e/**/*.test.ts'],
    globalSetup: ['tests/e2e/server.ts'],
    testTimeout: 20_000,
    // Bütün dosyalar aynı sunucuyu ve veritabanını kullanır; bakım modu gibi siteyi kapatan testler diğerlerini bozmasın.
    fileParallelism: false,
    hookTimeout: 120_000,
  },
});
