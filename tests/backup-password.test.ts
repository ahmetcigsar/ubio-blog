// Yedek parolası: yedek şifreli yazılır, yalnızca parolayla açılır, haftalık denetim bozuk dosyayı yakalar.
import './setup';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { env } from '../src/lib/server/env';
import { decryptBackup, encryptBackup, isEncrypted, newBackupKey } from '../src/db/backup-crypto';
import { BackupPasswordError, backupEncrypted, backupStatus, chooseBackup, listBackups, removeBackupPassword, restoreBackup, runBackup, setBackupPassword, testBackup } from '../src/lib/server/backup';
import { getSettings, setSetting } from '../src/lib/server/content';

const dir = mkdtempSync(join(tmpdir(), 'ubio-yedek-parola-'));
const before = env.databasePath;
beforeAll(async () => { env.databasePath = join(dir, 'site.db'); await chooseBackup({ kind: 'own', keep: '30' }); });
afterAll(() => { env.databasePath = before; rmSync(dir, { recursive: true, force: true }); });

const FIRST = 'yedek-parolasi-bir';
const newest = () => join(dir, 'backups', readdirSync(join(dir, 'backups')).sort().at(-1)!);
const pause = () => new Promise((r) => setTimeout(r, 5));

describe('yedek parolası', () => {
  it('şifreler; yanlış parola ve değiştirilmiş dosya açılmaz', () => {
    const data = new TextEncoder().encode('içerik');
    const file = encryptBackup(data, newBackupKey(FIRST));
    expect(isEncrypted(file)).toBe(true);
    expect(isEncrypted(data)).toBe(false);
    expect(decryptBackup(file, FIRST)!.toString()).toBe('içerik');
    expect(decryptBackup(file, 'baska')).toBeNull();
    const changed = Buffer.from(file);
    changed[changed.length - 1]! ^= 1;
    expect(decryptBackup(changed, FIRST)).toBeNull();
  });

  it('kısa ve iki kez aynı yazılmamış parola reddedilir', () => {
    expect(() => setBackupPassword('kisa', 'kisa')).toThrow();
    expect(() => setBackupPassword(FIRST, `${FIRST}x`)).toThrow();
    expect(backupEncrypted()).toBe(false);
  });

  it('yedek şifreli yazılır, denetlenir ve geri yüklenir; parola ayarlarda durmaz', async () => {
    setSetting('siteName', 'Şifreli yedekteki ad');
    setBackupPassword(FIRST, FIRST);
    expect(JSON.stringify(getSettings())).not.toContain(FIRST);
    await runBackup();
    expect((await listBackups())[0]!.name).toMatch(/\.enc$/);
    const file = readFileSync(newest());
    expect(isEncrypted(file)).toBe(true);
    await testBackup();
    expect(backupStatus().testedAt).not.toBeNull();
    setSetting('siteName', 'Sonraki ad');
    await pause();
    // Bu sitenin kayıtlı anahtarıyla parola sorulmadan açılır.
    await restoreBackup(file);
    expect(getSettings().siteName).toBe('Şifreli yedekteki ad');

    // Başka bir kurulumda (anahtar yok) parola gerekir.
    removeBackupPassword();
    await expect(restoreBackup(file)).rejects.toBeInstanceOf(BackupPasswordError);
    await expect(restoreBackup(file, 'yanlis-parola-123')).rejects.toBeInstanceOf(BackupPasswordError);
    await pause();
    await restoreBackup(file, FIRST);
  });

  it('parola değişince eski yedek bozuk sayılmaz; bozuk yedek hata olarak kalır', async () => {
    setBackupPassword(FIRST, FIRST);
    await pause();
    await runBackup();
    setBackupPassword('ikinci-yedek-parolasi', 'ikinci-yedek-parolasi');
    await expect(testBackup()).rejects.toBeInstanceOf(BackupPasswordError);
    expect(backupStatus().testError).toBeNull();
    await pause();
    await runBackup();
    const file = readFileSync(newest());
    file[file.length - 5]! ^= 1;
    writeFileSync(newest(), file);
    await expect(testBackup()).rejects.toThrow();
    expect(backupStatus().testError).toBeTruthy();
    await pause();
    await runBackup();
    await testBackup();
    expect(backupStatus().testError).toBeNull();
  });

  it('APP_SECRET değişip anahtar okunamayınca şifresiz yedek yazılmaz', async () => {
    const n = readdirSync(join(dir, 'backups')).length;
    setSetting('backupKey', 'v1:bozuk');
    await expect(runBackup()).rejects.toThrow(/APP_SECRET/);
    expect(readdirSync(join(dir, 'backups'))).toHaveLength(n);
    removeBackupPassword();
  });

  it('dosya sunucudan bağımsız olarak komut satırında açılır', async () => {
    setBackupPassword(FIRST, FIRST);
    await pause();
    await runBackup();
    removeBackupPassword();
    const out = join(dir, 'acik.db.gz');
    execFileSync('node', ['scripts/database.mjs', 'decrypt', newest(), out], { env: { ...process.env, BACKUP_PASSWORD: FIRST }, stdio: 'pipe' });
    expect(gunzipSync(readFileSync(out)).subarray(0, 15).toString()).toBe('SQLite format 3');
  });
});
