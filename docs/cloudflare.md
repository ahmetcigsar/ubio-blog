# Running Ubio Blog on Cloudflare

Ubio Blog runs on your own server with Docker or on Cloudflare. This page is about Cloudflare; for Docker see the [README](../README.md#quick-start-with-docker).

> **Experimental.** The Cloudflare target passes the same end-to-end tests as Docker in Cloudflare's local runtime, and the setup command is tested against a simulated API. It has not yet been proven on a busy real site. Keep a backup.

## What is created

| On Cloudflare | What it does | With Docker |
|---|---|---|
| Worker | Receives requests; Cloudflare serves the compiled files | Node process |
| One Durable Object | Runs the whole site and holds the SQLite database | `site.db` |
| R2 bucket `<name>-media` | Uploaded images and downloaded fonts; private, served by the site | `/data/media` |
| R2 bucket `<name>-backup` | Daily database backups; private | S3 bucket, optional |
| Images binding | Makes the image sizes | `sharp` |

## Before you start

- Node 24 and pnpm, and a copy of this repository
- A Cloudflare account with **R2 turned on** (dashboard → R2 Object Storage). Cloudflare asks for a payment method, even though a small site stays within the free tier
- Optional: a domain whose DNS is on Cloudflare. Without one the site gets a `workers.dev` address

**Plan.** The Workers Paid plan (from $5 a month) is recommended. The free plan may be enough for a small site, but it has daily limits and a low CPU allowance, and the site returns errors when they are used up. Image sizes: the first 5,000 transformations a month are free, and one photo uses about 10. When the allowance is used up on the free plan, new images are served in their original size.

## Set up

```bash
pnpm install
```

```bash
pnpm wrangler login
```

```bash
pnpm cloudflare:setup
```

The command asks for a name and a domain, shows what it will create and waits for your confirmation. It then builds the site, creates the two buckets, deploys and prints a **setup link** that is valid for 60 minutes. Open the link: the setup wizard asks for the language, a username and a password, the basics of your site and its look.

If the link has expired:

```bash
pnpm cloudflare:link
```

### Without questions

For scripts and coding agents. Without `--yes` the command only shows the plan and changes nothing.

```bash
pnpm cloudflare:setup --name my-blog --domain blog.example.com --yes
```

Leave out `--domain` for a `workers.dev` address. Add `--account <id>` if you have access to more than one account. Instead of `wrangler login` you can set `CLOUDFLARE_API_TOKEN`, with permission to edit Workers scripts and R2, and Workers routes and DNS for a custom domain.

### With Claude Code or Codex

Sign in with `pnpm wrangler login` yourself, open this repository in the agent and write:

> Deploy this site to Cloudflare with the name my-blog and the domain blog.example.com. Follow docs/cloudflare.md.

The agent shows the plan first and asks before it creates anything. The rules it follows are in [AGENTS.md](../AGENTS.md).

## Files

| File | Contents | In git |
|---|---|---|
| `cloudflare.json` | Name, account, domain and plain settings | Your choice; nothing in it is secret |
| `.env.cloudflare` | Secret values, such as `APP_SECRET` | Never; it is ignored |
| `wrangler.jsonc` | Template shared by everyone | Yes; do not edit it |

**Keep a copy of `.env.cloudflare`.** Cloudflare does not show a secret again, and `APP_SECRET` is needed to restore or move the site.

## Settings

Most things are set in the panel. The [variables in the README](../README.md#configuration) also work here: put plain ones under `vars` in `cloudflare.json` and secret ones in `.env.cloudflare`, then deploy.

```json
{ "name": "my-blog", "domain": "blog.example.com", "vars": { "EMAIL_FROM": "Blog <hello@example.com>" } }
```

- **Email:** any SMTP server on port 465 or 587. Port 25 is closed on Cloudflare. Under **System → Integrations** in the panel there is a shortcut for Cloudflare's own email service.
- **`ADMIN_EMAIL`:** where messages to the administrator go. Put it in `.env.cloudflare` if you prefer not to have it in a file that may be committed.
- **Keys for outside services** (AI, Search Console, Bluesky…): enter them under **System → Integrations**; changing one there needs no deployment.
- **Bot protection:** comment and contact forms stay closed until you choose one under **System → Integrations**.

## Update

```bash
git pull
```

```bash
pnpm install
```

```bash
pnpm cloudflare:deploy
```

Database migrations run when the new version starts. Take a backup first from **System → Backup and data**.

## Change the domain

Change `domain` in `cloudflare.json` and run `pnpm cloudflare:deploy`. Passkeys belong to a domain: at the new address sign in with your password (or a recovery code) and add the passkeys again.

## Backups, restoring and moving

See [Backups](operations.md#backups).

## Logs

```bash
pnpm wrangler tail my-blog
```

## Remove the site

Deleting the Worker deletes the database with it. Download a backup first.

```bash
pnpm wrangler delete my-blog
```

The buckets stay. Delete them in the dashboard when you no longer need the images and backups.

## Known limits

- The site runs in one place in the world, near where it was first opened. Distant visitors wait a little longer for pages; compiled files come from Cloudflare's network everywhere, and images from its cache on a site with its own domain.
- The site has 128 MB of memory. Very large images (above about 12 MB) may fail to upload.
- Images cannot be moved between Docker and Cloudflare with a command yet; the database can.

## Without the setup command

`wrangler.jsonc` is an ordinary configuration. `pnpm build:cloudflare` writes the result to `dist/cloudflare/worker`, with its own `wrangler.json`, which any wrangler version can deploy. You then set the bucket names, `SITE_URL` (variable) and `APP_SECRET` (secret) yourself.
