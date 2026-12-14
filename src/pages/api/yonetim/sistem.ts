// Sistem işlemleri: entegrasyon denemesi, elle yedek, yedek listesi, veritabanı bütünlük denetimi ve sıkıştırma. Kullanılmayan görsellerin toplu silinmesi
// Medya kütüphanesinin ucundadır (/api/yonetim/gorseller).
import { audit } from '../../../lib/server/audit';
import { backupStatus, listBackups, runBackup } from '../../../lib/server/backup';
import { checkIntegrity, compactDatabase, integrations, testIntegration, type IntegrationKey } from '../../../lib/server/system';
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
  if (b?.action === 'integrity') return Response.json(checkIntegrity());
  if (b?.action === 'compact') {
    const r = compactDatabase();
    audit('veritabani-bakim', r.saved ? `${Math.round(r.saved / 1024)} KB kazanıldı` : null, ctx);
    return Response.json(r);
  }
  return Response.json({ error: 'Geçersiz istek.' }, { status: 400 });
});
