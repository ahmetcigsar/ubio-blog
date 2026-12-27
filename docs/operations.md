# Operations

How to run Ubio Blog in production: infrastructure choices, optional Cloudflare setup, deployment on Dokploy, what the server does on start-up and shutdown, and backups. For a first installation start with the [README](../README.md); for what each feature does see [features.md](features.md).

Screens are named by their English labels. The panel is also available in Turkish, Arabic, Spanish, Simplified Chinese, Japanese, Korean and Thai; you can switch under **Languages → Panel language**.

## Infrastructure options

The site runs without any external account. Each part has a default and an optional upgrade.

| Part | Default | Option |
|---|---|---|
| Image storage | Disk on the server (`MEDIA_DIR`, or `media` next to the database; served from `/media/...`) | S3-compatible bucket: R2, Backblaze, MinIO, AWS |
| Image sizes | Generated on the server (`sharp`) | Cloudflare image transformations (S3 storage only) |
| Email | None (no email is sent until configured) | Any SMTP server; Cloudflare Email Service as a preset |
| Bot protection | Forms are closed in production until you choose | Honeypot field and rate limit, or Turnstile |

- **Where to set it:** open the matching row under **System → Integrations** in the panel. If the same setting is defined by an environment variable (`S3_*`, `SMTP_*`, `TURNSTILE_*`; see [.env.example](../.env.example)), the variable wins and the field in the panel is shown as locked. Changing these settings asks you to confirm your identity again.
- **Keys:** secrets entered in the panel are stored in the database, encrypted with a key derived from `APP_SECRET`, and are never written back into the form. To change `APP_SECRET`, see [below](#changing-app_secret).
- **Changing storage:** when you choose a new store in the panel, all images are copied to it in the background; the site keeps serving from the old store until the copy finishes. Files in the old store are not deleted. If the store is changed through environment variables, files are not moved automatically.
- **Deleted images:** on local disk they are moved to `media/trash/` and removed for good after 45 days; on S3 you set a lifecycle rule for the same prefix (below).
- **Backups:** where the database is backed up is chosen under **System → Backup and data** (see [Backups](#backups)). Images are not in the database backup. When the backup goes to an S3 bucket, the original file of every image is copied there as well, under `medya/`, a few at a time after each hourly check; the generated sizes are not copied and are produced again from the original with **Media → File check**. With the site's own backup store, or with no backup, back up the `/data` volume itself to keep images that are on local disk.
- **First sign-in:** while no password or passkey exists and email is not configured, the server prints a one-time setup link to its log on start-up, valid for 60 minutes. On a new installation it opens the setup wizard (`/admin/setup`), and the other panel pages lead there until the wizard is finished. The wizard asks for a username and a password (at least 12 characters) and shows the recovery codes; a passkey is optional. It also asks for a theme and offers [sample content](features.md#panel-and-operations), which visitors see until you delete it. On a site that is already set up the link only signs you in; then set a password under **Security**. Passkeys need HTTPS and a domain name (or `localhost`).
- **Ways to sign in:** the password is the default. Sign-in with an email code is off on new installations and can be turned on under **Security** once email sending works. Sites set up before passwords existed keep email codes on until they set a password. **Sign in with passkeys only** turns off both the password and email codes.
- **Earlier installations:** the names `R2_*` and `CF_EMAIL_API_TOKEN` are still read. An installation with `R2_ACCOUNT_ID` set keeps generating image sizes with Cloudflare unless another choice is made.

## Cloudflare setup (optional)

These steps are needed only for the Cloudflare services you decide to use. `example.com` stands for your own domain.

1. **R2:** create a bucket and connect a custom domain such as `media.example.com`. Create an R2 API token (Object Read & Write).
2. **Image transformations:** enable transformations for your zone under Images > Transformations.
3. **Email Service:** add your domain under Email Sending and create an API token with the "Email Sending: Edit" permission.
4. **Turnstile:** create a widget and take its site key and secret key.
5. **Page cache (optional, recommended):** visitor pages are sent with `Cache-Control: public, max-age=0, s-maxage=300, stale-while-revalidate=86400` (`private, no-store` while the site is in maintenance mode or password-protected). Cloudflare does not cache HTML on its own; add this rule under Caching → Cache Rules:
   - Condition: host is your domain, the path does **not** start with `/admin` (or your own panel address, see below) or `/api/`, and the cookies `panel_oturum` and `site_giris` are **not** present.
   - Action: "Eligible for cache", Edge TTL "Use cache-control header if present".

   Pages are then kept at the edge for 5 minutes; a new post or an approved comment appears within 5 minutes at the latest. Without the rule the site works as before.
6. **Let only Cloudflare reach the server:** the application reads the visitor's IP from the `cf-connecting-ip` header only when the request really comes from Cloudflare (see `src/lib/server/client-ip.ts`), but if the server's own IP stays reachable an attacker can bypass Cloudflare. Use Cloudflare Tunnel, or define an `ipAllowList` in Traefik with the Cloudflare IP ranges (https://www.cloudflare.com/ips).
7. **R2 lifecycle rules:** on the media bucket add a "delete after 45 days" rule for the `trash/` prefix (deleted images are moved there first and can be restored during that time). For the backup bucket see [Backups](#backups).

## Other keys

- **Spotify:** the Client ID and Secret of a developer application; used for the follower count of an artist link
- **YouTube Data API:** used for the subscriber count of a channel link
- **Cloudflare Web Analytics** (optional): `CF_ANALYTICS_TOKEN`; it uses no cookies

Every variable is described in [.env.example](../.env.example).

## Dokploy

1. Add the repository in Dokploy as an "Application" with build type **Dockerfile**.
2. Enter the environment variables following [.env.example](../.env.example) (for `APP_SECRET`: `openssl rand -hex 32`).
3. Add a **persistent volume** with mount path `/data`. The SQLite database lives there.
4. Set your domain and the container port `4321`.
5. For the first sign-in open the setup link from the log; the setup wizard asks for a username and a password. After that you sign in at `/admin/login` with them. Passkeys under **Security** (for example phone and computer) make signing in faster. A browser that is already signed in can still request a code when the code quota of unknown browsers is used up.
6. Choose a bot protection mode: on a production site the comment, contact and subscription forms stay closed until you enter Turnstile keys or deliberately run without Turnstile (`TURNSTILE_OFF=1`, or the same choice in the panel).
7. Connect Dokploy's "deploy only if CI succeeds" option to the `CI` workflow in GitHub Actions (`.github/workflows/ci.yml`: type checking, unit and end-to-end tests).

**Published image:** the image of every release is published at `ghcr.io/ahmetcigsar/ubio-blog` (`linux/amd64` and `linux/arm64`; tags `latest`, `2.2`, `2.2.0`). Instead of building the repository you can choose **Docker** as the source in step 1 and give this image; the other steps are the same. While the repository is private the image is private too: give Dokploy your user name for `ghcr.io` and a personal access token (classic) with the `read:packages` scope. Installation with `docker pull` and `docker run`, and with Docker Compose, is described in the [README](../README.md).

## How the server runs

- **Start-up** (`scripts/start.mjs`): if a database migration is pending, a copy is taken first as `/data/gocten-once-<date>.db` (the last three are kept) and the migrations are applied before the server opens. If a migration fails, the container exits with an error code and the old version keeps running. Once the server is up, scheduled jobs start without waiting for the first visitor.
- **Shutdown:** on SIGTERM (a redeploy), a newsletter send or backup upload in progress is given at most 8 seconds, the WAL is written into the database and the connection is closed. In the image `tini` is PID 1.
- **Health check:** `/saglik` reads the database and tries to write to the data folder; it returns JSON (`ok`, `db`, `disk`, last backup). Watch this address with an external uptime service such as UptimeRobot or Better Stack.
- **Errors:** the server's last 50 errors are shown in the panel under **System → Status**, and **Overview** shows the count for the last 24 hours; the full log is the container log.
- **Security headers:** the CSP allows inline scripts only by the SHA-256 hash of each script on the page (no `unsafe-inline`, `script-src-attr 'none'`); `unsafe-inline` is allowed for styles.
- **Data retention:** old records are deleted once a day. The periods are set under **System → Backup and data**, and the draft of the Privacy page uses the same numbers:

  | Records | Default | Range (days) |
  |---|---|---|
  | Spam comments and messages (from the day they became spam) | 30 | 1–365 |
  | IP hashes of comments | 365 | 1–1095 |
  | Newsletter delivery records | 365 | 30–1095 |
  | Daily counters (views, clicks, referrers, searches) | 400 | 30–1500 |
  | Activity log | 180 | 30–1095 |

- **Session length:** 30 days, or 7 days without use; both can be changed under **Security**.
- **Update check:** once a day the server asks GitHub for the number of the latest release and shows a notice in the panel. Nothing about the site is sent, and nothing is installed by itself. It can be switched off under **System → Server**.

## Panel address

The panel is served at `/admin`. You can move it under **Security → Panel address**: 3 to 40 characters, lowercase letters, digits and hyphens. The change takes effect at once and asks you to confirm your identity first.

- After a change, the old address and `/admin` answer "not found" to anyone without a session, and the new address is left out of `robots.txt`, the web app manifest and every page visitors see.
- This hides the sign-in page from automated scans; it is not a replacement for passkeys. The panel's API stays at `/api/admin` and answers only to a signed-in session.
- If you forget the address, restart the server: it prints the panel's address to its log on start-up.
- Update anything that names the address: bookmarks, the panel installed on your phone's home screen (add it again), and the Cloudflare cache rule above.
- Page files live under `src/pages/admin`; when the address is changed, requests are rewritten to them.
- Addresses inside the panel are in English and the same in every panel language: `/admin/posts`, `/admin/security`, `/admin/system?section=backup`. The earlier Turkish addresses under `/yonetim` (`/yonetim/yazilar?durum=taslak`) redirect to their new form, so old bookmarks and the links in earlier emails keep working.

## Backups

Images are on local disk or in the S3 store you chose; deleted images are moved to the `trash/` prefix (for the lifecycle rule see [Cloudflare setup](#cloudflare-setup-optional)). The database is the file `/data/site.db` on the server (`ahmet.db` on a site installed before that name; the application finds it on its own). Once a day it is compressed and stored in the place you choose, and by default the last 30 backups are kept. The time of the last backup and a "Back up now" button are under **System → Backup and data** in the panel. If the last successful backup is older than 26 hours, the administrator gets one email a day and a warning appears on **Overview**. Every test run checks, in `tests/backup.test.ts`, that a backup can be unpacked and passes an integrity check.

**Recommended hardening:** on the backup bucket turn on R2 **Bucket Lock** (for example 7 days) and a "delete after 35 days" lifecycle rule, and set the number of backups to keep to 0 (in the panel or with `BACKUP_KEEP`). The application then deletes no backup, so a leaked key or a compromised application cannot destroy the backups. Also rehearse a restore once a month by downloading and unpacking a backup.

To turn backups on, open **System → Backup and data** and choose where they go:

- **An S3-compatible bucket** (recommended). Create a **separate** one, for example `site-backup`, and do not connect a custom domain or public access to it: the backup contains commenter email addresses and messages. Saving first checks that the bucket can be written to; the bucket for images is not accepted.
- **A folder on the server** (`/data/backups`). This protects against mistakes, not against losing the server. Copy the folder somewhere else from time to time.

With environment variables, set `S3_BACKUP_BUCKET` next to the other `S3_*` keys (the old name `R2_BACKUP_BUCKET` is still read). The panel then shows the place as locked.

### Backup password

A backup contains commenter email addresses and messages. Set a password under **System → Backup and data → Backup password** and every new database backup is encrypted (AES-256-GCM, key derived with scrypt) before it is stored, as `site-<date>.db.gz.enc`.

- **Keep the password outside the server.** It does not depend on `APP_SECRET`, so a backup can be opened on a new server with the password alone. Without it nobody can open the backup.
- Older backups keep the password they were made with, or none. Copies of images are not encrypted.
- "Check the last backup" reads the last one back and opens it. This also happens once a week, and the Security page turns red if it fails.

To open an encrypted backup outside the panel, use a checkout of this repository:

```bash
read -rs BACKUP_PASSWORD && export BACKUP_PASSWORD
node scripts/database.mjs decrypt site-<date>.db.gz.enc site-<date>.db.gz
```

### Restoring

Backups are stored as `veritabani/site-<date>.db.gz`. In the panel, choose one from the list or upload a file (30 MB at most). This works between Docker and Cloudflare too. Know that:

- Everything in the database is replaced. Posts, comments and subscribers added after the backup are gone. People who unsubscribed after it do not come back: the list of addresses that must not get email is kept through a restore. This works only when `APP_SECRET` is the same; on another installation, remove them again before you send a newsletter. A send that was in progress when the backup was taken comes back paused.
- The current state is backed up first, so the step can be undone. Backups therefore have to be set up before you can restore.
- Your passkeys, open sessions, API keys and webhooks stay as they are. No webhook or social post is sent for posts that come back.
- A backup from a newer version is refused; one from an older version is brought up to date.
- An encrypted backup opens by itself when this site made it with its current password; otherwise the panel asks for the password.
- Keys of connected services are encrypted with `APP_SECRET`. If the backup comes from a site with another one, enter them again.

If the site does not start, or the file is larger than 30 MB, restore by hand: download the file, [decrypt it](#backup-password) if its name ends in `.enc`, unpack it, stop the application, remove `site.db`, `site.db-wal` and `site.db-shm` from `/data`, put the unpacked file in their place as `site.db` and start the application:

```bash
gunzip -c site-<date>.db.gz > site.db
```

### On Cloudflare (experimental)

Backups are written every day to the R2 bucket bound as `BACKUPS` in `wrangler.jsonc`. A database file cannot be taken from a Durable Object, so they are stored in a portable format: `veritabani/site-<date>.jsonl.gz`. Besides these, Cloudflare itself keeps 30 days of point-in-time recovery for the Durable Object.

They are on from the start; another bucket can be chosen under **System → Backup and data**. Restore from the panel as [above](#restoring). If the panel cannot be opened:

1. Download it from the panel (**System → Backup and data**), [decrypt it](#backup-password) if its name ends in `.enc`, and upload it to the backup bucket as `restore.jsonl.gz`:

   ```bash
   pnpm wrangler r2 object put my-site-backup/restore.jsonl.gz --file site-<date>.jsonl.gz --remote
   ```

2. Set the variable `SITE_OBJECT` to a new name (for example `site-2`) and deploy. The site opens with a new, empty Durable Object and loads the file into it. If the file cannot be read, the site shows an error instead of opening empty.
3. When everything is in place, delete `restore.jsonl.gz`. The previous database stays in the old object: set `SITE_OBJECT` back to its earlier value (`site` by default) to return to it.

### Changing APP_SECRET

Change it if it may have leaked, or if the Security page says it is too short.

1. Generate a new value: `openssl rand -hex 32`.
2. Put it in `APP_SECRET` and the previous value in `APP_SECRET_OLD`, then restart the site. The log says how many settings were encrypted again.
3. Sign in and create new recovery codes: the old ones cannot be converted and stop working after the next step.
4. Remove `APP_SECRET_OLD` and restart.

On Cloudflare both values go into `.env.cloudflare`, and `pnpm cloudflare:deploy` takes the place of the restart. At the end also run `pnpm wrangler secret delete APP_SECRET_OLD`, because a deploy does not remove a secret.

Without `APP_SECRET_OLD`, the keys entered in the panel have to be entered again, and the codes of the authenticator app stop working along with the recovery codes. If they are your only second step, put the old value back to sign in.

### Moving the database between Docker and Cloudflare

Keep the same `APP_SECRET`: passwords of connected services are encrypted with it. Images are separate files and have to be copied on their own.

```bash
# Docker → Cloudflare: then follow the restore steps above
node scripts/database.mjs export site.db site.jsonl.gz
# Cloudflare → Docker: then follow the restore steps for site.db
node scripts/database.mjs import site-<date>.jsonl.gz site.db
```
