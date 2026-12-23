// Giriş sayfasının görünümü (Görünüm → Giriş sayfası): tasarım, kimlik, renk, kart ve her tasarımın kendi ayarları.
// `settings` tablosunda tek JSON olarak durur (loginLook). Bozuk ya da eksik değer varsayılana döner: giriş sayfası her
// durumda açılır. Seçili olmayan tasarımların ayarları da saklanır; tasarım değiştirilince kaybolmaz.

import { THEME_COLORS } from './theme';

export const LOGIN_DESIGNS = ['plain', 'leaves', 'mosaic', 'photo'] as const;
export type LoginDesign = (typeof LOGIN_DESIGNS)[number];
/** `sections`: her bölüm kendi renginde; `accent`: sitenin vurgu rengi; `custom`: `color`. Son ikisi sayfayı tek renge boyar. */
export const LOGIN_TONES = ['sections', 'accent', 'custom'] as const;
export type LoginTone = (typeof LOGIN_TONES)[number];
/** `auto`: panelde seçilen tema, seçilmemişse cihazın ayarı. */
export const LOGIN_SCHEMES = ['auto', 'light', 'dark'] as const;
export type LoginScheme = (typeof LOGIN_SCHEMES)[number];
/** Kartın üstündeki kimlik: alan adı, site adı, simge ve ad, profil görseli ve ad. */
export const LOGIN_BRANDS = ['host', 'name', 'icon', 'avatar'] as const;
export type LoginBrand = (typeof LOGIN_BRANDS)[number];
/** İlk adımın başlığı: "Yönetime giriş", saate göre selamlama ("Günaydın, Ahmet") ya da `title`. */
export const LOGIN_HEADINGS = ['default', 'greet', 'own'] as const;
export type LoginHeading = (typeof LOGIN_HEADINGS)[number];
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
/** Fotoğraf: olduğu gibi; hafif karartılmış ve bulanık; ya da kart yarı saydam, fotoğraf arkasından seçilir. */
export const LOGIN_PHOTO_STYLES = ['clear', 'soft', 'frosted'] as const;
export type LoginPhotoStyle = (typeof LOGIN_PHOTO_STYLES)[number];
/** Fotoğraf: kartın geniş ekrandaki yeri. */
export const LOGIN_SIDES = ['left', 'center', 'right'] as const;
export type LoginSide = (typeof LOGIN_SIDES)[number];

export const LOGIN_TITLE_MAX = 60;
export const LOGIN_NOTE_MAX = 160;
export const LOGIN_SIGNATURE_MAX = 16;
export const LOGIN_PHOTOS_MAX = 7;

/** Arka plan görseli ve kırpılınca görünür kalacak noktası (yüzde). */
export interface LoginPhoto { id: string; x: number; y: number }

export interface LoginLook {
  design: LoginDesign;
  tone: LoginTone;
  /** Özel renk (#rrggbb); açık ve koyu temadaki okunaklı tonlar bundan türetilir. */
  color: string;
  scheme: LoginScheme;
  brand: LoginBrand;
  heading: LoginHeading;
  /** Kendi başlığı (`heading: 'own'`); boşsa "Yönetime giriş". */
  title: string;
  /** İlk adımda başlığın altındaki kısa not. */
  note: string;
  corners: LoginCorners;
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
  photoStyle: LoginPhotoStyle;
  side: LoginSide;
}
/** Varsayılan: Sade tasarımın "Şafak" varyantı (bkz. components/admin/site/LoginLookForm). */
export const LOGIN_DEFAULTS: LoginLook = {
  design: 'plain', tone: 'sections', color: '#3654f5', scheme: 'light', brand: 'host', heading: 'default', title: '', note: '', corners: 'round', motion: true,
  leaves: ['writing', 'film', 'books', 'record'], signature: '', tiles: 'blocks', live: true, ground: 'glow', photos: [], photoStyle: 'clear', side: 'right',
};

const oneOf = <T extends string>(list: readonly T[], v: unknown, def: T) => list.find((x) => x === v) ?? def;
const flag = (v: unknown, def: boolean) => (typeof v === 'boolean' ? v : def);
const line = (v: unknown, max: number, def: string) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : def);
const whole = (v: unknown, max: number, def: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(0, Math.round(v))) : def);
/** Bölüm renklerinin açık temadaki değeri; koyu temadaki tonu özel renk gibi bundan türetilir. */
const SECTION_COLORS: Record<string, string> = Object.fromEntries((['write', 'watch', 'read', 'listen', 'signal'] as const).map((k) => [k, THEME_COLORS[k][0]]));
const ID = /^[A-Za-z0-9_-]{1,20}$/;

function cleanPhotos(v: unknown): LoginPhoto[] {
  const out: LoginPhoto[] = [];
  for (const p of Array.isArray(v) ? v : []) {
    if (!p || typeof p !== 'object' || typeof p.id !== 'string' || !ID.test(p.id) || out.some((x) => x.id === p.id)) continue;
    out.push({ id: p.id, x: whole(p.x, 100, 50), y: whole(p.y, 100, 50) });
  }
  return out.slice(0, LOGIN_PHOTOS_MAX);
}

/** Eski kayıtların ayrı ayrı tuttuğu ayarlar bugünkü seçimlerin en yakınına taşınır: hazır bölüm rengi özel renge, selam
 *  anahtarı ve dolu başlık başlık seçimine, karartma, bulanıklık ve saydam kart tek seçime, tek görsel listeye. */
function upgrade(i: Record<string, unknown>): Record<string, unknown> {
  const section = typeof i.tone === 'string' ? SECTION_COLORS[i.tone] : undefined;
  const line = typeof i.title === 'string' && i.title.trim();
  return {
    ...(i.greet === true ? { heading: 'greet' } : line ? { heading: 'own' } : {}),
    ...(i.glass === true ? { photoStyle: 'frosted' } : Number(i.dim) >= 15 || Number(i.blur) >= 3 ? { photoStyle: 'soft' } : {}),
    ...(typeof i.image === 'string' && ID.test(i.image) ? { photos: [{ id: i.image }] } : {}),
    // Formda gelmeyen alan `undefined` gelir; taşınan değeri silmesin.
    ...Object.fromEntries(Object.entries(i).filter(([, v]) => v !== undefined)),
    ...(section ? { tone: 'custom', color: section } : {}),
  };
}

export function normalizeLoginLook(input: unknown, base: LoginLook = LOGIN_DEFAULTS): LoginLook {
  const i = upgrade((input && typeof input === 'object' ? input : {}) as Record<string, unknown>);
  const leaves = Array.isArray(i.leaves) ? i.leaves : [];
  return {
    design: oneOf(LOGIN_DESIGNS, i.design, base.design),
    tone: oneOf(LOGIN_TONES, i.tone, base.tone),
    color: typeof i.color === 'string' && /^#[0-9a-f]{6}$/i.test(i.color) ? i.color.toLowerCase() : base.color,
    scheme: oneOf(LOGIN_SCHEMES, i.scheme, base.scheme),
    brand: oneOf(LOGIN_BRANDS, i.brand, base.brand),
    heading: oneOf(LOGIN_HEADINGS, i.heading, base.heading),
    title: line(i.title, LOGIN_TITLE_MAX, base.title),
    note: line(i.note, LOGIN_NOTE_MAX, base.note),
    corners: oneOf(LOGIN_CORNERS, i.corners, base.corners),
    motion: flag(i.motion, base.motion),
    leaves: base.leaves.map((def, n) => oneOf(LOGIN_DRAWINGS, leaves[n], def)),
    signature: line(i.signature, LOGIN_SIGNATURE_MAX, base.signature),
    tiles: oneOf(LOGIN_TILES, i.tiles, base.tiles),
    live: flag(i.live, base.live),
    ground: oneOf(LOGIN_GROUNDS, i.ground, base.ground),
    photos: Array.isArray(i.photos) ? cleanPhotos(i.photos) : base.photos,
    photoStyle: oneOf(LOGIN_PHOTO_STYLES, i.photoStyle, base.photoStyle),
    side: oneOf(LOGIN_SIDES, i.side, base.side),
  };
}

/** Paneldeki formun seçimleri (kaydederken sunucuda, önizlerken tarayıcıda). Formda olmayan metin alanı kayıtlı değeri korur. */
export function loginLookOf(form: FormData): Record<string, unknown> {
  const text = (k: string) => (form.has(k) ? String(form.get(k)) : undefined);
  const on = (k: string) => form.get(k) === 'on';
  let photos: unknown;
  try {
    photos = JSON.parse(text('photos') ?? 'null') ?? undefined;
  } catch {
    /* bozuk liste: kayıtlı görseller kalır */
  }
  return {
    ...Object.fromEntries(['design', 'tone', 'color', 'scheme', 'brand', 'heading', 'title', 'note', 'corners', 'signature', 'tiles', 'ground', 'photoStyle', 'side'].map((k) => [k, text(k)])),
    motion: on('motion'), live: on('live'),
    leaves: LOGIN_DEFAULTS.leaves.map((_, n) => text(`leaf${n}`)),
    photos,
  };
}

/** Bugün gösterilecek görselin sırası: gün değişince sıradakine geçer. `day`: sitenin saat dilimindeki gün (YYYY-AA-GG). */
export const photoOfDay = (count: number, day: string) => (count ? Math.floor(Date.parse(`${day}T00:00:00Z`) / 86_400_000) % count : 0);
