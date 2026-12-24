# Themes

A theme changes how the public site looks: colours, fonts, sizes, styling and, if it wants, the layout of the home page. It is a ZIP file with a short description, optional CSS, images and fonts. It contains no code, so it cannot read data, add features or change the admin panel.

Themes are managed under **Appearance → Theme → Themes**. An uploaded theme is not used until it is activated, and **Preview** shows it only to you. **Ubio Theme** is the design that comes with the site; activating it goes back to the original look. Content, settings and the theme's files are separate, so switching themes loses nothing.

## Make a theme

1. Download the starter theme from the bottom of **Themes** in the panel, or copy [`themes/starter`](../themes/starter).
2. Change `id`, `name` and `author` in `theme.json`.
3. Change colours and values in `theme.json`. Add `theme.css` rules for anything variables cannot do.
4. Zip the files (or the folder that holds them), upload the ZIP and preview it.
5. To update a theme, raise `version` and upload it again with the same `id`. It replaces the old one.

In a copy of this repository, `pnpm theme:pack themes/poster` writes the ZIP to `dist-themes`.

Four complete examples are in the repository:

| Theme | What it shows |
|---|---|
| [`themes/poster`](../themes/poster) | Flat section colours, no borders or shadows, wide heavy headings |
| [`themes/deck`](../themes/deck) | Matte panels, condensed headings, buttons that press down |
| [`themes/gazette`](../themes/gazette) | A news front page: its own home page layout, rules instead of tiles |
| [`themes/glossy`](../themes/glossy) | A magazine: a cover in the accent colour, a feature spread, and a font of its own |

## What is in the package

```
theme.json            required
theme.css             optional
preview.webp          optional, shown in the panel (16:9; also .png, .jpg or .avif)
images/…              optional: .webp, .png, .jpg, .avif
fonts/…               optional: .woff2
README.md, LICENSE    allowed, not stored
```

Anything else is refused, including scripts, HTML and SVG.

| Limit | Value |
|---|---|
| ZIP file | 5 MB |
| Unpacked | 6 MB |
| One image or font | 1.5 MB |
| `theme.css` | 200 KB |
| Files | 60 |
| All installed themes together | 24 MB |

## theme.json

```json
{
  "format": 1,
  "id": "my-theme",
  "name": "My theme",
  "version": "1.0.0",
  "author": "Your name",
  "url": "https://example.com",
  "license": "MIT",
  "description": "One sentence about the theme.",
  "colors": {
    "bg": ["#eceef3", "#060709"],
    "code-bg": "#0b0d12"
  },
  "values": {
    "r": "1rem"
  }
}
```

`format`, `id`, `name`, `version` and `author` are required. `format` is `1`, or `2` if the theme has a [home page layout](#home-page-layout). `id` uses lowercase letters, digits and single hyphens. Leave out every colour and value you do not want to change; the built-in one is used.

### Colours

Write a colour as `["light", "dark"]`, or as one value used in both. Hex, `rgb()`, `hsl()`, `hwb()`, `lab()`, `lch()`, `oklab()`, `oklch()` and `transparent` are accepted.

| Name | Used for |
|---|---|
| `bg` | Page background; also the browser's bar on phones |
| `tile` | Tiles and the menu bar |
| `tile-2` | Areas inside a tile |
| `sunk` | Recessed areas |
| `glass` | Menu bar after scrolling |
| `raised` | Raised controls |
| `line`, `line-2` | Thin and stronger lines |
| `ink`, `ink-2`, `ink-3` | Main text, secondary text, small details |
| `write`, `watch`, `read`, `listen` | Section colours |
| `signal` | Pages without a section |
| `on-c` | Text on a section colour |
| `shade`, `shade-soft`, `highlight` | Parts of shadows and the light edge |
| `art-bg`, `art-ink`, `art-scrim` | Text and controls on top of images |
| `code-bg`, `code-ink`, `code-dim`, `code-comment`, `code-keyword`, `code-string`, `code-constant`, `code-function`, `code-link`, `code-button`, `code-button-ink` | Code blocks |

The upload reports text colours with a contrast below 4.5. This is a warning; the theme is installed.

If the owner picks another accent colour in the panel, it takes the place of `write`.

### Values

| Name | Used for |
|---|---|
| `font`, `mono` | Text font and fixed-width font |
| `h1` | Size of page headings |
| `r`, `r-md`, `r-sm` | Corner radius: tiles, medium and small parts |
| `r-btn`, `r-ctl` | Corner radius: buttons, filters and tags; menu items and input fields |
| `gap` | Space between tiles |
| `gutter` | Space at the sides of the page |
| `max` | Width of the page |
| `measure` | Width of post text |
| `shadow`, `shadow-lift` | Shadow of tiles, and of tiles under the pointer |
| `ease` | Timing curve of movements |

## Home page layout

Without this the home page keeps its built-in layout. To change it, set `format` to `2` and list the blocks in `home`, in the order they should appear:

```json
"format": 2,
"home": [
  { "block": "lead", "size": "two-thirds" },
  { "block": "posts", "size": "third", "count": 6 },
  { "block": "topic", "style": "cards", "count": 3 },
  { "block": "topic", "size": "half" },
  { "block": "year", "size": "half" }
]
```

| `block` | What it shows |
|---|---|
| `lead` | The featured post, or the newest one |
| `posts` | The newest posts |
| `topic` | Posts with one tag, under the name of the tag |
| `reviews` | The newest reviews (Reviews module); left out while the module is off or there is no review |
| `profile` | Picture, name, tagline and the main buttons |
| `social` | Social accounts |
| `year` | The year in numbers |

| Field | Values | If left out |
|---|---|---|
| `size` | `full`, `two-thirds`, `half`, `third` | `full` |
| `style` (only `posts`, `topic` and `reviews`) | `list` (rows), `cards` (with covers) | `list` |
| `count` (only `posts`, `topic` and `reviews`) | 1 to 12 posts | 4 |

There can be up to 12 blocks. `posts`, `topic` and `reviews` can be repeated; the others can be used once.

- **The owner picks the tags.** A theme cannot know them. They are chosen under **Site → Menu and home page → Home page topics**, one for each `topic` block. An empty choice takes the tag with the most posts.
- **A post appears once.** Posts shown in one block are skipped in the blocks below it.
- **Empty blocks are left out,** and the last block of a row grows to fill it. The page has no holes on a site with little content.
- **Tablets show two columns and phones one,** in the order you wrote.
- **Versions before 1.7 refuse `format` 2** and ask for an update.
- **The `reviews` block was added in 2.0.0.** Earlier versions refuse a theme that uses it.

In CSS, `.home` is the whole page and every block is a `.home-block` with its name and size: `.home-block[data-block='topic']`, `.home-block[data-size='third']`. `posts` and `topic` with `cards` are a `.home-section` with a `.sec-h` heading and `.post-card` tiles inside `.post-cards`. With `list` they are a `.tile` with a `.tile-h` heading and `.rows`. `reviews` with `cards` is a `.home-section` with `.review-card` tiles inside `.review-cards`.

## theme.css

In CSS every name above is a variable, such as `var(--tile)`. `var(--c)` is the colour of the current section or tile.

### Classes you can rely on

These classes stay in place in minor releases. Other class names belong to the site and can change in any version.

| Area | Classes |
|---|---|
| Frame | `.wrap`, `.site-head`, `.head-bar`, `.brand`, `.nav-list`, `.nav-dot` and `.nav-mark` (the colour or icon of a menu item), `.head-search`, `.sheet` (phone menu), `.announce`, `.site-foot`, `.foot-top`, `.foot-bar` |
| Tiles and headings | `.tile`, `.art-full` (a tile covered by an image), `.tile-h`, `.sec-h`, `.page-head`, `.back-link` |
| Home page | `.home`, `.home-block`, `.home-section`, `.post-cards`, `.post-card` |
| Content | `.lead`, `.rows`, `.prose` (with `.callout`, `details`, `.task` and `.task-box`, `.post-button`), `.post-head`, `.post-body`, `.tags`, `.social-list` |
| Reviews | `.rating` (the stars and the number; `--star` sets the colour of the icons, otherwise `--c`; `.is-star`, `.is-heart`, `.is-dot`, `.is-square`, `.is-bar`, `.is-emoji`, `.is-none` by icon; `data-tone="low"`, `"mid"` or `"high"` when ratings are coloured by score, using `--score-low`, `--score-mid` and `--score-high`), `.review-box` (the box in a review post; `.is-compact`, `.is-side`), `.rv-badge` (verdict badge), `.rb-facts` (details), `.rb-chart` with `.is-bars`, `.is-radar`, `.is-rings` or `.is-segments`, `.rb-history`, `.rb-where`, `.review-cards` (`.is-grid`, `.is-list`, `.is-tight`; `--rc-ratio` is the image ratio), `.review-card`, `.rs-trend` (average by year) |
| Controls | `.btn`, `.field` (the label and its input), `.filters`, `.pager`, `.search-field`, `.notice`, `.empty-state` |

### What is refused

- Addresses outside the package. `url()` works only with files in the theme, relative to `theme.css`: `url('images/grain.webp')`.
- `@import`, `@namespace` and other rules that can load something.
- `image-set()`, `image()` and `src()`.

The upload names the line of the first problem.

### Useful to know

- **Some tiles have their own background.** Write `main .tile.tile`, or add `:not(.art-full)`, so that your rule wins without `!important`.
- **Keep the owner's typography choices.** Fonts, weights and sizes chosen in the panel arrive as variables. Put your value second: `font-weight: var(--w-head, 900)`. The weights are `--w-head` (headings), `--w-sub` (subheadings), `--w-ui` (menu and buttons) and `--w-body`.
- **The site's own font is variable.** Mona Sans has weights from 200 to 900 and widths from 75% to 125% (`font-stretch`), so a theme can look different without bringing a font.
- **Use `light-dark()` for colours in CSS,** because visitors can choose light or dark themselves.
- **Use logical properties** such as `margin-inline-start`. The site also runs right to left.
- **Do not put a thick coloured line on one side of a box.** On rounded corners it bends into a notch. The site's own notices, quotes and callouts use an even border and a light tint; keep it that way in a theme.
- **Below 40rem the home page uses a plainer layout** without tile backgrounds. Put tile backgrounds inside `@media (width >= 40rem)`.
- **A menu that does not fit** turns into the menu button, so wide fonts are safe.
- **Leave focus outlines visible,** and put movement inside `@media (prefers-reduced-motion: no-preference)`.

Custom CSS from the panel loads after the theme and wins over it.

### Check before you share it

- Home, a post with code and images, and search
- Light and dark
- A phone, a tablet and a wide screen
- A right-to-left language such as Arabic

Include the licence of every font and image, and use only those that allow redistribution.

## What a theme does not change

- The admin panel and setup wizard
- Share images, emails and the maintenance page
- The structure of pages other than the home page: a theme can restyle and hide parts, not add them

Pages are cached, so visitors can see the old look for about five minutes after a change, or longer if a service in front of the site caches pages.
