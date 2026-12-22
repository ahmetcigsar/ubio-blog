# Ubio Blog security roadmap

Review dated 22 December 2026, based on 2.0.0. It covers the Security page of the panel, sign-in, sessions, the activity log, response headers, backups and the release process. It is a code review, not a penetration test: nothing here was attacked on a running site, and the visitor-facing forms and theme uploads were not examined in depth.

**Status, 22 December 2026:** everything below is done except the parts listed here.

- **Authenticator app (TOTP)** as a second step (4.1). Passkeys, email codes and recovery codes cover it for now.
- **`'unsafe-inline'` for `style` attributes** (step 4, item 3). `<style>` blocks on visitor pages are now allowed only by hash; attributes, and the panel, still need it.
- **Trusted Types** (step 4, item 1) are on in report-only mode. Enforce them after a release without reports in the browser console.
- **The hardened `compose.yaml` and the image with provenance and SBOM** (step 4, items 4 and 6) were written without Docker at hand. Try them once before the next release.

The text below is the original review.

Priority and effort markers are the same as in [roadmap.md](roadmap.md): P1 first, P2 when its turn comes, P3 optional; S a few hours, M about a day, L a few days of a person's work.

## 1. What is already in place

- Passwords are stored as scrypt hashes, need at least 12 characters, and a wrong username takes as long as a wrong password.
- Passkeys require user verification; each challenge is kept on the server and works once.
- Session tokens are stored only as hashes, in `__Host-` cookies on HTTPS. Sessions end after a set time or when they are not used.
- Important actions ask for the sign-in again after 10 minutes. A sign-in from a new device sends an email.
- Scripts are allowed by hash, forms are checked for their origin, requests to private networks are refused, and the client address is trusted only from Cloudflare or a local proxy.
- Keys of connected services are encrypted with AES-256-GCM. CI stops on known high-severity vulnerabilities in runtime dependencies.

## 2. Step 1: close the gaps (P1)

| # | Gap | What to do | Where | Effort |
|---|---|---|---|---|
| 1 | **Changing the password leaves every other session open.** Someone who already got in stays in. | End the other sessions when the password changes, and say so in the form. | `setCredentials` in `auth.ts`, the `parola` action in `security.astro` | S |
| 2 | **Changes to sign-in are silent.** Email is sent only for a new device and a used recovery code. A changed password, an added or deleted passkey, a new API key, another mail server or another panel address appear only in the activity log. | One `notifySecurityChange()` that sends an email for each of these. When the mail server changes, send it through the old one. | `auth.ts`, `system.ts`, `connections.ts` (API) | M |
| 3 | **Attempt limits and passkey challenges are kept in memory.** They are lost when a Node server restarts and whenever the Cloudflare target is unloaded while idle. An attacker who waits gets new attempts, and a slow passkey sign-in can fail. | Keep the limits for `giris`, `parola`, `kurtarma`, `dogrula` and the challenges in a small table with an expiry. Public form limits can stay in memory. | `security.ts`, `auth.ts` | M |
| 4 | **Sign-out misses sessions with the old cookie name.** `currentSession` still accepts `ab_oturum`, but `destroySession`, `listSessions` and `revokeOtherSessions` read only the new name: such a session survives "Sign out". | Read the token in one place and use it everywhere, or drop the old name. | `auth.ts` | S |

## 3. Step 2: stricter checks on the Security page (P1–P2)

The page now shows what needs attention first, so better checks have a direct effect.

| Check | Today | Proposed |
|---|---|---|
| Sign-in attempts | One failed attempt in 7 days turns the page red, so the warning soon stops meaning anything | A suggestion from 5 a day. Red when attempts come from several networks, or when a sign-in from a new device follows failed attempts |
| Passkey | One is enough | One: suggestion to add a second. Two or more: passed (`SECURITY.md` already advises two) |
| Password | Passed when it is set | Suggestion when it is the only step (see 4.1) or is found in a known leak (4.2) |
| Recovery codes | At least 3 left | Also a suggestion when they are more than a year old |
| Email code | "Off" counts as passed | Leave it out when it is off: it proves nothing. When on, say that the mailbox is then a key to the panel |
| Sessions | Not checked | Suggestion for sessions from another country and for more than 5 open sessions |
| API keys | Not checked | Suggestion for keys not used for 90 days |
| Version | Only under System | Red when a newer release contains a security fix |
| Server secret | Only checked for being present | Red when `APP_SECRET` is shorter than 32 characters |
| Direct access | Not checked | Suggestion when some requests arrive through Cloudflare and others bypass it |
| Backup | Age and location | Also: is it encrypted (4.5), and when was a restore last tried |

Effort: S for each row; M for sign-in attempts and direct access.

## 4. Step 3: new features (P2)

1. **A second step after the password** (M). With a password alone, one leaked secret opens the panel. After the password ask for a passkey, or for an email code if there is none; recovery codes work here too. Remembered devices can skip it for 30 days. An authenticator app (TOTP) can follow for people without passkeys.
2. **Leaked password check** (S). When a password is set, look it up in Have I Been Pwned. Only the first five characters of its SHA-1 hash are sent. If the service cannot be reached, the password is accepted. The page must say that this request is made, and it should be possible to turn it off.
3. **"Someone got in" button** (M). In one confirmed action: end all other sessions, cancel all API keys, create new recovery codes, ask for a new password, and list what changed in the last 7 days.
4. **API keys with limits** (M). An end date, a choice of what the key may add (posts, images), the last network it was used from. Today a key never expires.
5. **Encrypted backups** (L). Backups are compressed but not encrypted, and contain email addresses and messages. Encrypt them before upload with a key derived from a separate backup password, not only from `APP_SECRET`, so that a lost server does not make them unreadable. The restore screen must ask for it.
6. **Activity log you can take elsewhere** (S). Download as CSV, and optionally send sign-in events to a webhook. A log that lives only in the panel can be edited by whoever takes over the server.
7. **Confirmation for personal data** (S). The export of a person's data in the inbox does not ask for the sign-in again, unlike the subscriber list.

## 5. Step 4: headers, container and releases (P2–P3)

| # | What | Why | Effort |
|---|---|---|---|
| 1 | Trusted Types for the panel, first in report-only mode | Blocks script injection through `innerHTML` in the browser | M |
| 2 | Narrow `img-src` and `media-src` from all of `https:` to the media address | An injected image can carry data out today. External images in posts must keep working, so begin with the panel | M |
| 3 | Remove `'unsafe-inline'` from `style-src` | Small gain, many inline `style` attributes: do it last | L |
| 4 | Harden `compose.yaml`: `read_only`, `cap_drop: [ALL]`, `no-new-privileges` | Limits what a break-in can do; the image already runs as `node` | S |
| 5 | Pin GitHub Actions to a commit hash | They are pinned to a version tag, which can be moved. Dependabot is set up already | S |
| 6 | Publish provenance and an SBOM with the Docker image | Lets others verify where the image came from | S |
| 7 | Changing `APP_SECRET` without losing keys | Today every stored key must be entered again; accept an old and a new value during the change | M |

## 6. Not recommended

- **Locking the account after failed attempts.** With a single administrator, anyone could lock the owner out. Limits per network are the right tool and are in place.
- **Forced password changes at intervals.** They lead to weaker passwords. Ask for a change only after a leak.
- **SMS codes.** They can be intercepted, cost money and add another personal detail.
- **A security score out of 100.** It invites collecting points. A short list of what to do is more useful.
- **A list of allowed networks as the main protection.** Home and mobile addresses change. Cloudflare Access in front of the panel does this better and can be described in `operations.md`.

## 7. Suggested order

1. Step 1, items 1, 2 and 4, in one change: small, and they close the largest gap.
2. Step 1, item 3, with a test on the Cloudflare target.
3. The sign-in attempts, passkey, email code and `APP_SECRET` checks from step 2.
4. The second step after the password, then the leaked password check.
5. The "someone got in" button and limits on API keys.
6. The small items from step 4 (4, 5 and 6), then encrypted backups.
