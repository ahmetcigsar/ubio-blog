// Küçük bir ZIP yazıcısı ve okuyucusu (sıkıştırma: deflate): yazıları Markdown olarak dışa ve içe aktarmak için. Bağımlılık eklememek için
// yalnızca gereken kadarı: tek parça, şifresiz, UTF-8 dosya adları, 4 GB altı.
import { crc32, deflateRawSync, inflateRawSync } from 'node:zlib';

/** Tarihi ZIP'in DOS biçimine çevirir (yerel saat; 1980 öncesi 1980 olur). */
function dos(d: Date) {
  const y = Math.max(1980, d.getFullYear());
  return { time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), date: ((y - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate() };
}

export function zip(files: { name: string; data: string | Buffer; date?: Date }[]): Buffer {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const f of files) {
    const data = Buffer.isBuffer(f.data) ? f.data : Buffer.from(f.data, 'utf8');
    const packed = deflateRawSync(data);
    const name = Buffer.from(f.name, 'utf8');
    const crc = crc32(data) >>> 0;
    const { time, date } = dos(f.date ?? new Date());
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // gereken sürüm
    local.writeUInt16LE(0x0800, 6); // UTF-8 ad
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    parts.push(local, name, packed);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(20, 4);
    c.writeUInt16LE(20, 6);
    c.writeUInt16LE(0x0800, 8);
    c.writeUInt16LE(8, 10);
    c.writeUInt16LE(time, 12);
    c.writeUInt16LE(date, 14);
    c.writeUInt32LE(crc, 16);
    c.writeUInt32LE(packed.length, 20);
    c.writeUInt32LE(data.length, 24);
    c.writeUInt16LE(name.length, 28);
    // ek alan, yorum, disk, iç/dış öznitelik: boş
    c.writeUInt32LE(offset, 42);
    central.push(c, name);
    offset += 30 + name.length + packed.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, dir, end]);
}

/** Büyük dosyalar için ZIP akışı: dosyalar sırayla, istendikçe okunur ve sıkıştırılmadan yazılır (fotoğraf ve video zaten
 *  sıkışıktır); bellekte aynı anda tek dosya durur. Toplam 4 GB'ın altında olmalıdır. */
export function zipStream(files: { name: string; date: Date; read: () => Promise<Uint8Array | null> }[]): ReadableStream<Uint8Array> {
  const central: Buffer[] = [];
  let offset = 0;
  let at = 0;
  return new ReadableStream<Uint8Array>({
    async pull(out) {
      while (at < files.length) {
        const f = files[at++]!;
        const data = await f.read();
        // Deposunda bulunmayan dosya atlanır.
        if (!data) continue;
        const name = Buffer.from(f.name, 'utf8');
        const { time, date } = dos(f.date);
        const head = Buffer.alloc(26);
        head.writeUInt16LE(20, 0); // gereken sürüm
        head.writeUInt16LE(0x0800, 2); // UTF-8 ad
        head.writeUInt16LE(0, 4); // sıkıştırılmamış
        head.writeUInt16LE(time, 6);
        head.writeUInt16LE(date, 8);
        head.writeUInt32LE(crc32(data) >>> 0, 10);
        head.writeUInt32LE(data.byteLength, 14);
        head.writeUInt32LE(data.byteLength, 18);
        head.writeUInt16LE(name.length, 22);
        const local = Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), head, name]);
        const tail = Buffer.alloc(14);
        tail.writeUInt32LE(offset, 10);
        central.push(Buffer.concat([Buffer.from([0x50, 0x4b, 1, 2, 20, 0]), head, tail, name]));
        offset += local.length + data.byteLength;
        out.enqueue(new Uint8Array(local));
        if (data.byteLength) out.enqueue(data);
        return;
      }
      const dir = Buffer.concat(central);
      const end = Buffer.alloc(22);
      end.writeUInt32LE(0x06054b50, 0);
      end.writeUInt16LE(central.length, 8);
      end.writeUInt16LE(central.length, 10);
      end.writeUInt32LE(dir.length, 12);
      end.writeUInt32LE(offset, 16);
      out.enqueue(new Uint8Array(Buffer.concat([dir, end])));
      out.close();
    },
  }, { highWaterMark: 0 });
}

/** Arşivdeki dosyalar (klasörler ve macOS'un gizli kopyaları dışında). Açılmış toplam boyut `maxBytes` ile sınırlıdır:
 *  küçük görünüp belleği dolduran arşiv açılmaz. Şifreli ya da tanınmayan biçimde hata verir. */
export function unzip(data: Uint8Array, maxBytes = 200 * 1024 * 1024): { name: string; data: Buffer }[] {
  const b = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  let end = b.length - 22;
  while (end >= 0 && b.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error('Not a ZIP file.');
  const out: { name: string; data: Buffer }[] = [];
  let left = maxBytes;
  let at = b.readUInt32LE(end + 16);
  for (let i = b.readUInt16LE(end + 10); i > 0; i--) {
    if (b.readUInt32LE(at) !== 0x02014b50) throw new Error('The ZIP file is damaged.');
    const flags = b.readUInt16LE(at + 8);
    const method = b.readUInt16LE(at + 10);
    const packed = b.readUInt32LE(at + 20);
    const nameLength = b.readUInt16LE(at + 28);
    const name = b.toString('utf8', at + 46, at + 46 + nameLength);
    const local = b.readUInt32LE(at + 42);
    at += 46 + nameLength + b.readUInt16LE(at + 30) + b.readUInt16LE(at + 32);
    if (name.endsWith('/') || /(^|\/)(__MACOSX|\.)/.test(name)) continue;
    if (flags & 1) throw new Error('The ZIP file is encrypted.');
    if (method !== 0 && method !== 8) throw new Error('The ZIP file uses an unsupported compression method.');
    const start = local + 30 + b.readUInt16LE(local + 26) + b.readUInt16LE(local + 28);
    const raw = b.subarray(start, start + packed);
    const file = method ? inflateRawSync(raw, { maxOutputLength: Math.max(1, left) }) : Buffer.from(raw);
    left -= file.length;
    if (left < 0) throw new Error('The ZIP file is too large when unpacked.');
    out.push({ name, data: file });
  }
  return out;
}
