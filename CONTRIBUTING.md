# Contributing to Ubio Blog

Thanks for taking the time to help. The project is young and maintained by one person, so the most useful contributions right now are bug reports, fixes and translations of the interface strings.

Issues and pull requests are welcome in English or Turkish.

## Before you start

- **Bugs:** open an issue with the steps to reproduce, what you expected and what happened. Include the version and commit you are running (shown in the panel under **System → Version**) and how you run the site (Docker or `pnpm dev`).
- **Features and larger changes:** open an issue first and wait for a reply before writing code. It saves you from building something that will not be merged.
- **Security problems:** do not open a public issue. Follow [SECURITY.md](SECURITY.md).

### Scope

The project is one person's site in one container with one SQLite file. Changes that keep it that way are easy to accept. These are out of scope:

- Multiple users or roles
- A plugin system that loads third-party code
- Acting as an ActivityPub server
- Embedding third-party social feeds or any script that sets cookies on visitor pages
- Usage telemetry

## Setup

You need Node 24 (see [.nvmrc](.nvmrc)) and pnpm.

```bash
pnpm install
```

Create a `.env` file:

```ini
ADMIN_EMAIL=you@example.com
```

```bash
pnpm dev
```

The site runs at `http://localhost:4321` and the panel at `/admin`. The sign-in code is printed to the dev server's output. The development database and uploads live in `data/`, which is ignored by git.

## Checks

CI runs these on every pull request:

| Command | What it does |
|---|---|
| `pnpm audit --prod --audit-level high` | Fails on known high or critical vulnerabilities in runtime dependencies |
| `pnpm check` | Type checking |
| `pnpm test` | Unit tests |
| `pnpm test:e2e` | Builds the site and tests it through a real server |
| `pnpm test:e2e:cloudflare` | The same tests in Cloudflare's local runtime; no account needed |

Run at least `pnpm check` and `pnpm test` before you open a pull request. Tests never touch your development database: each test file opens its own temporary SQLite file.

If you change behaviour, add or update a test for it.

There is no linter or formatter yet. Match the code around your change: two-space indentation, single quotes, semicolons.

## Conventions

**Visitor pages stay light.** They are rendered on the server and load no client framework. The JavaScript sent to visitors is kept within a budget of about 3 KB. React, Tailwind and shadcn/ui are used in the admin panel only (`src/components/admin`, `src/pages/admin`).

**No third-party requests from visitor pages.** No external scripts, fonts, trackers or cookies. The only exceptions are the optional ones a site owner turns on (Turnstile, Cloudflare Web Analytics).

**Interface strings.** Visitor-facing text lives in `src/locales/<code>.json`, in ICU MessageFormat. Add every new key to all eight files; `tests/languages.test.ts` fails if one is missing. If you do not speak a language, say so in the pull request and leave your best attempt. Corrections from native speakers are very welcome. Use logical CSS properties (`margin-inline-start`, not `margin-left`), because Arabic is laid out from right to left.

**Admin panel strings.** The English text is written in the code and is also the key: `pt('Save')`, or `pt('{n} {n|post|posts}', { n })` with a variable and a plural. Use `<Rich>` when the text contains a link or bold words (`<0>…</0>`), and add ` ##context` to the key when the same English word needs two translations; the suffix is never shown. Put the translations in `src/panel-text/<code>.json`, one file for each of the seven other languages. `tests/panel-text.test.ts` fails if a key is missing or unused, or if its variables, tags or number of plural forms differ. Languages without plurals use one form and Arabic uses six (`{n|zero|one|two|few|many|other}`). The panel is laid out from right to left in Arabic: use logical classes (`ms-2`, `text-start`, `start-0`, not `ml-2`, `text-left`, `left-0`) and give addresses that are not in a code style the `adres` class. Text at module level must be a getter or a function, because the server evaluates a module only once while the panel language can change.

**No accent stripes.** A box never gets a thick coloured line on one side only (`border-inline-start: 3px`, `border-s-2`, `box-shadow: inset 3px 0 0`, a narrow `::before` bar): on rounded corners it bends into a notch. Use an even 1px border and a light tint instead. `tests/design.test.ts` checks this; the full rule is under "Design rules" in [AGENTS.md](AGENTS.md).

**Database changes.** Edit `src/db/schema.ts`, then generate a migration and commit it:

```bash
pnpm drizzle-kit generate
```

Migrations are applied automatically when a real site starts, on top of existing data. Never edit a migration that has already been merged, and make sure a new one works on a populated database.

**Configuration.** Document every new environment variable in [.env.example](.env.example). A new integration must be optional, and the site must keep working without it and without any external account.

**Dates and times.** Use the helpers in `src/lib/time.ts`. The site's time zone is a setting; do not hard-code one.

**Untrusted input.**

- Markdown is rendered through `src/lib/server/markdown.ts`, which sanitises the output. Text from visitors (comments, contact messages, webmentions) is printed as escaped text. Do not pass anything else to `set:html` or `dangerouslySetInnerHTML`.
- A request to an address that comes from a visitor or from content must never reach a private network. See `src/lib/server/safe-fetch.ts` for the existing guard.
- Inline scripts are allowed by hash only and inline event handlers (`onclick=`) do not run in production.

**Names.** Route files under `src/pages` have English names. Visitors see each language's own words (`routes.*` in the locale files); `src/lib/site-paths.ts` and `resolveLocalePath` map them to the files, so never link to a file name directly: use `path()` from `src/lib/i18n.ts`. Never assume a default language either: use `defaultLocale()`. Identifiers are in English. Code comments are in Turkish; new comments may be in Turkish or English.

## Commits and pull requests

- Branch from `main` and keep one topic per pull request.
- Write a short subject line that names the area and the change, as in the existing history: `Area: what changed`. Turkish or English.
- In the pull request, say what changed and why. Add screenshots for visible changes, and mention any migration.
- If a site owner would notice the change, add a line under **Unreleased** in [CHANGELOG.md](CHANGELOG.md).

## Versions

Version numbers follow [Semantic Versioning](https://semver.org). The number lives in `package.json` and is shown in the panel; releases are tagged `vX.Y.Z`. A patch release contains only fixes, a minor release adds features, and breaking changes come only with a new major version, listed under **Upgrade notes** in the changelog.

To cut a release, the maintainer:

1. Moves the **Unreleased** entries in `CHANGELOG.md` under a new heading, `## X.Y.Z - YYYY-MM-DD`.
2. Sets the same number as `version` in `package.json`.
3. Merges the change into `main`.

CI does the rest. After the tests pass, the `release` job tags the commit `vX.Y.Z` and creates the GitHub release from that changelog section, and the `image` job builds the Docker image for `linux/amd64` and `linux/arm64` and pushes it to the GitHub Container Registry as `X.Y.Z`, `X.Y` and `latest`. If the changelog section is missing or empty, the job fails and nothing is published. Pushes that do not change the version publish nothing.

The image for an existing tag can be built by hand from **Actions → Image → Run workflow**.

## License

By submitting a contribution, you agree that it is licensed under the [MIT License](LICENSE).
