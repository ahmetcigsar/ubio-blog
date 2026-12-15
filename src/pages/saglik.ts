// Sağlık denetimi (Docker HEALTHCHECK ve dışarıdan çalışma izleme): veritabanı okunabiliyor ve veri klasörüne
// yazılabiliyor mu (disk dolu ya da salt okunur kalmış olabilir). Yedeğin durumu bilgi olarak döner; eski yedek
// sunucuyu "hasta" saymaz (yoksa kapsayıcı boş yere yeniden başlatılırdı).
import type { APIRoute } from 'astro';
import { sql } from 'drizzle-orm';
import { probeDisk } from '@platform/database';
import { db } from '../db';
import { backupStatus } from '../lib/server/backup';

export const GET: APIRoute = () => {
  const out: { ok: boolean; db: boolean; disk: boolean; backup: { lastAt: string | null; stale: boolean } } = { ok: false, db: false, disk: false, backup: { lastAt: null, stale: false } };
  try {
    db.run(sql`select 1`);
    out.db = true;
    probeDisk();
    out.disk = true;
    const b = backupStatus();
    out.backup = { lastAt: b.lastAt?.toISOString() ?? null, stale: b.stale };
  } catch (err) {
    console.error('[health]', (err as Error).message);
  }
  out.ok = out.db && out.disk;
  return Response.json(out, { status: out.ok ? 200 : 503, headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });
};
