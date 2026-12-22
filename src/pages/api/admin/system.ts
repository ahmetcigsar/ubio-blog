// Sistem işlemleri: entegrasyon denemesi, elle yedek, yedek listesi, veritabanı bütünlük denetimi ve sıkıştırma. Kullanılmayan görsellerin toplu silinmesi
// Medya kütüphanesinin ucundadır (/api/admin/images).
import { pt } from '../../../lib/pt';
import { audit } from '../../../lib/server/audit';
import { notifySecurityChange } from '../../../lib/server/security-mail';
import { backupStatus, chooseBackup, listBackups, removeBackupPassword, runBackup, setBackupPassword, testBackup } from '../../../lib/server/backup';
import { checkIntegrity, compactDatabase, integrations, testIntegration, type IntegrationKey } from '../../../lib/server/system';
import { handler } from '../../../lib/server/http';
import { saveKeepDays } from '../../../lib/server/site-settings';
import { checkForUpdate, setUpdateCheck } from '../../../lib/server/updates';
import { reauthRequired } from '../../../lib/server/auth';
import { cancelPendingStorage, chooseCaptcha, chooseImageEngine, chooseMail, chooseStorage, mailConfig, pendingStorage, ProviderError, type MailInput, type StorageInput } from '../../../lib/server/providers';
import { isKeyed, removeKeys, saveKeys } from '../../../lib/server/keys';
import { moveStatus, probeStorage, startStorageMove } from '../../../lib/server/storage-move';

export const POST = handler('system', async ({ request, locals, cookies }) => {
  const b = (await request.json().catch(() => null)) as { action?: string; key?: string; part?: string; data?: Record<string, unknown> } | null;
  const ctx = { ip: locals.ip, userAgent: request.headers.get('user-agent'), country: locals.country };
  if (b?.action === 'test') {
    const item = integrations().find((i) => i.key === b.key && i.testable);
    if (!item) return Response.json({ error: pt('This integration cannot be tested.') }, { status: 400 });
    return Response.json(await testIntegration(item.key as IntegrationKey));
  }
  if (b?.action === 'backup') {
    try {
      await runBackup();
      audit('yedek', null, ctx);
      const s = backupStatus();
      return Response.json({ ok: true, lastAt: s.lastAt?.toISOString() ?? null, lastSize: s.lastSize });
    } catch (err) {
      console.error('[backup]', err);
      return Response.json({ error: (err as Error).message || pt('The backup failed.') }, { status: 400 });
    }
  }
  if (b?.action === 'backup-test') {
    try {
      const { name } = await testBackup();
      audit('yedek-dene', name, ctx);
      return Response.json({ ok: true });
    } catch (err) {
      return Response.json({ error: (err as Error).message || pt('The backup could not be read.') }, { status: 400 });
    }
  }
  if (b?.action === 'backups') {
    try {
      return Response.json({ items: await listBackups() });
    } catch (err) {
      console.error('[backup list]', err);
      return Response.json({ error: (err as Error).message || pt('The backups could not be listed.') }, { status: 400 });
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
            return Response.json({ error: pt('The new storage could not be written to; the setting was not saved. {v1}', { v1: (err as Error).message?.slice(0, 200) ?? '' }).trim() }, { status: 400 });
          }
          startStorageMove();
        }
        audit('saglayici', moved ? pt('Storage changed; files are being moved') : pt('Storage setting'), ctx);
        return Response.json({ ok: true, moved });
      }
      if (b.part === 'storage-cancel') {
        if (moveStatus().running) return Response.json({ error: pt('The move is still running; wait for it to finish.') }, { status: 400 });
        cancelPendingStorage();
        return Response.json({ ok: true });
      }
      if (b.part === 'storage-retry') {
        startStorageMove();
        return Response.json({ ok: true, moved: true });
      }
      if (b.part === 'keys' || b.part === 'keys-remove') {
        const integration = String(d.integration ?? '');
        if (!isKeyed(integration)) return Response.json({ error: pt('Invalid request.') }, { status: 400 });
        if (b.part === 'keys') saveKeys(integration, d);
        else removeKeys(integration);
        const label = integrations().find((i) => i.key === integration)?.label ?? integration;
        audit('saglayici', b.part === 'keys' ? pt('{label}: key saved', { label }) : pt('{label}: key removed', { label }), ctx);
        return Response.json({ ok: true });
      }
      if (b.part === 'backup-password') {
        if (d.off) removeBackupPassword();
        else setBackupPassword(String(d.password ?? ''), String(d.repeat ?? ''));
        const what = d.off ? pt('Backup encryption was turned off') : pt('The backup password was set');
        audit('saglayici', what, ctx);
        notifySecurityChange(what, ctx);
        return Response.json({ ok: true });
      }
      const mailBefore = mailConfig();
      if (b.part === 'images') chooseImageEngine(String(d.engine ?? ''));
      else if (b.part === 'mail') chooseMail(d as MailInput);
      else if (b.part === 'backup') await chooseBackup(d);
      else if (b.part === 'captcha') chooseCaptcha(d as { kind?: string; siteKey?: string; secretKey?: string });
      else return Response.json({ error: pt('Invalid request.') }, { status: 400 });
      audit('saglayici', { images: pt('Image resizing'), mail: pt('Email server'), backup: pt('Database backup'), captcha: pt('Bot protection') }[b.part] ?? null, ctx);
      // Giriş kodları ve uyarılar e-postayla gider: sunucu değişince haber önceki sunucudan gönderilir.
      if (b.part === 'mail' && JSON.stringify(mailBefore.config) !== JSON.stringify(mailConfig().config)) notifySecurityChange(pt('The email server was changed. Sign-in codes and warnings are now sent through it.'), ctx, mailBefore.ready ? mailBefore.config : null);
      if (b.part === 'backup') notifySecurityChange(pt('The settings for database backups were changed.'), ctx);
      return Response.json({ ok: true });
    } catch (err) {
      if (err instanceof ProviderError) return Response.json({ error: err.message }, { status: 400 });
      throw err;
    }
  }
  if (b?.action === 'retention') {
    saveKeepDays(b.data ?? {});
    audit('site-kaydet', pt('Data retention'), ctx);
    return Response.json({ ok: true });
  }
  if (b?.action === 'update-check') {
    setUpdateCheck(b.data?.on !== false);
    return Response.json({ update: b.data?.on === false ? null : await checkForUpdate() });
  }
  if (b?.action === 'move-status') return Response.json(moveStatus());
  if (b?.action === 'integrity') return Response.json(checkIntegrity());
  if (b?.action === 'compact') {
    const r = compactDatabase();
    audit('veritabani-bakim', r.saved ? pt('{v1} KB freed', { v1: Math.round(r.saved / 1024) }) : null, ctx);
    return Response.json(r);
  }
  return Response.json({ error: pt('Invalid request.') }, { status: 400 });
});
