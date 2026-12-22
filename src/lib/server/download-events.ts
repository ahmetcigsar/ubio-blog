// Yeni sürümün ortak yolu: panelden de API'den de yüklense aynı kayıt, webhook ve önbellek temizliği çalışır.
import { eq } from 'drizzle-orm';
import { db, schema } from '../../db';
import { defaultLocale, path } from '../i18n';
import { addVersion, type StoredUpload } from './downloads';
import { env } from './env';
import { clearRenderCache } from './markdown';
import { emit } from './outbox';

export function publishVersion(downloadId: number, upload: StoredUpload, opts: { label?: string; note?: string; keepPrevious?: boolean } = {}) {
  const versionId = addVersion(downloadId, upload, opts);
  const file = db.select().from(schema.downloads).where(eq(schema.downloads.id, downloadId)).get()!;
  const version = db.select().from(schema.downloadVersions).where(eq(schema.downloadVersions.id, versionId)).get()!;
  // Gizli bağlantının adresi dışarıya gönderilmez; kapalı dosyanın adresi yoktur.
  const url = file.visibility === 'public' || file.visibility === 'password' ? env.siteUrl + path(defaultLocale(), 'downloads', file.slug) : null;
  emit('download.version', { id: file.id, title: file.title, url, version: version.label, note: version.note, fileName: version.fileName, size: version.size, sha256: version.sha256 });
  clearRenderCache();
  return { file, version, url };
}
