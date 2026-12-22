import { pt } from './pt';
import { adm } from './admin-path';
// Modüller: sitenin açılıp kapatılabilen özellikleri. Panel → Modüller bu listeyi gösterir.
// Yeni bir modül eklemek için buraya bir tanım ekleyin: anahtarı, ayarlarının tipleri, paletteki kısayolu, sitede
// yayımladığı sayfalar ve bağımlılıkları tanımdan türer. Geriye simgesi (components/admin/modules/shared) ve varsa
// durum satırı (lib/server/module-info) kalır; ikisi de eksik kalırsa derleme ya da tests/modules.test.ts söyler.
// Açık/kapalı durumu ve ayarları `settings` tablosunda `module:<anahtar>` altında JSON olarak tutulur (bkz. lib/server/modules).
// Bu dosya hem sunucuda hem paneldeki React adacıklarında kullanılır: sunucuya özgü bir şey içe aktarmayın.

/** Modüller sayfasındaki bölümler (sırasıyla). */
export const MODULE_GROUPS = [
  { key: 'content', get label() { return pt('Content'); } },
  { key: 'engagement', get label() { return pt('Engagement'); } },
  { key: 'tools', get label() { return pt('Tools'); } },
  { key: 'site', get label() { return pt('Site status'); } },
] as const;
export type ModuleGroup = (typeof MODULE_GROUPS)[number]['key'];

/** Ayar yalnızca başka bir ayar bu değerdeyken anlamlıysa (örn. özet günü yalnızca haftalık özette). */
export interface FieldWhen { field: string; /** Liste verilirse değerlerden biri yeter. */ value: string | boolean | readonly string[] }

interface FieldBase {
  key: string;
  label: string;
  hint?: string;
  when?: FieldWhen;
  /** Ayarlar sayfasında ayrı bir kartın başlığı; verilmeyenler "Ayarlar" kartındadır. */
  section?: string;
  /** Değer modülün JSON satırında değil, `settings` tablosunda bu anahtarla kendi satırında durur: modüllerden önce
   *  de var olan ve başka yerlerden okunan ayarlar (yorum kuralları, hoş geldin e-postası). Aç/kapa 'on'/'off',
   *  sayı metin olarak, dile göre metin her dilin kendi anahtarında (bkz. i18n → settingKey) saklanır. */
  setting?: string;
}
/** Modül ayarı: aç/kapa, seçenek listesi, sayı, renk, tek satır ya da çok satırlı metin (istenirse her dil için ayrı). */
export type ModuleField =
  | (FieldBase & { type: 'boolean'; default: boolean })
  | (FieldBase & { type: 'select'; default: string; options: readonly { value: string; label: string }[] })
  | (FieldBase & { type: 'number'; default: number; min: number; max: number })
  /** Renk (#rrggbb); boş değer "temanın rengi" demektir. */
  | (FieldBase & { type: 'color'; default: string })
  | (FieldBase & TextField & { type: 'text' })
  | (FieldBase & TextField & { type: 'textarea' });
interface TextField { max: number; placeholder?: string; /** Her dil için ayrı metin. */ localized?: boolean }

/** Dile göre metin: dil kodu → metin. */
export type LocalizedText = Record<string, string>;
export type ModuleValue = boolean | string | number | LocalizedText;
export type ModuleSettings = Record<string, ModuleValue>;

export interface ModuleDef {
  key: string;
  /** Paneldeki adresi: /admin/modules/<slug>. */
  slug: string;
  title: string;
  /** Listede adın altındaki kısa tanım. */
  short: string;
  /** Modülün ne yaptığı (modül sayfasında). */
  summary: string;
  /** Kapatılınca ne olur: veri silinmez, yalnızca gizlenir. */
  offNote: string;
  group: ModuleGroup;
  /** ⌘K paletinde modülün sayfasını buldurur. */
  keywords: string;
  fields: readonly ModuleField[];
  /** Ayarları kendi sayfasında olan modül (örn. SEO): listedeki satırı o sayfaya gider. */
  settingsHref?: string;
  /** Hiç kaydedilmemişken kapalı başlar (sonradan eklenen, isteğe bağlı modüller). */
  defaultOff?: boolean;
  /** Bu modüller de açık değilse çalışmaz (örn. Webmention, Yorumlar olmadan). */
  requires?: readonly string[];
  /** Çalışması için kurulmuş olması gereken bağlantı: e-posta gönderimi ya da bir yapay zekâ anahtarı. */
  needs?: 'mail' | 'ai';
  /** Sitede yayımladığı sayfalar (i18n → RouteKey). `when` verilmişse yalnızca o aç/kapa ayarı açıkken yayımlanır;
   *  modül kapalıyken hiçbiri yayımlanmaz, menüden ve site haritasından çıkar. */
  pages?: readonly { page: 'newsletter' | 'downloads' | 'contact' | 'reviews'; when?: string; /** Modül kapalıyken de yayında kalır. */ stays?: boolean }[];
  /** Modülün verisinin yönetildiği panel sayfası; `nav` o sayfanın menüdeki anahtarıdır (modül kapalıyken menüde gizlenir). */
  panel?: { href: string; label: string; nav?: string };
  /** Açarken ya da kapatırken sorulacak onay: yanlışlıkla dokunulduğunda geri dönüşü pahalı olanlar. */
  confirm?: { on?: string; off?: string };
}

const WEEKDAYS = [
  { value: '1', get label() { return pt('Monday'); } }, { value: '2', get label() { return pt('Tuesday'); } }, { value: '3', get label() { return pt('Wednesday'); } }, { value: '4', get label() { return pt('Thursday'); } },
  { value: '5', get label() { return pt('Friday'); } }, { value: '6', get label() { return pt('Saturday'); } }, { value: '0', get label() { return pt('Sunday'); } },
] as const;

const DEFS = [
  {
    key: 'reviews',
    slug: 'reviews',
    group: 'content',
    get title() { return pt('Reviews'); },
    get short() { return pt('Posts with a rating and review categories'); },
    get summary() { return pt('Turns a post into a review: a rating, a review category and subcategory, the name of what you reviewed, a short verdict, pros and cons, and scores for the criteria you define. Reviews get their own page with categories, and search engines receive the rating as structured data.'); },
    get offNote() { return pt('Reviews stay on the site as ordinary posts: ratings and the review box are hidden, and the Reviews page and its categories answer “not found”. Nothing was deleted; everything comes back when the module is switched on.'); },
    get keywords() { return pt('review reviews rating stars score category subcategory criteria pros cons verdict'); },
    pages: [{ page: 'reviews' }],
    panel: { href: '/reviews', get label() { return pt('Review categories'); }, nav: 'incelemeler' },
    defaultOff: true,
    fields: [
      // --- Puan ---
      {
        key: 'scale', type: 'select', get label() { return pt('How ratings are shown'); }, default: 'stars', get section() { return pt('Rating'); },
        get hint() { return pt('Ratings are stored the same way, so you can switch at any time: 4.5 stars is 9 out of 10, 90 out of 100 and an A. A review category can use its own.'); },
        options: [
          { value: 'stars', get label() { return pt('Five stars'); } }, { value: 'ten', get label() { return pt('Out of 10'); } }, { value: 'hundred', get label() { return pt('Out of 100'); } },
          { value: 'percent', get label() { return pt('Percentage'); } }, { value: 'letter', get label() { return pt('Letter grade (A+ to F)'); } },
        ],
      },
      { key: 'half', type: 'boolean', get label() { return pt('Half stars'); }, get hint() { return pt('When off, ratings are given and shown in whole stars.'); }, default: true, when: { field: 'scale', value: 'stars' }, get section() { return pt('Rating'); } },
      {
        key: 'icon', type: 'select', get label() { return pt('Rating icon'); }, default: 'star', get section() { return pt('Rating'); },
        options: [
          { value: 'star', get label() { return pt('Stars'); } }, { value: 'heart', get label() { return pt('Hearts'); } }, { value: 'dot', get label() { return pt('Dots'); } },
          { value: 'square', get label() { return pt('Squares'); } }, { value: 'bar', get label() { return pt('A filling bar'); } }, { value: 'emoji', get label() { return pt('An emoji of your choice'); } },
          { value: 'none', get label() { return pt('Only the number'); } },
        ],
      },
      { key: 'emoji', type: 'text', max: 8, get label() { return pt('Emoji'); }, placeholder: '🍿', when: { field: 'icon', value: 'emoji' }, get section() { return pt('Rating'); } },
      {
        key: 'overall', type: 'select', get label() { return pt('Overall rating'); }, default: 'both', get section() { return pt('Rating'); },
        get hint() { return pt('How the overall rating relates to the criteria scores of a category.'); },
        options: [
          { value: 'both', get label() { return pt('Follows the criteria until set by hand'); } },
          { value: 'average', get label() { return pt('Always the (weighted) average of the criteria'); } },
          { value: 'manual', get label() { return pt('Always set by hand'); } },
        ],
      },
      {
        key: 'levels', type: 'textarea', localized: true, max: 500, get label() { return pt('Names for the rating levels'); }, get section() { return pt('Rating'); },
        get placeholder() { return pt('Poor\nWeak\nGood\nGreat\nOutstanding'); },
        get hint() { return pt('Optional. One name per line, from the lowest to the highest: five lines (one per star) or ten. The name appears next to the rating.'); },
      },
      {
        key: 'badges', type: 'textarea', localized: true, max: 500, get label() { return pt('Verdict badges'); }, get section() { return pt('Rating'); },
        get placeholder() { return pt('9: Masterpiece\n7: Recommended\n5: Mixed feelings\n1: Skip it'); },
        get hint() { return pt('Optional. One badge per line: the lowest rating out of 10, then its label. A review gets the badge its rating reaches, or the one you choose in the editor.'); },
      },
      // --- Görünüm ---
      { key: 'accent', type: 'color', get label() { return pt('Colour of the reviews'); }, get hint() { return pt('Empty: the theme’s colour for reviews. A review category can have its own.'); }, default: '', get section() { return pt('Appearance'); } },
      { key: 'starColor', type: 'color', get label() { return pt('Colour of the rating icons'); }, get hint() { return pt('Empty: the colour of the reviews.'); }, default: '', get section() { return pt('Appearance'); } },
      { key: 'toneByScore', type: 'boolean', get label() { return pt('Colour ratings by score'); }, get hint() { return pt('Low ratings red, middling ones amber, high ones green.'); }, default: false, get section() { return pt('Appearance'); } },
      {
        key: 'box', type: 'select', get label() { return pt('Where the review box sits in a post'); }, default: 'top', get section() { return pt('Appearance'); },
        options: [{ value: 'top', get label() { return pt('Before the text'); } }, { value: 'bottom', get label() { return pt('After the text'); } }, { value: 'side', get label() { return pt('Beside the text, on wide screens'); } }],
      },
      {
        key: 'layout', type: 'select', get label() { return pt('Review box'); }, default: 'full', get section() { return pt('Appearance'); },
        options: [{ value: 'full', get label() { return pt('Full'); } }, { value: 'compact', get label() { return pt('Compact: name, rating and verdict'); } }],
      },
      {
        key: 'scoreStyle', type: 'select', get label() { return pt('The rating in the box'); }, default: 'number', get section() { return pt('Appearance'); },
        options: [{ value: 'number', get label() { return pt('Large number'); } }, { value: 'ring', get label() { return pt('Ring gauge'); } }, { value: 'icons', get label() { return pt('Large icons'); } }],
      },
      {
        key: 'chart', type: 'select', get label() { return pt('Criteria chart'); }, default: 'bars', get section() { return pt('Appearance'); },
        get hint() { return pt('With reader ratings by criterion, the readers’ scores appear beside yours.'); },
        options: [{ value: 'bars', get label() { return pt('Bars'); } }, { value: 'radar', get label() { return pt('Radar (three or more criteria)'); } }, { value: 'rings', get label() { return pt('Ring gauges'); } }, { value: 'segments', get label() { return pt('Segments'); } }],
      },
      { key: 'showCriteria', type: 'boolean', get label() { return pt('Show the criteria scores'); }, default: true, get section() { return pt('Appearance'); }, when: { field: 'layout', value: 'full' } },
      { key: 'showNotes', type: 'boolean', get label() { return pt('Show pros and cons'); }, default: true, get section() { return pt('Appearance'); }, when: { field: 'layout', value: 'full' } },
      { key: 'showFacts', type: 'boolean', get label() { return pt('Show the details (year, length, price…)'); }, default: true, get section() { return pt('Appearance'); }, when: { field: 'layout', value: 'full' } },
      { key: 'showLinks', type: 'boolean', get label() { return pt('Show where to watch or buy'); }, default: true, get section() { return pt('Appearance'); } },
      { key: 'showHistory', type: 'boolean', get label() { return pt('Show updates and earlier ratings'); }, default: true, get section() { return pt('Appearance'); } },
      // --- Listeler ---
      {
        key: 'cards', type: 'select', get label() { return pt('Review cards'); }, default: 'grid', get section() { return pt('Lists'); },
        options: [{ value: 'grid', get label() { return pt('Grid'); } }, { value: 'list', get label() { return pt('List, image beside the text'); } }, { value: 'tight', get label() { return pt('Small cards'); } }],
      },
      {
        key: 'cover', type: 'select', get label() { return pt('Card image'); }, default: '16/9', get section() { return pt('Lists'); },
        options: [
          { value: '16/9', get label() { return pt('Wide (16:9)'); } }, { value: '4/3', get label() { return pt('Classic (4:3)'); } }, { value: '1/1', get label() { return pt('Square'); } },
          { value: '2/3', get label() { return pt('Poster (2:3)'); } }, { value: 'none', get label() { return pt('No image'); } },
        ],
      },
      { key: 'cardVerdict', type: 'boolean', get label() { return pt('Show the short verdict on cards'); }, default: true, get section() { return pt('Lists'); } },
      { key: 'yearChart', type: 'boolean', get label() { return pt('Show the average rating by year'); }, get hint() { return pt('A small chart in the summary of the Reviews page, from two years with rated reviews.'); }, default: true, get section() { return pt('Lists'); } },
      { key: 'inPosts', type: 'boolean', get label() { return pt('Show reviews among the posts too'); }, get hint() { return pt('When off, reviews appear only on the Reviews page: they leave the posts list, the home page and the main feed. Their own addresses, tags and search keep working.'); }, default: true, get section() { return pt('Lists'); } },
      // --- Okuyucular ve paylaşım ---
      { key: 'readers', type: 'boolean', get label() { return pt('Let readers rate too'); }, get hint() { return pt('Readers can give their own rating in the review box; the readers’ average and the number of ratings appear next to yours. Each visitor counts once and can change their rating. Their IP address is kept only as a keyed hash and deleted after the IP retention period.'); }, default: false, get section() { return pt('Readers and sharing'); } },
      { key: 'readerCriteria', type: 'boolean', get label() { return pt('Readers can score the criteria too'); }, get hint() { return pt('After their rating, readers can also score each criterion; the charts show their averages beside yours.'); }, default: false, when: { field: 'readers', value: true }, get section() { return pt('Readers and sharing'); } },
      { key: 'ogBadge', type: 'boolean', get label() { return pt('Large rating on the share card'); }, get hint() { return pt('The share card of a rated review shows the rating as a large badge.'); }, default: true, get section() { return pt('Readers and sharing'); } },
    ],
  },
  {
    key: 'downloads',
    slug: 'downloads',
    group: 'content',
    get title() { return pt('Downloads'); },
    get short() { return pt('Files you upload and share'); },
    get summary() { return pt('Upload files and share them: open to everyone, by a hidden link, behind a password, or closed. Each file keeps its versions, can expire or stop after a number of downloads, and counts its downloads; several files can be shared together as a collection.'); },
    get offNote() { return pt('Download pages and links answer “not found” and the Downloads page leaves the menu. Files and counts were not deleted; they work again when the module is switched on.'); },
    get keywords() { return pt('downloads page public file list menu on off'); },
    pages: [{ page: 'downloads', when: 'listing' }],
    panel: { href: '/downloads', get label() { return pt('Downloads'); }, nav: 'indirmeler' },
    fields: [
      { key: 'listing', type: 'boolean', get label() { return pt('Publish the Downloads page'); }, get hint() { return pt('Lists the files and collections that are open to everyone, and adds the page to the menu. When off, files are reached only by their own links.'); }, default: false },
      { key: 'showCount', type: 'boolean', get label() { return pt('Show how many times a file was downloaded'); }, get hint() { return pt('The number appears on the file’s page and in the list, which can then be sorted by it.'); }, default: false },
    ],
  },
  {
    key: 'comments',
    slug: 'comments',
    group: 'engagement',
    get title() { return pt('Comments ##module'); },
    get short() { return pt('Visitor comments on posts'); },
    get summary() { return pt('Visitors can comment on posts and reply to each other without an account. New comments wait for your approval in the Inbox; spam is filtered.'); },
    get offNote() { return pt('Posts show neither comments nor the comment form, and webmentions are not accepted. Comments were not deleted; they come back when the module is switched on.'); },
    get keywords() { return pt('comments on off close days approval trusted spam words link limit block blocked notification email'); },
    panel: { href: '/inbox', get label() { return pt('Inbox'); } },
    fields: [
      { key: 'open', type: 'boolean', setting: 'commentsDefault', get label() { return pt('Start new posts open to comments'); }, default: true },
      { key: 'trust', type: 'boolean', setting: 'commentsTrust', get label() { return pt('Publish without waiting when someone with an approved comment writes again'); }, default: false },
      { key: 'notify', type: 'boolean', setting: 'notifyComments', get label() { return pt('Email me about new comments'); }, default: true },
      { key: 'closeDays', type: 'number', setting: 'commentsCloseDays', get label() { return pt('Close comments this many days after publishing'); }, get hint() { return pt('For posts only. 0: never closes by itself. 90 or 180 works well to reduce spam on old posts.'); }, default: 0, min: 0, max: 3650 },
      { key: 'holdWords', type: 'textarea', setting: 'holdWords', get section() { return pt('Filters'); }, get label() { return pt('Words that send a comment to approval'); }, get placeholder() { return pt('advertising, discount'); }, max: 4000 },
      { key: 'spamWords', type: 'textarea', setting: 'spamWords', get section() { return pt('Filters'); }, get label() { return pt('Words treated as spam'); }, get hint() { return pt('Separate words with commas or put one on each line. Comments marked as spam can be recovered from the Spam filter in the Inbox.'); }, get placeholder() { return pt('casino, betting, loan'); }, max: 4000 },
      { key: 'maxLinks', type: 'number', setting: 'commentMaxLinks', get section() { return pt('Filters'); }, get label() { return pt('Most links allowed in a comment'); }, default: 2, min: 0, max: 20 },
    ],
  },
  {
    key: 'webmention',
    slug: 'webmention',
    group: 'engagement',
    title: 'Webmention',
    get short() { return pt('Mentions from other sites'); },
    get summary() { return pt('When another site (blog, IndieWeb) links to your post and reports it by webmention, the mention waits for your approval together with the comments; once approved it appears under the post with its link.'); },
    get offNote() { return pt('The webmention address is not in the pages and incoming notifications are not accepted. Approved mentions stay as comments.'); },
    get keywords() { return pt('webmention mention indieweb backlink'); },
    requires: ['comments'],
    panel: { href: '/inbox', get label() { return pt('Inbox'); } },
    fields: [
      { key: 'send', type: 'boolean', get label() { return pt('Tell the sites you link to'); }, get hint() { return pt('When you publish a post, sites linked in it that accept webmentions are notified, about 10 minutes later.'); }, default: true },
    ],
    defaultOff: true,
  },
  {
    key: 'newsletter',
    slug: 'newsletter',
    group: 'engagement',
    get title() { return pt('Newsletter'); },
    get short() { return pt('Sign-ups and sending newsletters'); },
    get summary() { return pt('Visitors subscribe with their email address (double opt-in). New posts are announced to subscribers one by one or in a weekly or monthly digest, and each subscriber can choose how often to hear from you; you can also write and send newsletters from the panel.'); },
    get offNote() { return pt('The sign-up form is not shown on the site, new posts are not announced, and ongoing deliveries are paused. Subscribers and issues were not deleted; sending continues where it stopped when the module is switched on.'); },
    get keywords() { return pt('newsletter sign-up form on off announce to subscribers new post email default'); },
    needs: 'mail',
    pages: [{ page: 'newsletter', when: 'archive' }],
    panel: { href: '/subscribers', get label() { return pt('Issues and subscribers'); }, nav: 'aboneler' },
    confirm: { get off() { return pt('The sign-up form leaves the site, new posts are not announced, and deliveries that are under way are paused until you switch the module on again.'); } },
    fields: [
      {
        key: 'frequency', type: 'select', get label() { return pt('How to announce new posts'); }, default: 'each',
        get hint() { return pt('A digest collects the posts of that week or month in one email. Subscribers can choose another rhythm for themselves.'); },
        options: [{ value: 'each', get label() { return pt('Each post separately'); } }, { value: 'weekly', get label() { return pt('Weekly digest'); } }, { value: 'monthly', get label() { return pt('Monthly digest'); } }],
      },
      { key: 'digestDay', type: 'select', get label() { return pt('Day of the weekly digest'); }, default: '1', when: { field: 'frequency', value: 'weekly' }, options: WEEKDAYS },
      { key: 'digestMonthDay', type: 'number', min: 1, max: 28, get label() { return pt('Day of the month for the monthly digest'); }, default: 1, when: { field: 'frequency', value: 'monthly' } },
      { key: 'digestHour', type: 'number', min: 0, max: 23, get label() { return pt('Hour of the digest (0–23)'); }, get hint() { return pt('In the site’s time zone.'); }, default: 9, when: { field: 'frequency', value: ['weekly', 'monthly'] } },
      { key: 'announceDefault', type: 'boolean', get label() { return pt('Start new posts with “Announce to subscribers” on'); }, default: false },
      { key: 'archive', type: 'boolean', get label() { return pt('Publish sent newsletters on the site'); }, get hint() { return pt('Newsletters you write in the panel can be read on their own page on the site, which has its own RSS feed.'); }, default: false },
      // --- Abonelik formu ---
      { key: 'formTitle', type: 'text', localized: true, max: 120, get label() { return pt('Title of the form'); }, get section() { return pt('Sign-up form'); } },
      { key: 'formIntro', type: 'textarea', localized: true, max: 400, get label() { return pt('Introduction'); }, get hint() { return pt('Empty: the ready-made text. It is not shown in the short form in the footer.'); }, get section() { return pt('Sign-up form'); } },
      { key: 'formNote', type: 'text', localized: true, max: 160, get label() { return pt('What to expect'); }, get placeholder() { return pt('One or two emails a month'); }, get hint() { return pt('Optional. Shown under the form, so people know how often you write.'); }, get section() { return pt('Sign-up form'); } },
      {
        key: 'signupsPerHour', type: 'select', default: '40', get label() { return pt('Sign-ups accepted per hour'); }, get section() { return pt('Sign-up form'); },
        get hint() { return pt('A limit for all visitors together, so that the form cannot be used to send confirmation emails to strangers in bulk. Raise it before a busy day.'); },
        options: [{ value: '40', label: '40' }, { value: '100', label: '100' }, { value: '300', label: '300' }, { value: '1000', label: '1000' }],
      },
      // --- E-postaların görünümü ---
      { key: 'senderName', type: 'text', max: 80, get label() { return pt('Sender name'); }, get hint() { return pt('Empty: the name in the email settings. The address stays the same.'); }, get section() { return pt('Look of the emails'); } },
      { key: 'replyTo', type: 'text', max: 200, placeholder: 'hello@example.com', get label() { return pt('Reply address'); }, get hint() { return pt('Replies to newsletters go to this address. Empty: to the sender address.'); }, get section() { return pt('Look of the emails'); } },
      { key: 'showLogo', type: 'boolean', default: true, get label() { return pt('Show the site icon and name at the top'); }, get section() { return pt('Look of the emails'); } },
      { key: 'accent', type: 'color', default: '', get label() { return pt('Colour of buttons and links'); }, get hint() { return pt('Empty: the site’s accent colour.'); }, get section() { return pt('Look of the emails'); } },
      { key: 'darkMail', type: 'boolean', default: true, get label() { return pt('Dark version for devices in dark mode'); }, get hint() { return pt('Works in email apps that support it, such as Apple Mail.'); }, get section() { return pt('Look of the emails'); } },
      { key: 'signature', type: 'textarea', localized: true, max: 1000, get label() { return pt('Signature'); }, get hint() { return pt('Markdown works. Added to the end of the newsletters you write and of the welcome emails.'); }, get section() { return pt('Look of the emails'); } },
      // --- Hoş geldin ---
      { key: 'welcome', type: 'boolean', get label() { return pt('Send a welcome email'); }, get hint() { return pt('Goes out once, right after someone confirms their subscription.'); }, default: false },
      { key: 'welcomeSubject', type: 'text', setting: 'welcomeSubject', localized: true, when: { field: 'welcome', value: true }, get section() { return pt('Welcome email'); }, get label() { return pt('Subject'); }, max: 200 },
      { key: 'welcomeText', type: 'textarea', setting: 'welcomeText', localized: true, when: { field: 'welcome', value: true }, get section() { return pt('Welcome email'); }, get label() { return pt('Text ##email'); }, get hint() { return pt('Markdown works. If you leave a field empty, the ready-made text is sent; the unsubscribe link is added by itself.'); }, max: 5000 },
    ],
  },
  {
    key: 'contact',
    slug: 'contact',
    group: 'engagement',
    get title() { return pt('Contact form'); },
    get short() { return pt('Messages from the Contact page'); },
    get summary() { return pt('Puts a form on the Contact page: visitors write to you without seeing your email address, and the messages arrive in the Inbox. Bot protection and the spam filter apply to it too.'); },
    get offNote() { return pt('The Contact page stays on the site with its introduction and your links, without the form. Messages you received were not deleted.'); },
    get keywords() { return pt('contact form message notification email'); },
    pages: [{ page: 'contact', stays: true }],
    panel: { href: '/pages/contact', get label() { return pt('Pages → Contact'); } },
    fields: [
      { key: 'notify', type: 'boolean', setting: 'notifyMessages', get label() { return pt('Email me about messages from the contact form'); }, default: true },
    ],
  },
  {
    key: 'seo',
    slug: 'seo',
    group: 'tools',
    title: 'SEO',
    get short() { return pt('Titles and sitemap'); },
    get summary() { return pt('Title templates, indexing rules, robots.txt, sitemap, structured data, share cards, verification codes, redirects, the 404 monitor and IndexNow are managed in one place.'); },
    get offNote() { return pt('The site runs on built-in defaults: custom title templates, indexing rules, robots.txt additions and 404 records are off. Verification codes and redirects still work; the settings were not deleted.'); },
    keywords: '',
    panel: { href: '/seo', label: 'SEO', nav: 'seo' },
    fields: [],
    settingsHref: '/seo',
  },
  {
    key: 'ai',
    slug: 'ai',
    group: 'tools',
    get title() { return pt('AI assistance'); },
    get short() { return pt('Translation, summaries and text suggestions'); },
    get summary() { return pt('In the post editor: translation, excerpt and SEO suggestions, and shortening, simplifying and correcting selected text; also suggesting alt text for images. Text is sent to the chosen provider only when you press a button.'); },
    get offNote() { return pt('There are no AI buttons in the panel and nothing is sent to any provider. The keys can stay set.'); },
    get keywords() { return pt('ai artificial intelligence claude chatgpt openai gemini provider translation summary fallback'); },
    needs: 'ai',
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
    key: 'maintenance',
    slug: 'maintenance',
    group: 'site',
    get title() { return pt('Maintenance mode'); },
    get short() { return pt('Closes the site temporarily'); },
    get summary() { return pt('When on, visitors see the maintenance page in the template you chose instead of the site (with status 503, so search engines do not drop your pages). You always see the site while signed in, and the panel stays open.'); },
    get offNote() { return pt('The site is open to visitors. The template and texts of the maintenance page are saved and go live as soon as the module is switched on.'); },
    get keywords() { return pt('maintenance mode maintenance page template countdown estimated return close site coming soon'); },
    confirm: { get on() { return pt('Visitors will see the maintenance page instead of the site until you end maintenance. You keep seeing the site while signed in.'); } },
    fields: [],
    defaultOff: true,
  },
] as const satisfies readonly ModuleDef[];

type Def = (typeof DEFS)[number];
export type ModuleKey = Def['key'];
type FieldOf<K extends ModuleKey> = Extract<Def, { key: K }>['fields'][number];
type ValueOf<F> = F extends { type: 'boolean' } ? boolean : F extends { type: 'number' } ? number : F extends { localized: true } ? LocalizedText : string;
/** Modülün ayarları, tanımındaki alanlardan: `moduleState('newsletter').settings.archive` bir boolean'dır. */
export type SettingsOf<K extends ModuleKey> = { [F in FieldOf<K> as F['key']]: ValueOf<F> };
/** Modülün aç/kapa ayarlarının adları (bkz. server/modules → moduleFlag). */
export type FlagOf<K extends ModuleKey> = Extract<FieldOf<K>, { type: 'boolean' }>['key'];

export const MODULES: readonly (ModuleDef & { key: ModuleKey })[] = DEFS;

export const moduleDef = (key: string) => MODULES.find((m) => m.key === key) ?? null;
export const moduleBySlug = (slug: string) => MODULES.find((m) => m.slug === slug) ?? null;
/** Listedeki satırın gittiği yer: ayarları kendi sayfasında olan modülde o sayfa. */
export const moduleHref = (def: ModuleDef) => adm(def.settingsHref ?? `/modules/${def.slug}`);

/** Ayarın o anki değerlere göre görünür olup olmadığı. */
export const fieldShown = (f: ModuleField, settings: ModuleSettings) => {
  if (!f.when) return true;
  const now = settings[f.when.field];
  return typeof f.when.value === 'object' ? f.when.value.includes(now as string) : now === f.when.value;
};

const cleanText = (v: string, max: number) => v.replace(/\r\n?/g, '\n').trim().slice(0, max);

/** Tek alanın temizlenmiş değeri; `v` geçersizse `undefined` (çağıran önceki değere ya da varsayılana döner). */
function cleanValue(f: ModuleField, v: unknown): ModuleValue | undefined {
  if (f.type === 'boolean') return typeof v === 'boolean' ? v : undefined;
  if (f.type === 'select') return typeof v === 'string' && f.options.some((o) => o.value === v) ? v : undefined;
  if (f.type === 'number') return typeof v === 'number' && Number.isFinite(v) ? Math.min(Math.max(Math.round(v), f.min), f.max) : undefined;
  if (f.type === 'color') return typeof v === 'string' && (v === '' || /^#[0-9a-f]{6}$/i.test(v)) ? v.toLowerCase() : undefined;
  if (!f.localized) return typeof v === 'string' ? cleanText(v, f.max) : undefined;
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
  return Object.fromEntries(Object.entries(v as Record<string, unknown>).filter(([code, text]) => /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(code) && typeof text === 'string').map(([code, text]) => [code, cleanText(text as string, f.max)]));
}

export const fieldDefault = (f: ModuleField): ModuleValue => (f.type === 'text' || f.type === 'textarea' ? (f.localized ? {} : '') : f.default);

/** Kayıtlı değerleri tanımdaki ayarlarla birleştirir: bilinmeyen anahtarlar atılır, geçersizler ve eksikler önceki
 *  değeri (`base`) ya da varsayılanı alır. Dile göre metinde yalnızca gönderilen diller değişir. */
export function normalizeSettings(def: ModuleDef, raw: unknown, base?: ModuleSettings): ModuleSettings {
  const input = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const out: ModuleSettings = {};
  for (const f of def.fields) {
    const next = f.key in input ? cleanValue(f, input[f.key]) : undefined;
    const prev = base?.[f.key] ?? fieldDefault(f);
    out[f.key] = next === undefined ? prev : typeof next === 'object' && typeof prev === 'object' ? { ...prev, ...next } : next;
  }
  return out;
}

/** "Varsayılana dön": anahtarlar, seçimler ve sayılar varsayılanına döner; yazdığınız metinler kalır. */
export function defaultSettings(def: ModuleDef, current: ModuleSettings): ModuleSettings {
  return Object.fromEntries(def.fields.map((f) => [f.key, f.type === 'text' || f.type === 'textarea' ? (current[f.key] ?? fieldDefault(f)) : f.default]));
}
/** Varsayılana dönünce değişecek bir ayar var mı. */
export const differsFromDefault = (def: ModuleDef, current: ModuleSettings) => def.fields.some((f) => f.type !== 'text' && f.type !== 'textarea' && current[f.key] !== f.default);
