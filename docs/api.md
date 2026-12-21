# API and webhooks

How to add content to the site from a script, and how to be told when something happens on it. Both are set up in the panel under **System → Webhooks and API** and are off until you add a key or a webhook.

## Adding content

Create a key in the panel. It is shown once; only a hash of it is stored. A key can only **add** posts and images: it cannot read, change or delete anything, and it does not open the panel.

Send the key in the `Authorization` header and the fields as JSON:

```bash
curl -X POST https://example.com/api/v1/posts -H "Authorization: Bearer $SITE_API_KEY" -H "Content-Type: application/json" -d '{"title":"Hello","body":"Written from a **script**.","tags":["notes"]}'
```

A successful request answers `201` with the new record. Anything else is `{ "error": "…" }`: `400` for a field that is missing or wrong, `401` for a missing or unknown key, `429` after 120 requests in an hour or too many wrong keys. A request can be up to 1 MB (25 MB for an image). Every addition is written to the activity log with the name of the key.

### `POST /api/v1/posts`

Answer: `{ "id": 12, "status": "draft", "urls": { "en": "https://…" } }`

| Field | Type | Meaning |
|---|---|---|
| `title` | text | Required |
| `body` | text | Markdown |
| `status` | text | `draft` (default) or `published` |
| `publishedAt` | text | `2026-12-31` or `2026-12-31T09:00:00Z`; a later time schedules a published post |
| `language` | text | Language code; the site's default language when left out |
| `excerpt`, `slug`, `series`, `seoTitle`, `seoDescription` | text | As in the editor |
| `tags` | list of texts | |
| `category` | text or number | Optional: the post category's address in the default language (`technology`) or its number |
| `translations` | object | The same text fields per language: `{ "tr": { "title": "…", "body": "…" } }` |
| `comments` | true/false | Open for comments; the site's own setting when left out |
| `featured` | true/false | `false` when left out |
| `announce` | true/false | Announce to subscribers; the Newsletter module's setting when left out |
| `share` | true/false | Share on Bluesky and Mastodon; `false` when left out |
| `review` | object | Optional, with the Reviews module on: makes the post a review (see below) |

The `review` object:

| Field | Type | Meaning |
|---|---|---|
| `rating` | number | A whole number from 1 to 10; half a star is 1, so `9` is 4.5 stars |
| `category` | text or number | The review category's address in the default language (`film` or `film/science-fiction`) or its number |
| `item` | text | The name of what was reviewed; the post's title when left out |
| `verdict` | text | One or two sentences |
| `pros`, `cons` | list of texts | Up to 8 each |
| `creator` | text | Director, author, brand… |
| `url` | text | The reviewed thing's own page, starting with `https://` |
| `disclosure` | text | `own`, `sample` or `sponsored` |
| `badge` | number | `null` or left out: the badge the rating reaches; `0`: no badge; `1`–`10`: the badge with that threshold |
| `facts` | object | Details that depend on the category's type, as text: `{ "year": "2024", "runtime": "166", "platform": "Netflix" }` for a film. Unknown or invalid ones are dropped |
| `links` | list | Up to six `{ "label": "Netflix", "url": "https://…", "sponsored": false }`; a link without an `http(s)` address is dropped |
| `updates` | list | Dated notes, `{ "date": "2026-05-01", "text": "…" }`, at most six |

`item`, `verdict`, `pros`, `cons` and `updates` belong to the language of the post; a translation carries its own under `translations.<code>.review`.

### `POST /api/v1/images`

Adds an image to the media library. Send either the image itself as the request body, with its `Content-Type` (`image/jpeg`, `image/png`, `image/webp`, `image/avif` or `image/gif`, up to 25 MB) and the optional `alt` and `name` in the query string:

```bash
curl -X POST "https://example.com/api/v1/images?alt=Sunset%20at%20the%20pier&name=pier.jpg" -H "Authorization: Bearer $SITE_API_KEY" -H "Content-Type: image/jpeg" --data-binary @pier.jpg
```

or a JSON object with the address of an image on another site, which is downloaded once:

| Field | Type | Meaning |
|---|---|---|
| `url` | text | Required; a public `https://` address |
| `alt` | text | Alt text |

Answer: `{ "id": "…", "url": "https://…", "markdown": "![Sunset at the pier](https://…)", "width": 2400, "height": 1600, "duplicate": false }`

Put `markdown` in the `body` of a post. Location data and other metadata are removed from the file before it is stored. When the same file is already in the library it is not stored again: the existing image is returned with `"duplicate": true`. A key cannot list or delete images.

## Webhooks

A webhook sends a JSON message to an address of yours (n8n, Zapier, your own server…) when something happens:

| Event | `data` |
|---|---|
| `post.published` | `id`, `title`, `excerpt`, `url`, `locale`, `tags`, `publishedAt`, `translations` |
| `comment.created` | `name`, `body`, `status` (`pending` or `approved`), and `post` (`id`, `title`, `url`); for a webmention also `source` |
| `subscriber.confirmed` | `email`, `locale` |
| `module.changed` | `module` (its key, for example `newsletter`), `enabled` (true or false); sent when a module is switched on or off in the panel |

```json
{ "event": "post.published", "at": "2026-12-16T09:00:00.000Z", "data": { "id": 12, "title": "Hello", "url": "https://…" } }
```

- A post is reported once, when it first becomes visible (a scheduled post at its own time). Spam and your own comments are not reported.
- The messages contain personal data (comment text, email address). Send them only to a service you trust, and mention it on your Privacy page.
- An answer other than `2xx`, or none within 10 seconds, counts as failed. The message is sent again after 5 minutes, 30 minutes, 2 hours and 6 hours; if all fail, **Overview** shows a warning.
- The address may be on your internal network, because only the administrator can enter it.

### Checking the signature

The header `X-Webhook-Event` names the event. `X-Webhook-Signature` is `sha256=` followed by the HMAC-SHA256 of the raw body, made with the key that is shown when you add the webhook:

```js
import { createHmac, timingSafeEqual } from 'node:crypto';

const expected = Buffer.from('sha256=' + createHmac('sha256', key).update(rawBody).digest('hex'));
const received = Buffer.from(request.headers['x-webhook-signature'] ?? '');
const valid = expected.length === received.length && timingSafeEqual(expected, received);
```
