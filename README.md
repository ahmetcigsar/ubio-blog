# Ubio Blog

Ubio Blog is a self-hosted personal site and CMS: a blog with categories, downloads and a link-in-bio home page, served by one small Node process with a single SQLite file.

It is built for one person who wants their own corner of the web instead of a profile on someone else's platform. There are no user accounts for visitors, no tracking cookies and no third-party scripts by default.

![The home page of a new site in the Vitrine theme: a mosaic of large pictures with titles](docs/images/vitrine.webp)

| Ubio Theme, the look a new site starts with | The editor shows the text as it will look |
|---|---|
| ![Home page made of boxes: the name of the site, a featured post and a list of posts](docs/images/ubio-theme.webp) | ![A post open in the editor, with its details in the side column](docs/images/editor.webp) |
| **All posts in one list, with their SEO score** | **Themes are chosen in the panel** |
| ![The list of posts in the admin panel](docs/images/posts.webp) | ![The Appearance page with the two built-in themes](docs/images/appearance.webp) |

The pictures show the sample content that the setup wizard can add to a new site.

## Status

Version `2.2.0` (see the [changelog](CHANGELOG.md)).

**Six of the eight languages need a review.** The admin panel, the setup wizard and the visitor-facing site come in English, Turkish, Arabic, Spanish, Simplified Chinese, Japanese, Korean and Thai. The Arabic, Spanish, Chinese, Japanese, Korean and Thai texts have not been reviewed by native speakers yet; corrections are welcome.

## Features

**Writing**

- Markdown posts with table of contents, syntax highlighting, footnotes, image zoom, tags and series
- An editor that shows the text as it will look, with blocks to drag, tables, task lists, a writing check, versions and notes from people you share a draft with
- Drafts, scheduled posts, revision history and secret preview links for drafts
- Import from WordPress, Ghost, Hugo, Jekyll or a folder of Markdown files, with redirects from the old addresses
- Optional sharing of new posts on Bluesky and Mastodon
- Free-form pages (About, Uses, anything else)

**Categories and downloads**

- Post categories (Technology, Travel…) with their own pages and feeds, alongside tags and series
- A year-in-review page
- Reviews: posts with a rating, review categories and subcategories, criteria, pros and cons, and ratings as structured data for search engines
- Downloads: files you upload and share with everyone, by a hidden link or behind a password, with versions, limits and counts

**Home page and links**

- Bento-style home page that becomes a link-in-bio page on phones
- Social links with icons, click counts and follower counts, an optional first and last day, and a QR code for the page
- Generated share cards (1200×630) for every page
- Two designs to choose from, Ubio Theme and the photo magazine Vitrine; more can be uploaded or written
- Your own accent colour, typefaces and custom CSS

**Audience**

- Moderated comments without sign-up, and a contact form
- Double opt-in newsletter: announce new posts one by one or as a weekly digest, or write issues by hand; optional welcome email
- RSS feeds for posts, every post category and every tag
- Optional Webmention support, receiving and sending

**SEO**

- Title templates, sitemap with `hreflang`, `robots.txt`, JSON-LD
- Redirects, 404 monitor, IndexNow, weekly site crawl for broken links and duplicate titles
- Optional Google Search Console and PageSpeed integration

**Languages**

- Eight languages ready to switch on, with a right-to-left layout for Arabic; more can be added from the panel
- Interface strings in ICU MessageFormat, editable from the panel
- Translated URL segments (`/de/beitraege`) and per-language content
- A new site opens in English; the default language can be changed at any time, and old addresses redirect

**Privacy and security**

- Sign-in with a username and password, with passkeys, or with a one-time code sent by email (off until you turn it on)
- The panel's address (`/admin` by default) can be changed, so the sign-in page is not where bots look for it
- Cookieless statistics: views, clicks, referring domains and site searches per day, with nothing about the visitor
- Retention periods and session length chosen in the panel
- Strict Content Security Policy (inline scripts allowed by hash only), origin checks on forms, rate limits
- Maintenance mode and password-protected site

**Operations**

- One container, one volume, no external services required
- Migrations run on start-up, after a copy of the database is taken
- Optional daily database backup to an S3-compatible bucket or a folder, restored from the panel
- A notice when a new version is out
- Webhooks, and an API for adding posts from scripts ([docs/api.md](docs/api.md))
- Health endpoint at `/saglik`
- Export everything: posts and pages as Markdown, links, comments and settings as JSON

**Optional AI assistance**

- Translation, summaries, SEO suggestions and image alt text in the editor, using your own Claude, OpenAI or Gemini key
- Text is sent only when you press the button; without a key the buttons are hidden

How each feature behaves is described in [docs/features.md](docs/features.md); making a theme, in [docs/themes.md](docs/themes.md) and, for one that draws the pages itself, [docs/code-themes.md](docs/code-themes.md).

## Quick start with Docker

Every release is published as an image for `linux/amd64` and `linux/arm64`:

```
ghcr.io/ahmetcigsar/ubio-blog
```

| Tag | What you get |
|---|---|
| `latest` | The newest release |
| `2.2` | The newest fix release of 2.2 |
| `2.2.0` | Exactly that release; never changes |

Pull the image:

```bash
docker pull ghcr.io/ahmetcigsar/ubio-blog:latest
```

Generate a secret and keep it. It signs sessions and encrypts the keys you enter in the panel, so it must stay the same across restarts:

```bash
openssl rand -hex 32
```

Create a file named `.env.production` with at least these two lines:

```ini
SITE_URL=https://example.com
APP_SECRET=<the value you generated>
```

Start the site:

```bash
docker run -d --name site --restart unless-stopped -p 4321:4321 -v site-data:/data --env-file .env.production ghcr.io/ahmetcigsar/ubio-blog:latest
```

`SITE_URL` must be the exact address you open in the browser: links, passkeys and form origin checks depend on it. To try the site on your own machine, use `SITE_URL=http://localhost:4321`. For a real site, put the container behind a reverse proxy that terminates HTTPS (Caddy, Traefik, nginx); passkeys need HTTPS everywhere except `localhost`.

### First sign-in

While no password or passkey exists and email is not configured, the server prints a one-time setup link to its log on start-up. It is valid for 60 minutes.

```bash
docker logs site
```

On a new installation the link opens the setup wizard, in your browser's language if it is one of the eight available ones and in English otherwise. Its five steps are language, sign-in (a username and password, recovery codes and, if you like, a passkey), your site (name, main language, time zone, picture), the look (a theme and, if you like, sample content) and features (comments, contact form, newsletter, form protection). Each step is saved as you go, so you can stop and continue later, and everything can be changed afterwards in the panel. The sample content is eight posts with pictures; one button on the Overview page deletes it again. If the link has expired, restart the container to get a new one.

### Your data

Everything lives in the `/data` volume: the SQLite database (`site.db`) and uploaded images (`media/`). Back up that volume.

The container runs as the unprivileged `node` user (uid 1000). A named volume, as in the command above, works as it is. If you mount a folder of the host instead, that user must be able to write to it.

### Updating

Read the [changelog](CHANGELOG.md) first; anything you have to do by hand is listed under **Upgrade notes**. Then pull the new image and replace the container. Your data stays in the volume.

```bash
docker pull ghcr.io/ahmetcigsar/ubio-blog:latest
```

```bash
docker stop site
```

```bash
docker rm site
```

Run the same `docker run` command as before. If the new version changes the database, the server first takes a copy of it (`/data/gocten-once-<date>.db`; the last three are kept) and then applies the migrations before it starts serving.

To stay on one release line and receive only fixes, use a tag such as `2.2` instead of `latest` in both commands.

### Docker Compose

If you prefer Compose, [compose.yaml](compose.yaml) does the same as the `docker run` command above. Put it in a folder together with your `.env.production` and start the site from there:

```bash
docker compose up -d
```

The setup link for the first sign-in is in the log:

```bash
docker compose logs site
```

To update, pull the new image and start again:

```bash
docker compose pull
```

```bash
docker compose up -d
```

Two things differ from the `docker run` command. The port is published on `127.0.0.1` only, so the site is reachable from the server itself, which is what a reverse proxy on the same machine needs; the file says how to open it to the network. And the volume has the fixed name `site-data`, so Compose uses the same data as a container you started with `docker run` earlier. Remove that container first (`docker rm -f site`), because both cannot use the port at once.

### Cloudflare instead of Docker

The same code also runs on Cloudflare, without a server of your own. This is experimental: see [docs/cloudflare.md](docs/cloudflare.md).

```bash
pnpm cloudflare:setup
```

### Building the image yourself

You only need this if you changed the code or want an image for another platform.

```bash
git clone https://github.com/ahmetcigsar/ubio-blog.git
```

```bash
cd ubio-blog
```

```bash
docker build -t ubio-blog .
```

Then use `ubio-blog` in place of `ghcr.io/ahmetcigsar/ubio-blog:latest` in the `docker run` command or in `compose.yaml`.

## Configuration

Only two variables are required. Everything else is optional, and keys for outside services can be entered in the panel under **System → Integrations** instead. A value set as a variable wins and is shown as locked there.

| Variable | Required | Purpose |
|---|---|---|
| `SITE_URL` | yes | Public address of the site |
| `APP_SECRET` | yes | Long random value; signs sessions and encrypts stored keys |
| `APP_SECRET_OLD` | no | The previous `APP_SECRET`, only while [changing it](docs/operations.md#changing-app_secret) |
| `ADMIN_EMAIL` | no | Receives sign-in codes and notifications |
| `PASSWORD_LEAK_CHECK` | no | `0`: new passwords are not checked against known leaks |
| `DATABASE_PATH` | no | SQLite file; `/data/site.db` in the image |
| `MEDIA_DIR` | no | Folder for uploaded images; defaults to `media` next to the database |

Each piece of infrastructure has a default that needs no account, and an optional upgrade:

| Part | Default | Option |
|---|---|---|
| Image storage | Disk on the server | Any S3-compatible bucket (R2, Backblaze, MinIO, AWS) |
| Image sizes | Generated on the server with `sharp` | Cloudflare image transformations |
| Email | None; no email is sent until configured | Any SMTP server |
| Bot protection | Public forms stay closed in production until you choose | Honeypot and rate limit, or Cloudflare Turnstile |

Note the last row: comments, the contact form and newsletter sign-up are closed on a production site until you pick a bot protection mode.

A value set through an environment variable wins over the panel, and the matching field in the panel is shown as locked. The full list of variables is in [.env.example](.env.example).

Running the site in production (Cloudflare setup, Dokploy, what happens on start-up, backup hardening) is covered in [docs/operations.md](docs/operations.md).

### Backups

If `S3_BACKUP_BUCKET` is set, the database is compressed and uploaded once a day, and the last 30 copies are kept. Use a separate, private bucket: the backup contains commenter email addresses and messages. Without it, there is no automatic backup, so back up the `/data` volume yourself.

To restore, stop the container, replace `site.db` in `/data` with the unpacked backup, remove `site.db-wal` and `site.db-shm`, and start it again.

## Local development

You need Node 24 (see [.nvmrc](.nvmrc)) and pnpm.

```bash
pnpm install
```

Create a `.env` file with your address:

```ini
ADMIN_EMAIL=you@example.com
```

```bash
pnpm dev
```

The site runs at `http://localhost:4321` and the panel at `/admin`. In development no email is sent: the sign-in code is printed to the dev server's output, and images are written to `data/dev-media`.

Other commands:

| Command | What it does |
|---|---|
| `pnpm check` | Type checking |
| `pnpm test` | Unit tests, each file against a temporary database |
| `pnpm test:e2e` | Builds the site and tests it through a real server |
| `pnpm test:e2e:cloudflare` | The same tests in Cloudflare's local runtime; no account needed |
| `pnpm drizzle-kit generate` | Creates a migration after you change the schema |

Migrations are applied automatically when the server starts.

## How it is built

- [Astro](https://astro.build) with server-side rendering, on Node or on Cloudflare Workers
- SQLite through [Drizzle](https://orm.drizzle.team) and `better-sqlite3`
- React, Tailwind and shadcn/ui in the admin panel only; visitor pages load none of them
- `sharp` for image sizes, resvg for share cards

| Path | Contents |
|---|---|
| `src/pages` | Routes; each language's own URL words are mapped to these files, the panel is under `admin` |
| `src/views` | Templates for visitor pages |
| `src/components/admin` | Admin panel components |
| `src/lib/server` | Server logic: content, auth, email, storage, SEO |
| `src/platform` | Code that differs between Node and Cloudflare: database, files, images, schedules |
| `src/db/schema.ts` | Database schema |
| `drizzle` | Migrations |
| `src/themes` | Code themes: designs that draw the pages themselves |
| `src/sample` | The sample content of the setup wizard: texts in eight languages and the pictures |
| `themes` | The starter ZIP theme |
| `src/locales` | Visitor-facing strings, one file per language |
| `src/panel-text` | Translations of the admin panel, one file per language; the English text is in the code |
| `src/panel-locales` | Setup wizard strings, one file per language |
| `tests` | Unit and end-to-end tests |

Code comments are in Turkish.

## Third-party services

Follower counts (YouTube, Spotify) and AI providers are optional and use keys you create yourself; your use of them is subject to each provider's terms.

## Contributing and security

Bug reports and fixes are welcome; see [CONTRIBUTING.md](CONTRIBUTING.md). To report a vulnerability, follow [SECURITY.md](SECURITY.md) instead of opening a public issue.

## License

[MIT](LICENSE). The bundled fonts are distributed under the SIL Open Font License 1.1 (see [fonts/OFL.txt](fonts/OFL.txt)).
