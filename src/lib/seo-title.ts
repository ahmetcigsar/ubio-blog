// Başlık şablonu (SEO → Başlıklar): "%title% %sep% %site%". Sunucuda sayfa başlığını, düzenleyicide arama önizlemesini üretir.

/** Şablondan başlık: değişkenler doldurulur, boş kalan parçaların ayraçları ve boş parantezleri temizlenir. */
export function renderTitle(template: string, vars: Record<string, string | number | null | undefined>, separator: string) {
  const values: Record<string, string> = { sep: '\u0000' };
  for (const [k, v] of Object.entries(vars)) values[k] = v === null || v === undefined ? '' : String(v).trim();
  const out = template
    .replace(/%([a-z]+)%/g, (_, k: string) => values[k] ?? '')
    .replace(/\(\s*\)|\[\s*\]/g, '')
    .split('\u0000')
    .map((x) => x.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join(` ${separator} `);
  return out.replace(/\s+/g, ' ').trim();
}
