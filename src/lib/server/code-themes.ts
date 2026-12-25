// Kod temaları: depoda duran (src/themes/<klasör>/), siteyle birlikte derlenen temalar. Kendi HTML'ini, CSS'ini ve betiğini
// yazar; paket olarak yüklenmez, bu yüzden ZIP temaların sınırları onlarda yoktur. Burada yalnızca klasörler bulunur;
// etkinleştirme ve önizleme ZIP temalarla aynı yerdedir (themes.ts), görünümleri layouts/Base.astro çizer.
// Kılavuz: docs/code-themes.md.

/** Etkin tema ayarında ve önizlemede kod teması bu ön ekle yazılır; ZIP temanın kimliği iki nokta içeremez. */
export const CODE_PREFIX = 'code:';

const manifests = import.meta.glob<Record<string, unknown>>('/src/themes/*/theme.json', { eager: true, import: 'default' });
const sheets = import.meta.glob<string>('/src/themes/*/theme.css', { eager: true, query: '?url', import: 'default' });
const previews = import.meta.glob<string>('/src/themes/*/preview.{webp,png,jpg,avif}', { eager: true, query: '?url', import: 'default' });

export interface CodeThemeFiles { dir: string; manifest: Record<string, unknown>; css: string | null; preview: string | null }

/** Adı alt çizgiyle başlayan klasör (_starter) örnektir: yalnızca testler için CODE_THEME_SAMPLES=1 verilince görünür. */
const samples = () => process.env.CODE_THEME_SAMPLES === '1';

export const codeThemeFiles = (): CodeThemeFiles[] =>
  Object.entries(manifests).flatMap(([file, manifest]) => {
    const dir = file.split('/').at(-2)!;
    if (dir.startsWith('_') && !samples()) return [];
    const preview = Object.entries(previews).find(([f]) => f.startsWith(`/src/themes/${dir}/`))?.[1] ?? null;
    return [{ dir, manifest, css: sheets[`/src/themes/${dir}/theme.css`] ?? null, preview }];
  });
