# Security Policy

This policy covers Ubio Blog.

## Supported versions

Only the latest release is supported. Security fixes are made on the `main` branch and shipped in the next release; older versions are not maintained.

## Reporting a vulnerability

Please do not open a public issue for a security problem.

Report it privately through GitHub: open the repository's **Security** tab and choose **Report a vulnerability**. If that option is not available to you, open an issue that asks for a private contact channel and contains no details.

A useful report includes:

- The version and commit you tested (shown in the panel under **System → Version**)
- How the site is run: Docker or development mode, reverse proxy, storage and email settings
- Steps to reproduce, or a proof of concept
- What an attacker gains

### What to expect

This project is maintained by one person. I aim to acknowledge a report within seven days and to keep you informed while a fix is prepared. Please give me a reasonable amount of time to release a fix before you publish details. If you would like to be credited, say so in the report.

## Scope

In scope is the code in this repository, for example:

- Signing in without authorisation: passkeys, one-time codes, recovery codes, sessions, the first-run setup link
- Reaching the admin panel (`/admin` by default) or `/api/admin` without a session
- Script injection through content that visitors or other sites can submit: comments, contact messages, webmentions
- Making the server request private network addresses (webmentions, link checks, imports)
- Bypassing the origin check on forms, or the rate limits that protect sign-in
- Reading stored secrets, backups or unpublished drafts without authorisation

Out of scope:

- **A specific site that runs this software.** Contact that site's owner; every installation publishes `/.well-known/security.txt`.
- **Actions that need an administrator session.** There is a single administrator who is fully trusted; that person can already change everything on the site.
- **Vulnerabilities in dependencies or third-party services** that cannot be exploited through this project. Report those upstream. If one can be exploited here, it is in scope.
- Denial of service by sheer volume of requests.
- Missing hardening with no demonstrated impact.

## If you run a site

- Serve the site over HTTPS and set `SITE_URL` to its exact address.
- Keep `APP_SECRET` private and at least 32 characters long. It encrypts the keys entered in the panel; follow [these steps](docs/operations.md#changing-app_secret) to change it.
- Add at least two passkeys, save the recovery codes, and turn on the second step after the password or passkey-only sign-in.
- Use a separate, private bucket for database backups. Backups contain commenter email addresses and messages, so set a backup password too.
- If the site is behind Cloudflare, do not leave the server reachable directly; otherwise the proxy can be bypassed.
- Stay up to date. Runtime dependencies are audited in CI on every change.
