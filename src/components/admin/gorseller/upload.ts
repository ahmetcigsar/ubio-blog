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

/** Dosyayı yükler (/api/admin/image); hata iletisini fırlatır. */
export async function uploadFile(file: File, alt: string): Promise<UploadedFile> {
  const body = new FormData();
  body.append('file', await shrinkImage(file));
  body.append('alt', alt);
  return api<UploadedFile>('/api/admin/image', { method: 'POST', body }, pt('The image could not be uploaded.'));
}

/** Başka bir adresteki görseli kütüphaneye kopyalar. */
export const uploadFromUrl = (url: string) => api<UploadedFile>('/api/admin/image', { method: 'POST', json: { url } }, pt('The image could not be uploaded.'));
