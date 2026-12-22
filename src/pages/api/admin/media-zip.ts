// Medya kütüphanesinde seçilen dosyaların özgün hâlleri tek bir ZIP olarak: ?ids=<kimlik>,<kimlik>…
import { pt } from '../../../lib/pt';
import { imagesById } from '../../../lib/server/images';
import { handler, jsonError } from '../../../lib/server/http';
import { readObject } from '../../../lib/server/storage';
import { zipStream } from '../../../lib/server/zip';
import { zonedDay } from '../../../lib/time';

const MAX_BYTES = 4_000_000_000;

export const GET = handler('media zip', async ({ url }) => {
  const ids = (url.searchParams.get('ids') ?? '').split(',').filter((id) => /^[A-Za-z0-9_-]{12}$/.test(id)).slice(0, 500);
  const rows = imagesById(ids);
  if (!rows.length) return jsonError(pt('Select images.'));
  if (rows.reduce((a, r) => a + (r.bytes ?? 0), 0) > MAX_BYTES) return jsonError(pt('The selected files are over 4 GB. Select fewer files.'));
  // Aynı ad iki kez geçemez: ikincisi "foto (2).jpg" olur.
  const taken = new Set<string>();
  const nameOf = (r: (typeof rows)[number]) => {
    const ext = r.originalKey.split('.').pop()!;
    const base = (r.name ?? r.id).replace(/\.\w{2,5}$/, '').replace(/[\\/:*?"<>|]/g, '-') || r.id;
    let name = `${base}.${ext}`;
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base} (${n}).${ext}`;
    taken.add(name.toLowerCase());
    return name;
  };
  const files = rows.map((r) => ({ name: nameOf(r), date: r.createdAt, read: () => readObject(r.originalKey) }));
  const day = zonedDay();
  return new Response(zipStream(files), { headers: { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="media-${day}.zip"`, 'Cache-Control': 'no-store' } });
}, () => pt('Could not be exported.'));
