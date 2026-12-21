// Temaların güvenebileceği adlar: CSS değişkenleri ve sınıflar. Buradaki bir ad silinir ya da anlamı değişirse
// başkalarının yazdığı temalar bozulur; listede olmayan adlar sitenin iç işidir ve her sürümde değişebilir.
// Değerlerin src/styles/global.css ile aynı kaldığını tests/theme.test.ts denetler.

/** Açık ve koyu değeri olan renkler (`--bg` …) ve sitenin kendi değerleri. */
export const THEME_COLORS = {
  // Zeminler: sayfa, karo, karo içindeki alan, çukur alan, saydam menü, kabarık düğme
  bg: ['#eceef3', '#060709'],
  tile: ['#ffffff', '#0f1115'],
  'tile-2': ['#f4f5f8', '#161920'],
  sunk: ['#e8eaf0', '#0a0c0f'],
  glass: ['rgb(255 255 255 / 0.86)', 'rgb(15 17 21 / 0.82)'],
  raised: ['#ffffff', 'rgb(255 255 255 / 0.07)'],
  // Çizgiler ve metin
  line: ['rgb(16 22 40 / 0.08)', 'rgb(255 255 255 / 0.075)'],
  'line-2': ['rgb(16 22 40 / 0.15)', 'rgb(255 255 255 / 0.14)'],
  ink: ['#0c0f16', '#eef0f6'],
  'ink-2': ['#50566a', '#9ca2b4'],
  'ink-3': ['#666c7f', '#7d8395'],
  // Bölüm renkleri ve renkli zemin üzerindeki metin
  write: ['#3654f5', '#7089ff'],
  watch: ['#d4175f', '#ff5c9b'],
  read: ['#037f5d', '#36e2b1'],
  listen: ['#7a35ea', '#b787ff'],
  signal: ['#0a7ea6', '#4ad8ff'],
  'on-c': ['#ffffff', '#07080b'],
  // Gölgeler
  shade: ['rgb(16 22 40 / 0.16)', 'rgb(0 0 0 / 0.7)'],
  'shade-soft': ['rgb(16 22 40 / 0.05)', 'rgb(0 0 0 / 0.4)'],
  highlight: ['rgb(255 255 255 / 1)', 'rgb(255 255 255 / 0.05)'],
} as const satisfies Record<string, readonly [light: string, dark: string]>;
export type ThemeColor = keyof typeof THEME_COLORS;

/** İki temada da aynı kalan renkler: görselin üzerindeki öğeler ve kod blokları. */
export const THEME_FIXED_COLORS = [
  'art-bg', 'art-ink', 'art-scrim',
  'code-bg', 'code-ink', 'code-dim', 'code-comment', 'code-keyword', 'code-string', 'code-constant', 'code-function', 'code-link',
  'code-button', 'code-button-ink',
] as const;

/** Ölçüler, yazı tipleri ve gölgeler. */
export const THEME_VALUES = [
  'font', 'mono', 'h1',
  'r', 'r-md', 'r-sm', 'r-btn', 'r-ctl', 'gap', 'gutter', 'max', 'measure',
  'shadow', 'shadow-lift', 'ease',
] as const;

/** theme.css'in seçebileceği sınıflar. */
export const THEME_CLASSES = [
  // İskelet
  'wrap', 'site-head', 'head-bar', 'brand', 'nav-list', 'head-search', 'sheet', 'announce', 'site-foot', 'foot-top', 'foot-bar',
  // Karo ve başlıklar
  'tile', 'art-full', 'tile-h', 'sec-h', 'page-head', 'back-link',
  // İçerik
  'home', 'home-block', 'home-section', 'post-cards', 'post-card',
  'lead', 'rows', 'prose', 'post-head', 'post-body', 'tags', 'social-list',
  // İncelemeler (Reviews modülü)
  'rating', 'review-box', 'review-cards', 'review-card',
  // Denetimler
  'btn', 'field', 'filters', 'pager', 'search-field', 'notice', 'empty-state',
] as const;

/** Temanın ana sayfada sıralayabileceği bloklar (theme.json → home). `posts`, `topic` ve `reviews` birden çok kez kullanılabilir.
 *  `reviews` son incelemeleri gösterir (Reviews modülü kapalıyken ya da inceleme yokken blok çizilmez). */
export const HOME_BLOCKS = ['lead', 'posts', 'topic', 'reviews', 'profile', 'social', 'year'] as const;
/** Blokların geniş ekranda 12 sütundan kaçını kapladığı. */
export const HOME_SIZES = { full: 12, 'two-thirds': 8, half: 6, third: 4 } as const;
/** Yazı bloklarının görünümü: satır listesi ya da kapaklı kartlar. */
export const HOME_STYLES = ['list', 'cards'] as const;
export const HOME_LIMITS = { blocks: 12, count: 12 };
export interface HomeBlock {
  block: (typeof HOME_BLOCKS)[number];
  size: keyof typeof HOME_SIZES;
  style: (typeof HOME_STYLES)[number];
  /** Yazı bloklarındaki en çok yazı sayısı. */
  count: number;
}
/** Yazı gösteren ve yinelenebilen bloklar; `style` ve `count` yalnızca bunlarda yazılabilir. */
export const isPostBlock = (b: HomeBlock['block']) => b === 'posts' || b === 'topic' || b === 'reviews';
