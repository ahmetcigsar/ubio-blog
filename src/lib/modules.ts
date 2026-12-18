import { pt } from './pt';
import { adm } from './admin-path';
// Modüller: sitenin açılıp kapatılabilen özellikleri. Panel → Modüller bu listeyi gösterir.
// Yeni bir modül eklemek için buraya bir tanım ekleyin; açık/kapalı durumu ve ayarları
// `settings` tablosunda `module:<anahtar>` altında JSON olarak tutulur (bkz. lib/server/modules).
// Bu dosya hem sunucuda hem paneldeki React adacıklarında kullanılır: sunucuya özgü bir şey içe aktarmayın.

export type ModuleKey = 'review' | 'seo' | 'newsletter' | 'comments' | 'webmention' | 'ai' | 'maintenance' | 'downloads' | 'likes';

/** Modül ayarı. Şimdilik iki biçim yeter: aç/kapa ve seçenek listesi. */
export type ModuleField =
  | { key: string; type: 'boolean'; label: string; hint?: string; default: boolean; when?: FieldWhen }
  | { key: string; type: 'select'; label: string; hint?: string; default: string; options: { value: string; label: string }[]; when?: FieldWhen };

/** Ayar yalnızca başka bir ayar bu değerdeyken anlamlıysa (örn. özet günü yalnızca haftalık özette). */
export interface FieldWhen { field: string; value: string | boolean }

export type ModuleSettings = Record<string, boolean | string>;

export interface ModuleDef {
  key: ModuleKey;
  /** Paneldeki adresi: /admin/modules/<slug>. */
  slug: string;
  title: string;
  /** Listede adın altındaki kısa tanım. */
  short: string;
  /** Modülün ne yaptığı (modül sayfasında). */
  summary: string;
  /** Kapatılınca ne olur: veri silinmez, yalnızca gizlenir. */
  offNote: string;
  fields: ModuleField[];
  /** Ayarları kendi sayfasında olan modül (örn. SEO): listedeki satırı o sayfaya gider. */
  settingsHref?: string;
  /** Hiç kaydedilmemişken kapalı başlar (sonradan eklenen, isteğe bağlı modüller). */
  defaultOff?: boolean;
}

export const MODULES: ModuleDef[] = [
  {
    key: 'review',
    slug: 'review',
    get title() { return pt('Review ##module'); },
    get short() { return pt('Ratings, status and favourites for entries'); },
    get summary() { return pt('Adds a rating, status (finished, in progress, on my list), repeat count, favourite, year and a “who” field to entries in sections; feeds the Now and Statistics pages.'); },
    get offNote() { return pt('These fields are hidden in the panel and on the site, and the Now and Statistics pages are not published. Ratings and other details were not deleted; they come back when the module is switched on.'); },
    fields: [
      { key: 'ratings', type: 'boolean', get label() { return pt('Show ratings on the site'); }, get hint() { return pt('When off, ratings are visible only in the panel.'); }, default: true },
      { key: 'favorites', type: 'boolean', get label() { return pt('Show favourites on the site'); }, get hint() { return pt('When off, the heart icon and the Favourites filter are hidden.'); }, default: true },
    ],
  },
  {
    key: 'seo',
    slug: 'seo',
    title: 'SEO',
    get short() { return pt('Titles and sitemap'); },
    get summary() { return pt('Title templates, indexing rules, robots.txt, sitemap, structured data, share cards, verification codes, redirects, the 404 monitor and IndexNow are managed in one place.'); },
    get offNote() { return pt('The site runs on built-in defaults: custom title templates, indexing rules, robots.txt additions and 404 records are off. Verification codes and redirects still work; the settings were not deleted.'); },
    fields: [],
    settingsHref: '/seo',
  },
  {
    key: 'newsletter',
    slug: 'newsletter',
    get title() { return pt('Newsletter'); },
    get short() { return pt('Sign-ups and sending newsletters'); },
    get summary() { return pt('Visitors subscribe with their email address (double opt-in). New posts are announced to subscribers one by one or in a weekly digest; you can also write and send newsletters from the panel.'); },
    get offNote() { return pt('The sign-up form is not shown on the site, new posts are not announced, and ongoing deliveries are paused. Subscribers and issues were not deleted; sending continues where it stopped when the module is switched on.'); },
    fields: [
      {
        key: 'frequency', type: 'select', get label() { return pt('How to announce new posts'); }, default: 'each',
        get hint() { return pt('The weekly digest collects that week’s posts in one email.'); },
        options: [{ value: 'each', get label() { return pt('Each post separately'); } }, { value: 'weekly', get label() { return pt('Weekly digest'); } }],
      },
      {
        key: 'digestDay', type: 'select', get label() { return pt('Day of the weekly digest'); }, default: '1',
        get hint() { return pt('The digest goes out that day at 09:00 in the site’s time zone.'); }, when: { field: 'frequency', value: 'weekly' },
        options: [
          { value: '1', get label() { return pt('Monday'); } }, { value: '2', get label() { return pt('Tuesday'); } }, { value: '3', get label() { return pt('Wednesday'); } }, { value: '4', get label() { return pt('Thursday'); } },
          { value: '5', get label() { return pt('Friday'); } }, { value: '6', get label() { return pt('Saturday'); } }, { value: '0', get label() { return pt('Sunday'); } },
        ],
      },
      { key: 'announceDefault', type: 'boolean', get label() { return pt('Start new posts with “Announce to subscribers” on'); }, default: false },
      { key: 'archive', type: 'boolean', get label() { return pt('Publish sent newsletters on the site'); }, get hint() { return pt('Newsletters you write in the panel can be read on their own page on the site.'); }, default: false },
      { key: 'welcome', type: 'boolean', get label() { return pt('Send a welcome email'); }, get hint() { return pt('Goes out once, right after someone confirms their subscription.'); }, default: false },
    ],
  },
  {
    key: 'comments',
    slug: 'comments',
    get title() { return pt('Comments ##module'); },
    get short() { return pt('Visitor comments on posts and lists'); },
    get summary() { return pt('Visitors can comment on posts and lists and reply to each other without an account. New comments wait for your approval in the Inbox; spam is filtered.'); },
    get offNote() { return pt('Posts and lists show neither comments nor the comment form, and webmentions are not accepted. Comments were not deleted; they come back when the module is switched on.'); },
    fields: [],
  },
  {
    key: 'likes',
    slug: 'likes',
    get title() { return pt('Reactions'); },
    get short() { return pt('“I love it too” on lists'); },
    get summary() { return pt('Visitors mark the entries they love in your published lists with one tap, without an account. The site shows how many people did, and the panel shows which entries are loved most. Only the number is stored.'); },
    get offNote() { return pt('The button and the numbers are not shown on the site. The numbers were not deleted; they come back when the module is switched on.'); },
    fields: [],
  },
  {
    key: 'webmention',
    slug: 'webmention',
    title: 'Webmention',
    get short() { return pt('Mentions from other sites'); },
    get summary() { return pt('When another site (blog, IndieWeb) links to your post and reports it by webmention, the mention waits for your approval together with the comments; once approved it appears under the post with its link.'); },
    get offNote() { return pt('The webmention address is not in the pages and incoming notifications are not accepted. Approved mentions stay as comments.'); },
    fields: [
      { key: 'send', type: 'boolean', get label() { return pt('Tell the sites you link to'); }, get hint() { return pt('When you publish a post, sites linked in it that accept webmentions are notified, about 10 minutes later.'); }, default: true },
    ],
    defaultOff: true,
  },
  {
    key: 'ai',
    slug: 'ai',
    get title() { return pt('AI assistance'); },
    get short() { return pt('Translation, summaries and text suggestions'); },
    get summary() { return pt('In the post editor: translation, excerpt and SEO suggestions, and shortening, simplifying and correcting selected text; also translating entry notes and suggesting alt text for images. Text is sent to the chosen provider only when you press a button.'); },
    get offNote() { return pt('There are no AI buttons in the panel and nothing is sent to any provider. The keys can stay set.'); },
    fields: [
      {
        key: 'provider', type: 'select', get label() { return pt('Provider'); }, default: 'auto',
        get hint() { return pt('If the chosen provider has no key, the first one with a key is used.'); },
        options: [
          { value: 'auto', get label() { return pt('Automatic (Claude → ChatGPT → Gemini)'); } },
          { value: 'claude', label: 'Claude (Anthropic)' },
          { value: 'openai', label: 'ChatGPT (OpenAI)' },
          { value: 'gemini', label: 'Gemini (Google)' },
        ],
      },
      { key: 'fallback', type: 'boolean', get label() { return pt('Try another provider if one does not respond'); }, get hint() { return pt('On a temporary error the request is repeated with the next provider that has a key.'); }, default: true },
    ],
  },
  {
    key: 'downloads',
    slug: 'downloads',
    get title() { return pt('Downloads'); },
    get short() { return pt('Files you upload and share'); },
    get summary() { return pt('Upload files and share them: open to everyone, by a hidden link, behind a password, or closed. Each file keeps its versions, can expire or stop after a number of downloads, and counts its downloads; several files can be shared together as a collection.'); },
    get offNote() { return pt('Download pages and links answer “not found” and the Downloads page leaves the menu. Files and counts were not deleted; they work again when the module is switched on.'); },
    fields: [
      { key: 'listing', type: 'boolean', get label() { return pt('Publish the Downloads page'); }, get hint() { return pt('Lists the files and collections that are open to everyone, and adds the page to the menu. When off, files are reached only by their own links.'); }, default: false },
    ],
  },
  {
    key: 'maintenance',
    slug: 'maintenance',
    get title() { return pt('Maintenance mode'); },
    get short() { return pt('Closes the site temporarily'); },
    get summary() { return pt('When on, visitors see the maintenance page in the template you chose instead of the site (with status 503, so search engines do not drop your pages). You always see the site while signed in, and the panel stays open.'); },
    get offNote() { return pt('The site is open to visitors. The template and texts of the maintenance page are saved and go live as soon as the module is switched on.'); },
    fields: [],
    defaultOff: true,
  },
];

/** Review: kayıt "Şu sıralar"a (başladım) ya da "Bitti"ye (bitirdim) geçince tarihi o güne çekilir;
 *  böylece arşivde doğru yılda ve "Son bitenler"de görünür. "Listemde"ye geçiş tarihi değiştirmez. */
export const statusMovesDate = (from: string, to: string) => from !== to && to !== 'planned';

export const moduleDef = (key: string) => MODULES.find((m) => m.key === key) ?? null;
export const moduleBySlug = (slug: string) => MODULES.find((m) => m.slug === slug) ?? null;
/** Listedeki satırın gittiği yer: ayarları kendi sayfasında olan modülde o sayfa. */
export const moduleHref = (def: ModuleDef) => adm(def.settingsHref ?? `/modules/${def.slug}`);

/** Kayıtlı değerleri tanımdaki ayarlarla birleştirir: bilinmeyen anahtarlar atılır, eksikler varsayılanı alır. */
export function normalizeSettings(def: ModuleDef, raw: unknown, base?: ModuleSettings): ModuleSettings {
  const input = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const out: ModuleSettings = {};
  for (const f of def.fields) {
    const v = f.key in input ? input[f.key] : base?.[f.key];
    if (f.type === 'boolean') out[f.key] = typeof v === 'boolean' ? v : f.default;
    else out[f.key] = typeof v === 'string' && f.options.some((o) => o.value === v) ? v : f.default;
  }
  return out;
}
