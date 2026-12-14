import { existsSync } from 'node:fs';
import { defineConfig } from 'drizzle-kit';

// Varsayılan site.db; önceki adla (ahmet.db) bir veritabanı duruyorsa o (bkz. src/lib/server/env.ts).
const fallback = existsSync('./data/site.db') || !existsSync('./data/ahmet.db') ? './data/site.db' : './data/ahmet.db';

export default defineConfig({
  dialect: 'sqlite',
  schema: './src/db/schema.ts',
  out: './drizzle',
  dbCredentials: { url: process.env.DATABASE_PATH ?? fallback },
});
