import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    // Her test dosyası kendi geçici veritabanıyla çalışır (bkz. tests/setup.ts).
    setupFiles: ['tests/setup.ts'],
  },
});
