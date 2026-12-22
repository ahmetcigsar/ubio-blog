// Yükleme: dosya sunucuya gitmeden önce çok büyük fotoğraflar tarayıcıda küçültülür.
import { pt } from '@/lib/pt';
import { api } from '@/components/admin/api';
import type { Asset, Kind } from './types';

export interface UploadedFile { id: string; url: string; preview: string; alt: string; kind: Kind; name: string | null; /** Aynı dosya kütüphanede vardı; yeniden saklanmadı. */ duplicate: boolean; asset: Asset }

/** Sitede en geniş boyut 2400 pikseldir: uzun kenarı bundan çok büyük fotoğrafı olduğu gibi göndermek yalnızca
 *  yüklemeyi yavaşlatır ve sunucunun belleğini zorlar. */
const MAX_EDGE = 4000;
const SHRINK_OVER = 2 * 1024 * 1024;

/** Uzun kenarı 4000 pikseli aşan JPEG, PNG ya da WebP'yi küçültür; küçükse, başka türdeyse ya da tarayıcı
 *  çözemezse dosya olduğu gibi döner. Görselin yönü (EXIF) piksellere işlenir. */
export async function shrinkImage(file: File): Promise<File> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size < SHRINK_OVER) return file;
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const scale = MAX_EDGE / Math.max(bitmap.width, bitmap.height);
    if (scale >= 1) {
      bitmap.close();
      return file;
    }
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    // Saydamlığı olabilen PNG kendi türünde kalır; diğerleri JPEG olur.
    const type = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, type, 0.9));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], type === 'image/png' ? file.name : file.name.replace(/\.\w+$/, '') + '.jpg', { type });
  } catch {
    return file;
  }
}

const wait = (el: HTMLVideoElement, event: string, ms = 8000) =>
  new Promise<void>((ok, fail) => {
    const t = setTimeout(() => fail(new Error('timeout')), ms);
    el.addEventListener(event, () => (clearTimeout(t), ok()), { once: true });
    el.addEventListener('error', () => (clearTimeout(t), fail(new Error('video'))), { once: true });
  });

export interface VideoMeta { poster: Blob | null; duration: number; width: number; height: number }
/** Videonun şu an görünen karesi (JPEG, en çok 1280 piksel). */
export async function videoFrame(video: HTMLVideoElement): Promise<VideoMeta> {
  const [w, h] = [video.videoWidth, video.videoHeight];
  const scale = Math.min(1, 1280 / Math.max(w, h, 1));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  canvas.getContext('2d')!.drawImage(video, 0, 0, canvas.width, canvas.height);
  const poster = w && h ? await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.86)) : null;
  return { poster, duration: Number.isFinite(video.duration) ? video.duration : 0, width: w, height: h };
}
/** Videonun o anki karesi baştan başa siyah mı? */
function isDark(video: HTMLVideoElement) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 16;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(video, 0, 0, 16, 16);
  return ctx.getImageData(0, 0, 16, 16).data.every((v, i) => i % 4 === 3 || v < 24);
}
/** Videonun kapak karesi, süresi ve ölçüleri: sunucu videoyu çözemediği için tarayıcıda okunur. Tarayıcı videoyu
 *  açamazsa null döner ve video kapaksız yüklenir. */
async function readVideo(file: File): Promise<VideoMeta | null> {
  const video = document.createElement('video');
  const url = URL.createObjectURL(file);
  try {
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.src = url;
    await wait(video, 'loadedmetadata');
    // İlk kare çoğu zaman siyahtır: biraz ilerideki kare alınır. O da karanlıksa (tarayıcı kareyi henüz çizmemiştir ya da
    // video karanlıktan açılıyordur) kısa bir beklemeden sonra ve daha ileriden yeniden bakılır.
    const length = Number.isFinite(video.duration) ? video.duration : 0;
    const start = Math.min(1, length / 10);
    for (const at of [start, start, length / 4, length / 2]) {
      if (video.currentTime !== at) {
        const seeked = wait(video, 'seeked');
        video.currentTime = at;
        await seeked;
      }
      if (!isDark(video)) break;
      await new Promise((r) => setTimeout(r, 200));
    }
    return await videoFrame(video);
  } catch {
    return null;
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  }
}

export function videoFields(body: FormData, meta: VideoMeta | null) {
  if (!meta) return;
  if (meta.poster) body.append('poster', new File([meta.poster], 'poster.jpg', { type: 'image/jpeg' }));
  for (const k of ['duration', 'width', 'height'] as const) body.append(k, String(meta[k]));
}
/** Yüklenecek dosyanın gövdesi: fotoğraf gerekiyorsa küçültülür, videonun kapak karesi eklenir. */
export async function fileBody(file: File, alt?: string) {
  const body = new FormData();
  body.append('file', await shrinkImage(file));
  if (alt !== undefined) body.append('alt', alt);
  if (file.type.startsWith('video/')) videoFields(body, await readVideo(file));
  return body;
}

/** Gövdeyi gönderir ve giden kısmı bildirir (0–1); fetch yüklemede ilerleme vermez. */
function send<T>(url: string, body: FormData, onProgress: (part: number) => void, fallback: string): Promise<T> {
  return new Promise((ok, fail) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onerror = () => fail(new Error(pt('The server could not be reached. Check your connection and try again.')));
    xhr.onload = () => {
      let data: { error?: unknown } = {};
      try {
        data = JSON.parse(xhr.responseText) as typeof data;
      } catch {
        // HTML hata sayfası
      }
      if (xhr.status >= 200 && xhr.status < 300) return ok(data as T);
      fail(new Error(typeof data.error === 'string' && data.error ? data.error : xhr.status === 401 ? pt('Your session has ended. Sign in again in a new tab and retry.') : fallback));
    };
    xhr.send(body);
  });
}

/** Dosyayı yükler (/api/admin/image); hata iletisini fırlatır. */
export async function uploadFile(file: File, alt: string, onProgress?: (part: number) => void): Promise<UploadedFile> {
  return send<UploadedFile>('/api/admin/image', await fileBody(file, alt), onProgress ?? (() => undefined), pt('The image could not be uploaded.'));
}

/** Başka bir adresteki görseli kütüphaneye kopyalar. */
export const uploadFromUrl = (url: string) => api<UploadedFile>('/api/admin/image', { method: 'POST', json: { url } }, pt('The image could not be uploaded.'));
