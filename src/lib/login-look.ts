// Giriş sayfasının görünümü (Görünüm → Giriş sayfası): tasarım, kimlik, renk, kart ve her tasarımın kendi ayarları.
// `settings` tablosunda tek JSON olarak durur (loginLook). Bozuk ya da eksik değer varsayılana döner: giriş sayfası her
// durumda açılır. Seçili olmayan tasarımların ayarları da saklanır; tasarım değiştirilince kaybolmaz.

export const LOGIN_DESIGNS = ['leaves', 'mosaic', 'plain', 'photo'] as const;
export type LoginDesign = (typeof LOGIN_DESIGNS)[number];
/** `sections`: her bölüm kendi renginde; `accent`: sitenin vurgu rengi; `custom`: `color`. Diğerleri sayfayı tek renge boyar. */
export const LOGIN_TONES = ['sections', 'accent', 'write', 'signal', 'listen', 'watch', 'read', 'custom'] as const;
export type LoginTone = (typeof LOGIN_TONES)[number];
/** `auto`: panelde seçilen tema, seçilmemişse cihazın ayarı. */
export const LOGIN_SCHEMES = ['auto', 'light', 'dark'] as const;
export type LoginScheme = (typeof LOGIN_SCHEMES)[number];
/** Kartın üstündeki kimlik: alan adı, site adı, simge ve ad, profil görseli ve ad. */
export const LOGIN_BRANDS = ['host', 'name', 'icon', 'avatar'] as const;
export type LoginBrand = (typeof LOGIN_BRANDS)[number];
export const LOGIN_CORNERS = ['round', 'soft', 'square'] as const;
export type LoginCorners = (typeof LOGIN_CORNERS)[number];
/** Dört yaprak: bir yaprakta duran çizim. */
export const LOGIN_DRAWINGS = ['writing', 'film', 'books', 'record', 'camera', 'coffee', 'game', 'plant'] as const;
export type LoginDrawing = (typeof LOGIN_DRAWINGS)[number];
/** Mozaik: karoların dizilişi. */
export const LOGIN_TILES = ['blocks', 'columns', 'steps'] as const;
export type LoginTiles = (typeof LOGIN_TILES)[number];
/** Sade: kartın arkasındaki zemin. */
export const LOGIN_GROUNDS = ['flat', 'glow', 'dots', 'paper'] as const;
export type LoginGround = (typeof LOGIN_GROUNDS)[number];
/** Fotoğraf: kartın geniş ekrandaki yeri. */
export const LOGIN_SIDES = ['left', 'center', 'right'] as const;
export type LoginSide = (typeof LOGIN_SIDES)[number];

export const LOGIN_TITLE_MAX = 60;
export const LOGIN_NOTE_MAX = 160;
export const LOGIN_SIGNATURE_MAX = 16;
export const LOGIN_PHOTOS_MAX = 7;
export const LOGIN_DIM_MAX = 70;
export const LOGIN_BLUR_MAX = 24;

/** Arka plan görseli ve kırpılınca görünür kalacak noktası (yüzde). */
export interface LoginPhoto { id: string; x: number; y: number }

export interface LoginLook {
  design: LoginDesign;
  tone: LoginTone;
  /** Özel renk (#rrggbb); açık ve koyu temadaki okunaklı tonlar bundan türetilir. */
  color: string;
  scheme: LoginScheme;
  brand: LoginBrand;
  /** İlk adımın başlığı; boşsa "Yönetime giriş". */
  title: string;
  /** Başlık yerine saate göre selamlama ("Günaydın, Ahmet"). */
  greet: boolean;
  /** İlk adımda başlığın altındaki kısa not. */
  note: string;
  corners: LoginCorners;
  /** Başlık, sitede başlıklar için seçilen yazı tipiyle yazılır. */
  siteFont: boolean;
  /** Açılış hareketi ve çizimlerdeki küçük hareketler. */
  motion: boolean;
  /** Dört yaprak: çizimler (üst baş, üst son, alt baş, alt son) ve el yazısıyla yazılacak ad. */
  leaves: LoginDrawing[];
  signature: string;
  tiles: LoginTiles;
  /** Mozaik: karolarda sitede yayımlanmış içerik görünür. */
  live: boolean;
  ground: LoginGround;
  /** Fotoğraf: birden çoksa her gün sıradaki gösterilir. Başka tasarım seçiliyken de saklanır. */
  photos: LoginPhoto[];
  /** Karartma (yüzde) ve bulanıklık (piksel). */
  dim: number;
  blur: number;
  side: LoginSide;
  /** Kart yarı saydam: fotoğraf arkasından seçilir. */
  glass: boolean;
}
export const LOGIN_DEFAULTS: LoginLook = {
  design: 'leaves', tone: 'sections', color: '#3654f5', scheme: 'auto', brand: 'host', title: '', greet: false, note: '', corners: 'round', siteFont: false, motion: true,
  leaves: ['writing', 'film', 'books', 'record'], signature: '', tiles: 'blocks', live: true, ground: 'flat', photos: [], dim: 0, blur: 0, side: 'right', glass: false,
};

const oneOf = <T extends string>(list: readonly T[], v: unknown, def: T) => list.find((x) => x === v) ?? def;
const flag = (v: unknown, def: boolean) => (typeof v === 'boolean' ? v : def);
const line = (v: unknown, max: number, def: string) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : def);
const whole = (v: unknown, max: number, def: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(0, Math.round(v))) : def);
const ID = /^[A-Za-z0-9_-]{1,20}$/;

function cleanPhotos(v: unknown): LoginPhoto[] {
  const out: LoginPhoto[] = [];
  for (const p of Array.isArray(v) ? v : []) {
    if (!p || typeof p !== 'object' || typeof p.id !== 'string' || !ID.test(p.id) || out.some((x) => x.id === p.id)) continue;
    out.push({ id: p.id, x: whole(p.x, 100, 50), y: whole(p.y, 100, 50) });
  }
  return out.slice(0, LOGIN_PHOTOS_MAX);
}

export function normalizeLoginLook(input: unknown, base: LoginLook = LOGIN_DEFAULTS): LoginLook {
  const i = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const leaves = Array.isArray(i.leaves) ? i.leaves : [];
  return {
    design: oneOf(LOGIN_DESIGNS, i.design, base.design),
    tone: oneOf(LOGIN_TONES, i.tone, base.tone),
    color: typeof i.color === 'string' && /^#[0-9a-f]{6}$/i.test(i.color) ? i.color.toLowerCase() : base.color,
    scheme: oneOf(LOGIN_SCHEMES, i.scheme, base.scheme),
    brand: oneOf(LOGIN_BRANDS, i.brand, base.brand),
    title: line(i.title, LOGIN_TITLE_MAX, base.title),
    greet: flag(i.greet, base.greet),
    note: line(i.note, LOGIN_NOTE_MAX, base.note),
    corners: oneOf(LOGIN_CORNERS, i.corners, base.corners),
    siteFont: flag(i.siteFont, base.siteFont),
    motion: flag(i.motion, base.motion),
    leaves: base.leaves.map((def, n) => oneOf(LOGIN_DRAWINGS, leaves[n], def)),
    signature: line(i.signature, LOGIN_SIGNATURE_MAX, base.signature),
    tiles: oneOf(LOGIN_TILES, i.tiles, base.tiles),
    live: flag(i.live, base.live),
    ground: oneOf(LOGIN_GROUNDS, i.ground, base.ground),
    // Eski kayıtta tek görsel `image` alanındaydı.
    photos: Array.isArray(i.photos) ? cleanPhotos(i.photos) : typeof i.image === 'string' && ID.test(i.image) ? [{ id: i.image, x: 50, y: 50 }] : base.photos,
    dim: whole(i.dim, LOGIN_DIM_MAX, base.dim),
    blur: whole(i.blur, LOGIN_BLUR_MAX, base.blur),
    side: oneOf(LOGIN_SIDES, i.side, base.side),
    glass: flag(i.glass, base.glass),
  };
}

/** Paneldeki formun seçimleri (kaydederken sunucuda, önizlerken tarayıcıda). Formda olmayan metin alanı kayıtlı değeri korur. */
export function loginLookOf(form: FormData): Record<string, unknown> {
  const text = (k: string) => (form.has(k) ? String(form.get(k)) : undefined);
  const number = (k: string) => (form.has(k) ? Number(form.get(k)) : undefined);
  const on = (k: string) => form.get(k) === 'on';
  let photos: unknown;
  try {
    photos = JSON.parse(text('photos') ?? 'null') ?? undefined;
  } catch {
    /* bozuk liste: kayıtlı görseller kalır */
  }
  return {
    ...Object.fromEntries(['design', 'tone', 'color', 'scheme', 'brand', 'title', 'note', 'corners', 'signature', 'tiles', 'ground', 'side'].map((k) => [k, text(k)])),
    greet: on('greet'), siteFont: on('siteFont'), motion: on('motion'), live: on('live'), glass: on('glass'),
    leaves: LOGIN_DEFAULTS.leaves.map((_, n) => text(`leaf${n}`)),
    dim: number('dim'), blur: number('blur'), photos,
  };
}

/** Bugün gösterilecek görselin sırası: gün değişince sıradakine geçer. `day`: sitenin saat dilimindeki gün (YYYY-AA-GG). */
export const photoOfDay = (count: number, day: string) => (count ? Math.floor(Date.parse(`${day}T00:00:00Z`) / 86_400_000) % count : 0);
