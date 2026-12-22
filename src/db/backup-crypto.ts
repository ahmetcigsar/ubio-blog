// Yedeğin şifrelenmesi: AES-256-GCM; anahtar yedek parolasından scrypt ile türetilir. Parola APP_SECRET'ten bağımsızdır:
// sunucu ve ortam değişkenleri kaybolsa da yedek yalnızca parolayla açılır. Dosya:
//   "SITEBAK1" | tuz (16) | iv (12) | etiket (16) | şifreli içerik. Başlık (imza ve tuz) da doğrulamaya katılır.
// Projeden hiçbir şey içe aktarmaz: scripts/database.mjs de kullanır.
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';

const MAGIC = Buffer.from('SITEBAK1');
const SALT = MAGIC.length;
const IV = SALT + 16;
const TAG = IV + 12;
const BODY = TAG + 16;

export interface BackupKey { salt: Buffer; key: Buffer }

const derive = (password: string, salt: Uint8Array) => scryptSync(password.normalize('NFKC'), salt, 32, { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
export function newBackupKey(password: string): BackupKey {
  const salt = randomBytes(16);
  return { salt, key: derive(password, salt) };
}

export const isEncrypted = (data: Uint8Array) => data.length > BODY && MAGIC.equals(data.subarray(0, SALT));
/** Dosya bu anahtarla mı şifrelenmiş (aynı parolayla aynı anda türetilmiş). */
export const madeWith = (data: Uint8Array, k: BackupKey) => k.salt.equals(data.subarray(SALT, IV));

export function encryptBackup(data: Uint8Array, { salt, key }: BackupKey): Buffer {
  const head = Buffer.concat([MAGIC, salt]);
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(head);
  const body = Buffer.concat([c.update(data), c.final()]);
  return Buffer.concat([head, iv, c.getAuthTag(), body]);
}

/** Parola yanlışsa ya da dosya bozuksa null. */
export function decryptBackup(data: Uint8Array, secret: string | BackupKey): Buffer | null {
  const file = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  try {
    const key = typeof secret === 'string' ? derive(secret, file.subarray(SALT, IV)) : secret.key;
    const d = createDecipheriv('aes-256-gcm', key, file.subarray(IV, TAG), { authTagLength: 16 });
    d.setAAD(file.subarray(0, IV));
    d.setAuthTag(file.subarray(TAG, BODY));
    return Buffer.concat([d.update(file.subarray(BODY)), d.final()]);
  } catch {
    return null;
  }
}
