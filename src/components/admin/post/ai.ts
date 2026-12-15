import { pt } from '@/lib/pt';
// Yapay zekâ isteği (bkz. api/yonetim/yz): yanıt satır satır akar; canlı tutma satırları atlanır, son satır sonuçtur.
export async function aiRequest<T = Record<string, unknown>>(body: object, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch('/api/admin/ai', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal });
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    throw new Error(pt('The server could not be reached. Check your connection and try again.'));
  }
  const text = await res.text();
  const last = text.trim().split('\n').filter(Boolean).at(-1) ?? '';
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(last) as Record<string, unknown>;
  } catch {
    // HTML hata sayfası ya da yarıda kalan yanıt
  }
  if (!res.ok || typeof json.error === 'string' || json.bekle) throw new Error(typeof json.error === 'string' ? json.error : pt('The AI request was interrupted. Try again.'));
  return json as T;
}

/** Görseli tarayıcıda en fazla `max` piksele küçültüp JPEG base64'e çevirir (yapay zekâya gönderilecek boyut). */
export async function imageToBase64(file: Blob, max = 1200): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL('image/jpeg', 0.85).split(',')[1] ?? '';
}
