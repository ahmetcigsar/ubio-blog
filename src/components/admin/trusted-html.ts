// Panelde HTML olarak yazılan tek metin: sunucuda sanitize-html'den geçmiş yazı önizlemesi. Tarayıcı Trusted Types'ı
// destekliyorsa bu politikadan geçer; başka bir yerden innerHTML'e yazılan metin CSP'nin bildirimine düşer (bkz. middleware).
interface Policy { createHTML(html: string): unknown }
type Factory = { createPolicy(name: string, rules: { createHTML(html: string): string }): Policy };

let policy: Policy | null | undefined;
export function trustedHtml(html: string): string {
  if (policy === undefined) policy = (globalThis as { trustedTypes?: Factory }).trustedTypes?.createPolicy('panel-html', { createHTML: (v) => v }) ?? null;
  return (policy ? policy.createHTML(html) : html) as string;
}
