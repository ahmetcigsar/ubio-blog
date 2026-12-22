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

These hold everywhere: visitor pages, the panel, the sign-in page, emails and the themes in `themes/`.

- **No accent stripe on one side of a box.** Never draw a thick coloured line on the left or right edge of a notice, card, quote, summary, list item or message. On rounded corners it bends into a notch and looks broken. This covers every way of drawing it: `border-inline-start: 3px …`, `border-left`, `border-s-2`, `box-shadow: inset 3px 0 0 …` and a narrow bar drawn with `::before` or an absolutely placed element.
- **To set a box apart,** give it an even 1px border on all four sides and a light tint of its colour (`color-mix(in srgb, var(--c) 9%, var(--tile))`), as `.notice` and `.prose .callout` do. An icon or a heavier title can add emphasis.
- **To mark the current item in a list or menu,** use a tinted background and a stronger text or icon colour, never a bar beside it.
- A 1px line between two columns is a divider, not a stripe, and is fine.

`tests/design.test.ts` fails when a stripe comes back.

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
