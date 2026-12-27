# Changelog

Notable changes to Ubio Blog are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and version numbers follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

A patch release (`1.0.1`) contains only fixes and a minor release (`1.1.0`) adds features without breaking existing installations. Breaking changes come only with a major release (`2.0.0`) and are listed under **Upgrade notes**. Database migrations are applied automatically on start-up, after a copy of the database is taken.

Versioning began with 1.0.0. Versions 0.1.0 to 0.7.0 were assigned afterwards to the existing commit history; each one names the commit it ends at.

## 2.3.0 - 2026-12-27

A theme can now draw the whole site itself, and the first one that does, the photo magazine Vitrine, comes with the software. A new site no longer opens empty: the setup wizard lets you choose a theme and can add sample posts with pictures, which one button deletes again. Existing installations keep their theme, content and settings, and there is nothing to do by hand.

### Added

- **Code themes.** A theme can now draw the pages of the site itself, with its own HTML, menu, CSS and scripts; none of the site's own CSS is loaded on the pages it draws. It lives in `src/themes/`, is built with the site and is chosen under Appearance like any other theme. Pages it does not draw keep the site's look, in the theme's colours. The home page of a theme also gets the most read posts and a cover, text and post count for every category. See [docs/code-themes.md](docs/code-themes.md).
- **Vitrine, a photo magazine theme** (`src/themes/vitrine`): the home page opens with a mosaic of covers, followed by category tiles, large rounded cards and a side column with the most read posts. On posts and pages the title stands in a corner cut out of the cover. Choose it under Appearance → Theme.
- **Choose a theme during setup.** The setup wizard has a new step with a picture of each design.
- **Start with sample content.** The same step can add eight posts with pictures in four categories, in the main language of the site, so that a new site does not open empty. They are not announced to anyone. **Delete sample content** on the Overview page removes the posts, their categories and their pictures at once; a post you have edited stays. The box is ticked on a new installation; untick it to start empty.

### Changed

- **Themes have a picture** under Appearance, Ubio Theme included, and the list of other themes is open while you use Ubio Theme.
- **ZIP themes may use more CSS:** `@view-transition`, `@font-palette-values` and `@position-try`.

### Removed

- **The example themes** Poster, Deck, Gazette and Glossy. Ubio Theme and Vitrine are the designs that come with the software; you can still upload your own. A site that has one of them installed keeps it until it is deleted under Appearance.

## 2.2.0 - 2026-12-24

Writing and running the site are both redesigned: posts look in the editor the way they do on the site, and the panel has a calmer layout that works as well on a phone as on a computer. There is a magazine theme, a sign-in page you can make your own, and a second step with an authenticator app. Existing installations keep their addresses, content and settings.

### Upgrade notes

- **The database is changed when the update starts** (migration 0053); a copy is taken first, as always.
- **Blocks placed on IPv6 visitors have to be placed again.** A visitor on IPv6 is now recognised by network instead of by single address, so blocks from before this update no longer match.

### Added

- **Glossy, a magazine theme** (`themes/glossy`): the home page opens with a cover in your accent colour, with the name of the site as its nameplate, followed by a feature spread and lists on tinted paper.
- **A new writing area.** Posts, pages, newsletters and the other long texts now look in the editor the way they do on the site while you type. The Markdown marks appear only on the line you are on, and the text is still saved as plain Markdown. ⌘⌥M shows the source. Select text for a small format bar.
- **Blocks you can handle.** Drag a block by its handle or move it with the keyboard, duplicate it or turn it into another kind. Edit tables cell by cell, set the width, alt text and caption of an image where it stands, and choose the language of a code block from a list.
- **Task lists and sections that open and close,** in posts, pages, themes, RSS and newsletters. Buttons, until now only in newsletters, work in posts and pages too.
- **Writing check:** repeated words, very long paragraphs and links to pages of your site that do not open are marked in the text, along with long sentences, when you switch it on in the toolbar. SEO suggestions have a "Show in the text" button.
- **Outline:** drag a section, or use the arrow keys, to move it with everything in it. A word goal shows how far you are.
- **AI:** expand a passage, change its tone, give your own instruction, continue writing and suggest titles. Corrections are shown one by one; accept only the ones you want.
- **Notes on a draft.** People you send the preview link to can select a passage and leave a note, without an account. Notes appear in the editor beside the passage.
- **Versions:** give a version a name to keep it for good, see two versions side by side, and restore a single section.
- **Authenticator app** (Security → Ways to sign in): the 6-digit code of an app such as Google Authenticator, 1Password or Apple Passwords can be the second step after the password. Scan the QR code, enter the first code, then turn on the second step. Nothing is sent to an outside service. Each code works once.
- **Appearance → Sign-in page** chooses how the panel's sign-in page looks: four designs (plain, four leaves, mosaic, your own pictures), with one-click variants under each design except your own pictures, and a live preview for computer and phone that stays in view and opens full screen. Click a part of the preview to change it. For every design you choose the identity at the top of the form, the heading or a greeting by the time of day, a note, the colour (section colours, the site's accent or a custom one), light or dark, the corners and motion. Each design also has options of its own:
  - **Plain:** a plain, glowing, dotted or lined background. Its Dawn variant is the default.
  - **Four leaves:** eight drawings to place on the leaves, and your name in handwriting. The leaves close when you sign in.
  - **Mosaic:** the latest posts, the number of posts and your profile picture on the tiles, in three arrangements.
  - **Photo:** several pictures shown in turn, one a day, with a focus point; clear, soft or frosted; and the place of the form.

### Changed

- **The panel has a new layout.** The menu stands on a grey frame and the page is one white sheet beside it, without shadows, gradients or a dark side menu. Search, New, notifications, "Open site" and your account are at the top and bottom of the menu, so pages start higher. The menu shows daily work first and keeps the settings in one group that opens when you need it.
- **The bell shows what came in, not only how much.** It lists the latest five comments and messages with the name, the first line and the time, and opens the one you click. System warnings such as a failed backup have their own section, and the number on the bell counts only those. On a phone it opens from the bottom.
- **Each page has one main button, in black** (white in the dark theme). Blue now only means selected, turned on or a link.
- **Overview fits on one screen:** the draft to continue and what is waiting on the left, views, most read posts and visitors on the right.
- **Lists have one row of controls:** status tabs, search, one Filters button and the view. Posts, Categories and Tags are tabs of the same page.
- **The panel has new light and dark colours.** In the dark theme the page, cards and menus are three clearly different shades; in the light theme small coloured text is darker and easier to read. Text fields and switches that are off have an edge you can see. Colours now mean one thing: green is good, orange needs attention, red is an error or deletes something, light blue is information. The greeting on the Overview page is smaller, so the numbers come sooner.
- **The panel is easier to use on a phone.** Every button is at least 40 pixels tall, pages no longer scroll sideways, and the page title moves to the top bar as you scroll. Filters open in a sheet from the bottom, swipe a row to publish, feature or delete, and press and hold to select.
- **Lists share one layout.** Posts, Pages, Media, Downloads, Inbox and Subscribers have the same search box, filters and status tabs in the same place, and long lists are drawn as you scroll.
- **Pages with sections share one layout.** Site, Appearance, SEO, System and Newsletter show tabs or a side menu on a wide screen and a list of sections on a phone.
- **Overview starts with what is waiting:** the draft you were last working on and the items that need an answer come before the numbers. When nobody is on the site, that card is a single line.
- **Statistics is split into General, Content, Sources and Audience.**
- **The post and page editors fit a phone.** The formatting toolbar sits right above the keyboard while you type, languages, preview and settings share one row, and settings open from the bottom over the text.
- **⌘K starts with the pages you opened last** and the things you can add, instead of repeating the menu.
- **SEO → Bulk editing shows cards on a phone** instead of a wide table.
- **Small touches:** pages change with a short transition, content that is loading shows its outline, and empty pages say what to do next.
- **Appearance is a page of its own** in the panel menu, with three tabs: **Theme** (formerly Site → Appearance), **Typefaces** and **Sign-in page**. The old addresses lead to the new page.
- **Appearance → Typefaces is easier to use.** A search box over 163 families (there were 45), with every name in its own letters and filters by kind, handwriting included; twelve ready-made pairings; a live preview with the site's own styles that stays in view; and simple steps for size and weight. Exact values are under Details.
- **Subheadings and the site name now follow the heading typeface,** and the menu and small text follow the body, unless you choose otherwise. Sites with saved typefaces keep their look.
- **The sign-in page is redesigned.** The other ways to sign in are buttons under the form, the emailed code is entered digit by digit, and Caps Lock is pointed out. The earlier look is close to the "Mosaic" design.
- **The bulk action bar in Posts, Pages and Media no longer wraps.** It stays on one line in the middle of the content and turns secondary buttons into icons when space is short; on a phone it takes the place of the bottom menu, with large buttons that show an icon and a name. Notifications open above it.
- **Boxes no longer have a thick coloured line on one side.** Notices, post summaries, review verdicts, the table of contents, comment replies, the inbox and newsletter emails use an even border, a light tint or plain spacing instead.

### Fixed

- **The editor opens again for a draft with an active preview link.** It stopped with an error when the page was loaded.
- **The editor's toolbar** no longer loses its last buttons on a narrow window with the settings open, and in Arabic texts it keeps its order and code runs from left to right.
- **Appearance → Typefaces** no longer leaves a long empty space under the page.
- **A closed site no longer shows some of its pages.** With a site password or in maintenance mode, a page whose address began with `saglik`, `icon-` or `favicon.` opened without the password, and some missing addresses listed the latest post titles.
- **A malformed link to your own site** (such as `https://example.com/a%`) alone on a line no longer breaks the post and the RSS feed.
- **Malformed requests** to forms, downloads and the webmention address get an ordinary answer instead of a server error, so they no longer fill the error list.

### Security

- **Updated packages** with security fixes: `nodemailer` (a crafted address could send an email to another mailbox) and `sanitize-html` (a crafted link could stop the server). `domutils`, which comes with Astro, is updated too. The other packages are updated to their latest compatible versions.
- **Webmention:** a page made to be slow to read can no longer stop the server. This applied only with the Webmention module on.
- **Password attempts** for the site, a page or a download are counted in the database, like sign-in, and cannot be reset by flooding the site with requests. Newsletter clicks are counted once per network on IPv6.
- **Reader ratings and blocked commenters:** on IPv6 a visitor is now recognised by network, not by single address, so changing the address no longer gives another vote or lifts a block.

## 2.1.0 - 2026-12-22

Your own pages are now as capable as posts, and the media library, downloads, inbox and newsletter are rebuilt around everyday work: undo, trash, search and filters, conversations and email preferences. Signing in is safer, with a second step after the password, encrypted backups and limits for API keys. Existing installations keep their addresses and settings.

### Upgrade notes

- **The database is changed when the update starts** (migrations 0047 to 0052); a copy is taken first, as always. To go back to 2.0.0, restore that copy: 2.0.0 cannot read the new tables.
- **Using your own `compose.yaml`?** The container now runs with a read-only file system. The new lines are optional; copy them from [compose.yaml](compose.yaml) if you want the same protection. Only `/data` and `/tmp` are written to.
- **More email about security.** Every change to sign-in or to the site's keys now sends one to the administrator.
- **The Security page may show new suggestions,** for example a second passkey or a backup password. The second step and the backup password stay off until you turn them on.

### Added

- **Newsletter: a writing screen** with a text per language, preview text, a live preview (phone, computer, dark), post cards and buttons, a test to any address and a check before sending.
- **Newsletter: email preferences.** Subscribers choose how often to hear from you, which categories and which language, and can change their address.
- **Newsletter: monthly digest**, the hour of the digest, and a note at the top of it.
- **Newsletter: pause, resume and cancel** a send. Sending pauses by itself while the email provider keeps returning errors.
- **Newsletter: subscriber list** with filters, pages, bulk actions and an import that shows what will happen first; a Growth section; a check of SPF, DKIM and DMARC.
- **Newsletter: welcome emails** a chosen number of days after someone confirms.
- **Newsletter: the look of the emails** (logo, accent colour, dark version, signature, sender name, reply address), "View in browser", and an RSS feed for the archive.
- **The sign-up form** answers without leaving the page, and its texts and hourly limit are set in the module.
- **`/api/v1/subscribers` and `/api/v1/bounces`** for keys that may manage subscribers, and the `subscriber.unsubscribed` webhook.
- **Panel → Reviews** has "Customise" and "Settings" buttons that open the appearance options and the settings of the Reviews module.
- **Pages are now as capable as posts.** Your own pages have drafts, scheduling, a secret preview link, version history, automatic saving, a 30-day trash, a cover image, an introduction, a table of contents, a narrow or wide layout and a different address per language. They are written in the same editor as posts, with preview, side-by-side translation, AI translation and suggestions, and the full SEO panel.
- **Templates** for a new page: résumé, what I use, projects, now, and questions and answers.
- **Subpages** (`/projects/compass`) and a **password per page**.
- **Panel → Pages** shows the site's own pages and yours in one list with state, languages, SEO score and views, with search, filters, sorting, bulk actions and keyboard shortcuts.
- Your pages are found by the site search, the editor's link search, ⌘K and `llms.txt`, and carry structured data by type (`WebPage`, `ProfilePage`, `FAQPage`, `CollectionPage`). The SEO scan reports repeated titles and descriptions and pages nothing links to.
- **`POST /api/v1/pages`** adds a page with an API key ([docs/api.md](docs/api.md)).
- **Downloads, in the panel:** a trash that keeps deleted files for 30 days, drag to reorder, sorting, access and collection chosen while uploading, cancel and retry, bulk collection and end date, a QR code for every address, free disk space, and a list of the posts and pages that link to a file. Files about to expire or reach their limit are marked and reported by the bell.
- **Downloads, on the site:** type filter and sort menu, Markdown descriptions, cover image, licence and requirements, a folded version history, previews inside collections, a ZIP of only the files the visitor ticks, and an optional public download count.
- **Downloads in the rest of the site:** "File to download" in the editor's `/` menu, files in the link search, the site search and ⌘K, "Upload a file" in the New box, and download counts on Overview and Statistics.
- **Download statistics** per file for 30, 90 or 365 days, by version and by source, with CSV export.
- **`POST /api/v1/downloads/<file>/versions`** uploads a new version of an existing file, and the `download.version` webhook reports new versions. Existing API keys can use it too.
- **Media library: undo for edits.** Cropping, rotating and replacing keep the version before them for 45 days; it is restored from the notice or from "Earlier versions" in the details. "Save as a copy" leaves the original as it is.
- **Media library: new ways to look at it.** Squares, uncropped or rows, in three sizes and by month; the details open in a side panel on a wide screen; the next files load as you scroll. New filters: type, month, orientation and where a file is used.
- **Media library: from file to post.** "Start a post" and "Add to a post" open the editor with the file in place. The profile picture, the About portrait and the images of the Links page can be chosen from the library.
- **Upload tray** with the progress of each file, where alt text and a tag for all of them can be written.
- **Name, caption, source and licence** for every file. The caption is written under the image when it is added to a post.
- **Selected files** can be untagged and downloaded as one ZIP, and a deletion can be undone. Tags are renamed, merged and removed in one place.
- **Similar images** (resized or compressed again) are found next to exact copies, and "Storage" shows what takes up space and what can be freed.
- **AI alt text in every language at once**, for one image or many, with tag suggestions.
- **Video covers:** a cover, the length and the dimensions are read when a video is uploaded; any frame can be made the cover. A video with a cover loads only when it is played.
- **Inbox: a real to-do list.** "To do", "All", "Snoozed" and "Spam" views, with one filter menu for type, post, topic, language, star and awaiting a reply. Comments that ask a question stay in To do until they are answered. After a reply or an action the next open item is selected.
- **Inbox: conversations.** Messages from the same person form one conversation, and one reply answers all of it. Your own published replies can be edited and deleted from the inbox.
- **Inbox: snooze, star and private notes.** A snoozed item comes back to the top of To do at the time you choose.
- **Topics in the contact form** (Pages → Contact): an optional question whose answer is shown and filtered in the inbox.
- **Daily summary email** instead of one email per comment or message, at the hour you choose. Notifications and emails open the item itself.
- **Saved replies** can be edited, and given a language so that the matching ones come first.
- **Second step after the password** (Security → Sign-in methods): a passkey, an email code or a recovery code is also asked for. A device can be remembered for 30 days. It is off until you turn it on.
- **"Someone got in"** (Security): one action that sets a new password, ends all other sessions, cancels the API keys, forgets the remembered devices and renews the recovery codes, then lists what changed in the last 7 days.
- **Limits for API keys:** what a key can add and when it ends. The list shows whether a key was last used from your network or from another country. Existing keys keep working as before.
- **Backup password** (System → Backup and data): new database backups are encrypted before they leave the site. "Check the last backup" reads one back, and this also happens by itself once a week.
- **The activity log can be downloaded** as CSV, and the `security.event` webhook reports sign-ins and security changes as they happen.
- **`APP_SECRET` can be changed without losing stored keys:** put the previous value in `APP_SECRET_OLD` for one start ([docs/operations.md](docs/operations.md#changing-app_secret)).

### Changed

- Your own pages moved from the `pages` table to tables of their own (migration 0047). Existing pages stay published at the same addresses.
- **Security page redesigned.** Topics that need attention come first and the checks that passed fold into one line. The 30-day chart shows sign-ins above a line and refused attempts below it. The sections follow the layout of the System page. In the activity log, repeated failed attempts from the same source are one row, and a "Failed" filter shows only those.
- An image that is taken off a cover, a profile or a deleted post is no longer moved to the trash by itself. It stays in the library under "Unused".
- The "Posts and pages" and "Files" views of the media library are replaced by "All", "Used" and the type filter.
- **Inbox on a phone:** an item opens full screen with labelled actions at the bottom, and the Back button returns to the list.
- Replies to messages are sent through the outgoing queue: a failed one is retried, its state is shown, and it can be sent again by hand.
- The "your comment is live" email waits a minute, so undoing an approval stops it.
- The to-do card on Overview shows the same items as the inbox's To do view.
- **The checks on the Security page are stricter.** A few failed attempts no longer turn the page red; many attempts from several networks, or a new device that signs in after them, do. New checks: a second passkey, a leaked password, old recovery codes, sessions from another country, unused API keys, a short `APP_SECRET`, a server that can be reached without Cloudflare, unencrypted backups and updates that fix a security problem.
- `compose.yaml` runs the container with a read-only file system, without Linux capabilities and without a way to gain more rights. Only `/data` and `/tmp` can be written to. Copy the new lines if you keep your own file.
- The Docker image is published with its provenance and a list of its packages (SBOM).

### Security

- Changing the password ends all other sessions.
- Every change to sign-in or to the site's keys is reported by email: password, passkeys, recovery codes, API keys, webhooks, panel address, backup settings and mail server. When the mail server changes, the email goes through the previous one.
- A new password is refused when it appears in a known data leak (Have I Been Pwned). Only the first five characters of its hash are sent; the check can be turned off under Security or with `PASSWORD_LEAK_CHECK=0`.
- Limits on sign-in attempts and unfinished passkey sign-ins are kept in the database, so a restart no longer resets them.
- Signing out also ends sessions that still use the old cookie name.
- Exporting a person's data from the inbox asks you to confirm your identity.
- The panel no longer loads images from other sites, except in the editors. Style blocks on visitor pages are allowed by hash, like scripts.

### Fixed

- A newsletter confirmation email that could not be sent was never tried again.
- An import of subscribers added people the other service listed as unsubscribed, and silently left out rows after the 5,000th.
- An address that no longer exists kept getting every newsletter; people who unsubscribed could come back with an import or a restored backup.
- The links to confirm and unsubscribe did not open while the site was in maintenance mode or behind a password.
- Newsletters older than the last 30 could not be reached in the panel.
- Views of your own pages in the default language are counted.
- Saving a page no longer changes the update date of its other languages, and no longer drops the text of a language that is switched off.
- Pages hidden from search engines are no longer reported to IndexNow.
- The SEO scan's edit links open the right page, and saving a page warns when a redirect added by hand hides it.
- Saving a download collection no longer deletes its translations; they can now be edited in the panel.
- Changing the address of a file or collection redirects the old address instead of leaving it "not found".
- A download is no longer counted, nor taken off the file's limit, when the file is missing from storage.
- Deleting a version or a collection, and closing a window with unsaved changes, now ask first.
- `/.well-known/security.txt` answered with a server error instead of the contact address.
- Security → Activity log always said records are kept for 180 days, even when another period was set under System → Backup and data.
- On a server with local storage, a deleted image that was uploaded more than 45 days ago was removed for good at the next clean-up instead of waiting 45 days in the trash.
- Images uploaded before their dimensions were stored get them in the background, so pages no longer shift while those images load.
- Small images on the Links page no longer download the original file.
- Moving the images to another storage also moves the earlier versions of replaced files.
- The inbox filters now cover every item, not only the loaded ones: "Spam 40" could show an empty list.
- Opening the inbox no longer marks the first message as read.
- An unfinished reply is no longer lost when the page is reloaded.
- The subject of a reply to a contact message is written in the language of the message.
- Spam is kept for the full retention period counted from the day it became spam, not from the day it was written.

## 2.0.0 - 2026-12-21

Entries, Lists and the pages built on them are removed, and reviews take their place as rated posts: a Reviews module with its own categories, page, reader ratings and many ways to customise how ratings look. The admin dashboard is simpler and shows live visitors. This is a major release because it deletes data: read the upgrade notes before updating.

### Upgrade notes

- **Entries, sections, lists, list reactions and comments on lists are deleted** when the update starts (migration 0043), together with the Now page. A copy of the database is taken first, but nothing in this version can read the old entries back: if you want to keep them, download the export in Panel → System → Export before updating: it writes entries and lists to `entries.json`, `entries.csv` and `lists.json`.
- **Their addresses stop working.** The page views, search engine index status and automatic redirects that point to the removed pages (sections, entries, lists, Now and Stats) are cleared; redirects you made by hand are kept.
- **`POST /api/v1/entries` is removed.** An API key can still add posts and images.
- **`TMDB_API_KEY`, `IGDB_CLIENT_ID`, `IGDB_CLIENT_SECRET` and `LASTFM_API_KEY` are no longer read** and can be removed. `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET` and `YOUTUBE_API_KEY` are kept for the follower counts on the Links page.
- **Themes:** the `shelf` home page block and the `art-fav` colour are gone. A theme that still uses `shelf` keeps working; the block is left out of the page.
- A link shared from a phone to the site now opens as a post idea instead of a new entry.

### Added

- **Reviews module** (Modules → Reviews; off until you switch it on). "This is a review" in the post editor turns a post into a review: a rating, a review category, the name of what was reviewed, a short verdict, pros and cons, who made it, its own page and a note on how you got it. The post shows a review box before or after the text, and the rating appears as stars in post lists, on the share card and in feeds.
- **Review categories and subcategories** (Panel → Reviews): two levels (Film → Science fiction), each with its own page, address in every language and SEO fields. A top-level category says what is reviewed (film, book, product, game…) and can define criteria (Story, Acting, Camera…) that a review scores separately; the overall rating can follow their average.
- **Reviews page** on the site (`/reviews`, `/incelemeler` in Turkish) with category pages, sorting by date or rating, and RSS feeds for all reviews and for each top-level category. It joins the menu once a review is published. Reviews can also be kept out of the posts list, the home page and the main feed.
- **Ratings for search engines:** a rated review carries schema.org `Review` data with the reviewed item, its type, the rating and the pros and cons. Review pages are in the sitemap and in SEO → Bulk edit → Pages.
- **Ratings are shown as five stars in half steps or out of 10;** they are stored the same way, so the choice can be changed at any time.
- **Themes:** a `reviews` block for the home page layout, and the classes `.rating`, `.review-box`, `.review-cards` and `.review-card`. The built-in home page shows the latest reviews under the posts.
- **Posts list:** a Reviews filter and the rating next to each review; "New review" in the Add box and in ⌘K. The publish check warns about a review without a rating.
- **API, export and import:** `POST /api/v1/posts` accepts a `review` object; the content export writes the review fields into each post's front matter and the Markdown import reads them back.

- **Reader ratings** (Modules → Reviews → "Let readers rate too", off by default): readers give their own rating in the review box and see the readers' average and the number of ratings. One rating per visitor, who can change it; the IP address is kept only as a keyed hash and deleted with the other IP hashes.
- **Reviews page:** a summary with the average and how ratings are spread, filters by minimum rating and by year, a comparison table with the criteria as columns, and sorting and filters that are kept when moving between categories.
- **More reviews like this** at the end of a review, from the same category.
- **Review editor:** a live preview of the review box, pros and cons as lists with their limits shown, a new review category created from the editor, and publish checks for a missing short verdict and unscored criteria.
- **Fill in automatically:** finds who made the reviewed thing, its page and a cover image by name, from Open Library (books), the iTunes search (albums, apps) and Wikidata (everything else).
- **Panel → Reviews** opens with an overview: counts, average rating, reader ratings, how your ratings are spread, recently edited reviews and the reviews still missing something.

- **Customising reviews** (Modules → Reviews, in four sections):
  - *Rating:* out of 100, percentage and letter grade besides five stars and out of 10; half stars on or off; the icon (stars, hearts, dots, squares, a bar, an emoji or only the number); how the overall rating relates to the criteria (follows them, always their average, or always by hand); names for the rating levels and verdict badges in every language.
  - *Appearance:* the colour of reviews and of the rating icons, colouring by score, the box before, after or beside the text, a full or compact box, the rating as a number, ring gauge or large icons, the criteria chart as bars, radar, ring gauges or segments, and which parts are shown.
  - *Lists:* review cards as a grid, a list or small cards, the image ratio (or none), the short verdict on cards and a chart of the average rating by year.
  - *Readers and sharing:* readers can score the criteria too, and the share card can carry the rating as a large badge.
- **Review categories** can have their own rating scale, colour and emoji, and criteria a weight in the average.
- **Details, links and updates in a review:** fields by type (running time and where to watch, pages and ISBN, price, venue and date…) that also go into the structured data; up to six "where to find it" links, which can be marked sponsored; dated update notes; and earlier ratings, kept when the rating of a published review changes.
- **Collections** (Panel → Reviews): pages such as "Best of 2026" that list the reviews matching a rule and keep themselves up to date.
- **Themes:** CSS variables `--score-low`, `--score-mid`, `--score-high` and `--rc-ratio`, and classes for the new parts of the review box and cards (see [themes.md](docs/themes.md)).
- **Live visitors:** a card on the dashboard, and in Statistics the last 30 minutes with the sites and countries visitors came from.

The database gains four tables (review categories, post reviews, reader ratings, review collections) and one column on the post translations table; they are added on start-up and nothing else in an existing installation changes until the module is switched on.

### Changed

- **The dashboard is simpler:** one column with quick actions, the figures of the last 7 days and the things to do. The shelf card is gone, and small maintenance warnings and the setup steps moved to the System page.
- **Switched-off modules are hidden in the panel menu,** the mobile menu and ⌘K instead of being shown faded with a "Off" label. Their pages still open by address.

### Removed

- **Entries** (sections, entry pages, adding from TMDB, Open Library, IGDB, Spotify and YouTube, the daily Last.fm import and syncing), **Lists** with their reactions and comments, the **Now** and **Stats** pages, and the feeds of entries. Reviews are now written as posts; see *Reviews module* above.

## 1.8.9 - 2026-12-21

The admin panel has a new design, and Entries and Lists get most of the new tools: smart lists that fill themselves from a rule, headings inside a list, a trash for deleted lists, filters across every section and a fuller entry editor. The database gains one table (list trash) and columns on the post translations, entries, lists and list items tables; they are added on start-up and nothing in an existing list changes. After the update, deleting a list moves it to the trash for 30 days instead of deleting it at once.

### Added

- **Smart lists:** a list can fill itself from a rule (sections, status, lowest rating, favourites only, year finished, order and how many entries) instead of entries picked by hand. It stays up to date as entries are added, and a note written for an entry in it is kept. The editor shows which entries the rule brings before the list is saved, and turns a smart list back into a hand-ordered one with its current entries.
- **Headings inside a list:** a heading (such as "Honourable mentions") can be put above any entry, in every language; the list page on the site shows it across the whole row.
- **Cover entries:** up to four entries are chosen for the list's card; the others follow by order.
- **List editor:** "Order by" sorts the whole list at once by rating, date, release year or name, with undo; a removed entry comes back with its note through Undo; notes are translated with AI; a saved list saves itself a few seconds after a change (publishing and address changes still wait for Save).
- **Entry picker in the list editor** searches on the server, so large archives are not loaded into the page. It filters by section, favourites and rating, has "Show more", adds every shown entry at once, and adds a new entry that is not in the archive yet straight into the list.
- **Trash for lists:** a deleted list waits 30 days in Entries → Deleted with its entries, notes, reactions and comments, and comes back with the same address unless another list has taken it. Deleting a list from the Lists page shows an Undo button.
- **Lists page:** search, Published and Draft filters, and a compact row view next to the cards. Cards show the start of the description, a "Smart" badge and the languages with no name for the list. Saving the order shows a notice with Undo.
- **Entries page:** an "All sections" tab searches and lists every section together; search also covers notes and genres. Status tabs show their counts. The Filter menu adds "needs attention", year, rating and genre; sorting adds recently added and recently edited. The list view shows the lists an entry is in and sorts by clicking a column header. A year bar jumps through the archive, and Shift-click selects a range.
- **Quick edit** (the `e` key, or the pencil on a row) changes an entry's status, rating, date and note without opening it; `?` lists the keyboard shortcuts.
- **Acting on several entries:** besides status, section and lists, they can be rated, given a new date, removed from a list or downloaded as CSV.
- **Entry editor:** search runs as you type, and a title already in the archive is pointed out. "Save and stay" (⌘S), previous and next entry, and a backup of unsaved changes in the browser. The cover can be chosen from Images, taken from an image address, replaced with another poster from TMDB or removed.
- **Entry editor, dates and details:** a separate start date; the earlier times an entry was finished are kept, and "Finished it again today" adds one. The title in another language sits under the title and can be translated with AI. Genres, runtime and overview from the source are shown, and the entry's views on the site (last 30 days and in total) and reactions in lists.
- **Adding an entry to lists while creating it**, in the entry editor and in the Add box.
- **Posts list:** quick editing of titles and category in the row (from the menu or the `e` key; the address does not change and the old title is kept as a version), the number of posts that need attention, and the biggest missing point next to the SEO score.
- **Post editor:** an "Add block" menu in the toolbar; a new category can be created from the category field; "Publish…" can be clicked while something is missing and says what is missing.

### Changed

- **The admin panel has a new design.** The menu sits on a dark rail at the side, the main buttons use the brand blue, and each section's colour marks its icons, badges and charts. On a phone the tab bar floats at the bottom of the screen, and the menu sheet lists every page, Statistics included. Buttons, switches and menu rows are larger on touch screens.
- **Sign-in page and setup wizard** follow the same design: on a wide screen the sign-in form stands beside a mosaic in the section colours, and on a phone the fields stay in the upper half of the screen.
- **Lists moved under Entries:** Entries has three tabs, Entries, Lists and Sections, and a Deleted tab while something is in the trash. In ⌘K Lists is found as "Entries → Lists".
- **Content export** includes list headings, and changing the site's default language also moves list headings and lists in the trash to the right language.

### Fixed

- **SEO score:** checks that mean nothing for a short text (subheadings, questions, lists, an introduction paragraph) no longer count as passed, and an empty post no longer gets half the score. The posts list keeps each post's score in the database, so on Cloudflare it is not lost when the site sleeps.
- The post editor's toolbar no longer overflows on a narrow phone or at 1024 pixels, and the Posts status tabs scroll sideways on a phone.
- The Lists page reads comment counts in one query instead of one per list.

## 1.8.8 - 2026-12-19

The media library is rebuilt, the Links page is made of blocks that can be reordered, and the Inbox, Modules, Downloads and SEO get new tools. The database gains four tables (image trash, message replies, follower history, link clicks by source) and columns on the images, links, comments and messages tables; they are added on start-up, and the Links page keeps its present order. In the minutes after the update the site goes through the images uploaded before it, a few at a time: location data and other metadata are removed from the original files and their sizes are measured. If the site is behind a CDN, purge its cache afterwards so that copies of the old files are dropped.

### Added

- **Media library:** search by file name, alt text, tag and the place an image is used; sorting; a count on every view; tags; the space the library takes in storage; "Copies" for files that are in the library twice. The detail window has previous and next (arrow keys), and the grid is used from the keyboard (j/k, x, Shift for a range, Enter).
- **Uploading:** files upload three at a time with the state of each one and "Try again" for a failed one; paste from the clipboard; "From an address" copies an image from another site. A photo larger than 4000 pixels is made smaller in the browser first. A file that is already in the library is not stored again.
- **Crop, rotate and focus point:** an image is cropped and rotated in the panel and changes everywhere it is used. The focus point keeps the chosen part visible where a cover is cropped and on the share card.
- **Alt text per language**, used on the pages in that language; the default language's text is used when it is empty.
- **Trash for images:** a deleted image waits 45 days in Media → Trash and comes back with the same address. "Remove everywhere and delete" takes an image out of the posts, pages and entries that use it.
- **File check:** Media → File check looks for the files of every image in storage and produces missing sizes again from the original file.
- **Backup of images:** when the backup goes to an S3 bucket, the original file of every image is copied there too, and a lost original is restored from it.
- **Videos, audio, PDFs and SVGs** (up to 50 MB) in the library. In a post, a video or an audio file added like an image becomes a player and a PDF becomes a link.
- **Galleries:** images added together from the library, or written on consecutive lines, appear as a grid in the post.
- **`POST /api/v1/images`** adds an image with an API key (see [docs/api.md](docs/api.md)).
- While an image loads, its average colour is shown in its place.
- **Links page made of blocks:** the page is a list of rows that can be reordered: buttons, headings, a player that loads when it is clicked, the newest post, the sections, Contact, the subscription form and RSS. A link has a display type, an icon, a description, a small image, "featured", a "New" badge, the places it appears in, an address per language, and a start and an end time. `tel:`, `sms:` and addresses inside the site are accepted, and 23 more platforms are recognised.
- **Short addresses for links:** a link can have an address on the site (`/shop`) that redirects on the server and counts the click; the panel gives its QR code. Clicks are also kept by where they came from.
- **Follower history:** the number of followers is kept by day and the panel shows its growth; Mastodon is updated by itself.
- **Importing links** from a Linktree address or a pasted list. The panel shows the page as visitors see it, with a share row and a contact card (`/contact.vcf`). The site crawl checks the addresses in Links, and the panel marks a broken one.
- **Inbox:** search; filters by post and language, "Pending" and "Unanswered"; pages; selecting several items and acting on them at once, with undo. A comment shows its whole conversation, and replies to messages are kept.
- **Inbox, people and replies:** a card for each person with their comments and messages, editing a comment, and exporting or deleting a person's data. Saved replies; a reply to a comment can be sent to the commenter by email.
- **Inbox, notices:** the list refreshes every 30 seconds, new items can arrive as Web Push notifications, and the `message.created` webhook is sent for a contact message. Contact messages go through the spam filter, with the reason shown, and a source can be blocked.
- **Modules page:** modules are grouped (Content, Engagement, Tools, Site status) and every row shows a live status line. A module that is on but cannot work is listed at the top with a link to the fix, and on the Overview. A module's own page shows what it publishes on the site and when it was last changed, and can put its settings back to their defaults.
- **Contact form module:** the form on the Contact page is a module (the same setting as Pages → Contact).
- **`module.changed` webhook**, sent when a module is switched on or off.
- **Preview of downloads:** a file's page shows images, audio, video and PDFs in the page. The type comes from the file's extension, so SVG, HTML and other types that can carry scripts are never shown. A preview is not counted, and a file with a download limit has none.
- **Downloads page:** every row shows the size, the version name and the date of the last update; rows updated in the last 14 days are marked "New", and small images show themselves as the thumbnail. From six rows on, a search box filters the list.
- **Address inspector:** SEO → Address inspector reads one address of the site the way a search engine does: the response, indexing, title, description, canonical URL, hreflang, H1, share card, structured data, the sitemap and, if Search Console is connected, Google's index status.
- **Site crawl follow-up:** the crawl also reads entry notes and reports images that do not open. A problem can be ignored and restored, new and resolved problems are counted against the previous crawl, and the list filters by kind and downloads as CSV.
- **robots.txt test** under SEO → Indexing: an address and a bot give "open" or "blocked" and the line that decides.
- **IndexNow reports:** every changed address is sent, and SEO → Verification lists the last 20 reports with the answer; a rejected report shows as a failed check on the Overview.
- **More tags:** posts carry `fediverse:creator`, covers carry `og:image:width` and `og:image:height`, and SEO → Verification takes up to 10 extra meta tags. Free-form pages take a search title, a description and noindex under Bulk editing → Pages.

### Changed

- Deleting an image moves it to the trash instead of removing it at once.
- The "Library" window of the editor has the same search and tags as the media library.
- A module's settings are saved as soon as they change; comment settings and the welcome email moved to this form. Switching Maintenance mode on, or the Newsletter off, asks first.
- The panel menu keeps the pages of a module that is off, dimmed and marked "Off". The setup wizard takes its list of features from the modules.
- A download or a link click repeated by the same visitor within a day is counted once.
- A comment from a trusted commenter arrives as "not seen". Messages that were read before the update and not answered from the panel are not listed under "Unanswered".
- The SEO Overview and the sitemap entries are kept until the data changes, for a minute at most.
- "Update the links" in the site crawl also rewrites entry notes and list introductions.

### Fixed

- After a backup is restored, categories, sections, redirects and languages show the restored content at once.
- When a download sends the visitor back to its page (the password expired, the limit was reached), the page opens in the visitor's language.

### Security

- **Location data is no longer published with photos.** The original file of an image used to be stored and served as it was uploaded, with the camera's metadata (GPS position, device, date). Metadata is now removed before a file is stored, and from the files already uploaded; the pixels, the colour profile and the orientation are kept.
- **Attempt limits count an IPv6 network, not a single address.** Someone with a /64 or /48 network could change address and try the admin sign-in, the site password and the password of a download without limit. IPv6 addresses are now counted by /64 network, with a further limit on the /48 network for passwords, codes and passkeys.
- **Restoring a backup:** a `create` line in a backup can only make one table or one index. A trigger or an added statement could change the protected sign-in tables and the settings while the database was rewritten.
- When maintenance mode ends by itself, a site that had a password has it again; it used to open to everyone.
- An approved webmention whose text changes waits for approval again and goes through the spam filter.

## 1.8.7 - 2026-12-18

Lists get reactions and comments, and a list can be made from selected entries. The database gains a table and the comments table is rebuilt on start-up, with every comment kept; nothing has to be done by hand when updating.

### Added

- **"I love it too" on lists:** every entry of a published list has a button that visitors tap without an account, with the number of people who did. The panel shows the total on each list and the number beside each entry. Only the number is stored, and a visitor can take the mark back. It is a module, Modules → Reactions, which is on after the update.
- **Comments on lists:** a published list can be opened to comments in its editor, with a question of your own above them ("What would be on your list?"), in every language. They work like comments on posts: approval in the Inbox, replies, the spam filter, email notices. Lists that already exist start closed; new lists follow the setting under Modules → Comments.
- **A list from selected entries:** select entries in the panel and choose "Make a list" to open a new list with them, the highest rating first. Nothing is created until you save it.

## 1.8.6 - 2026-12-17

You can sign in with a username and a password, one box adds anything from anywhere in the panel, and the menu and the entry form are shorter. Nothing has to be done by hand when updating.

### Added

- **Sign-in with a username and a password.** The setup wizard now asks for a username and a password (at least 12 characters, stored as a scrypt hash) and then shows the recovery codes; adding a passkey there is optional. Sites that are already set up can set one under Security → Ways to sign in. The confirmation asked before important actions also accepts the password.
- Security → Ways to sign in has a switch for sign-in with an email code. It can be turned on only when email sending works, and turned off only when a password or a passkey is left.
- **One box to add anything.** The New button, the + on the phone and the ⌘K search open a box that takes a name or a link. A name is searched in the sources of all sections at once (films, books, music, games) and the results are listed by section; a link to a film, book, album or game is recognised; anything else can become a post, an idea or an entry filled in by hand. A result is added from the box with only a status, a rating and a short note, without leaving the page.

### Changed

- The entry form is shorter: the status, title, rating, favourite and note are in view, and the rest (person, year, date, repeat count, translations, link, extra details) is under More details, whose closed row shows what is filled in.
- The Content part of the panel's menu is shorter: Posts, Lists, Entries, Pages, Media and Downloads. The indented items added in 1.8.5 are gone; categories open from the Posts page, sections from the Entries page, and the collections of Downloads from the tab on that page. All of them are still in the ⌘K search.
- The groups of entries (Watched, Games…) are called **sections** in the panel, so "collection" now only means a group of files in Downloads. Addresses in the panel and on the site do not change.
- The admin sign-in page was redesigned: larger fields and buttons, a single column on the phone, clearer errors, a show-password button, and a spinner while a form is sent.
- Sign-in with an email code is off on new installations. Sites set up before this release keep it on until they set a password.
- **Sign in with passkeys only** now turns off the password as well as email codes.

### Fixed

- Going back from an entry to the list lost the search, filters and sorting.
- The sign-in page offered an email code even when email sending was not set up, so the code never arrived.

## 1.8.5 - 2026-12-17

The panel's side menu shows the pages that belong to another one under it. Nothing has to be done by hand when updating.

### Changed

- The side menu lists Categories under Posts, Collections under Entries, and the collections of Downloads under Downloads, each indented below its section. The Downloads item opens the Collections tab, and switching tabs there updates the menu and the address. In the ⌘K search they appear as "Posts → Categories" and so on.

## 1.8.4 - 2026-12-16

In Downloads, groups of files are called collections again. Nothing has to be done by hand when updating.

### Changed

- In Downloads, bundles of files are called **collections** again, as before 1.8.3, in the panel and on the Downloads page.

## 1.8.3 - 2026-12-16

Posts can have a category, and the sections that hold entries are now called collections. The database gains a table on start-up; nothing has to be done by hand when updating.

### Added

- **Post categories:** each post can have one category, chosen in the editor and managed under Posts → Categories. Every category has a page (`/posts/category/…`, `/yazilar/kategori/…` in Turkish) with its own RSS feed, and appears in the sitemap, the share cards and the post's structured data. The post list filters by category and can move several posts at once. The WordPress import turns a post's first category into its category instead of a tag; Markdown import, the exports and `POST /api/v1/posts` carry it too.

### Changed

- The sections that hold entries (Watched, Games…) are called **collections** in the panel, which is now at Panel → Collections; the old panel address redirects. Visitor addresses do not change.
- In Downloads, collections of files are now called **bundles**, in the panel and on the Downloads page.

## 1.8.1 - 2026-12-16

The Downloads module is simpler: extra links and the email step were removed, and the panel says how large a file can be. The database drops two tables on start-up; nothing has to be done by hand when updating.

### Changed

- The Downloads page of the panel says where the site runs and how large one file can be there: 100 MB on Cloudflare, 2 GB on a server.

### Removed

- Downloads: extra links (a separate link per person with its own password, end date and limit) and asking for an email address before a download. Files, collections, versions, passwords, end dates and download limits are unchanged. If you used either in 1.8.0, the extra links stop working and the collected addresses are deleted when the site is updated.

## 1.8.0 - 2026-12-16

Files can be uploaded and shared with the new Downloads module, and the site settings and the built-in theme were reworked. The database gains new tables on start-up; nothing has to be done by hand when updating.

### Added

- **Downloads**, a new module: upload files in the panel and share them. Each file is open to everyone, reachable only by a hidden link that cannot be guessed, behind a password, or closed. A file can stop being available at a date or after a number of downloads, counts its downloads by day, shows its size and SHA-256, and can ask for an email address first. Uploading a new version keeps every link; earlier versions and their notes can stay on the page. Extra links give one person or place a link with its own password, end date, limit and count. Collections put several files behind one link, downloadable one by one or together as a ZIP. A link to a file on its own line in a post becomes a card. The Downloads page (`/downloads`), which lists the files that are open to everyone, is off until it is switched on under Modules → Downloads. Files are kept in the site's own storage, never at a public address, and are sent as a stream, so an interrupted download can be resumed. One file can be up to 2 GB on a server and 100 MB on Cloudflare.

### Changed

- **Site settings** in the panel are easier to find your way around. They are now five tabs: Identity, Appearance, Menu and home page, Posts, and Access. What is used often is in view; the rest is in closed rows that show their current state, such as "Announcement bar: Off". The save bar appears only when something has changed.
- The menu is one list: drag to reorder and switch each item on or off in the same row, including categories, About and Contact. Opening a row gives the item a name of its own in the menus; the page or category keeps its name.
- Every menu item can have its own colour and an icon from the Lucide library (2,184 open-source icons, ISC and MIT licences). Both show in the top menu, the phone menu and the footer.
- Links in the menu: up to 10 instead of 3. Write the address of another website (`example.com` is completed by itself) or search for a page, post or entry of the site, name it in each language, choose whether it opens in a new tab, reorder, and hide it without deleting.
- The settings of the contact page moved to Pages → Contact. Old addresses lead to the new places.
- The look that comes with the site now has a name: **Ubio Theme**. It is listed under Site → Appearance → Themes where "Built-in look" used to be.
- Ubio Theme was redrawn. The home page is a grid without gaps: the profile stands on the page beside the featured post instead of in a tile, the album and book tiles are wide with the cover beside the title, the post list sits next to them, and the social accounts sit directly on the grid beside the year in numbers. The menu bar is rounded with the menu in the middle, and the current section is marked with a pill instead of an underline; search and the theme button no longer sit in boxes of their own. The footer is one panel with three columns instead of three tiles, and its headings and counts are plain text. Phones keep the link-in-bio layout. Themes with their own home page layout keep it.
- Reading and form pages (Privacy, free-form pages, a list, a series, Subscribe, the 404 page and About without a portrait) are centred in a narrower column, so the text no longer sits on the left with the right half of the screen empty. Search results and the posts of a year use the full width.

### Fixed

- The links on the Contact and Links pages were wider than the column they stand in.
- The title of the featured post was underlined on its first line only.
- On phones the links in the bottom bar (Privacy, RSS, languages) are tall enough to tap, and the counts under a year no longer leave the last one alone on a line.

## 1.7.0 - 2026-12-16

Themes can change the layout of the home page as well as its look. Nothing has to be done by hand when updating.

### Added

- Themes can set the layout of the home page: which blocks it has, in what order and how wide. Themes contain no code, as before. The tags of topic blocks are chosen under Site → Layout. See [docs/themes.md](docs/themes.md#home-page-layout).
- An example theme, Gazette, that turns the home page into a news front page.

### Changed

- On wide screens the panel's search box is at the start of the top bar, and the site's status is next to the notifications.

## 1.6.1 - 2026-12-16

A fix for sites in right-to-left languages. Nothing has to be done by hand when updating.

### Fixed

- In right-to-left languages such as Arabic, the arrows in buttons, page numbers, the phone menu and the footer point the right way, and move that way under the pointer.

## 1.6.0 - 2026-12-16

The look of the site can be changed with themes installed from a file. Nothing has to be done by hand when updating.

### Added

- **Themes** under Site → Appearance: install a look made by someone else from a ZIP file, preview it on your own site before anyone else sees it, activate it, and return to the built-in look at any time. A theme contains colours, fonts, images and CSS, never code, and cannot load anything from another address. [docs/themes.md](docs/themes.md) explains how to make one; a starter theme can be downloaded in the panel and two examples are in the `themes` folder.

### Changed

- The menu at the top switches to the menu button when its items do not fit, instead of running past the edge.

### Fixed

- The letter ı on Turkish pages is drawn in the site's font. It used to fall back to Arial.
- An accent colour other than blue, and `:root` variables in Custom CSS, had no effect on a built site.

## 1.5.2 - 2026-12-16

Statistics shows who is on the site right now. Nothing has to be done by hand when updating.

### Added

- **On the site right now** in Statistics: how many visitors are on the site, on which pages, and whether they use a phone or a computer, refreshed every few seconds. The list is kept only in memory. The draft of the Privacy page describes it; if you have already published yours, add the new paragraph.

### Changed

- The panel's top bar says "The website is public" when the site is open, and still leads to Maintenance mode.

### Removed

- The **Writing desk** tile on the Overview. Drafts and scheduled posts are under Posts.

## 1.5.1 - 2026-12-16

Maintenance mode gets a new template and loses an old one. Nothing has to be done by hand when updating.

### Added

- **Console template** for the maintenance page: a code editor that types itself, with your title as a giant string in the file, and a terminal with the time left, progress and a command line visitors can use (`help`, `status`, `links`, `open`, `clear`). Choose between developer (TypeScript) and hacker (Python) code. The typing can be paused and does not run for visitors who prefer reduced motion.

### Removed

- **Matrix template** of the maintenance page. A site that used it now shows the Minimalist template; the title, note, countdown and other settings are kept.

## 1.5.0 - 2026-12-16

Most of what used to need environment variables can now be set in the panel, and the site can be connected to other tools. Nothing has to be done by hand when updating; everything that contacts another service is off until you set it up, except the daily check for a new version.

### Added

- **Keys for outside services in the panel** (System → Integrations): TMDB, Spotify, YouTube, AI providers, Search Console, PageSpeed and Web Analytics. They are stored encrypted. Environment variables keep working and win.
- **Backups from the panel:** choose a bucket or a folder on the server and how many to keep, and restore a listed or uploaded backup. The current state is backed up first.
- **Notice of a new version.** The server asks GitHub once a day for the latest version number and sends nothing about your site; it can be switched off under System → Server.
- **Import posts** from Markdown files (also Hugo, Jekyll and this site's own export), WordPress and Ghost, with images and redirects from the old addresses.
- **Appearance:** a custom accent colour, custom CSS, and switches for the table of contents, related posts, share buttons and reading time.
- **Statistics:** referring sites and searches on the site, without any data about the visitor.
- **Comments module** to switch comments off for the whole site.
- **Welcome email** for new subscribers.
- **Sharing on Bluesky and Mastodon** when a post is published, chosen per post, and **sending webmentions** to the sites you link to.
- **Webhooks and an API** for adding posts and entries from scripts; see [docs/api.md](https://github.com/ahmetcigsar/ubio-blog/blob/v1.5.0/docs/api.md).
- **Games** (IGDB) as a content source, and daily **sync with Letterboxd and Last.fm**.
- **Session length** and **data retention periods** can be chosen; the draft of the Privacy page uses the same numbers.
- **QR code** for the Links page, and a first and last day for each link.

### Changed

- **The System page is split into five tabs:** Status, Integrations, Backup and data, Webhooks and API, and Server. Status lists what needs attention and links to the place to fix it.
- The comment settings moved from Site to Modules → Comments; the old address redirects.
- The draft of the Privacy page mentions referring sites and searches. If you published your own text, check whether it needs the same addition.

### Fixed

- Webmentions to posts on a site whose addresses are not in English are matched to the right post.

## 1.4.0 - 2026-12-16

The project has a name, Ubio Blog, and can now also run on Cloudflare. If you use the Docker image, change its address to `ghcr.io/ahmetcigsar/ubio-blog`; nothing else has to be done when updating.

### Added

- **Experimental Cloudflare target** (`pnpm build:cloudflare`): the same code can be built as a Worker that keeps its database in a Durable Object and its files in R2. Scheduled jobs run through an alarm, email is sent over SMTP and the database is backed up to a separate R2 bucket every day. `pnpm cloudflare:setup` creates what is needed and deploys the site; see [docs/cloudflare.md](https://github.com/ahmetcigsar/ubio-blog/blob/v1.4.0/docs/cloudflare.md). It has only been tested in Cloudflare's local runtime so far. Docker stays the default and nothing changes for existing installations.
- **Portable database backup** (`node scripts/database.mjs`): converts a SQLite file to and from the format used by Cloudflare backups, so that the database can be restored or moved between Docker and Cloudflare.

### Changed

- **The project is now called Ubio Blog**; until now it used the working name `ahmet-bio`. The Docker image moves to `ghcr.io/ahmetcigsar/ubio-blog`; the old image name gets no new versions, so change it in your `compose.yaml` or `docker run` command. Your data, settings and the name of your own site stay as they are.
- Unfinished media imports are picked up again every hour, and missing film details every day, instead of only when the server starts.
- Share cards are drawn without Satori. The layout is the same; only the soft glow looks slightly different.
- Searching images by their alternative text treats `%` and `_` as ordinary characters.

## 1.3.0 - 2026-12-15

The admin panel now speaks all eight languages, including right-to-left Arabic. An existing site keeps its Turkish panel; a new one opens in the language chosen in the setup wizard. Nothing has to be done by hand when updating.

### Added

- **Admin panel in English, Arabic, Spanish, Simplified Chinese, Japanese, Korean and Thai**, next to Turkish, with a **Panel language** setting under Languages. It changes only the panel, the sign-in page and the emails sent to the administrator, not what visitors see. All languages except English and Turkish still need a review by native speakers.
- **Right-to-left panel** for Arabic.

### Changed

- Files you download from the panel have English names and column headings in every language (`posts/`, `entries.json`, `email,language,status,…` in the subscriber list). CSV files exported earlier can still be imported.
- Callouts inserted from the editor are written as `[!NOTE]`, `[!TIP]` and `[!WARNING]`. The Turkish forms keep working.
- Film and series details are fetched from TMDB in the site's default language instead of always in Turkish.
- Server log messages are in English.
- Tags, focus keywords and word lists can be separated with Arabic, Chinese and Japanese commas (`،`, `，`, `、`) too, and blocked words in Chinese, Japanese and Korean can be two characters long.

### Fixed

- On phones, the default language's row on the Languages page no longer overlaps its buttons.
- On phones, the Redirects and 404 monitor pages no longer scroll sideways.

## 1.2.0 - 2026-12-15

New installations start with a setup wizard, and the visitor site speaks six more languages, including right-to-left Arabic. The panel itself is still in Turkish only. Nothing has to be done by hand when updating.

### Added

- **Setup wizard** for new installations, in eight languages. The link in the server log now opens four steps: language (preselected from the browser), sign-in (a passkey and recovery codes), your site (name, tagline, main language, time zone, picture) and content (categories, features, form protection). Each step is saved as you go. Where passkeys cannot work, such as on a plain IP address, you continue with recovery codes. Existing sites do not see the wizard.
- **Six more languages for the visitor site:** Arabic, Spanish, Simplified Chinese, Japanese, Korean and Thai. They are off until you switch them on under Diller (Languages). The starting categories are translated too. These texts have not been reviewed by native speakers yet.
- **Right-to-left layout** for Arabic across the site and in emails.
- **Share cards in every script.** Arabic letters join correctly and read from right to left. The font for a script is downloaded once from Google Fonts when it is first needed and kept next to the database.

### Changed

- Titles and tags in non-Latin scripts keep their letters in addresses (`/ja/posts/tag/映画`). They used to come out empty, so such a tag had no page. Addresses in Latin letters do not change, except for tags with `ß`, `æ`, `œ`, `ø`, `đ` or `ł`, which are now written `ss`, `ae`, `oe`, `o`, `d` and `l`.
- The message with the setup link in the server log is in English.
- Word counts, reading time and SEO checks work for languages written without spaces.

## 1.1.0 - 2026-12-15

A new site now opens in English and its default language can be changed at any time. The panel moves to `/admin`, with an address you can choose yourself. Existing sites keep their language, and old addresses redirect.

### Added

- **`compose.yaml`** for running the published image with Docker Compose.
- **Panel address setting** under Güvenlik (Security): the panel can be moved from `/admin` to an address of your choice. The old address then answers "not found" to anyone without a session, and the new one is left out of `robots.txt`, the web app manifest and visitor pages. If you forget it, the server prints it to its log on start-up.
- **Default language setting** under Diller (Languages). The chosen language's pages move to addresses without a prefix and the previous one's under its code (`/yazilar/x` → `/tr/yazilar/x`). Texts, stored addresses and visit counts move with it, old addresses redirect, and nothing is deleted, so you can switch back.

### Changed

- **New installations open in English**, with English categories and addresses (`/posts`, `/watched`). Existing installations keep Turkish as their default language and their addresses do not change.
- **The panel is served at `/admin`, with English addresses**, instead of `/yonetim` with Turkish ones: `/admin/posts`, `/admin/entries`, `/admin/security`, `/admin/system?section=backup`. The addresses are the same in every panel language. Old addresses redirect, including their query strings (`/yonetim/yazilar?durum=taslak` → `/admin/posts?status=draft`), so bookmarks and the links in earlier emails keep working.
- **The panel's API moved to `/api/admin`**, with English endpoint names. It is used only by the panel itself.
- **Documentation is in English only.** The Turkish `README.tr.md` is replaced by `docs/features.md` and `docs/operations.md`, the comments in `.env.example` are in English, and the planning notes under `docs/` are translated and renamed.

### Fixed

- Category feeds, tag feeds and the Markdown version of posts returned "not found" in every language except the default one (`/en/watched/rss.xml`, `/en/posts/x.md`).

### Upgrade notes

- If you use a Cloudflare cache rule that excludes the panel, change `/yonetim` in it to `/admin`. Until you do, panel pages are still not cached: they are sent with `Cache-Control: no-store`.
- A panel installed on a phone's home screen keeps working through the redirect; add it again to open it at the new address directly.

## 1.0.0 - 2026-12-15

Preparing the project for other people to install. The site no longer needs a Cloudflare account, and nothing in it is tied to one person, one domain or one time zone.

### Added

- **Infrastructure choices in the panel** (Sistem → Entegrasyonlar): storage, image sizes, email and bot protection are chosen per part. Keys entered there are stored encrypted with `APP_SECRET` and never shown again.
- **Local disk storage in production**, with image sizes generated on the server by `sharp`.
- **Any SMTP server** for email; Cloudflare Email Service remains as a preset.
- **Bot protection without Turnstile:** honeypot field and rate limit, chosen deliberately in the panel.
- **Moving images between stores:** when the storage choice changes, files are copied in the background and the site keeps serving from the old store until the copy finishes.
- **First sign-in without email:** a one-time setup link, valid for 60 minutes, is printed to the server log while no passkey exists.
- **Time zone setting** under Site → Kimlik. Daily counters, scheduled posts, the year in review and newsletter times follow it, including daylight saving changes.
- **Version number in the panel** under Sistem → Sürüm, next to the commit.
- **Project files:** MIT license, English README (the Turkish one is now `README.tr.md`), contributing guide, security policy, this changelog, issue forms and a pull request template.
- **Releases published by CI:** when a new version number reaches `main`, the commit is tagged, the GitHub release is created from this changelog, and a Docker image for `linux/amd64` and `linux/arm64` is pushed to the GitHub Container Registry.

### Changed

- The form origin check runs at request time against `SITE_URL` instead of a domain fixed at build time, so one built image works on any domain.
- The site name falls back to the site's domain instead of a personal name. Email subjects, the passkey name and the app manifest use the site's own domain.
- S3 settings are general (`S3_*`, any S3-compatible endpoint) rather than R2-specific.

### Upgrade notes

- `SITE_URL` is required in production. The server refuses to start without it.
- The default database file is `site.db`. An existing `ahmet.db` next to it is still opened, and backups with the old name are still listed.
- Cookie names changed from `ab_*` to `panel_*`. Existing sessions keep working.
- `R2_*` and `CF_EMAIL_API_TOKEN` are still read. An installation with `R2_ACCOUNT_ID` keeps using Cloudflare image transformations unless another choice is made.

## 0.7.0 - 2026-12-14

Maintenance mode becomes a module, the visitor site is redesigned, and the panel works on a phone. Commit `9755847`.

### Added

- **Maintenance mode module:** minimalist, maximalist and matrix templates with a live desktop and phone preview. Per-language title and note, countdown to the expected return, automatic reopening, custom accent colour, a choice of which parts to show, a call-to-action button, and template-specific settings. Each page is served as one small request with no external files.
- **Maintenance preview link** for showing the closed site to someone without signing in.
- **Reminder while maintenance is on:** a marker in the panel's top bar on every page, with a button to end it.
- **Typography settings** (Site → Görünüm): family, weight and size for headings, body, quotes, menu, small text, site name and code. 45 open-licensed families, downloaded once and served from the site itself, so visitors never contact a font host.
- **Recovery codes** and **passkey-only sign-in**.
- **New device email**, sessions that record when they were last seen and close after seven idle days, and re-verification before sensitive actions (adding or removing a passkey, downloading a backup, content or subscribers).
- **Country** shown for sessions and audit log entries when the request comes through Cloudflare.
- **System page:** scheduled jobs with last result and next run, which environment variables are set, disk usage, database size, integrity check and compaction, build commit and time.
- **Panel top bar** with site status, search, notifications computed from the site's state (backup, bot protection, failed sign-ins, server errors, inbox) and an account menu.
- **AI section in SEO:** visits from assistants and crawlers by day, three separate `robots.txt` groups (training, AI search, user-requested reading), a Markdown version of every post, `llms-full.txt`, and a short-answer field on posts.
- **Quick search window** on the visitor site (⌘K or the search button).
- **Notes on list items** and list editing on a phone.
- `/.well-known/security.txt`.

### Changed

- **Visitor site redesigned:** tile-shaped top bar with section colours, a menu that opens from the bottom on phones, single-focus bento home page with a cover shelf and social cards, bento footer, shared page components, designed empty states.
- **Panel adapted to phones:** the dashboard was redesigned phone-first, and every admin page was adjusted for small screens.
- Site settings split into five sections; About and Privacy moved under Sayfalar. Modules became a plain list with a page per module.
- Security page redesigned with a status checklist, a 30-day sign-in chart and a filterable audit log.
- Sign-in cookies use the `__Host-` prefix over HTTPS.
- CI audits runtime dependencies for high and critical vulnerabilities; Dependabot checks weekly.

### Fixed

- Touch targets are at least 44 pixels; heading order, invalid-field marking and reduced-motion handling were corrected across visitor pages.

## 0.6.1 - 2026-12-13

Commit `30919ee`.

### Fixed

- The top bar's glass effect stopped working while scrolling, so content showed through sharply behind it.
- Links, search, the bottom menu, the logo and the email field were too small to tap on touch screens.
- Titles in the phone link rows wrap to two lines.
- On home page media tiles the label opens the category and the title opens the record.
- Tablet layout of the profile, counters and social tile.

## 0.6.0 - 2026-12-13

The newsletter becomes a module, images get their own library, and a second and third AI provider arrive. Commit `61fa259`.

### Added

- **Newsletter module:** hand-written issues in Markdown with preview, test send, scheduling and a choice of recipients by language; a weekly digest as an alternative to one email per post; a cover image and a personal note in announcements; subscriber search, CSV export and import; link click counts that are not tied to a person; a public archive at `/bulten`.
- **Reliable delivery:** each send is tracked per subscriber, an interrupted send resumes where it stopped, and failures are retried three times.
- **Media library** (Panel → Medya): every image on one screen with filters, search by alt text, multiple upload, a list of where each image is used, and deletion only for images used nowhere. An image can be replaced while keeping its identity.
- **Alt text suggestions** and a "no alt text" filter.
- **AI providers:** ChatGPT and Gemini next to Claude, chosen in the module settings, with fallback to the next provider on a temporary failure. AI assistance is a module and can be turned off.
- **Free-form pages** (Panel → Sayfalar) and an introduction text for the Now page.
- **Trash for records:** a deleted record waits 30 days and can be restored with its address and list positions.
- **Post tools:** undoable trash, drag and drop in the calendar, highlighted Markdown, images uploaded in the background, drafts without a title, a pre-publish check for empty alt text and broken internal links, settings in tabs, ideas, "write about this record", and a marker for translations that are older than the original.
- **Series page**, an RSS feed per category, and lists and tags in search results.
- **Optional Webmention module.**
- **Operations:** graceful shutdown on SIGTERM, a start-up script that copies the database before migrating, a warning when the backup is stale, a tested restore, a health check that writes to disk, CI on GitHub.
- **Security:** Content Security Policy with script hashes instead of `unsafe-inline`, trusted client IP only from Cloudflare or a local proxy, stricter private-network checks for outbound requests, retention periods for stored data, a server error log in the panel.

### Changed

- Subscription and announcement settings moved from Site to the newsletter module.
- New posts no longer announce to subscribers by default; the default is a setting.
- Public forms require bot protection in production.

### Fixed

- Unused-image cleanup deleted images used only in newsletters, autosaves or templates.
- A scheduled post did not notify IndexNow when it went live.
- A new empty post showed a "restore" prompt, and its browser backup was shared between tabs.
- The placeholder of an image that was still uploading could be saved into the post.
- A request body without a declared length could bypass the size limit on public forms.

## 0.5.0 - 2026-12-12

A larger post editor, site settings, and the first AI assistance. Commit `1a1d85e`.

### Added

- **Post editor:** smart lists, paste as Markdown, a "/" menu, link search, find and replace, focus mode, outline, templates and Markdown import.
- **Post list:** filters, sorting, full-text search, bulk actions, a calendar view, tag management, and a trash that keeps deleted posts for 30 days.
- **Revision history with a diff view.**
- **In posts:** image captions, callout boxes, players that load only when clicked, cards for records and other posts, and a series box.
- **AI assistance with Claude:** translate a post with all its fields, and suggest summary, search title and description, focus keyword and tags. Hidden without an API key.
- **Site settings:** site icon, default theme, accent colour, menu order and extra links, home page tiles, announcement bar, footer text; posts per page and RSS options; maintenance mode and password-protected site.
- **Comment rules:** trusted commenters, words that send a comment to moderation, an adjustable link limit.
- **Review module:** the date moves to today when a record becomes "in progress" or "done"; a quick "Done" button with undo in the library; average rating per category in statistics.
- **Import:** repeat viewings from Letterboxd merge into one record, and Goodreads shelves map to statuses. Importing the same file again is safe.
- **SEO:** 404 suggestions, a score for records, real-user speed measurements, `llms.txt`.

### Changed

- The focus keyword is optional in SEO analysis.
- "Updated" on a post changes only when its text changes.

## 0.4.0 - 2026-12-12

Modules, and SEO as the largest of them. Commit `fe6521c`.

### Added

- **Modules page:** optional features in one place, each with a switch and its own settings. Turning a module off hides it without deleting its data.
- **Review module settings:** hide ratings or favourites on the site while keeping them in the panel.
- **SEO module:** title templates, indexing rules per content type, `robots.txt`, sitemap sections, schema.org identity, verification codes, manual redirects, 404 monitor, IndexNow.
- **Site crawl:** broken and redirected internal links, duplicate titles and descriptions, orphan posts, images without alt text, canonical conflicts, dead external links, JSON-LD validity and `hreflang` pairs. Redirected links can be rewritten in posts with one click.
- **Bulk editing** of search titles and descriptions for posts, records, lists, pages and image alt text.
- **Google Search Console:** queries per post, rank tracking for focus keywords, pages losing ground, keyword cannibalisation, index status, and the before and after effect of title changes.
- **Reports:** daily score history, weekly page speed measurement, an optional weekly SEO email.
- **Background jobs** for long SEO tasks, so panel requests return at once.
- The external link check refuses private network addresses, including through redirects.

## 0.3.1 - 2026-12-11

Commit `b91e796`.

### Fixed

- Languages that are turned off appeared in the panel editors.
- Saving a category, record, list or link erased its translations in languages that were turned off.
- Saving site settings cleared the tagline, title and description of languages that had no field in the form.

## 0.3.0 - 2026-12-11

Sections become categories you define, with the Review module, and any number of languages. Commit `0c43363`.

### Added

- **Categories** managed in the panel (Panel → Kategoriler) instead of three fixed sections. A category has a title and an address per language; when the address changes, the old one redirects.
- **Review module** per category: rating, status, repeat count, favourite, year and a "who" field named for the category (director, author). Without it a record is a title, cover, note and link.
- **Extra info rows** on records (Platform: PC).
- **Languages** (Panel → Diller): add, enable, order and translate languages in the panel. Interface strings are in ICU MessageFormat, URL segments are translatable, and missing text falls back to English and then Turkish.

### Changed

- Content is stored with the default language in the column and other languages in a JSON field. The migration moves existing English content.
- Language switcher, `hreflang`, sitemap, RSS, emails, search and share cards work for any number of languages.

### Upgrade notes

- The migration creates three starting categories and assigns existing records to them. Addresses do not change.

## 0.2.0 - 2026-12-11

Tools around writing and sharing, SEO analysis in the editor, and statistics. Commit `4de15c0`.

### Added

- **Draft preview link:** a secret address that needs no sign-in and stops working when turned off.
- **Announce to subscribers** switch per post; "duplicate as draft"; tag suggestions.
- **Image library in the editor:** reuse an uploaded image without uploading it again.
- **Announcement emails in HTML,** with preview and a test send to the administrator.
- **SEO analysis in the post editor:** focus keyword, score, checks and a share preview.
- **Post page:** footnotes, a copy button on code blocks, the current section marked in the table of contents, image zoom.
- **Sharing:** links for X, Bluesky, WhatsApp and LinkedIn that need no script; share cards drawn over the post's cover with its title.
- **Tags:** a tag index and an RSS feed per tag.
- **Statistics:** 7-day, 30-day, 90-day and one-year views on their own page; views per post in the post list.
- **Spam:** blocked words, a link limit, blocking a comment's source, emptying the spam folder.
- **Backups** listed and downloadable in the panel.
- **Hiding a link** without deleting it.
- One-click unsubscribe in announcement emails.
- IndexNow notifications.

### Changed

- Sign-in codes are tied to the browser that asked for them.
- Request bodies are limited: 30 MB in the panel, 64 KB on public forms.
- The sitemap carries the date of the newest content in each section.

### Fixed

- Restoring a revision could lose text.
- Undoing a link reorder did not restore the order.
- A page whose text exists in one language now points its other-language copy to it as canonical; empty post lists are not indexed.

## 0.1.1 - 2026-12-11

Commit `52f5ba3`.

### Fixed

- The subscription form overflowed its card on narrow screens, and the home page scrolled sideways.
- Record grids showed one column on phones; they show at least two.
- The post editor was unusable on narrow screens; it now has Write, Preview and Settings tabs.
- A failed "Publish" left the post marked as published in the browser.
- A post saved in another tab or on another device was silently overwritten; the editor now asks.
- Record and list editors could save twice.
- Opening the inbox on a narrow screen marked a message as read without showing it.
- Unused-image cleanup deleted images referenced only in older revisions.
- The 404 page of English addresses was in Turkish.
- Wide tables and long addresses broke the post layout.
- Records without a note were indexed even when they had a rating.

### Changed

- Sign-in codes have eight digits and are limited to five an hour and ten a day.
- Subscription is confirmed with a button after opening the link, and unconfirmed requests are deleted after seven days.
- Search and the page counter are rate limited.

## 0.1.0 - 2026-12-10

The first working site and panel. Commit `dbcd004`.

### Added

- **Posts** in Markdown with table of contents, heading links, syntax highlighting, related posts, tags and pagination; full-text RSS.
- **Records** of what is watched, read and listened to: detail pages with rating, note and details from TMDB; statuses (done, in progress, on my list), repeat count and favourites; a separate RSS feed.
- **Bento home page**, a glass top bar on desktop and a menu page on phones.
- **Pages:** About, Contact, Links, Now, Statistics, Lists, Year in review, Privacy, and Search.
- **Comments** with moderation and replies, optional email to the commenter on approval.
- **Email subscription** with double opt-in.
- **Admin panel** built with shadcn/ui: dashboard, command palette (⌘K), post editor with autosave, live preview and side-by-side translation, records library with cover grid and quick rating, one inbox for comments and messages, list editor, subscribers.
- **Settings:** links with drag-and-drop ordering and click counts, system page with integration tests and manual backup, security page with passkeys, open sessions and an audit log.
- **Sign-in** with passkeys or a one-time code sent by email.
- **SEO basics:** sitemap, `robots.txt`, JSON-LD, canonical and `hreflang`, generated share cards, redirects when a post's address changes.
- **Import** from Letterboxd and Goodreads; adding from the phone's share menu; automatic follower counts.
- **Cookieless counters** for page views and link clicks.
- **Content export** as a zip, and visitor theme choice (system, light, dark).
- Turkish and English.
