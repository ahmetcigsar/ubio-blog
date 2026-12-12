// Kayıt ve listelerin sayfaya özel SEO ayarları (yazılarda bunlar çeviri satırındadır). İstemcide de kullanılır.
// Hepsi isteğe bağlıdır: boş alan başlık şablonunu ve otomatik açıklamayı kullanır.

export interface ItemSeo {
  /** Arama motorlarında gösterme: sayfa noindex olur, site haritasından ve IndexNow'dan çıkar. */
  noindex?: boolean;
  /** Dile göre arama başlığı (%title% yerine geçer). */
  title?: Record<string, string>;
  /** Dile göre arama açıklaması. */
  description?: Record<string, string>;
}

export const ITEM_SEO_LIMITS = { title: 120, description: 300 } as const;

const texts = (v: unknown, max: number, langs?: Set<string>) => {
  const out: Record<string, string> = {};
  if (!v || typeof v !== 'object') return out;
  for (const [code, raw] of Object.entries(v as Record<string, unknown>)) {
    if (typeof raw !== 'string' || !/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/.test(code) || (langs && !langs.has(code))) continue;
    const s = raw.trim().slice(0, max);
    if (s) out[code] = s;
  }
  return out;
};

/** Formdan gelen değeri temizler; boş alanlar atılır. `langs` verilirse yalnızca bu dillerdeki metinler tutulur. */
export function cleanItemSeo(raw: unknown, langs?: string[]): ItemSeo {
  let v = raw;
  if (typeof v === 'string') {
    try {
      v = JSON.parse(v);
    } catch {
      v = {};
    }
  }
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const set = langs ? new Set(langs) : undefined;
  const title = texts(o.title, ITEM_SEO_LIMITS.title, set);
  const description = texts(o.description, ITEM_SEO_LIMITS.description, set);
  return {
    ...(o.noindex === true ? { noindex: true } : {}),
    ...(Object.keys(title).length ? { title } : {}),
    ...(Object.keys(description).length ? { description } : {}),
  };
}
