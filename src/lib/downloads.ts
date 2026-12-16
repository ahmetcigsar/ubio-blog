// İndirmeler modülünün sunucu ve panelde ortak parçaları: erişim durumları, boyut yazımı, dosya türü.
// Veritabanına dokunmaz: paneldeki React adacıkları da kullanır.

export const VISIBILITIES = ['public', 'unlisted', 'password', 'closed'] as const;
export type Visibility = (typeof VISIBILITIES)[number];
export const isVisibility = (v: unknown): v is Visibility => VISIBILITIES.some((x) => x === v);

/** Dosya boyutu, dilin sayı yazımıyla: 1,4 MB · 820 KB */
export function formatBytes(bytes: number, tag: string) {
  const units = ['byte', 'kilobyte', 'megabyte', 'gigabyte'] as const;
  let i = 0;
  let n = bytes;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i++;
  }
  return new Intl.NumberFormat(tag, { style: 'unit', unit: units[i], unitDisplay: i === 0 ? 'long' : 'short', maximumFractionDigits: i < 2 || n >= 100 ? 0 : 1 }).format(n);
}

export const extensionOf = (name: string) => (name.includes('.') ? name.split('.').pop()!.toLowerCase().slice(0, 8) : '');

export type FileKind = 'archive' | 'image' | 'audio' | 'video' | 'document' | 'sheet' | 'code' | 'app' | 'file';
const KINDS: Record<Exclude<FileKind, 'file'>, string[]> = {
  archive: ['zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'xz', 'tgz'],
  image: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'avif', 'svg', 'psd', 'ai', 'fig', 'sketch', 'heic', 'tiff', 'bmp'],
  audio: ['mp3', 'wav', 'flac', 'aac', 'ogg', 'm4a', 'aiff'],
  video: ['mp4', 'mov', 'mkv', 'webm', 'avi', 'm4v'],
  document: ['pdf', 'doc', 'docx', 'odt', 'rtf', 'txt', 'md', 'epub', 'mobi', 'ppt', 'pptx', 'key', 'pages'],
  sheet: ['xls', 'xlsx', 'csv', 'ods', 'numbers', 'tsv'],
  code: ['json', 'xml', 'yaml', 'yml', 'js', 'ts', 'py', 'html', 'css', 'sql', 'sh'],
  app: ['dmg', 'exe', 'msi', 'pkg', 'apk', 'ipa', 'deb', 'rpm', 'appimage', 'iso'],
};
export function fileKind(name: string): FileKind {
  const ext = extensionOf(name);
  return (Object.keys(KINDS) as (keyof typeof KINDS)[]).find((k) => KINDS[k].includes(ext)) ?? 'file';
}
