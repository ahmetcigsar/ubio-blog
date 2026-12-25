// Kod temalarının sözleşmesi: src/themes/<ad>/ altındaki görünümlerin (Home.astro, Post.astro…) aldığı veriler. Buradaki adlar
// temalara verilmiş bir sözdür: bir alanı silmeden ya da adını değiştirmeden önce depodaki temalara bakın. Kılavuz:
// docs/code-themes.md.
import type { Locale, RouteKey } from './i18n';
import type { Social } from './social';
import type { CommentRow } from './server/content';
import type { NoteTarget } from './server/draft-notes';
import type { FormOutcome, FormResult, FormValues } from './server/forms';
import type { SiteFrame } from './server/frame';
import type { ImageRow } from './server/images';
import type { ReviewView, reviewStars } from './server/reviews';

export interface LinkTo { href: string; label: string }
export interface Tab extends LinkTo { current: boolean }
export interface TagLink extends LinkTo { count: number }
/** Kategori kartı: `cover` kategorinin kapaklı en yeni yazısının kapağıdır (kategorinin kendi görseli yoktur). */
export interface CategoryLink extends LinkTo { count: number; intro: string | null; cover: ImageRow | null }

/** Listelerde kullanılan yazı. */
export interface PostCard {
  id: number;
  href: string;
  title: string;
  /** Yazının özeti; yazılmamışsa metnin başı. */
  excerpt: string;
  date: Date;
  /** Okuma süresi (dakika). */
  minutes: number;
  /** Kapak (bkz. components/Picture.astro). */
  cover: ImageRow | null;
  tags: LinkTo[];
  category: LinkTo | null;
  series: string | null;
  featured: boolean;
  /** Yazı bir incelemeyse puanı: `<Stars {...rating} label="…" />`. */
  rating: ReturnType<typeof reviewStars>;
}
/** Arama sonucu, alt sayfa ya da bülten satırı. */
export interface TextLink { href: string; title: string; text?: string | null; date?: Date | null }
export interface PagerData { page: number; pages: number; total: number; prev: string | null; next: string | null; /** Her sayfanın adresi, sırayla. */ hrefs: string[] }
export interface Heading { id: string; text: string; level: number }
export interface Profile { name: string; tagline: string; job: string | null; avatar: ImageRow | null; about: string }

/** `<Comments {...comments} />` */
export interface CommentsProps { rows: CommentRow[]; open: boolean; self: string; closedText?: string; result: FormResult; values?: FormValues; fields?: string[] }
/** `<DraftNotes {...notes} />`: gizli bağlantıyla açılmış taslakta. */
export interface NotesProps extends FormOutcome { target: NoteTarget; self: string; textLocale: Locale }

/** Bağlantılar sayfasının satırları. */
export type LinkItem =
  | { type: 'row'; cls: string; href: string; attrs?: Record<string, string | undefined>; title: string; note?: string | null; image?: ImageRow | null; /** Görsel yoksa çizilen simge: gezinme simgesinin adı ya da bir marka simgesinin yolu. */ nav?: 'posts' | 'contact'; icon?: string; featured?: boolean; isNew?: boolean }
  | { type: 'heading'; title: string }
  | { type: 'subscribe' }
  | { type: 'embed'; kind: 'video' | 'audio'; src: string; service: string; url: string; thumb?: string; height?: number; title: string; label: string; id: number };

/** Her görünümün kendi verisi. Boş olanlar (abonelik, indirmeler) yalnızca sitenin hazır içeriğini `<slot />` ile alır. */
export interface ThemeViews {
  home: {
    profile: Profile;
    /** Öne çıkarılan yazı; yoksa en yenisi. */
    lead: PostCard | null;
    /** Kalan yazılar, en yeniden eskiye (en çok 24). */
    posts: PostCard[];
    /** Bütün yazıların sayısı ve listesinin adresi. */
    total: number;
    more: LinkTo;
    /** Son incelemeler (Reviews modülü). */
    reviews: PostCard[];
    /** Son 30 günde en çok okunanlar (en çok 6), çoktan aza; henüz ziyaret sayılmamışsa boş. */
    popular: PostCard[];
    tags: TagLink[];
    categories: CategoryLink[];
    /** Yazı yayımlanan yıllar, en yeniden eskiye. */
    years: LinkTo[];
    socials: Social[];
    /** Elle eklenen bağlantılar. */
    links: Social[];
    newsletter: boolean;
  };
  posts: {
    kind: 'all' | 'tag' | 'category';
    title: string;
    intro: string;
    posts: PostCard[];
    pager: PagerData;
    categories: Tab[];
    /** Etiket ve kategori sayfasında bütün yazılara dönüş. */
    back: LinkTo | null;
    feed: LinkTo | null;
    allTags: LinkTo | null;
    allSeries: LinkTo | null;
    /** Çevirisi olmayan bir yazıdan dil seçiciyle gelindi. */
    untranslated: (LinkTo & { locale: Locale }) | null;
  };
  post: {
    post: PostCard;
    /** Yazının metni, temizlenmiş HTML: `<Prose html={html} />`. */
    html: string;
    toc: Heading[];
    /** Yapay zekâ için yazılmış kısa yanıt, gösterilmesi istenmişse. */
    summary: string | null;
    updated: Date | null;
    /** Yazılar'a (ya da incelemeyse İncelemeler'e) dönüş. */
    back: LinkTo;
    translations: { code: Locale; href: string; label: string }[];
    author: Profile;
    series: { name: string; href: string; /** Bu yazının sırası (1'den başlar). */ part: number; posts: (TextLink & { current: boolean })[] } | null;
    newer: PostCard | null;
    older: PostCard | null;
    related: PostCard[];
    /** Okumaya devam: önceki, ilgili ve sonraki yazılar tek listede. */
    next: PostCard[];
    review: ReviewView | null;
    /** Aynı kategoriden başka incelemeler. */
    similar: PostCard[];
    /** Yazının tam adresi. */
    url: string;
    /** Site → Yayın: okuma süresi ve paylaşım düğmeleri gösterilsin mi. */
    show: { minutes: boolean; share: boolean };
    /** Taslak önizlemesinde ziyaretçiye söylenecek söz. */
    draft: string | null;
    comments: CommentsProps | null;
    notes: NotesProps | null;
    newsletter: boolean;
  };
  page: {
    title: string;
    intro: string | null;
    updated: Date | null;
    cover: ImageRow | null;
    html: string;
    /** Metin başka bir dildeyse o dil. */
    lang?: Locale;
    toc: Heading[];
    wide: boolean;
    up: LinkTo | null;
    children: TextLink[];
    draft: string | null;
    /** Parola isteniyor: `password` adlı alanı taşıyan bir POST formu çizin ya da `<slot />` kullanın. */
    locked: { error: string | null } | null;
    notes: NotesProps | null;
  };
  about: { title: string; html: string; lang?: Locale; image: ImageRow | null; socials: Social[] };
  tags: { title: string; intro: string; tags: TagLink[]; back: LinkTo };
  series: { title: string; intro: string; series: { name: string; slug: string; posts: PostCard[] }[]; back: LinkTo };
  year: { year: number; title: string; intro: string; years: Tab[]; posts: PostCard[] };
  search: {
    title: string;
    query: string;
    /** Aranmış mı (yeterince uzun bir sözcük yazılmış). */
    searched: boolean;
    message: string | null;
    total: number;
    tags: TagLink[];
    posts: PostCard[];
    pages: TextLink[];
    downloads: TextLink[];
    /** Aranmamışken gösterilecek başlangıç noktaları. */
    recent: PostCard[];
    topTags: TagLink[];
  };
  reviews: { title: string; intro: string; reviews: PostCard[]; pager: PagerData; /** Süzülmemiş incelemelerin sayısı ve ortalaması. */ total: number; average: string | null; categories: (Tab & { count: number })[]; back: LinkTo | null; feed: LinkTo };
  links: { profile: Profile; socials: Social[]; /** Hesapların toplam takipçisi. */ followers: number; items: LinkItem[]; share: string | null; vcard: string | null };
  contact: {
    title: string;
    intro: string;
    /** Form açık mı. Alanları: name, email, topic, body ve boş kalması gereken `website` (class="hp" içinde); ayrıca `<Turnstile />`. */
    form: boolean;
    sent: boolean;
    error: string | null;
    values: FormValues;
    /** Geçersiz bulunan alanların adları. */
    fields: string[];
    topics: { value: string; label: string }[];
    links: Social[];
  };
  privacy: { title: string; html: string; updated: Date | null };
  newsletter: { title: string; intro: string; issue: { date: Date; html: string } | null; issues: TextLink[]; back: LinkTo | null; feed: LinkTo | null; newsletter: boolean };
  notFound: { title: string; text: string; recent: PostCard[] };
  subscribe: object;
  downloads: object;
  download: object;
}
export type ThemeView = keyof ThemeViews;

/** Görünümlerin dosya adları: `post` → Post.astro. */
export const VIEW_FILES = {
  home: 'Home', posts: 'Posts', post: 'Post', page: 'Page', about: 'About', tags: 'Tags', series: 'Series', year: 'Year', search: 'Search', reviews: 'Reviews',
  links: 'Links', contact: 'Contact', privacy: 'Privacy', newsletter: 'Newsletter', notFound: 'NotFound', subscribe: 'Subscribe', downloads: 'Downloads', download: 'Download',
} as const satisfies Record<ThemeView, string>;
/** Sayfa görünümü olmayan dosyalar: çerçeve, <head> ekleri ve yazılmamış sayfaların ortak görünümü. */
export const FRAME_FILES = ['Layout', 'Head', 'Default'] as const;

/** Her görünümün, Layout'un ve Default'un ortak aldığı bilgiler. */
export interface ThemePage {
  view: ThemeView;
  /** Menüde işaretli bölüm. */
  current: RouteKey | null;
  title: string | null;
  description: string | null;
}
export interface ThemeProps { frame: SiteFrame; page: ThemePage }
/** Görünümün Props'u: `type Props = ViewProps<'post'>;` */
export type ViewProps<V extends ThemeView> = ThemeProps & ThemeViews[V];
/** Hangi görünüm ve verisi; veri yalnızca tema o sayfayı çiziyorsa hesaplanır. */
export type ViewInput = { [V in ThemeView]: { view: V } & (object extends ThemeViews[V] ? { data?: undefined } : { data: () => ThemeViews[V] }) }[ThemeView];
