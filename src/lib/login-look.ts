// Giriş sayfasının görünümü (Görünüm → Giriş sayfası): tasarım, renk, tema, başlık ve açılış hareketi. `settings`
// tablosunda tek JSON olarak durur (loginLook). Bozuk ya da eksik değer varsayılana döner: giriş sayfası her durumda açılır.

export const LOGIN_DESIGNS = ['leaves', 'mosaic', 'plain', 'photo'] as const;
export type LoginDesign = (typeof LOGIN_DESIGNS)[number];
/** `sections`: her bölüm kendi renginde; diğerleri sayfayı tek renge boyar. */
export const LOGIN_TONES = ['sections', 'write', 'watch', 'read', 'listen'] as const;
export type LoginTone = (typeof LOGIN_TONES)[number];
/** `auto`: panelde seçilen tema, seçilmemişse cihazın ayarı. */
export const LOGIN_SCHEMES = ['auto', 'light', 'dark'] as const;
export type LoginScheme = (typeof LOGIN_SCHEMES)[number];
export const LOGIN_TITLE_MAX = 60;

export interface LoginLook {
  design: LoginDesign;
  tone: LoginTone;
  scheme: LoginScheme;
  /** İlk adımın başlığı; boşsa "Yönetime giriş". */
  title: string;
  /** Sayfa açılırken oynayan hareket. */
  motion: boolean;
  /** "Fotoğraf" tasarımının görseli (images.id); başka tasarım seçiliyken de saklanır. */
  image: string;
}
export const LOGIN_DEFAULTS: LoginLook = { design: 'leaves', tone: 'sections', scheme: 'auto', title: '', motion: true, image: '' };

const oneOf = <T extends string>(list: readonly T[], v: unknown, def: T) => list.find((x) => x === v) ?? def;

export function normalizeLoginLook(input: unknown, base: LoginLook = LOGIN_DEFAULTS): LoginLook {
  const i = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  return {
    design: oneOf(LOGIN_DESIGNS, i.design, base.design),
    tone: oneOf(LOGIN_TONES, i.tone, base.tone),
    scheme: oneOf(LOGIN_SCHEMES, i.scheme, base.scheme),
    title: typeof i.title === 'string' ? i.title.replace(/\s+/g, ' ').trim().slice(0, LOGIN_TITLE_MAX) : base.title,
    motion: typeof i.motion === 'boolean' ? i.motion : base.motion,
    image: typeof i.image === 'string' && /^[A-Za-z0-9_-]{0,20}$/.test(i.image) ? i.image : base.image,
  };
}
