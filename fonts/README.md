# Fonts

The `site-sans-*` files are derived from GitHub's Mona Sans font (SIL Open Font License 1.1, see `OFL.txt`).
Because the license reserves the name "Mona", the modified files carry the name "Site Sans".

- `site-sans-heavy.ttf`, `site-sans-medium.ttf`: static instances (latin + latin-ext) for share cards (`/og/...png`). Satori cannot read variable fonts or woff2.
- `../src/assets/fonts/site-sans-turkish.woff2`: a small subset with only the letters specific to Turkish (ğ Ğ ş Ş İ ı); the site loads it instead of the 33 KB latin-ext file.
