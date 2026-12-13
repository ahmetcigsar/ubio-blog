// Kayıttan sonra editör durumunun birleştirilmesi (saf işlev; bkz. PostEditor ve tests/editor.test.ts).
// Kullanıcı kayıt sürerken yazmayı sürdürmediyse sunucunun belirlediği değerler (adres, yayın tarihi, görseller)
// alınır; metin ve diğer alanlar ekrandaki hâliyle kalır. Kapak alt metni ekranda düzenlendiyse korunur.
type Img = { alt: string };
type DraftLike = { slug: string; slugTouched: boolean };
export interface Mergeable<D extends DraftLike, C extends Img> {
  publishedAt: string;
  cover: C | null;
  socialImage: C | null;
  drafts: Record<string, D>;
}

export function mergeSaved<D extends DraftLike, C extends Img, S extends Mergeable<D, C>>(now: S, fresh: S, published: boolean, codes: string[], empty: D): S {
  const drafts: Record<string, D> = {};
  for (const l of codes) {
    const n = now.drafts[l] ?? empty;
    const f = fresh.drafts[l] ?? empty;
    // Yayımlanmış yazının adresi artık sabittir (değişirse yönlendirme gerekir): elle değiştirilmiş sayılır.
    drafts[l] = { ...n, slug: f.slug || n.slug, slugTouched: published ? Boolean(f.slug) : n.slugTouched };
  }
  return {
    ...now,
    publishedAt: fresh.publishedAt,
    cover: fresh.cover ? { ...fresh.cover, alt: now.cover?.alt ?? fresh.cover.alt } : null,
    socialImage: fresh.socialImage,
    drafts,
  };
}
