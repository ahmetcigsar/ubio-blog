// Testler gerçek veritabanına dokunmaz: her test dosyası geçici bir SQLite dosyası açar; göçler açılışta uygulanır.
import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll } from 'vitest';

const file = join(tmpdir(), `ahmet-bio-test-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
process.env.DATABASE_PATH = file;
process.env.APP_SECRET ??= 'test-secret';
// Önceki test dosyasının bağlantısı yeniden kullanılmasın.
delete (globalThis as { __db?: unknown }).__db;

afterAll(() => {
  for (const f of [file, `${file}-wal`, `${file}-shm`]) rmSync(f, { force: true });
});
