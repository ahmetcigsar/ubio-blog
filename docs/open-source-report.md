# Ubio Blog: open-source product report

> The project had a working name when this report was written; it was renamed to Ubio Blog on 15 December 2026.

Review dated 14 December 2026 (`main`, 9755847). Question: this project will become an open-source product that anyone can set up and use to reflect their own social media persona and personal brand; what should be added or improved, technically and feature-wise?

Priority and effort markers: **P0** before publishing, **P1** in the first release, **P2** in later releases, **P3** optional; **S** a few hours, **M** about a day, **L** a few days, **XL** more than a week.

## 1. Conclusion

Feature-wise, the project is ahead of most similar open-source personal site tools: posts, rated entries, lists, a link-in-bio home page, a newsletter, comments, an SEO module, share cards, passkeys, backups, 231 tests and CI. What is missing is not features but **the ability for someone else to set it up**. As it stands, the project is written for one person, one language and one infrastructure provider:

1. **Hard-wired to one person.** The author's own domain appears 48 times in 31 files; one of them is a security setting fixed at build time (`astro.config.mjs`).
2. **Dependent on Cloudflare.** Storage, image resizing, email, bot protection and the visitor IP are all tied to Cloudflare. Someone without a Cloudflare account cannot upload images in production and cannot make their first login. The fix is not to rip Cloudflare out but to make it optional: defaults that need no account, and Cloudflare options that can be switched on from the panel.
3. **Hard-wired to Turkish and Turkey.** The default language is fixed in code, the panel is Turkish only, the time zone is `Europe/Istanbul` in 22 files, and the privacy text is based on KVKK (the Turkish data protection law).
4. **The repository is not ready to be open source.** There is no license file, no contributing guide and no English documentation; the project has no name of its own.

The order I recommend: first the blockers in section 2, then the setup experience, then customization. New features (section 5) should come after these; every feature added today multiplies the assumptions that will have to be removed.

## 2. Before publishing: blockers (P0)

### 2.1 Values hard-wired to one person

> **Status (14 December 2026): the first two rows of the table are fixed.**
> - The origin check now runs in middleware against the runtime `SITE_URL` (`src/lib/server/origin.ts`); Astro's built-in check, which was tied to the domain at build time, has been turned off. No hard-coded domain is left in `astro.config.mjs`: if `SITE_URL` is defined during the build, it is read from there.
> - In production, if `SITE_URL` is missing or invalid, the server stops at startup with a clear error.
> - The site's own domain is now written in place of the author's domain where that appeared in the panel, in email subjects, in the passkey name and in the app manifest.
> - Tested: built without giving a site domain, then ran in production mode under a different domain. A form coming from the site's own origin and its `www` counterpart was accepted; forms from another site, from a `localhost` origin and those marked `cross-site` got 403.
> - **Name:** if none is entered, the site's domain is used (`siteName()`); the author's name is no longer the default.
> - **Database and backup:** the default file is `site.db`, backups are `site-<date>.db.gz`. An installation that has a database under the previous name next to it keeps opening it; backups with the old name are listed.
> - **Cookies:** the `ab_*` names became `panel_*`. Sessions opened under the old name and the recognised-browser cookie are still read.
> - **Other:** the browser identifiers in outbound requests and the passkey user ID carry names independent of the project.
> - **Deliberately left:** the email address in the commit history (rewriting history and force-pushing would be required; the decision is yours), the package name and the repository link on the System page (these will change once a project name is chosen).

| What | Where | Effect | Fix | Effort |
|---|---|---|---|---|
| Allowed domains: the author's domain, with and without `www` | `astro.config.mjs` (`site`, `security.allowedDomains`) | Fixed at build time. Tested: on another domain, current browsers can submit forms thanks to the `Sec-Fetch-Site` header; clients that do not send this header (access over plain HTTP, old browsers, scripts) get 403 | The value should be read from `SITE_URL`; it must be resolved at runtime for the prebuilt image | S |
| If `SITE_URL` is missing in production, the author's domain | `env.ts:16` | For someone who forgets the setting, canonical, sitemap and email links point to your site | It should be required in production; if missing, an error at startup | S |
| If there is no name, the author's name | 18 files (`content.ts:257`, `privacy.ts`, `Links.astro`…) | A new installation opens with the author's name | It should be asked during setup (see 3) | S |
| Database and backup file names, cookie `ab_oturum` | `env.ts`, `Dockerfile`, `backup.ts` | Harmless, but they carry the author's name; they should carry the product name | Change to the new name; keep reading the old name | S |
| The author's email address in the commit history | 83 commits | When the repository becomes public, the address becomes public too | Your decision: squash the history to a single commit or leave it as it is | S |

### 2.2 Cloudflare: from requirement to option

> **Status (14 December 2026, `cloudflare-istege-bagli` branch): implemented.** Local disk is the valid store in production, sizes are produced with `sharp`, email is generic SMTP, providers are chosen under **Sistem → Entegrasyonlar** (System → Integrations), keys are stored encrypted, files are moved when the store changes, and the first login without email is done with a setup link. The built site was tested in production mode without any Cloudflare setting (setup login, image upload and serving, forms). It was not tested against a real S3 store or a real SMTP server.
>
> Two things changed in this section during implementation:
> - **No new setting was needed for the visitor IP.** `client-ip.ts` already trusts the Cloudflare header only if the request came from Cloudflare's addresses; when Cloudflare is absent, it uses the local proxy's `X-Forwarded-For` header or the connecting address. The `TRUSTED_PROXY` suggestion below is no longer valid.
> - **The default for bot protection stayed "forms closed".** Instead of opening the forms unprotected when no choice has been made, the mode without Turnstile is chosen deliberately from the panel.

Today, working in production requires a Cloudflare account, a domain in that account, R2, image transformation, Email Service and Turnstile. The suggestion is not to rip out the Cloudflare code: every part should have a default that needs no account, and Cloudflare should remain as an option switched on from the panel. The AI providers work this way today (chosen from the panel; if there is no key, it falls back to the next one).

| Part | Today | Default (no account needed) | Option switched on from the panel | Effort |
|---|---|---|---|---|
| Storage | Endpoint fixed as `<account>.r2.cloudflarestorage.com` (`storage.ts:17`); local disk only in development mode (`storage.ts:11`) | The server's disk (`/data/media`) | R2 or any S3-compatible store (endpoint configurable: Backblaze, MinIO, AWS) | M |
| Image sizes | AVIF/WebP requested from the `/cdn-cgi/image/` address (`storage.ts:79`, `images.ts:48-59`) | Generated on the server (`sharp`) | Cloudflare image transformation | M |
| Email | SMTP server fixed as `smtp.mx.cloudflare.net` (`email.ts:15-20`) | Generic SMTP (server, port, user, password) | Cloudflare Email Service: a preset for the same SMTP | S |
| Bot protection | If there is no key, forms are closed in production | Honeypot field and rate limit (both exist) | Turnstile | S |
| Analytics | Already optional | The site's own cookieless counter | Cloudflare Web Analytics | none |

**Placement.** Not a separate "Cloudflare module", but a per-part choice under **Sistem → Entegrasyonlar**: someone should be able to use only R2 and send email from elsewhere. Today's "Dene" (Try) button stays next to each choice.

**The four pieces of work this approach brings:**

1. **The defaults still have to be written.** (M) Local disk and `sharp` are essential for the site to work with Cloudflare off. The amount of work is roughly the same as ripping it out; the difference is that no code is deleted and today's installation keeps working as it is.
2. **The first login cannot depend on the panel.** (S) If email is going to be configured from the panel, it must be possible to enter the panel without an email code. While no passkey is registered, a one-time setup link is written to the server log.
3. **Keys go into the database.** (M) The R2 and email keys are in environment variables today. Those entered from the panel are written to SQLite and also end up inside backups; they should be stored encrypted with `APP_SECRET`, and after being entered once in the panel only the last four characters should be shown. If the environment variable is defined, it takes precedence and the field in the panel appears locked: for today's installations and for those who do not want to keep the key in the database.
4. **If the storage changes later, the files must be moved.** (M) If R2 is switched on while images are on disk, the old ones must not break. The simplest solution is a "move the files" background job that runs when the choice is changed; until the job finishes, the old store continues to be read. The structure needed for long jobs is ready in the SEO module (`seo-jobs.ts`).

**The only setting that should not be in the panel:** the header from which the visitor IP is read. Today it is written around `cf-connecting-ip`; it should be configurable (`TRUSTED_PROXY`: cloudflare, x-forwarded-for, none) but as an environment variable. If chosen wrongly, rate limits and login protection silently become ineffective; only the person who sets up the server can know the right one. (S)

When this section is done, the project runs on any VPS with a single container and no external account; someone who uses Cloudflare gets the same setup as today with a few choices from the panel. This is the single biggest gain for open source.

### 2.3 Language and region

1. **Default language.** (L) `DEFAULT_LOCALE = 'tr'` is fixed in code and used 155 times in 40 files; the content of the default language is in the table's own column, the others in the `i18n` JSON. The page files are also named in Turkish (`src/pages/yazilar`, `hakkimda`…), and other languages are rewritten onto these paths. Someone who wants an English site has to live with `/en/posts` today.
   - Suggestion: the default language should be chosen during setup. The data model does not have to change (the rule "the text of the default language is in the column" is kept); what has to change is turning the constant into a setting and moving the page files to language-independent names.
   - This is the riskiest item in the report; the routing tests (`tests/routing.test.ts`) provide a safety net.
2. **Panel language.** (XL) In the panel's 63 components the texts are embedded in Turkish; there is no translation layer. The panel addresses are also Turkish (`/yonetim/yazilar`; 547 uses in 107 files).
   - Suggestion: in the first release, move the texts out into `locales/admin.<code>.json` files, as on the visitor side, and add English. For the addresses, an `/admin` alias is enough; renaming the files inside is not necessary.
   - User-facing error messages (the `UserError` texts on the server) should also be moved to the same files.
3. **Time zone.** (M) `Europe/Istanbul` is fixed in 22 files and `+03:00` in 9 files. Daily counters, the year summary, scheduled posts and the weekly newsletter work according to it. Suggestion: a single `siteTimeZone()` helper and a setting under **Site → Kimlik** (Site → Identity).
   > **Status (14 December 2026): implemented.** All day and time calculations go through the helpers in `src/lib/time.ts`; the zone is chosen under **Site → Kimlik → Saat dilimi** (Site → Identity → Time zone). Zones that observe daylight saving time are supported (date fields and the weekly digest also work on local time in the transition week).
   > - When nothing is chosen, the default is `Europe/Istanbul`; like the default language, this is a value that should be asked during setup (see section 3, setup wizard).
   > - Changing the zone does not change the days of past counters: the counters store the day as text.
   > - Some daily breakdowns in the panel summary compute the day inside SQL and use the zone's current offset; in a zone that observes daylight saving time, records near midnight on the transition day may be counted toward the neighbouring day.
4. **Privacy text.** (S) The draft, including its English version, refers to KVKK (`privacy.ts`). Suggestion: a country-independent draft and optional KVKK/GDPR addenda.
5. **Date format.** (S) `en-GB` is fixed for English (`locale.ts`); when adding a language, the region should be selectable.

### 2.4 Repository and license

- **License.** (S) There is no `LICENSE`; a repository without a license legally means "cannot be used". The choice is yours: MIT (the most permissive), AGPL (if you want hosted derivatives to stay open too).
- **Project name.** (S) The repository, package and image name contains the author's name. The product should have a name independent of the person.
- **Documentation.** (M) The README is in Turkish and written like the operating notes of a single site. What is needed: an English README (what it is, screenshots, five-minute setup), separate setup and configuration documents, `CONTRIBUTING`, `SECURITY`, `CHANGELOG`, and issue and PR templates. Code comments can stay in Turkish; if outside contributions are expected, switching to English in new code should be considered.
- **Third-party terms.** (S) Fonts are OFL, icons are CC0; no problem. TMDB requires every site that uses it to show an attribution notice; this should appear automatically when the source is connected.
- **Versioning.** (S) The version is `0.0.1`. Tagged releases, a changelog and a promise that "migrations are backward compatible" are needed; the automatic migration at startup and the pre-migration backup already support this.

## 3. Setup experience (P1)

Goal: someone who knows Docker should have their own site up in five minutes.

1. **Prebuilt image and `compose.yaml`.** (S) Publish the image on GHCR; a single-file `compose.yaml` (the app, a `/data` volume, three required variables). Today there is only a Dockerfile written for Dokploy.
2. **Setup wizard.** (M) On first launch, `/kurulum`: name, "what I do", language, time zone, first passkey, social accounts. Today these are scattered across environment variables and a few panel pages. *Status (15 December 2026): implemented at `/admin/setup`, without social accounts and sample content.*
3. **Configuration check at startup.** (S) A missing or contradictory setting should be reported with a clear message. The tests under **Sistem → Entegrasyonlar** are a good basis.
4. **Sample content.** (S) A "start with sample content" option in the wizard; it should be deletable with one click. An empty bento home page makes the product look bad. *Status (27 December 2026): implemented; see [features.md](features.md#panel-and-operations).*
5. **Live demo.** (S) A public sample site and panel that is reset every night. In this kind of tool, this affects the decision to install more than anything else.
6. **Update notification.** (S) The System page shows the running commit; it should compare it with the latest published release and say "a new version is available". Since it makes an outbound request, it must be possible to turn it off.
7. **One-click deployment templates.** (P2, S) Coolify, Dokploy, Railway, Fly.io.
8. **Import.** (P2, M–L) Letterboxd and Goodreads exist today. More important for the product: Linktree/Beacons links, WordPress/Ghost/Medium/Substack posts, a Markdown folder. People switch not to an empty tool but to one they can move their content into.

## 4. Customization (P1–P2)

In a product that claims to express personality, everyone's site should not look the same. Today there is a single theme (bento), five accent colors and a font choice; section colors are limited to five fixed tones.

1. **Appearance settings.** (P1, M) The design tokens are already in CSS variables. To be opened from the panel: a free accent color (instead of five ready-made tones), corner radius, tile density, background style. A few ready presets ("calm", "vivid", "single color").
2. **Home page layout.** (P1, M) The type and order of the tiles are fixed in code; only the category of the three media slots can be chosen. Suggestion: turning tiles on and off and ordering them (profile, featured post, categories, social, posts, year, free text, link). Not a drag-and-drop editor; an ordered list is enough.
3. **Custom CSS field.** (P2, S) An escape hatch for advanced users; the CSP already allows `unsafe-inline` for styles.
4. **A second layout as a theme.** (P3, L) The view layer (`src/views`) is separate from the data; a second theme is possible but doubles the maintenance load. I do not recommend it for the first release.

## 5. Features: persona and personal brand (P1–P2)

With existing concepts, without opening a new type catalog.

**Identity**

- **Profile fields.** (S) Identity today consists only of name, tagline, "what I do" and meta description (`content.ts:253`). A small number of optional fields that could be added: location, pronouns, an "open to" status (work, talks, collaboration) and a single main action button.
- **Microformats.** (S) There is a webmention module but no `h-card` and `h-entry` on the pages; no script is needed.
- **Verification via domain.** (S) `/.well-known/atproto-did` for Bluesky, `rel="me"` for Mastodon (already there) and a "verify your account" instruction in the panel.
- **Business card.** (P3, S) A vCard and a QR code for the link-in-bio page.

**Connection to social media**

- **Visitor source.** (P1, S) The counter already sends the referring domain and `utm_source`; the server counts them only if it is an AI assistant and discards the rest (`src/pages/api/olay.ts:17-19`). With the same privacy approach (source name, day, count), visits per network can be counted.
- **Follower history.** (S) A single number is kept per link (`schema.ts:229`); a small per-day table would give a growth line.
- **Vertical share images.** (P1, M) `/og` produces only 1200×630. A story format (1080×1920) for entries, posts and the year summary; the Satori infrastructure is ready.
- **Posting to accounts.** (P2, M) Automatically posting a published post to Bluesky and Mastodon (both have open APIs). For X and LinkedIn, a ready text and a share window; a "suggest social media text" function for the AI module.
- **Link features.** (P2, S) What is expected in link-in-bio tools: a featured link, start and end dates, a small image. Short addresses (`/youtube`) can be done with redirects today; they should appear separately in the panel.

**Content**

- **Notes.** (P2, M) There is no short post between a long post and an entry. The simplest form: an untitled entry in a category with reviews turned off.
- **More sources.** (P2, M) Today TMDB, Open Library, Spotify, YouTube. Commonly requested ones: games (IGDB), podcasts, and continuous sync instead of one-off imports (Letterboxd RSS, Last.fm, Trakt). First, the sources need to fit a common interface (see 6).
- **Reaction button.** (P2, M) A cookieless single like; a lower threshold than a comment.
- **Welcome email.** (S) On subscription confirmation, only the record is marked (`newsletter.ts:113-116`).

## 6. Architecture and maintenance (P2)

1. **Provider interfaces.** (L) The choices in 2.2 already put storage, image generation, email and bot protection behind an interface each; content sources should move to the same pattern (AI providers work this way today: `ai-providers.ts`). This is where community contributions will come most easily: "I added this provider".
2. **Module system.** (P3) Modules are a fixed list in code (`modules.ts`, the `ModuleKey` union type); plugins cannot be loaded from outside. I do not recommend a full plugin system: the security and version-compatibility burden is large. Provider interfaces and custom CSS would meet most of the need.
3. **Read-only API.** (P2, M) Public JSON endpoints for posts, entries and links. It lets other tools (shortcuts, widgets, the person's other site) read the content.
4. **Multi-user.** I do not recommend it. The product's definition is "one person's site"; the single-user assumption keeps the code and security simple.
5. **Database.** SQLite should stay: one file, one container, simple backup. This is the biggest convenience for someone setting it up on their own server.
6. **Large files.** (M) `Admin.astro`, `sistem.astro`, `guvenlik.astro`, `site.astro` are 480–600 lines; they need to be split for contributors. Not urgent.
7. **Release process.** (S) A GitHub Actions job that, when a tag is pushed, builds and publishes the image and generates the changelog. CI and Dependabot are ready.

## 7. What I deliberately do not recommend

- **A hosted multi-tenant version (SaaS).** It changes the architecture from the ground up; a single installation must be easy first.
- **A drag-and-drop page editor.** An ordered tile list meets the same need with far less code.
- **Embedding an Instagram or X feed.** It needs an external script, cookies and a CSP exception; it breaks the 3 KB visitor script budget.
- **Scraping follower counts.** Fragile and against the networks' terms; the responsibility grows when it is distributed as a product.
- **Being an ActivityPub server.** A big job; RSS and posting to accounts meet most of the need.
- **Usage telemetry.** In this audience it loses trust.

## 8. Recommended order

| Phase | Scope | Result |
|---|---|---|
| 1 | All of 2.1, license, project name, all of 2.2 (local disk, `sharp`, generic SMTP, setup link, provider choice from the panel, encrypted key storage, file migration, proxy setting) | Can be installed with its own domain without any external account; Cloudflare is optional |
| 2 | Time zone setting, privacy draft, prebuilt image and `compose.yaml`, configuration check, English README | Can be published for everyone who uses Turkish (0.1) |
| 3 | Default language choice, panel translation, setup wizard, sample content, live demo | An international announcement can be made (0.2) |
| 4 | Appearance settings, home page layout, visitor source, vertical share images | The product lives up to the "reflect personality" claim |
| 5 | Importers, posting to accounts, notes, new sources, API | According to community requests |

Phases 1 and 2 together are roughly two weeks of work (encrypted key storage and file migration add a few days compared with ripping Cloudflare out); the language work in phase 3 alone takes about as long. The estimates were made by looking at the code, not by trying.

## 9. Scope and limits

- **Examined:** the repository structure, the README and the two roadmaps, the schema, modules, environment settings, storage, email, the image pipeline, the language layer, the Dockerfile, CI, most of the visitor pages (code and browser). Hard-wired values were counted in `src`, `scripts`, `tests` and configuration files.
- **Not examined:** the panel screens were not walked through one by one; the application was not actually installed and tried in an environment without Cloudflare; no security audit was done (this should be done separately before it is made public).
- **Your decisions:** license, project name, commit history, whether the first release will be Turkish only, the language of code comments.
