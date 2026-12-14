// Sistem işlemleri: entegrasyon denemesi, elle yedek, yedek listesi, veritabanı bütünlük denetimi ve sıkıştırma. Kullanılmayan görsellerin toplu silinmesi
// Medya kütüphanesinin ucundadır (/api/yonetim/gorseller).
import { audit } from '../../../lib/server/audit';
import { backupStatus, listBackups, runBackup } from '../../../lib/server/backup';
import { checkIntegrity, compactDatabase, integrations, testIntegration, type IntegrationKey } from '../../../lib/server/system';
import { handler } from '../../../lib/server/http';
import { reauthRequired } from '../../../lib/server/auth';
import { cancelPendingStorage, chooseCaptcha, chooseImageEngine, chooseMail, chooseStorage, pendingStorage, ProviderError, type MailInput, type StorageInput } from '../../../lib/server/providers';
import { moveStatus, probeStorage, startStorageMove } from '../../../lib/server/storage-move';

export const POST = handler('sistem', async ({ request, locals, cookies }) => {
  const b = (await request.json().catch(() => null)) as { action?: string; key?: string; part?: string; data?: Record<string, unknown> } | null;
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
  // Sağlayıcı ayarları (depolama, görsel boyutları, e-posta, bot koruması). Anahtar ve sunucu değiştirdiği için
  // kimlik taze olmalı: e-posta sunucusunu değiştirebilen biri giriş kodlarını kendine yönlendirebilir.
  if (b?.action === 'provider') {
    const denied = reauthRequired(cookies);
    if (denied) return denied;
    const d = b.data ?? {};
    try {
      if (b.part === 'storage') {
        const { moved } = chooseStorage(d as unknown as StorageInput);
        if (moved) {
          // Yanlış ayarla taşıma başlamasın: hedef depo önce denenir.
          try {
            await probeStorage(pendingStorage()!);
          } catch (err) {
            cancelPendingStorage();
            return Response.json({ error: `Yeni depoya yazılamadı; ayar kaydedilmedi. ${(err as Error).message?.slice(0, 200) ?? ''}`.trim() }, { status: 400 });
          }
          startStorageMove();
        }
        audit('saglayici', moved ? 'Depolama değişti; dosyalar taşınıyor' : 'Depolama ayarı', ctx);
        return Response.json({ ok: true, moved });
      }
      if (b.part === 'storage-cancel') {
        if (moveStatus().running) return Response.json({ error: 'Taşıma sürüyor; bitmesini bekleyin.' }, { status: 400 });
        cancelPendingStorage();
        return Response.json({ ok: true });
      }
      if (b.part === 'storage-retry') {
        startStorageMove();
        return Response.json({ ok: true, moved: true });
      }
      if (b.part === 'images') chooseImageEngine(String(d.engine ?? ''));
      else if (b.part === 'mail') chooseMail(d as MailInput);
      else if (b.part === 'captcha') chooseCaptcha(d as { kind?: string; siteKey?: string; secretKey?: string });
      else return Response.json({ error: 'Geçersiz istek.' }, { status: 400 });
      audit('saglayici', { images: 'Görsel boyutlandırma', mail: 'E-posta sunucusu', captcha: 'Bot koruması' }[b.part] ?? null, ctx);
      return Response.json({ ok: true });
    } catch (err) {
      if (err instanceof ProviderError) return Response.json({ error: err.message }, { status: 400 });
      throw err;
    }
  }
  if (b?.action === 'move-status') return Response.json(moveStatus());
  if (b?.action === 'integrity') return Response.json(checkIntegrity());
  if (b?.action === 'compact') {
    const r = compactDatabase();
    audit('veritabani-bakim', r.saved ? `${Math.round(r.saved / 1024)} KB kazanıldı` : null, ctx);
    return Response.json(r);
  }
  return Response.json({ error: 'Geçersiz istek.' }, { status: 400 });
});
