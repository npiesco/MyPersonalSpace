<div align="center">
  <h1>MyPersonalSpace</h1>
  <p><strong>A 2006 MySpace profile on Cloudflare Pages, D1, and Vanilla UI with zero frameworks.</strong></p>

  [![Cloudflare](https://img.shields.io/badge/Cloudflare-Pages%20%2B%20Workers-F38020?logo=cloudflare&logoColor=white)](wrangler.toml)
  [![D1](https://img.shields.io/badge/D1-7%20SQLite%20tables-0051C3?logo=sqlite&logoColor=white)](schema.sql)
  [![Vanilla UI](https://img.shields.io/badge/Vanilla%20UI-7%20components-2756D7)](vanilla-ui.json)
  [![API](https://img.shields.io/badge/API-6%20Pages%20Functions-0A7EA4)](#api-routes)
  [![Spotify](https://img.shields.io/badge/Spotify-Discord%20Gateway%20v10-1DB954?logo=spotify&logoColor=white)](discord-sync-worker/src/index.js)
  [![Discord](https://img.shields.io/badge/Discord-Stateless%20Worker%20Sync-5865F2?logo=discord&logoColor=white)](discord-sync-worker/wrangler.toml)
</div>

---

Personal "link in bio" pages all look identical, lock your profile behind someone else's domain, or pull in React and a bundler pipeline just to render a bio card, a song player, and a guestbook.

**MyPersonalSpace puts a 2006 MySpace profile directly on Cloudflare Pages from static HTML, CSS, native ESM, 6 Pages Functions, and 7 D1 tables.**

No React. No Vite or Webpack build. No client-side polling timers or cron jobs. Live Spotify status refreshes on page load, tab visibility, focus, and online events via a stateless Cloudflare Worker (`/sync`), Top 8 slots support people, links, timestamped YouTube embeds, X posts, LinkedIn profiles, audio URLs, and auto-filled starred GitHub repositories, and visitors or signed-in accounts (`Admin` / `User` roles with WebCrypto PBKDF2 + `HttpOnly` HMAC cookies) post, reply, edit, delete, and react on the wall.

```http
GET /api/profile
-> 200 OK
{
  "settings": { "display_name": "...", "song_source": "now_playing", "github_auto_top8": "true" },
  "top8": [
    { "slot": 1, "type": "linkedin", "title": "Nicholas G. Piesco" },
    { "slot": 8, "type": "youtube", "title": "Favorite Video", "url": "...&t=64s" }
  ],
  "comments": [{ "id": 1, "author": "Visitor", "body": "First!" }]
}
```

**What it still requires:** a Cloudflare account with Pages, D1, and Workers, a manually configured `ADMIN_KEY` secret for edits, and an active Discord session (or Last.fm credentials) for live Spotify detection because Spotify blocks `/v1/me/player/currently-playing` and `/v1/me/top/tracks` with HTTP `403` on free accounts.

---

## Live Music Sync

| Source | How it updates | When it falls back |
| --- | --- | --- |
| Discord Gateway Worker (`discord-sync-worker/src/index.js`) | On-demand stateless `/sync` endpoint (25s D1 cooldown, triggered on page load/focus/visibility/online) opens a v10 WebSocket (`intents: 257`), reads the target user's Spotify `sync_id` from `GUILD_CREATE`, increments D1 `song_history` play counts, and returns updated `settings` | When Discord emits `activities: []` (for example when Discord goes `idle`), D1 sets `song_source = 'top_fav'` and serves the highest-play-count track in `song_history` |
| Optional Last.fm lookup (`LASTFM_USER` + `LASTFM_API_KEY`) | Runs first inside `runSync()` on `user.getrecenttracks` (`nowplaying="true"`), matches cached Spotify track URLs in `song_history` by title, and falls back to iTunes Search `previewUrl` audio | Ignored when either Last.fm secret is unset |
| Spotify Web API (`functions/api/spotify.js`) | Calls `/me/player/currently-playing` and `/me/top/tracks` with edge caching (`max-age=15`) when `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET`, and `SPOTIFY_REFRESH_TOKEN` are set | Returns `source: "fallback"` on Spotify Free accounts (`403 Active premium subscription required`), leaving `renderSongPlayer()` in `public/app.js` to render D1 + `/sync` state |

---

## Top 8, Accounts, and Admin Controls

Open **Sign In** from the top bar (`#auth-nav-host`) to create an account or log in (`PBKDF2-SHA256` passwords in D1 `users` + `user_groups`, `HttpOnly` HMAC-SHA256 `mps_session` cookie signed via `AUTH_SECRET || ADMIN_KEY`), or open **Admin** (`#admin-toggle-host`) with an `Admin` session or `ADMIN_KEY` (`sessionStorage`, SHA-256 `crypto.subtle.timingSafeEqual` in `lib/api-helpers.js`) to edit live:

- **Top 8 slot types (`schema.sql`)**: `person`, `link`, `youtube` (parses `t=` / `start=` parameters into `youtube-nocookie.com/embed/...`), `x` (loads `platform.twitter.com/widgets.js`), `linkedin`, and `audio` (relative `/...` or `http(s)` audio).
- **GitHub Slot #4 auto-fill (`functions/api/github.js`)**: Fetches owner non-fork repositories sorted by stars for `settings.github_username` (`Cache-Control: s-maxage=900`). If `api.github.com` returns `403` or `429` from shared Cloudflare egress IPs, it falls back to parsing `github.com/<user>?tab=repositories&type=source`.
- **Vanilla UI (`public/ui/`)**: 7 local ESM HTML-adapter components (`avatar`, `badge`, `button`, `card`, `drawer`, `switch`, `toast`) with a custom `#003399` light theme (`data-vui-theme="mypersonalspace"`) generated into `vanilla-ui.json`.

---

## API Routes

| Route | Auth | What it answers |
| --- | --- | --- |
| `GET /api/auth` | Public / Admin (`?users=1`) | Returns `{ authenticated, user }` for the active `mps_session` cookie; with `?users=1` and Admin auth, lists registered `users` and `user_groups` (`functions/api/auth.js`) |
| `POST /api/auth` | Public (`admin_key` optional on register) | Registers an account (`Admin` when valid `admin_key` is provided, else `User`), logs in by email or handle, or clears the `HttpOnly` session cookie (`functions/api/auth.js`) |
| `PATCH /api/auth` | Admin cookie or `x-admin-key` | Updates a user's `approved` status (`true`/`false`) or `group_name` (`Admin`/`User`) (`functions/api/auth.js`) |
| `GET /api/profile` | Public | Batches active `me` session, `settings`, ordered `top_eight` (`LIMIT 8`), and cursor-paginated `comments` (`?limit=&cursor=&rid=`, default `15`, allowed `5/10/15/25/50/100/500/1000`) (`functions/api/profile.js`) |
| `GET /api/wall` | Public | Returns cursor-paginated root comment threads (`?limit=&cursor=&rid=`, default `15`, allowed `5/10/15/25/50/100/500/1000`) with 1-level replies and reactions (`functions/api/wall.js`) |
| `POST /api/wall` | Public when `comments_enabled = 'true'` | Posts a root comment or 1-level reply (bound to `@handle` when signed in) or toggles an emoji reaction across 8 supported emojis (`functions/api/wall.js`) |
| `PUT /api/wall` | Admin or comment owner | Updates a comment's `body` (and `author` when Admin) by integer `id` (`functions/api/wall.js`) |
| `DELETE /api/wall?id=<id>` | Admin or comment owner | Deletes one comment row (plus child replies and reactions) by integer ID (`functions/api/wall.js`) |
| `POST /api/admin` | Admin cookie or `x-admin-key` | Runs `update_settings` (validated allowlist + URL/boolean checks), `upsert_top8` (slots 1-8), or `delete_top8` (`functions/api/admin.js`) |
| `GET /api/github` | Public | Top starred non-fork repos for `settings.github_username`, edge-cached 15 minutes (`functions/api/github.js`) |
| `GET /api/spotify` | Public | Spotify Web API `now_playing` or `top_fav` check; returns `source: "fallback"` when unconfigured or on non-Premium accounts (`functions/api/spotify.js`) |
| `GET /sync` (Worker) | Public | Runs a 25s-debounced Discord Gateway or Last.fm sync in `discord-sync-worker/src/index.js` and returns updated D1 song settings JSON (`?force=1` bypasses cooldown) |

---

## Quick Start

### 1. Install dependencies

Wrangler dev dependencies are listed in `package.json`. On Windows ARM64, npm blocks `@cloudflare/workerd-windows-64` postinstall unless installed with `--ignore-scripts` and forced x64 `workerd`:

```bash
git clone https://github.com/npiesco/MyPersonalSpace && \
cd MyPersonalSpace && \
npm install
```

### 2. Create D1 database and apply schema

Update `database_id` in both `wrangler.toml` and `discord-sync-worker/wrangler.toml` with the ID returned by D1, then apply `schema.sql` locally and remotely:

```bash
npx wrangler d1 create mypersonalspace && \
npx wrangler d1 execute mypersonalspace --local --file=schema.sql && \
npx wrangler d1 execute mypersonalspace --remote --file=schema.sql
```

### 3. Configure local secrets and run locally

Create `.dev.vars` (gitignored) with at least `ADMIN_KEY`:

```dotenv
ADMIN_KEY=replace-with-your-secret-key
```

Run the Pages + Functions + local D1 dev server:

```bash
npx wrangler pages dev public --d1 DB=mypersonalspace --port 8788
```

### 4. Deploy Pages and Discord Sync Worker

Point `syncSongNow()` in `public/app.js` at your deployed Worker URL if different from `mypersonalspace-discord-sync.ngpiesco.workers.dev`, set secrets on both targets, and deploy:

```bash
printf '%s' 'replace-with-your-secret-key' | npx wrangler pages secret put ADMIN_KEY --project-name=my-myspace && \
npx wrangler pages deploy public --project-name=my-myspace && \
cd discord-sync-worker && \
printf '%s' 'your-discord-bot-token' | npx wrangler secret put DISCORD_BOT_TOKEN && \
printf '%s' 'your-discord-user-id' | npx wrangler secret put DISCORD_USER_ID && \
npx wrangler deploy
```

Optional: set `LASTFM_USER` and `LASTFM_API_KEY` on `discord-sync-worker` via `wrangler secret put`, or run `node scripts/spotify-auth.mjs` if you have Spotify Premium and want OAuth tokens in `my-myspace`.

---

## Repo Layout

```text
.
|-- public/                    # Static MySpace UI (index.html, app.js, styles.css, img/, ui/)
|-- functions/api/             # Cloudflare Pages Functions (profile, wall, admin, auth, github, spotify)
|-- lib/api-helpers.js         # JSON responses, URL checks, PBKDF2 passwords, HMAC cookies, timingSafeEqual auth
|-- lib/wall-queries.js        # Keyset cursor pagination over threaded comments + reactions
|-- discord-sync-worker/       # Stateless Cloudflare Worker (/sync on-demand snapshot)
|-- scripts/                   # Standalone Spotify OAuth helper and local Discord sync fallback
|-- schema.sql                 # D1 DDL + default settings and Top 8 seed rows
|-- wrangler.toml              # Pages project + D1 binding config
`-- vanilla-ui.json            # Vanilla UI theme + pinned component manifest
```
