// Sistem işlemleri: entegrasyon denemesi, elle yedek, kullanılmayan görselleri silme.
import { audit } from '../../../lib/server/audit';
import { backupStatus, listBackups, runBackup } from '../../../lib/server/backup';
import { deleteOrphanImages } from '../../../lib/server/images';
import { integrations, testIntegration, type IntegrationKey } from '../../../lib/server/system';
import { handler } from '../../../lib/server/http';

export const POST = handler('sistem', async ({ request, locals }) => {
  const b = (await request.json().catch(() => null)) as { action?: string; key?: string } | null;
  const ctx = { ip: locals.ip, userAgent: request.headers.get('user-agent') };
  if (b?.action === 'test') {
    const item = integrations().find((i) => i.key === b.key && i.testable);
    if (!item) return Response.json({ error: 'Bu entegrasyon denenemez.' }, { status: 400 });
    return Response.json(await testIntegration(item.key as IntegrationKey));
  }
  if (b?.action === 'backup') {
    try {
      await runBackup();
      audit('yedek', null, ctx);
      const s = backupStatus();
      return Response.json({ ok: true, lastAt: s.lastAt?.toISOString() ?? null, lastSize: s.lastSize });
    } catch (err) {
      console.error('[yedek]', err);
      return Response.json({ error: (err as Error).message || 'Yedek alınamadı.' }, { status: 400 });
    }
  }
  if (b?.action === 'backups') {
    try {
      return Response.json({ items: await listBackups() });
    } catch (err) {
      console.error('[yedek listesi]', err);
      return Response.json({ error: (err as Error).message || 'Yedekler listelenemedi.' }, { status: 400 });
    }
  }
  if (b?.action === 'cleanup') {
    const n = await deleteOrphanImages();
    if (n) audit('gorsel-temizle', `${n} görsel`, ctx);
    return Response.json({ ok: true, deleted: n });
  }
  return Response.json({ error: 'Geçersiz istek.' }, { status: 400 });
});
