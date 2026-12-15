# Ubio Blog frontend roadmap

Review dated 13 December 2026. Line numbers refer to `main` (9f6e372) at that date. Priority and effort markers are the same as in [roadmap.md](roadmap.md): P1 the first weeks after launch, P2 when its turn comes, P3 optional; S a few hours, M about a day, L a few days.

## Implementation status (14 December 2026)

All four stages are implemented. Verification: `astro check` reports 0 errors, 201 unit tests and 47 end-to-end tests pass; the pages were browsed at widths 1280, 820 and 375, in dark and light themes.

### Done

- **Stage A.**
  - The page header is frameless and only as tall as its content (`Band.astro`); the label line and the decorative pattern are gone.
  - Two heading scales (`.sec-h`, `.tile-h`) and a single h1 scale (`--h1`) are used on every page.
  - Counts are gone from headings; date and duration are a single line instead of pills.
  - Pages that are not categories use a neutral tone.
  - Shared components: `LeadPost`, `Rows`, `Back`, `SearchField`, `Empty`, `Breakdown`, `Prose`.
- **Stage B.**
  - Post page: a single-piece header with a cover, a centered reading column, one strip at the end (author, share, tags) and a single "Keep reading" list.
  - Posts: a single tile with a cover, followed by rows.
  - Category: the fan is gone, covers are on the first screen.
  - In mixed grids, square covers sit in a 2:3 area.
  - About, Links, Stats, Year in review, Search, Now, Subscribe, Lists, the entry page, the newsletter archive, the free-form page, privacy and 404 moved to the new language.
- **Stage C.**
  - A "what I'm doing" line in the home page profile: visible if the field under Site → Kimlik (Site → Identity) is filled in.
  - Share cards show the section name on the top line instead of a dotted label.
  - Designed empty states.
  - A quick search window (⌘K or search in the top bar).
- **Stage D.**
  - Touch targets raised to 44 pixels.
  - Heading order fixed on list pages.
  - In the contact and comment forms, the field the server found invalid is marked.
  - In the footer, the Year in review link is hidden when there is no content; footer pages have `aria-current`.
  - Reduced-motion coverage widened; the Stats description is visible to everyone.
  - Stars draw 2 paths per card instead of 10.
  - Unused styles deleted.

### Deliberately done differently or not done

- **Correction:** the finding in this document that "the subscribe call appears twice on the post page" was wrong. When the post shows its own form, the band in the footer is already hidden (`Base.astro`, `ownSubscribe`).
- **The menu and footer** layout was left alone; the counters in the menu and the mobile menu remain. Only three things changed in the footer: the "E-newsletter" label on the subscribe band is gone, the Year in review link became conditional, and page links got `aria-current`.
- **The social media cards on the home page** had been dropped in the redesign and are back: a half-width tile on desktop, a row of icons under the profile on mobile.
- **The Links** page was not removed; it was reduced to rows without labels (latest post, sections, manually added links, contact).
- **The quick search** grew the visitor script from 3540 bytes to 3814 bytes (gzip, +274 bytes). While typing it fetches the results section of the search page; without the script the link goes to the search page.
- **The favicon color** was not changed: the mark sits on a dark background, so the light pink is correct in the light theme too.
- **The menus having the same name** is not a problem: when the mobile menu is opened as a modal, the top menu is already unreachable.
- **Not done:** unifying the corner radii and the 48/50/56rem breakpoints; showing the footer subscribe form's error in place; a notice when copying fails.

### Not testable in the browser

These have no counterpart in the local data, so they only passed the type check:

- the newsletter archive and the single newsletter page (module off)
- free-form pages
- the Series page with content
- the "what I'm doing" line on the home page (field empty)
- field markers in forms (not tried with a real invalid submission)
- English pages
- the layout of the social tile on the home page when there are no posts at all

---

## 0. Scope and method

- **In the browser:** 20 pages at 1280×800 and 8 pages at 375×812 were browsed (posts, post, category, entry, About, Now, lists, list, stats, year in review, search, tags, series, links, contact, subscribe, privacy, 404).
- **In the code:** `src/views`, `Base.astro`, the shared components and `global.css` were scanned for labels, repetition, consistency, accessibility and responsiveness.
- **Not examined:**
  - Real content: the local database only has trial entries.
  - Real performance measurement (LCP, CLS).
  - The light theme on inner pages.
  - The mobile menu.
  - English pages: only Turkish is on.
  - Testing with a screen reader.
  - Share cards (`/og`).
  - The newsletter archive: `/bulten` returns 404 locally.

## 1. Overall picture

The foundation of the site is sound: color and type tokens, light/dark theme, focus rings, the skip link, reduced-motion support and the 3 KB JS budget are all in place. There is no italic and no brown tone.

The main problem is that the site now speaks **two design languages**. The home page has moved to the new language: single-focus, label-free and without repetition; all the inner pages are still in the old language:

- Every page has the same large header tile at the top. At 1280×800 this tile together with the menu takes up about half of the first screen (410 pixels); the content starts in the lower half.
- On 14 pages a label line sits above the header tile. Most are either a count ("6 entries") or a repeat of the heading ("Say hello").
- Section counts appear 3–5 times on one page: the menu, the mobile menu, the footer, the header label and the counter in the year heading.
- The same job is solved differently from page to page: four different h1 scales, six different card heading sizes, three different "back" links, three different "date + title + summary" cards.

The two weakest pages in terms of the site's purpose (who you are, what you write, what you watch and read, where people can find you) are also the ones closest to that purpose: **About** and the **post page**.

---

## 2. Stage A: Carrying the home page's language into the shared parts (P1)

This stage changes most of the site through shared parts without touching individual pages. The highest return is here.

1. **Simplify the page header.** (P1, M)
   - `Band.astro` is used on 17 pages; it is drawn with `min-height: clamp(13rem, 26vw, 19rem)` and a 12-square decorative pattern (`global.css:712-731`).
   - Proposal: drop the decorative pattern and the label line; keep the heading, a single line of introduction and, if needed, one piece of information on the right (for example the update date). The height should match the content.
   - The real information in the label moves: the "Updated" date goes next to the introduction line, the number of search results goes under the search field.
   - No page uses the `index` property (`Band.astro:4`); it can be removed.

2. **Show counts in one place.** (P1, S)
   - The counter in the menu (`Base.astro:223`), the mobile menu (`:275`) and the footer (`:349`) give the same number. The page itself repeats it once more (`Media.astro:88`, `Lists.astro:26,38`, `Year.astro:45-54,67,84`, `Stats.astro:26-35,134`).
   - Proposal: counts stay in the footer archive and on the Stats page; they leave the header labels and the counters in year headings.

3. **A single scale for section headings.** (P1, M)
   - The same "section heading" role is drawn in some places as a 0.8rem `h2.kicker` and in others as a 3.4rem `.year-mark`; some pages have both (`Now.astro:43` and `:70`, `MediaItem.astro:186` and `:203`).
   - Proposal: define two levels (a section heading within the page, a heading within a tile) and use them everywhere. A single scale for h1 as well: today Band, post, entry and Links use four different values.

4. **Reduce tag pills and info pills.** (P1, S)
   - Post cards have three tag pills each (`Posts.astro:92`); in the post header the date, reading time and update date are separate pills (`Post.astro:94-97`).
   - Proposal: date and duration should be a single calm line, as on the home page. Tags should appear only at the end of the post.

5. **Extract repeated parts into components.** (P2, M)
   - Back link: `Post.astro:241-243` and `MediaItem.astro:231-233` are identical; other pages use a pill with a forward arrow or a button at the bottom.
   - Date + title + summary card: `.rel` (`Post.astro:154`), `.s-post` (`Search.astro:51`), `.nf-post` (`404.astro:30`).
   - Search field: `Search.astro:89-95` and `404.astro:43-49`.
   - Number tiles: `Stats.astro:142-146` and `Year.astro:103-108`.
   - Text tile: About, Privacy, Archive, Page and Post repeat the same five attributes and similar padding.

6. **Preserve the meaning of colors.** (P1, S)
   - Section colors are also used on pages that are not categories: Lists and 404 use the watching pink, Now uses the listening purple, Stats uses the reading green.
   - Proposal: pages that do not belong to a category should stay in a neutral tone or the site's accent color; color should only say "this is a film", "this is a book".

---

## 3. Stage B: Page-by-page redesign (P1–P2)

1. **Post page.** (P1, L)
   - The header is a separate tile, with a second tile under the cover; at 1280×800 the text only starts on the second screen.
   - Beside and at the end of the post there are four separately labeled boxes: "Author", "Tag", "Share", "Contents" (`Post.astro:107-142`).
   - A one-minute trial post is 3549 pixels on desktop and 3657 on mobile. After the side column ends, the right side stays empty throughout the comments.
   - On mobile the reading column narrows because the text sits inside a tile; the `#` link next to headings is always visible on mobile.
   - Proposal: header and cover should be a single piece, like the featured post on the home page. A single strip at the end of the post: tags, share and author. On mobile the text should run edge to edge without a tile frame.

2. **Posts list.** (P1, M)
   - The layout is unbalanced with three posts: a large card, a small card beside it, and a lone card below.
   - **Bug:** on mobile the cover of the first card does not fill the card; 312 pixels in a 348-pixel card, leaving a gap on the right.
   - The "Series" and "All tags" links are mixed into the tag cloud as if they were tags (`Posts.astro:74-76`). If there are no tags, the Series link disappears too.
   - Proposal: the newest post as a single card with a cover, as on the home page, the rest as title + date rows. Tags and series as two plain links beside the heading.

3. **Category page.** (P1, M)
   - The fan beside the heading repeats the covers of the first row right below it (`Media.astro:41,89-91`). On mobile the first cover only becomes visible at pixel 620.
   - Every card has a dotted "Film / Series" line; it carries information only in the mixed category.
   - Year headings are very large (3.4rem) and have a counter next to them.
   - Proposal: drop the fan, put the filters right under the heading, and let covers start on the first screen.

4. **Alignment in cover grids.** (P1, S)
   - When square album covers and 2:3 posters are mixed in the same grid, titles start at different alignments: Now, Year in review and list pages.
   - Proposal: the solution from the home page's mobile shelf. Every cover sits in the same 2:3 area, with square ones resting at the bottom.

5. **About.** (P1, M)
   - The header tile only says "About" and takes up 190 pixels. If the text is short, the bottom of the left column stays empty, because the side column is longer.
   - The accounts in the side column are also in the footer and the menu; the "Now" box repeats the home page and the Now page.
   - Proposal: as the site's "bio" page it should be the strongest page. The portrait and the first paragraph should sit in a single opening tile; then the text; accounts in one place.

6. **Links.** (P2, M)
   - The home page's old mobile design lives on here: there is a label above every row.
   - The second newest post is labeled "Previous post" (`Links.astro:42`); wrong.
   - Proposal: the page should speak the same language as the home page's mobile view, or be limited to accounts and manually added links only. The decision is yours: the two pages do the same job today.

7. **Stats and Year in review.** (P2, M)
   - The four number tiles at the top of Stats repeat the footer. Half of the "By year" tile is empty. The "Favorites / Total" row at the bottom is drawn in a different typeface.
   - Year in review is 3665 pixels; at the top a lone "3 posts" tile stands by itself.
   - Proposal: both pages should use the language of the year strip on the home page (a big number, proportional bars, numbers below).

8. **Search.** (P2, S)
   - The header tile pushes the search field down. The page is empty when there is no query.
   - `autofocus` opens the keyboard on its own on mobile (`Search.astro:29`).
   - Proposal: the search field should be at the very top of the page. When there is no query, the latest posts and tags should be visible.

9. **Now.** (P2, S)
   - When nothing is in progress, a plain sentence appears. A written introduction of the page is not visible. The "Latest post" row at the bottom repeats the home page.
   - Proposal: if the written introduction field is filled in, it should be at the very top. The empty state should show the next step.

10. **Subscribe.** (P2, S)
    - The same sentence is said three times: the header introduction, the form heading and the form description (`Subscribe.astro:30-31`).
    - Proposal: keep a single sentence. In its place, what the subscriber will get: the titles of the latest newsletters, the sending frequency.

11. **Entry page.** (P2, S)
    - The tidiest page on the site. Small jobs: the date sits above the heading like a label, the "Lists" label is unnecessary, the heading of the related entries section is "Recently added".

12. **Tags and Series.** (P1, S)
    - **Bug:** the style of the tag count is defined only in `Posts.astro:105`. On the Tags and Search pages the number sticks to the tag ("book1").
    - When the Series page is empty it says "No published posts yet."; the message is wrong.

---

## 4. Stage C: Possible additions (P2–P3)

Only what can be done with existing concepts, in line with the preference for a lean structure.

1. **A short "who am I" on the home page.** (P2, S) The profile tile today only has the tagline. A two-line introduction and, if there is one, the tile of the "Projects" category answer the visitor's first question on the home page.
2. **A single next step at the end of a post.** (P2, S) Today the previous post, related posts, subscribe and comments come one after another. A single "next post" list gets more clicks.
3. **Designed empty states.** (P2, S) Most empty states are a single sentence written with inline style (`Posts.astro:80`, `Media.astro:103`, `Lists.astro:27` and others). A shared empty-state part says what it is and where to go.
4. **Align share cards with the new language.** (P2, M) I did not look at the `/og` images. Since the home page has changed, it should be verified that they speak the same language.
5. **A light-theme tour of the inner pages.** (P2, S) I tried the light theme on the home page; not on the inner pages.
6. **Instant results for search.** (P3, M) ⌘K in the menu takes you to the search page today. A window that shows results without changing the page could be considered, but it would strain the 3 KB JS budget.

---

## 5. Stage D: Accessibility and small fixes (P1–P2)

- **Touch targets.** (P1, S) Those below 44 pixels:
  - tag pills: about 26 pixels (`global.css:761`)
  - filters (`:797`)
  - table of contents links (`Post.astro:274`)
  - Stats bars and sort links (`Stats.astro:156,187`)
  - "Reply" in comments

  The coarse-pointer rule (`global.css:699-707`) does not cover them.
- **Heading order.** (P1, S) The list page jumps from h1 to h3 (`List.astro:59`). The Lists page has no h2 at all.
- **Form errors.** (P1, S)
  - In the contact form the error is a single general warning; there is no marker per field (`Contact.astro:35-42`).
  - The error of the subscribe form in the footer only becomes visible when you go to the `/abonelik` page.
- **Broken or wrong states.** (P1, S)
  - The "Year in review" link in the footer goes to 404 when there is no content (`Base.astro:116`).
  - The disabled number tile in Year in review is still a focusable link (`Year.astro:48`).
  - About and free-form pages say "No entries yet." when empty (`About.astro:39`, `Page.astro:33`).
  - If the form is off and there are no links, the Contact page comes out empty.
- **Motion.** (P2, S) Things not tied to the reduced-motion preference: the arrow rotations in the menu (`global.css:485,489,574-575`), the press scalings (`:367,470`), the menu dot (`:306`).
- **Conveying meaning by color alone.** (P2, S) The description of the year bars in Stats is hidden from the screen reader; for a sighted user the only cue is color (`Stats.astro:49-50`).
- **Small things.** (P2, S)
  - The favorite mark is drawn in the dark theme's pink in the light theme too (`global.css:779`).
  - The top menu and the mobile menu have the same name (`Base.astro:220,269`).
  - Filters should have `aria-current="page"` instead of `aria-current="true"` (`Year.astro:95`).
  - Corner radius tokens exist, but the pages use eight different hand-written values.
  - The 48, 50 and 56rem breakpoints are too close to each other.
  - Stars per card draw 10 SVG paths; on a page of 60 entries that makes 600 paths.
  - The book edge shadow on the home page uses warm gray tones (`Home.astro:410`); it could be pulled to a cool gray.

---

## 6. Deliberately not proposed

- **A new color or type system.** The tokens are sound; the problem is the inconsistency of usage.
- **More motion.** The entrance animation and hover responses are enough; no new ones should be added.
- **Carousels.** For few items a grid is better; content does not stay off-screen.
- **A client framework on the visitor side.** The 3 KB JS budget should be kept.

---

## 7. Proposed order

| Order | Scope | Why first |
|---|---|---|
| 1 | Items 1–4 of Stage A: header tile, counts, section headings, pills | Changes 17 pages from one place; reduces the two design languages to one |
| 2 | The two bugs in Stage B (mobile cover gap, tag count) and the P1 items of Stage D | Small and visible |
| 3 | Post page | The most-read page; the most labels and repetition are here |
| 4 | Posts list, category page, cover alignment | They share the same list language |
| 5 | About and Links | The two pages closest to the "bio" purpose |
| 6 | Stats, Year in review, Search, Now, Subscribe | They are visited less |
| Afterwards | Stage C and the rest of Stage D | As real content and visit data arrive |

This order was derived with trial content. After the site goes live and real posts and entries are added, it should be reviewed again according to the most visited pages.
