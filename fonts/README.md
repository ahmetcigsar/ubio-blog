# Fonts

The `site-sans-*` files are derived from GitHub's Mona Sans font (SIL Open Font License 1.1, see `OFL.txt`).
Because the license reserves the name "Mona", the modified files carry the name "Site Sans".

- `site-sans-heavy.ttf`, `site-sans-medium.ttf`: static instances (latin + latin-ext) for share cards (`/og/...png`). The renderer (resvg) cannot read variable fonts or woff2.
- `../src/assets/fonts/site-sans-turkish.woff2`: a small subset with only the letters specific to Turkish (ğ Ğ ş Ş İ); the site loads it instead of the 33 KB latin-ext file. The letter ı is in the main latin file.

Share cards in non-Latin scripts use Noto Sans (SIL Open Font License 1.1). Those files are not in this folder: the server downloads them when they are first needed and keeps them next to the database (see `src/lib/server/og-fonts.ts`).
