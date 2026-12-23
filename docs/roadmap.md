# Ubio Blog roadmap

Review dated 13 December 2026. Code line numbers refer to `main` (6b824d4) as of that date.

## 0. Implementation status (13 December 2026, evening)

The code side of the six phases below has been implemented; it is in the working copy and has not been committed yet. Verification: `astro check` reports 0 errors and 0 warnings (only the deliberate `execCommand` hints), 184 unit tests and 47 end-to-end tests pass; the production build opened in the browser with no CSP violations, shut down cleanly on SIGTERM, and on a failed migration it took a pre-migration copy and exited with an error code.

### What you need to do (independent of code)

1. Make the server reachable only from Cloudflare: Cloudflare Tunnel, or an `ipAllowList` with Cloudflare IPs in Traefik.
2. Add the `site_giris` cookie to the Cloudflare cache rule as well ([operations.md](operations.md#cloudflare-setup-optional), step 5).
3. R2: a "delete after 45 days" rule for `trash/` in the media bucket; Bucket Lock plus "delete after 35 days" and `BACKUP_KEEP=0` on the backup bucket.
4. Turnstile keys (without them the forms are disabled in production), at least two passkeys, and external uptime monitoring for `/saglik`.
5. Confirm on GitHub that CI runs; make the deployment in Dokploy depend on CI passing.
6. On launch day: delete the test content, open the "Projeler" (Projects) category and the free-form pages if needed, submit the sitemap to Search Console, and enter the old site's URLs under **SEO → Yönlendirmeler** (SEO → Redirects).

### Deliberately done differently or not done

- **Astro's built-in CSP** was not used; instead the middleware computes the SHA-256 digests of inline scripts itself: the built-in feature adds style digests, which would have broken the inline `style` attributes on the site. The result is the same: no `unsafe-inline` in scripts.
- **A separate `requireAdmin()` in every admin API** was not added; instead the end-to-end test checks on every run that all `/api/yonetim` routes return 401 without a session (a newly added route is covered automatically). A shared `handler()` wrapper was added for error handling and body reading.
- **Subscriber tokens** are still stored in plain form: the unsubscribe link in every email is generated from this token, so it cannot be hashed. Instead, click counting on newsletter links was reduced to one per source per day (the counter cannot be inflated).
- **PostEditor** was not fully broken up; the riskiest part, merging after a save, was extracted into a pure function and tested, the calendar was moved to a separate file, and the record operations were split from `admin.ts` into `records.ts`.
- **Webmention** only receives; sending webmentions to other sites was not added (the module starts disabled).

## 1. Status summary

The project is far more mature than a personal site needs to be, in terms of features:

- **Visitor side:** posts, categories and records, lists, Şu sıralar (Now), İstatistik (Stats), Yıl özeti (Year in review), search, tags, series, RSS, comments, email newsletter, multiple languages, share cards.
- **Panel:** auto-saving editor, calendar, trash, version history, ⌘K, inbox, SEO module (at Rank Math level), Search Console, IndexNow, backups, activity log, passkeys.
- **Quality:** 155 unit tests pass, `astro check` reports 0 errors. The JS sent to the visitor is about 3 KB (gzip). The accessibility basics (skip link, focus rings, reduced motion) are in place.

**Notable gap:** this application is not yet live at ahmet.bio. The page that is live is a different version; its security headers are different and its last modified date is October. The local database also contains test content.

**Main conclusion:** before adding new features, three things add more value:

1. launching the site safely,
2. hardening operations against data loss and silent failures,
3. putting the "bio" purpose up front: who you are, what you do, and where to find you.

The panel work comes after that, and most of it consists of reusing parts of the existing structure.

### Priority and effort markers

| Marker | Meaning |
|---|---|
| **P0** | Must be done before launch |
| **P1** | In the first weeks after launch |
| **P2** | When its turn comes |
| **P3** | Optional idea |
| **S** | A few hours |
| **M** | About one day |
| **L** | A few days |

---

## 2. Phase 0: Launch (P0)

### 2.1 Security holes

1. **The server must be reachable only from Cloudflare.** (P0, S)
   - Today `middleware.ts:69-72` reads the client IP from the `cf-connecting-ip` or `x-forwarded-for` header and does not check who it came from. If the server's IP is directly reachable, anyone can spoof any IP they like.
   - With a spoofable IP, these protections become ineffective: the login rate limit, form and subscription limits, site password attempts (each attempt runs `scryptSync`, so it is also a CPU load), and spam source blocking.
   - Fix: use an `ipAllowList` with Cloudflare IP ranges in Traefik, or use Cloudflare Tunnel. In code, the `cf-connecting-ip` header should be trusted only when the connection comes from Cloudflare.

2. **On a password-protected site, pages can be served to everyone from cache.** (P0, S)
   - Once the visitor passes the password (`gate.ts:50`), the page returns with a `public, s-maxage=300` header (`middleware.ts:129-136`). The Cloudflare rule in [operations.md](operations.md#cloudflare-setup-optional) only excludes the `ab_oturum` cookie; so a protected page can be stored at the edge and shown to a visitor without the password.
   - The same applies to OG images (`og/[...path].ts:96`, 1 day) and RSS.
   - Fix: when the site is not open, `private, no-store` should be sent, and the `site_giris` cookie should also be added to the cache rule.

3. **Email login can be locked out for a day.** (P0, S)
   - The code quota (`auth.ts:114-122`: 10 per day, 5 per hour) is shared by everyone. If someone who knows the admin's email fills the quota, email login is impossible for 24 hours.
   - Fix: apply the quota per browser or per IP, raise the shared limit, and write to the activity log when the limit is reached.
   - Launch-day task: register at least two passkeys, for the phone and the computer.

4. **Turnstile keys must be mandatory in production.** (P0, S)
   - If both keys are empty, the forms only log a warning and accept every submission (`security.ts:43-47`).
   - Fix: in production, the forms should shut down when the keys are missing, and a red warning should appear under **Sistem → Entegrasyonlar** (System → Integrations). A timeout should also be added to the siteverify request (`security.ts:49`).

5. **The visitor body limit can be bypassed.** (P1, S)
   - The 64 KB limit only looks at the `Content-Length` header (`middleware.ts:76-79`). A chunked upload skips this check and is read into memory up to the adapter's 30 MB limit.
   - Fix: `Content-Length` should be required on POST requests without a session (411 if missing).

### 2.2 Operational assurance

6. **Graceful shutdown.** (P0, S)
   - There is no SIGTERM handler in the code and no init process in the Dockerfile. On every redeploy, a newsletter send or backup upload that is in progress gets cut off.
   - Fix: on SIGTERM, the timers should be stopped, the queue should be finished, `wal_checkpoint(TRUNCATE)` should be run and the connection closed. `tini` should be added to the image.

7. **Prove that backups actually work.** (P0, M)
   - A restore has never been tried. Open a test backup, run `PRAGMA integrity_check` and compare row counts.
   - An email should go out if a backup cannot be taken or the latest backup is older than 26 hours. SEO alerts already go out by email (`seo-report.ts`), so the same path can be used.
   - The backup bucket can be deleted with the application's own key (`backup.ts:90-101`). Use a bucket lock and a lifecycle rule in R2; the rule, not the application, should delete old backups.
   - The images (R2) have no backup at all and deletions are permanent. A deleted image should first be moved to the `trash/` prefix (with a lifecycle of more than 30 days). Optionally, a nightly copy to another provider can be made.
   - A snapshot should be taken with `VACUUM INTO` before migrations.

8. **Continuous integration (CI).** (P0, S)
   - The repository has no CI; deployments go out without being tested.
   - Fix: use GitHub Actions to run `pnpm test`, `astro check` and `pnpm test:e2e` on every push; make the Dokploy deployment depend on this step.
   - `baseUrl` in `tsconfig.json:8` is deprecated in TypeScript 6 and plain `tsc` stops because of it; it should be removed. `"check": "astro check"` should be added to `package.json`.

9. **External monitoring.** (P0, S)
   - An uptime check should be set up for `/saglik`.
   - The health check currently only runs `select 1`. A small write test to disk and "when was the last backup taken" information should be added.

### 2.3 Launch-day checklist

- Delete the test posts and records; start with real content. So that the home page does not look empty, have at least 3 posts and a few records in each category.
- Cloudflare: set up the cache rule (together with the addition in item 2), Turnstile, the R2 domain, image transformations and Email Service.
- If there are URLs left over from the old site, enter them as 301s under **SEO → Yönlendirmeler**.
- Complete the Search Console verification and submit the sitemap.
- The TMDB terms require the site to carry the note "this product uses the TMDB API but is not endorsed by TMDB". Today there is only a bare "TMDB" text (`MediaItem.astro:166`); the note should be added to the footer or the Privacy page.
- In the Dockerfile, only `/data` should be chowned instead of `chown -R node:node /app`. The base image version should be pinned and a `packageManager` field should be added to `package.json`.

---

## 3. Phase 1: Bugs found (P0–P1)

All verified in the code.

| # | Bug | Where | Impact | Fix | Effort |
|---|---|---|---|---|---|
| 1 | Image cleanup does not see some usages | `images.ts:127-150` | Sistem → "Kullanılmayan görselleri temizle" (System → "Clean up unused images") can delete images used in: pending autosaves (`post_autosaves`), sent newsletters (`newsletter_issues.body`), post templates (settings). Images in sent emails break. | The three sources should be added to `usedImageIds` | S |
| 2 | IndexNow is not notified when a scheduled post goes live | `newsletter.ts:542,558` | The notification only goes out for posts with "Abonelere duyur" (Announce to subscribers) turned on; this setting is off by default | The go-live check should be moved to an independent timer in `posts.ts` | S |
| 3 | An image deletion error makes a successful save look like a failure | `admin.ts:185,449,520,576`, `site.astro:80-83` | If R2 fails momentarily, 500 is returned even though the record was saved, and the editor shows a false "conflict" (409) on the next save | The `releaseImage` error should be caught and only logged; the cleanup sweep removes the leftovers anyway | S |
| 4 | Custom links do not appear on the home page | `Home.astro:105` | If there is even one social account, links such as Podcast or Store never appear on the home page. Since the home page is a link-in-bio on mobile, this directly affects the purpose. `/baglantilar` is also missing from the mobile menu (`Base.astro:108`). | Other links should be shown as `.row-link` rows under the social icons (the styles already exist) | S |
| 5 | The "Automatic" choice for home page tiles does not work | `site.astro:124-125`, `Home.astro:67-68` | If only the third tile is chosen, a single large tile appears | All three slots should be stored, including empty ones; empty slots should be filled automatically | S |
| 6 | The year tile can lead to a 404 | `Home.astro:51` | When there is no content, the tile links to this year, but that year's summary page returns 404 | The tile should be hidden if `activeYears` is empty | S |
| 7 | The newsletter can go out twice or not at all | `newsletter.ts:478-523, 556-566` | If the process is cut between sending and the "sent" mark, the same person gets it a second time. If it crashes after the post is marked but before sending starts, the announcement never goes out. | Send rows should be claimed atomically (`UPDATE … RETURNING` with a lease time); marking and starting the send should be done in a single transaction | M |
| 8 | A long translation can hit Cloudflare's 100-second limit | `yz.ts:16`, `ai.ts:35-48` | The translation of a long post can end with a 524 error. Even if the client cancels, the request keeps running and continues to be billed. | The response should be sent as a stream; `request.signal` should be passed to the `.stream()` call | M |
| 9 | The 404 log can grow without limit within a day | `redirects.ts:140-162` | The 2000-row limit is applied once a day | A daily new-row limit should be added, as in `traffic.ts` | S |
| 10 | Error handling is missing in some APIs | `kayit.ts:55`, `sistem.ts:33-36`, `kategori.ts:31-35`, `gorsel.ts:12` | Some errors return a bare 500; `kayit.ts:13` reports a deletion error as "could not be saved" | Solved together with the shared `handler()` in Phase 5 | S |

---

## 4. Phase 2: Strengthening the purpose of the site (P1)

Today the home page says "what I write, watch, read, listen to". On a bio site, though, the visitor's first question is "who is this person, what do they do?". This phase proceeds with existing concepts, without adding a new schema.

1. **Projects / Work.** (P1, S)
   - The no-code route: open a "Projeler" (Projects) category with the review module turned off. A category already carries a title, cover, note, external link and free-form extra info rows (Role, Technology, Year), and it can be chosen as a home page tile.
   - Small adjustments needed: in a category with reviews turned off, a counter phrase suited to the category instead of "N records" (`Media.astro:87`), and grouping by year being optional.

2. **Free-form pages.** (P1, M)
   - Today the `pages` table is used only with the keys `about` and `privacy`.
   - With "Sayfa ekle" (Add page) in the panel (title, URL, Markdown), pages such as `/uses` and `/ozgecmis` can be created. Adding to the menu can already be done through the extra links under Site → Düzen (Site → Layout).

3. **A written intro for the Şu sıralar (Now) page.** (P1, S)
   - `Now.astro` consists entirely of records. The real purpose of a /now page is to answer the question "what am I focusing on right now".
   - A single Markdown field and a "last updated" date are enough.

4. **Make the home page feel alive.** (P1, S)
   - The category tiles show the last finished item (`content.ts:147`, default `done`).
   - A record with the "currently" status should be shown first ("Currently reading"); if there is none, the last finished one. That also makes the `/simdi` page visible; today it can only be reached from the footer and the mobile menu.

5. **Newsletter archive.** (P1, M)
   - Sent newsletters and weekly digests cannot be read on the site.
   - A `/bulten` archive shows a visitor who is considering subscribing what they would get, and also produces content that will be indexed.

6. **Series page.** (P2, S)
   - Series today only appear in the box inside the post (`Post.astro:111`).
   - A `/yazilar/seriler` index and one page per series can be added.

7. **Per-category RSS.** (P2, S)
   - Today there is a single `/kayitlar.xml` feed. For someone who only wants to follow the books, `/<kategori>/rss.xml` can be added.

8. **Lists and tags in search.** (P2, S)
   - `Search.astro:19` only searches posts and records.

9. **Webmention.** (P3, M)
   - `rel="me"` is already there. Incoming webmentions can be routed into the existing approved-comment flow; no external script is needed.
   - It can be done if opening up to the IndieWeb community is wanted.

---

## 5. Phase 3: Accessibility, performance and language (P1–P2)

### 5.1 Accessibility

- **Link tiles.** The home page tiles are links in their entirety (`Home.astro:110-118, 126-144, 169-183, 185-192`). A screen reader reads the title, summary, date and tags as one long link name. The `.card-link` pattern (stretched link) in `Posts.astro:84` should be used here too. (P1, S)
- **Conveying information by color alone.** The indicator on the year tile has only a colored dot and a number (`Home.astro:178`); this violates WCAG 1.4.1. A short, visible label should be added. (P1, S)
- **Motion.** Some hover animations are not tied to the reduced motion preference: `global.css:647-648, 746-748, 836, 844`, `Home.astro:346-347, 369-370`, `Post.astro:302-303`. (P1, S)
- **Contrast.** The note box heading is 4.17:1 (`global.css:826,830`) and the subscription field's placeholder is 4.35:1 (`Subscribe.astro:28,45`); both are below the AA threshold. (P1, S)
- **Small items:**
  - On a card without a cover, the title is read twice (`MediaCard.astro:26`); `aria-hidden` should be added to the placeholder.
  - The "Copied" notification is not announced to the screen reader (`fx.ts:134,162`); `aria-live` should be added.

### 5.2 Performance

- **Preconnect to the image domain.** The largest images (LCP) come from a separate domain; a `<link rel="preconnect">` should be added to `Base.astro`. (P1, S)
- **Speculation rules.** Cross-page view transitions are already on. If moderate prefetching is added for same-site links, navigation becomes instant. The counter script must not count during `document.prerendering`, otherwise the statistics get inflated. (P1, S)
- **Fallback font metrics.** The page shifts while the wide Mona Sans loads. A local fallback `@font-face` with `size-adjust` and `ascent-override` fixes this shift (CLS). (P2, S)
- **Home page queries.** On every load, the home page loads all posts with their bodies three times (`Home.astro:27`, `content.ts:172,181`). The result should be computed once per request. (P2, S)
- **Settings reads.** On every call, `getSettings()` reads the entire settings table, including the large JSON values in it; it is called from 48 places. An in-memory cache that is emptied on write is enough. (P2, S)
- **Turkish letter subset.** This font file is preloaded only on Turkish pages. If the site name contains ğ, ş, ı, the heading may flicker on English pages. (P3, S)

### 5.3 Language

- **Plural forms.** In English, "1 entries" and "1 posts" appear. `Media.astro:87,93`, `Posts.astro:62`, `Lists.astro:38`, `List.astro:33,47`, `Tags.astro:28`, `Stats.astro:67`, `SocialList.astro:23` should be converted to ICU plural format; `searchCount` is already in this format. It will be added from the panel, and the plural rules are also needed for languages with complex plurals. (P1, S)
- **Right-to-left languages.** About 14 CSS properties use physical direction (left/right). This is only needed if a right-to-left language will be added. (P3, S)
- **Small items:** unformatted numbers (`Home.astro:87`, `Year.astro:49`), the hard-coded "Ahmet" in `Links.astro:19`, and the Turkish-only 413/410 texts (`middleware.ts:78,104`).

---

## 6. Phase 4: Panel workflows (P2)

What already exists should not be rebuilt: scheduling, calendar, trash, bulk operations, templates, versions, navigation with j/k, ⌘K, undo notifications, import, share target.

1. **Reversible deletion for records.** (P1, M)
   - Records are deleted permanently (`MediaEditor.tsx:514`, `admin.ts:513-577`) but they carry written notes and reviews.
   - The `deletedAt` and "Geri al" (Undo) notification pattern used in posts should be applied to records as well.
   - A simpler option: delay the deletion by 10 seconds and show an undo notification.

2. **An editor for the newsletter, About and Privacy.** (P2, M)
   - Today these three are plain text boxes (`bulten/[id].astro:98`, `site.astro:513,542`).
   - The newsletter has no unsaved-changes warning, the preview only shows the last save, and there is no way to insert images and links.
   - A thin `MarkdownField` island wrapping `MarkdownPane` (without the SEO and AI parts) solves all three at once.

3. **Scheduling the newsletter for a later time.** (P2, S)
   - `sendAt` should be added to the send field; `newsletterTick` already schedules the weekly digest.

4. **The share target should be smarter.** (P2, S)
   - Every unrecognized link goes to a movie search (`share.ts:33`).
   - A non-media link should open as an idea draft with that link in its body (`createIdea`).

5. **Calendar on touch screens.** (P2, S)
   - Rescheduling in the calendar works only with HTML5 drag and drop (`PostList.tsx:766-778`) and this does not work on a phone.
   - A date picker should be added for "Tarihi değiştir" (Change date).

6. **Shared keyboard and unsaved-changes warning.** (P2, S)
   - There is no keyboard navigation in the records library; the code in the post list should be extracted into a `useListKeys` hook and used there as well.
   - The unsaved-changes warning exists only in `site.astro`; a general warning covering all forms should be added.

7. **AI.** (P2, S–M)
   - **Existing:** translation, suggestions and rewriting with Opus 5.5. The implementation is solid: structured output, an explicit effort level, error mapping.
   - **It should be possible to turn it on and off as a module.** Today it depends only on an environment variable. It should be added to **Modüller** (Modules) and there should be a "Dene" (Try) button under Sistem → Entegrasyonlar.
   - **Alt text generation.** It can be offered as "fill in the missing ones" in the image dialog and under SEO → Toplu düzenleme → Görseller (SEO → Bulk edit → Images). The site crawl already reports missing alt text.
   - **Translating the record note.** The infrastructure (`translateDraft`) is ready. Since the other-language page of a record whose note is in only one language does not get indexed, translation increases the number of pages that will be indexed.
   - **Not recommended:** AI moderation of comments. It sends visitor data to a third party, requires changing the KVKK text, and Turnstile and the word filter are already enough.

---

## 7. Phase 5: Code health (P2, ongoing)

These prevent bugs and inconsistencies from recurring. Mechanical, low-risk work.

1. **A shared `api()` helper for the panel.** (M)
   - `res.json().catch(() => ({}))` is repeated in 27 places and the same JSON headers in 32.
   - `MediaEditor.tsx:114` shows "Unexpected token '<'" on a 5xx HTML page. On network errors the browser's English text also appears ("Load failed", for example `Inbox.tsx:158`).
   - `components/admin/api.ts` should turn these errors into Turkish messages and map 401 to the session message.

2. **A single error class on the server and a `handler()` wrapper.** (M)
   - There are 12 separate user-error classes (FormError, CategoryError…), each converted to 400 by hand in every route. There are 6 copies of `idOf` and 19 copies of `request.json().catch`.
   - Suggested structure: a single `UserError(msg, status)` and a `handler()` in `lib/server/http.ts`. There is no need to add a schema library.

3. **Split `admin.ts`.** (S)
   - In the 750-line file, posts, records, pages, links and versions are together.
   - The post-related parts should be moved to `posts.ts`; the rest should be split into `records.ts`, `pages.ts` and `errors.ts`.

4. **`PostEditor.tsx` (1250 lines, 38 `useState`).** (M)
   - The save, merge and autosave logic should be moved into a `usePostPersistence` hook.
   - The snapshot merge (roughly lines 316-337) should be turned into a pure function and tested in `editor.test.ts`.
   - The calendar (`PostList.tsx:741-871`) should be moved to a separate file.

5. **A single notification pattern.** (S)
   - Today there are 13 separate `<Toaster>`s, 3 separate sessionStorage keys and `?kaydedildi` (`?saved`) strips.
   - A single Toaster in `Admin.astro` and a `flash(text, undo?)` helper are enough.

6. **Missing tests.** (M–L)
   - Login: request/verify code, passkey, session lifetime.
   - Subscription: subscribe, confirm, unsubscribe, one-click unsubscribe (RFC 8058).
   - Language routing: `resolveLocalePath` and the `/en` rewrites.
   - Restoring a backup.
   - Cache headers on a password-protected site.
   - XSS in the post body.

7. **A separate authorization check in every API.** (S)
   - 31 admin APIs rely only on the prefix check in the middleware.
   - For defense in depth, `requireAdmin()` should be added at the start of each one.

---

## 8. Phase 6: Security hardening and data retention (P2)

- **Remove `unsafe-inline` from the CSP.** (M) Switch to Astro 7's hash-based `security.csp` setting. Today's XSS surface is small (comments are escaped, Markdown is sanitized), but the CSP currently provides no protection on this front.
- **The passkey challenge should be server-side and single-use.** (S) Today it works statelessly with a signed cookie (`auth.ts:162-170`). Since the counter is always 0 on synced passkeys, it can be replayed within 5 minutes.
- **Subscriber tokens.** (S) Stored in plain text and never renewed (`newsletter.ts:102,108`). Because `/api/eb/:id` uses a sequential ID, click counts can be inflated.
- **Internal network check.** (S) `isPrivateAddress` (`seo-rules.ts:84-96`) misses hexadecimal IPv4-mapped addresses and the `64:ff9b::/96` and `198.18/15` ranges. The risk is low because the addresses are entered by the admin.
- **Data retention.** (S)
  - Commenter emails, IP digests, messages, spam and `newsletter_deliveries` are kept indefinitely.
  - A period consistent with the KVKK text should be set (for example, spam 30 days, delivery records 1 year).
  - Retention periods already exist for views, clicks and the activity log.
- **Logging.** (P3, S)
  - Today plain `console.*` is used.
  - Uncaught errors (`unhandledRejection`) should be written to the log. Instead of a heavy error-tracking service, a daily summary email to the admin when the same error repeats is enough.

---

## 9. Deliberately not recommended

In line with the preference for a lean structure, the following were left out of this roadmap:

- **Multiple users, roles or an author system.** It is a single-person site.
- **Moving to Postgres.** SQLite with WAL is the right choice at this scale. The migration system and backups are already built on it.
- **React or heavy client code on the visitor site.** The 3 KB JS budget should be preserved.
- **AI moderation of comments, a chatbot or "ask the post".** It brings a privacy burden and contributes little to the purpose.
- **A detailed project, CV or portfolio schema.** It can be done with the existing category and free-form page concepts.

---

## 10. Suggested order

| Period | Scope |
|---|---|
| Week 1 | All of Phase 0 and items 1–6 of Phase 1. Launch. |
| Week 2 | The remaining items of Phase 1 (newsletter reliability, streamed translation). Items 1–4 of Phase 2 (projects, free-form pages, /now intro, live home page). |
| Weeks 3–4 | The P1 items of Phase 3 (accessibility, preconnect, speculation rules, plural forms). Reversible deletion for records. Newsletter archive. |
| Afterwards | Phases 4 and 5 as needed. Phase 6 in small pieces once a month. |

After launch, the roadmap needs to be reprioritized with real data. The metrics to watch:

- impressions and clicks in Search Console,
- subscriber count and confirmation rate,
- the most-clicked links,
- real-user speed (LCP, CLS).

---

## 11. Phase 7: Panel settings and configuration (review of 16 December 2026)

A review of what can be set from the panel (Site, Modules, Languages, Links, System, Security). Code line numbers refer to `main` (016aaf0), the state before this phase.

**Status (16 December 2026): all 14 items are implemented**, on both targets. The texts below describe what was missing. Differences from the plan: the sign-in email for a new device already existed, so item 12 is only the session length; images are still not part of the backup (item 2); services that need an account (Bluesky, Mastodon, IGDB, Last.fm) have been tested with simulated answers, not with real accounts.

The panel is strong on content, SEO and sign-in. The gap is in setup and operations: much of what a self-hoster has to configure is reachable only through environment variables or not at all. The items in section 9 still stand and are not repeated here.

### 11.1 First

1. **Integration keys in the panel.** (P1, M)
   - Today only storage, the image engine, email and bot protection can be set from System → Integrations (`providers.ts:136, 192, 228`). The AI keys, TMDB, Spotify, YouTube, Search Console, PageSpeed, Cloudflare Web Analytics and the backup bucket are read only from environment variables; the development install shows "Environment variables 2/43".
   - On Cloudflare, changing a variable means a new deployment, so this matters most there.
   - Fix: store these keys the way the S3 secret and the SMTP password are stored (`encryptSecret`, `providers.ts:27`), with the same "environment variable wins" rule and the existing "Test" button.
   - The help texts on the System page name one host: "Dokploy → Environment" and "Dokploy → Logs" (`system.astro:272, 359`). They should name no host, or follow the target (Docker, Cloudflare).

2. **Finish backups.** (P1, M–L)
   - Backups go only to an S3-compatible bucket; without one there is no automatic backup. Restoring is done by hand on Node (the Cloudflare target restores only into an empty database, `platform/cloudflare/backups.ts:44`). Images are not in the backup. The number kept is set only by `BACKUP_KEEP` (`backup.ts:19`).
   - Fix, in this order: a "keep the last N" setting in the panel; a backup to a local folder for installs without a bucket; restore from the panel (upload or pick a listed backup, take a snapshot first, ask for confirmation again).

3. **Update notice.** (P1, S)
   - System → Server shows the running version and commit (`system.astro:401`) but not whether a newer release exists.
   - Fix: a daily job in `schedule.ts` that reads the latest GitHub release, an entry in `adminAlerts` (`alerts.ts:25`) and a switch to turn the check off. Only the version is requested; nothing about the site is sent.

4. **Import posts.** (P1, M)
   - Import covers only Letterboxd and Goodreads entries (`importer.ts:158`). Posts cannot be brought in from anywhere, and the zip from System → "Download content" cannot be read back.
   - Fix: a Markdown folder or zip with front matter first (this also closes the export → import loop), then the WordPress (WXR) and Ghost (JSON) exports. Old addresses go to **SEO → Redirects** automatically.

5. **Appearance options.** (P2, S–M)
   - The accent is one of five preset colours (`site-settings.ts:58`); the maintenance page already takes a custom colour (`maintenance.ts:33`), the site does not.
   - There is no custom CSS field.
   - The table of contents, related posts, share buttons and reading time on the post page cannot be turned off.
   - Fix: a custom accent with a contrast check, a "Custom CSS" field under Appearance → Theme (served as a stylesheet from the site's own address, so the CSP does not change), and four switches under Site → Publishing.

### 11.2 Later

| # | Area | Today | To add | Priority |
|---|---|---|---|---|
| 6 | Statistics | Only address and day are stored; the referrer is counted only when it is an AI assistant (`api/olay.ts:19`) | Referring domain per day (the domain only, no visitor data), and site searches with the ones that found nothing | P2, M |
| 7 | Comments | Open or closed per post (`content.ts:120`); not in the module list (`modules.ts:8`) | A Comments module that turns them off for the whole site; the comment settings move from Site to the module | P2, S |
| 8 | Newsletter | Double opt-in, CSV import, archive | A welcome email after confirmation, with its text editable per language | P2, S |
| 9 | Syndication | Share buttons; Webmention only receives (section 0) | Post to Bluesky and Mastodon on publishing (per-post switch, like "Announce to subscribers"); send webmentions | P2, M |
| 10 | Outside connections | None | Webhooks for publish, comment and subscriber events; an API key for adding posts and entries from scripts | P3, M |
| 11 | Content sources | TMDB, Open Library, Spotify, YouTube (`sources.ts:274`); the "other" kind has none | A games source (the empty state of Categories suggests "Games"); automatic sync from a Letterboxd or Last.fm feed | P3, M |
| 12 | Security | Passkeys, recovery codes, sessions, activity log | An email on sign-in from a new device; a choice of session length (fixed at 30 days, 7 idle: `auth.ts:42-44`) | P2, S |
| 13 | Retention periods | Fixed in code: spam 30 days, IP digests and delivery records 365 (`retention.ts:12-14`), counters 400 (`traffic.ts:15`), activity log 180 (`audit.ts:73`) | Settings in the panel; the Privacy page draft reads the same values | P3, S |
| 14 | Links | Order, hiding, clicks, follower counts | A QR code for the Links page; a first and last day for a link | P3, S |

### 11.3 Suggested order

Item 1 first: the storage for secrets is already there and it removes the most friction on both targets. Then 3 (small), 2 and 4. Item 5 and section 11.2 as needed.
