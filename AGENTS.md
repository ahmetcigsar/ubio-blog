# Ubio Blog

A self-hosted personal site and CMS. "Ubio Blog" is the name of the software; never write it into a visitor page as the name of someone's site.

## Development

When starting the dev server, use background mode:

```
astro dev --background
```

Manage the background server with `astro dev stop`, `astro dev status`, and `astro dev logs`.

## Documentation

Full documentation: https://docs.astro.build

Consult these guides before working on related tasks:

- [Adding pages, dynamic routes, or middleware](https://docs.astro.build/en/guides/routing/)
- [Working with Astro components](https://docs.astro.build/en/basics/astro-components/)
- [Using React, Vue, Svelte, or other framework components](https://docs.astro.build/en/guides/framework-components/)
- [Adding or managing content](https://docs.astro.build/en/guides/content-collections/)
- [Adding styles or using Tailwind](https://docs.astro.build/en/guides/styling/)
- [Supporting multiple languages](https://docs.astro.build/en/guides/internationalization/)

## Design rules

These hold for the panel, the sign-in page, emails and the site's own look (`src/views`, `src/components`, `src/layouts`, `src/styles`). They do **not** apply to themes: a theme in `themes/` or `src/themes/` may look any way its author wants (see [Themes](#themes)).

- **No accent stripe on one side of a box.** Never draw a thick coloured line on the left or right edge of a notice, card, quote, summary, list item or message. On rounded corners it bends into a notch and looks broken. This covers every way of drawing it: `border-inline-start: 3px …`, `border-left`, `border-s-2`, `box-shadow: inset 3px 0 0 …` and a narrow bar drawn with `::before` or an absolutely placed element.
- **To set a box apart,** give it an even 1px border on all four sides and a light tint of its colour (`color-mix(in srgb, var(--c) 9%, var(--tile))`), as `.notice` and `.prose .callout` do. An icon or a heavier title can add emphasis.
- **To mark the current item in a list or menu,** use a tinted background and a stronger text or icon colour, never a bar beside it.
- A 1px line between two columns is a divider, not a stripe, and is fine.

`tests/design.test.ts` fails when a stripe comes back.

In the panel, colours and sizes come from `src/styles/admin.css`; the comment at the top of that file explains them.

- **Surfaces go canvas → background → card → popover.** The menu stands on the grey `canvas`, the page is one white sheet (`background`) beside it. Boxes (`bg-card`) are flat: no shadow and no gradient, and only where they group something. Lists use the `liste` class, text fields and secondary buttons `bg-control`.
- **The main button is ink** (`bg-ink text-ink-foreground`, the default `Button`), one per page; everything else is `outline` or `ghost`. Blue means selected, on or a link.
- **Titles and large figures** use `font-semibold tracking-tight [font-stretch:112%]`.
- **State has its own colours:** `success`, `caution`, `destructive` and `info`. The section colours (`write`, `watch`, `read`, `listen`, `signal`, `sun`) say what a thing is and are used for icons and charts, never for good or bad.
- `text-<colour>` is the readable tone and `bg-<colour>` the vivid one. White text goes only on `bg-primary` and `bg-destructive`; on `bg-ink` use `text-ink-foreground`, which is dark in the dark theme.
- Coloured backgrounds and borders have three strengths: `/10`, `/20` and `/40`. The focus ring is always `ring-[3px] ring-ring/60`.
- Text sizes are `text-2xs` to `text-5xl`, with `text-ui` (13px) between `xs` and `sm`; corners are `sm`, `md`, `lg`, `2xl` and `full`.

`tests/panel-colors.test.ts` checks these and fails when text contrast falls below 4.5.

Panel pages are built from shared parts, so they look and work the same everywhere:

- **Shell:** on a wide screen search, New, notifications, "Open site" and the account menu are in the side menu and there is no top bar; on a phone they are in the top bar and the bottom menu. Menu items are in `nav.ts`: daily work first, settings in one group that opens and closes.
- **Page:** the title is drawn by `Admin.astro`. The main button goes in its `actions` slot, or in `PageActions` when it belongs to an island. On a phone put secondary buttons in a "…" menu.
- **Sections:** pages split by `?section=` use `Sections.astro`, not their own tabs.
- **Lists:** use `ListBar` (one row: status tabs, search, one Filters button, view), `useChunk` for long lists, `EmptyState` and `ListSkeleton`, `SwipeRow` for swipe and press-and-hold, and `BulkBar` for the selection. On a phone filters open from the bottom (`PopoverContent sheet`) and checkboxes appear only while selecting.
- **Touch:** nothing you press is under 40px on a touch screen. Classes such as `h-8` and `size-8` grow by themselves; a small link inside text gets the `dokun` class. Use `data-kucuk` only when a larger area around it does the same thing.
- **Width:** content wider than a phone goes in an `overflow-x-auto` box, or gets its width only from a breakpoint up.

`tests/touch.test.ts` checks these.

## Themes

There are two kinds. ZIP themes (`themes/`, [docs/themes.md](docs/themes.md)) are uploaded in the panel, change variables and CSS, and are checked because strangers write them. **Code themes** (`src/themes/<name>/`, [docs/code-themes.md](docs/code-themes.md)) are part of the build and draw the pages themselves.

- **When asked for a new design for the site, make a code theme** and leave the site's own look alone. There are no design rules for it, and nothing is off limits: photo grids, cards, shadows, rounded corners, category badges, capitals, sidebars and familiar magazine layouts are as welcome as unusual ones. A design the owner points to as an example comes before any general taste rule; match its level of finish and photography, but do not copy its code, images or brand.
- `layouts/Base.astro` decides who draws a page: the theme (its `Layout.astro` and view) or the site (`Frame.astro` and the slot). `Document.astro` holds what both share: `<head>`, SEO, colours, badges, the script.
- The site's stylesheets are linked with `?url` from `Base.astro` and `Home.astro`. Never `import` a stylesheet in a view, layout or component: Astro would load it on theme pages too.
- What a theme receives is a promise (`src/lib/theme-views.ts`, `src/lib/server/frame.ts`). Add fields freely; do not rename or remove them.
- A new visitor page passes `parts`, `view` and `data` to `Base`, and its view is added to `VIEW_FILES` and the guide.

`tests/code-themes.test.ts` checks these.

## The writing area

Posts, pages, newsletters and the other Markdown fields share `MarkdownPane` (`src/components/admin/post/`).

- **Markdown is the only stored form.** The live view (`cm/live.ts`) draws decorations over it and never changes the text. Tables and images are React widgets drawn through `cm/widget-store.ts`.
- **Text work is in plain functions** without React or CodeMirror (`blocks.ts`, `table.ts`, `quality.ts`, `diff.ts`, `seo-places.ts`, `note-place.ts`), tested in `tests/editor-blocks.test.ts`. Components reach the text through `EditorHandle` (`cm/handle.ts`), not through CodeMirror.
- **CodeMirror is loaded lazily** by `LiveArea.tsx`; do not import `cm/editor.ts` anywhere else.
- **A new block has to work everywhere:** the live view, `src/lib/server/markdown.ts` and its styles in `prose.css`, the preview in `admin.css`, RSS and `newsletter-mail.ts`. `tests/post-blocks.test.ts` checks the output.

## Two targets

The same code runs on Node (Docker) and on Cloudflare (a Worker with one Durable Object). `pnpm build` makes the Node target, `pnpm build:cloudflare` the Cloudflare one.

- Code that depends on the environment goes in `src/platform/node` and `src/platform/cloudflare`, with the same exports, and is imported as `@platform/<module>`. Do not import `sharp`, `better-sqlite3`, `node:fs` and similar packages anywhere else; `tests/platform.test.ts` checks this.
- Background work goes in `src/lib/server/schedule.ts`. Do not start timers elsewhere: on Cloudflare the site is unloaded when it is idle, so nothing kept in memory survives.
- SQL has to stay within the limits of Durable Objects: statements up to 100 KB, at most 5 parts in a `UNION`, `LIKE` patterns up to 50 bytes (use `contains` in `src/db/contains.ts`).
- Run `pnpm check`, `pnpm test`, `pnpm test:e2e` and `pnpm test:e2e:cloudflare`. None of them needs a Cloudflare account.

## Deploying to Cloudflare for the user

Follow [docs/cloudflare.md](docs/cloudflare.md). In short:

1. Check the sign-in with `pnpm wrangler whoami`. If nobody is signed in, ask the user to run `pnpm wrangler login`; do not ask for a password or a token.
2. Ask for the name and the domain if they were not given.
3. Run `pnpm cloudflare:setup --name <name> [--domain <domain>]` **without** `--yes`. It changes nothing and prints the account and what will be created. Show this to the user and wait for their approval.
4. Run the same command with `--yes`, then give the user the setup link. Do not open it yourself: the link signs in and the user has to add their own passkey.
5. Tell the user to keep a copy of `.env.cloudflare`. Never print it or commit it.

To update an existing site run `pnpm cloudflare:deploy`, after asking. Never run `wrangler delete`, change `SITE_OBJECT` or delete a bucket unless the user asked for exactly that: the database lives inside the Worker.
