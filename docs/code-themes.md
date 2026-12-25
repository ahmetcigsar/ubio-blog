# Code themes

A code theme draws the pages of the site itself. It lives in this repository under `src/themes/<name>/`, is written as [Astro](https://docs.astro.build/en/basics/astro-components/) components with its own CSS and scripts, and is built together with the site. Nothing about the look is prescribed: the HTML, the menu, the grid, animations, SVG, video and fonts are all yours, and none of the site's own CSS is loaded on the pages the theme draws.

| | [ZIP theme](themes.md) | Code theme |
|---|---|---|
| Changes | Colours, fonts, sizes, CSS, blocks of the home page | Everything on the page |
| Site's own CSS underneath | Always | Only if you ask for it |
| Scripts, HTML, SVG | No | Yes |
| Installed by | Uploading it in the panel | Adding the folder and building the site |
| Made for | Sharing with other sites | Your own site |

It is chosen like any other theme, under **Appearance → Theme → Themes**, and **Preview** shows it only to you. Content, settings, addresses, SEO tags, feeds and security headers stay with the site.

## Make one

1. Copy [`src/themes/_starter`](../src/themes/_starter) to `src/themes/<name>`. The folder name (lower-case letters, digits and hyphens) is the theme's identity. Folders that start with `_` are samples and are not shown in the panel.
2. Change `name` and `author` in `theme.json`.
3. Start the site with `astro dev --background`, open the panel and preview the theme.
4. Draw the pages you want. A page the theme has no file for opens in the site's own look, with the theme's colours and values.

```
src/themes/<name>/
  theme.json        required
  theme.css         loaded on the pages the theme draws
  Layout.astro      required: menu, <main id="icerik"> and footer
  Head.astro        optional: extra tags for <head>
  Default.astro     optional: every page that has no file of its own
  Home.astro, …     the pages (see below)
  preview.webp      optional, shown in the panel (16:9; also .png, .jpg or .avif)
  parts/…           your own components, images, fonts and scripts, in any folders you like
```

`tests/code-themes.test.ts` checks the files of every theme.

## theme.json

`name`, `version`, `author`, `url`, `license`, `description`, `colors` and `values` are the same as in a [ZIP theme](themes.md#themejson); `format` and `id` are not needed. There is one more field:

| `siteCss` | On the pages the theme draws |
|---|---|
| `false` (default) | Only the variables and a few helpers: `.sr-only`, `.skip`, `.hp`, `[hidden]` and the administrator's badges |
| `"prose"` | Also the look of Markdown text (`.prose`): callouts, code, tables, galleries, players |
| `true` | The whole stylesheet of the site, so that its ready-made components keep their look |

Whatever is loaded sits in a CSS layer called `site`. Your rules are outside it and win without `!important`, however short their selector is.

`colors` is worth filling in even when you only use your own CSS: the browser's address bar and the pages you do not draw follow it.

## Pages

Every file gets `frame`, `page` and the data of its page. The exact types are in [`src/lib/theme-views.ts`](../src/lib/theme-views.ts); `ViewProps` gives you completion and errors in the editor:

```astro
---
import Prose from '../../components/Prose.astro';
import type { ViewProps } from '../../lib/theme-views';
type Props = ViewProps<'post'>;
const { frame, post, html, next } = Astro.props;
---
<h1>{post.title}</h1>
<Prose html={html} />
```

| File | Page | Data |
|---|---|---|
| `Home.astro` | Home | `profile`, `lead` (the featured or newest post), `posts` (the next 24), `more`, `reviews`, `popular` (most read in the last 30 days; empty until visits are counted), `tags`, `categories` (with `count`, `intro` and the `cover` of the newest post that has one), `years`, `socials`, `links` |
| `Posts.astro` | All posts, a tag, a category | `kind`, `title`, `intro`, `posts`, `pager`, `categories`, `back`, `feed`, `allTags`, `allSeries`, `untranslated` |
| `Post.astro` | A post or a review | `post`, `html`, `toc`, `summary`, `updated`, `author`, `series`, `newer`, `older`, `related`, `next`, `review`, `similar`, `translations`, `draft`, `comments`, `notes`, `newsletter`, `show` |
| `Page.astro` | A page made in the panel | `title`, `intro`, `cover`, `html`, `lang`, `toc`, `wide`, `up`, `children`, `draft`, `locked`, `notes` |
| `About.astro` | About | `title`, `html`, `image`, `socials` |
| `Tags.astro`, `Series.astro` | All tags, all series | `title`, `intro`, `tags` or `series`, `back` |
| `Year.astro` | A year in review | `year`, `title`, `intro`, `years`, `posts` |
| `Search.astro` | Search | `query`, `searched`, `message`, `total`, `posts`, `pages`, `downloads`, `tags`, `recent`, `topTags` |
| `Reviews.astro` | Reviews, a review category or list | `title`, `intro`, `reviews`, `pager`, `total`, `average`, `categories`, `back`, `feed` |
| `Links.astro` | Links | `profile`, `socials`, `followers`, `items`, `share`, `vcard` |
| `Contact.astro` | Contact | `title`, `intro`, `form`, `sent`, `error`, `values`, `fields`, `topics`, `links` |
| `Privacy.astro` | Privacy policy | `title`, `html`, `updated` |
| `Newsletter.astro` | Newsletter archive and one issue | `title`, `intro`, `issue`, `issues`, `back`, `feed` |
| `NotFound.astro` | Page not found | `title`, `text`, `recent` |
| `Subscribe.astro`, `Downloads.astro`, `Download.astro` | Subscription, downloads, one download | Only `<slot />` |

**`<slot />` is the site's own version of the page's content.** Use it when you want your own frame or heading but not to rewrite a form: `Contact.astro` can be a title and a `<slot />`. If you leave it out it is not drawn at all. Its markup is the site's, so it needs `"siteCss": true` or your own rules for its classes.

**`Default.astro`** is drawn for every page without a file of its own, with the site's content in `<slot />`. With it the whole site stands in your frame.

**`Head.astro`** is drawn inside `<head>` on the pages the theme draws: preloaded fonts, extra `<meta>` tags. The title, description, share image and structured data are already there.

### The frame

`Layout.astro` is drawn around every page of the theme and must contain `<main id="icerik">` around its `<slot />`: the skip link and scripts look for it. `frame` holds what a menu and a footer need:

- `site` (`name`, `tagline`, `job`, `description`, `home`), `menu` (everything in order) or its parts `sections`, `pages` and `links`, `more`, `footer`
- `languages` (the same page in the other languages), `language`, `socials`, `search`, `privacy`, `rss`, `note`, `year`
- `announcement`: draw it with `<Announcement frame={frame} />`
- `subscribe`: whether the footer should offer the subscription form
- `d`: the words of the interface in the visitor's language, such as `d.nav.search`. Use them instead of writing words into the theme, so that it works in every language.

`page` says which page is open: `view`, `current`, `title`, `description`.

### Ready-made parts

Import what you do not want to write: `Picture` (sizes, AVIF and WebP, focus point), `Prose`, `Comments`, `Subscribe`, `Share`, `Stars`, `ReviewBox`, `SearchField`, `Turnstile`, `DraftNotes` and `MenuIcon` from `src/components`, and `formatDate` from `src/lib/format`. `<Comments {...comments} />`, `<DraftNotes {...notes} />` and `<Stars {...post.rating} label="…" />` take their data as it is.

These behaviours come from the shared script and need only the markup:

- A `<button class="theme-toggle" hidden>` with `data-label`, `data-auto`, `data-light` and `data-dark` switches between light and dark.
- Text in `.prose` gets copy buttons on code, players that load on click, and image zoom (`"siteCss": "prose"` styles them).
- Keep `id="s-out"` around the results in `Search.astro`: the quick search window on the pages you do not draw reads it.

## CSS and scripts

- **Put styles in `theme.css`,** or in a scoped `<style>` in a component. `<style is:global>`, a scoped `<style>` that targets `:root`, `html` or `body`, and `import './x.css'` are refused by the tests: Astro would put them on pages of the site that the theme does not draw. `import url from './x.css?url'` is fine.
- **Fonts and images** are files in the theme: `url('./fonts/name.woff2')` in CSS, `import photo from './photo.webp?url'` in a component. The security policy does not allow fonts and scripts from other sites.
- **Scripts** go in a `<script>` in the component that needs them. Inline event attributes such as `onclick` are blocked by the security policy.
- **Light and dark:** visitors can choose either. Use `light-dark()`, or write `:root { color-scheme: dark; }` in `theme.css` if the theme has only one.
- The owner's accent colour arrives as `--c`, and fonts chosen in the panel as `--f-head`, `--f-body` and so on. Using them is up to you: `font-family: var(--f-head, "My Font")`.
- Custom CSS from the panel loads after the theme and wins over it.

The design rules in `AGENTS.md` are for the panel and the site's own look. They do not apply to themes: cards, photo grids, shadows, badges, capitals and side columns are all fine.

## What stays the same

The admin panel, share images, emails, the sign-in page and the maintenance page are not drawn by a theme. A code theme is part of the program: it can read whatever the site can, so add only themes you trust.
