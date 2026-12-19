<div align="center">
  <img src="public/img/tom-crown.svg" width="112" height="112" alt="MyPersonalSpace Tom Crown Logo" />
  <h1>MyPersonalSpace</h1>
  <p><strong>A 2006 MySpace profile on Cloudflare Pages, D1, and Vanilla UI with zero frameworks.</strong></p>
  <p><a href="https://mypersonalspace.iscopesolutions.net/#wall"><strong>Live site: https://mypersonalspace.iscopesolutions.net/#wall</strong></a></p>

  [![Cloudflare](https://img.shields.io/badge/Cloudflare-Pages%20%2B%20Workers-F38020?logo=cloudflare&logoColor=white)](wrangler.toml)
  [![D1](https://img.shields.io/badge/D1-7%20SQLite%20tables-0051C3?logo=sqlite&logoColor=white)](schema.sql)
  [![Vanilla UI](https://img.shields.io/badge/Vanilla%20UI-12%20components-2756D7)](https://npiesco.github.io/vanilla-ui/)
  [![API](https://img.shields.io/badge/API-6%20Pages%20Functions-0A7EA4)](#api-routes)
  [![Spotify](https://img.shields.io/badge/Spotify-Discord%20Gateway%20v10-1DB954?logo=spotify&logoColor=white)](discord-sync-worker/src/index.js)
  [![Discord](https://img.shields.io/badge/Discord-Stateless%20Worker%20Sync-5865F2?logo=discord&logoColor=white)](discord-sync-worker/wrangler.toml)
</div>

---

Personal "link in bio" pages all look identical, lock your profile behind someone else's domain, or pull in React and a bundler pipeline just to render a bio card, a song player, and a guestbook.

**MyPersonalSpace puts a 2006 MySpace profile directly on Cloudflare Pages from static HTML, CSS, native ESM, 6 Pages Functions, and 7 D1 tables.**

No React. No Vite or Webpack build. No client-side polling timers or cron jobs. Live Spotify status refreshes on page load, tab visibility, focus, and online events via a stateless Cloudflare Worker (`/sync`), Top 8 slots support people, links, timestamped YouTube embeds, X posts, LinkedIn profiles, audio URLs, and auto-filled starred GitHub repositories, and visitors or signed-in accounts (`Admin` / `User` roles with WebCrypto PBKDF2 + `HttpOnly` HMAC cookies) post, reply, edit, delete, and react on the wall.

```http
GET /api/profile?limit=15
-> 200 OK
{
  "me": { "id": 1, "handle": "npiesco", "group_name": "Admin", "is_admin": true },
  "settings": { "display_name": "...", "song_source": "now_playing", "github_auto_top8": "true" },
  "top8": [
    { "slot": 1, "type": "linkedin", "title": "Nicholas G. Piesco" },
    { "slot": 8, "type": "youtube", "title": "Favorite Video", "url": "...&t=64s" }
  ],
  "comments": [{ "id": 8, "parent_id": null, "user_id": 1, "author": "npiesco", "author_role": "Admin", "body": "First!", "reactions": [] }],
  "comments_page": { "limit": 15, "cursor": null, "next_cursor": null, "has_more": false, "total_roots": 1, "total_comments": 1 }
}
```

**What it still requires:** a Cloudflare account with Pages, D1, and Workers, a manually configured `ADMIN_KEY` secret for admin edits (and optional `AUTH_SECRET` to separate session signing), and an active Discord session (or Last.fm credentials) for live Spotify detection because Spotify blocks `/v1/me/player/currently-playing` and `/v1/me/top/tracks` with HTTP `403` on free accounts.

---

## Accounts, Auth, and SQLite Model

User accounts, roles, wall threads, and profile state live in **Cloudflare D1** (`mypersonalspace`, 7 SQLite tables in `schema.sql` bound as `env.DB`). The authentication and RBAC model adapts `crm`'s `users` and `user_groups` schema directly onto D1 SQLite using native WebCrypto with zero Node crypto or JWT packages.

- **Users and groups (`users`, `user_groups`)**: `user_groups` defines `Admin` (`permissions = 'all'`) and `User` (`permissions = 'read'`). Each row in `users` stores `handle` (unique), `email` (unique, lowercased on write/lookup), `password_hash`, `approved` (`1` or `0`), `group_id` (foreign key to `user_groups.id`), and `created_at`.
- **Password hashing (`lib/api-helpers.js`)**: Passwords are salted with 16 random bytes and derived via `PBKDF2` (`SHA-256`, `100,000` iterations, 256-bit key), stored as `pbkdf2_sha256$100000$<salt_hex>$<hash_hex>`, and checked with `crypto.subtle.timingSafeEqual`.
- **Stateless session cookies (`mps_session`)**: Registration (`POST /api/auth` with `action: "register"`) and sign-in (`action: "login"` by email or handle) issue an `HttpOnly; SameSite=Lax` cookie (`Secure` on HTTPS, 7-day TTL) containing base64url JSON `{ uid, exp }` signed with `HMAC-SHA256` using `env.AUTH_SECRET || env.ADMIN_KEY`. No server-side session table is needed.
- **Role escalation and approval checks**: Registering with a valid `admin_key` (checked via SHA-256 `crypto.subtle.timingSafeEqual` against `env.ADMIN_KEY`) assigns the `Admin` group; otherwise accounts start in `User`. Every login and `getSessionUser()` check requires `users.approved = 1` and re-reads the user's current `group_id` from D1.
- **Admin management (`PATCH /api/auth`, `GET /api/auth?users=1`)**: Admins (authenticated via `Admin` session cookie or `x-admin-key` header) can view all registered accounts in the **Admin** drawer and toggle `approved` or promote/demote `group_name` (`Admin` / `User`), with self-disable and self-demotion blocked on the active admin account.
- **Wall ownership and threading (`comments`, `comment_reactions`)**: `comments.user_id` references `users(id)` (`ON DELETE SET NULL`), binding signed-in posts to `@handle` and allowing authors to edit or delete their own comments (`PUT`/`DELETE /api/wall`) alongside Admins. `comments.parent_id` enforces 1-level reply nesting, and `comment_reactions` keys `(comment_id, reactor_id, emoji)` across 8 emojis (`u_<user_id>` when signed in, `localStorage` UUID otherwise).
- **Profile, Top 8, music, and theme state (`settings`, `top_eight`, `song_history`)**: Key-value profile config (`display_name`, `bio`, `comments_enabled`, `github_username`, `github_auto_top8`, active/favorite track fields, and `theme_*` customization keys), ordered slots `1..8`, and per-track play counts shared with `discord-sync-worker`.

---

## Top 8, Wall Pagination, and Theme Customizer

- **Top 8 slot types (`schema.sql`)**: `person`, `link`, `youtube` (parses `t=` / `start=` parameters into `youtube-nocookie.com/embed/...`), `x` (loads `platform.twitter.com/widgets.js`), `linkedin`, and `audio` (relative `/...` or `http(s)` audio).
- **GitHub Slot #4 auto-fill (`functions/api/github.js`)**: Fetches owner non-fork repositories sorted by stars for `settings.github_username` (`Cache-Control: s-maxage=900`). If `api.github.com` returns `403` or `429` from shared Cloudflare egress IPs, it falls back to parsing `github.com/<user>?tab=repositories&type=source`.
- **Keyset cursor pagination (`lib/wall-queries.js`)**: `GET /api/profile` and `GET /api/wall` paginate root comment threads by `c.id < cursor` (`ORDER BY c.id DESC`) and batch-fetch replies and reaction counts for the active page's root ID range. Page sizes are `5`, `10`, `15` (default), `25`, `50`, `100`, `500`, and `1000`, saved in `localStorage`.
- **Profile Customizer (`Admin` -> `Customize` tab, `public/app.js` + `functions/api/admin.js`)**: Opens inside the Admin drawer using Vanilla UI `tabs`, `select`, `slider`, `toggleGroup`, `switch`, and `button` controls backed by `public/ui/shared/theme.js` and `color.js`. Live-preview and persist to D1 (`theme_*` keys in `settings`) so every visitor sees your saved profile style:
  - **Theme Presets:** `classic` (2006 MySpace Classic), `midnight` (Midnight Blue), `forest` (Forest Emerald), `sandstone`, `orchid`, `sunset`, or `custom`.
  - **Colors:** Custom **Brand** (`theme_brand`) and **Accent** (`theme_accent`) hex pickers with automatic OKLCH contrast solving (WCAG AA-checked Light and Dark palettes).
  - **Backdrop Pattern (`theme_bg`):** `solid`, `grid` (Retro Grid), `stripes` (Diagonal Stripes), `dots` (Pixel Dots), or `aurora` (Soft Glow).
  - **Typography (`theme_font`):** `verdana`, `trebuchet`, `georgia`, or `mono`.
  - **Corner Radius (`theme_radius`):** Continuous slider from `0rem` to `1rem` (`1/32 rem` steps).
  - **Layout (`theme_layout`) & Density (`theme_density`):** `classic` (sidebar left), `flipped` (sidebar right), or `stacked` (single column); `compact`, `normal`, or `roomy` spacing.
  - **Section Visibility:** Show or hide the **Profile Song** box (`theme_show_song`) and **My Top 8** box (`theme_show_top8`).
  - **Portable Theme Codes (`theme_code`):** Copy or import Vanilla UI `vui-...` theme strings (`encodeTheme` / `decodeTheme`).
- **Visitor Light/Dark Support (`themeToggle` in the top navigation bar)**: Defaults to each visitor's OS `prefers-color-scheme` and reacts to OS changes live (with a pre-paint script in `public/index.html` to prevent theme flash). Visitors can flip Light/Dark from the topbar button or choose `System (OS)` / `Light` / `Dark` (`localStorage` key `mypersonalspace_color_mode`) while preserving your chosen accent colors, layout, and typography.
- **Bio links (`public/app.js`)**: Profile bios support plain text and safe `http(s)` `<a href="...">` links without `innerHTML`.

---

## Live Music Sync

| Source | How it updates | When it falls back |
| --- | --- | --- |
| Discord Gateway Worker (`discord-sync-worker/src/index.js`) | On-demand stateless `/sync` endpoint (25s D1 cooldown, triggered on page load/focus/visibility/online) opens a v10 WebSocket (`intents: 257`), reads the target user's Spotify `sync_id` from `GUILD_CREATE`, increments D1 `song_history` play counts, and returns updated `settings` | When Discord emits `activities: []` (for example when Discord goes `idle`), D1 sets `song_source = 'top_fav'` and serves the highest-play-count track in `song_history` |
| Optional Last.fm lookup (`LASTFM_USER` + `LASTFM_API_KEY`) | Runs first inside `runSync()` on `user.getrecenttracks` (`nowplaying="true"`), matches cached Spotify track URLs in `song_history` by title, and falls back to iTunes Search `previewUrl` audio | Ignored when either Last.fm secret is unset |
| Spotify Web API (`functions/api/spotify.js`) | Calls `/me/player/currently-playing` and `/me/top/tracks` with edge caching (`max-age=15`) when `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET`, and `SPOTIFY_REFRESH_TOKEN` are set | Returns `source: "fallback"` on Spotify Free accounts (`403 Active premium subscription required`), leaving `renderSongPlayer()` in `public/app.js` to render D1 + `/sync` state |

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

Run the Pages + Functions + local D1 dev server (`wrangler.toml` binds `DB` to `mypersonalspace`):

```bash
npx wrangler pages dev public --port 8788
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

---

## Credits

- **[Vanilla UI](https://npiesco.github.io/vanilla-ui/)** (MIT, [Nicholas Piesco](https://github.com/npiesco)) - powers the UI controls (`avatar`, `badge`, `button`, `card`, `drawer`, `select`, `slider`, `switch`, `tabs`, `themeToggle`, `toast`, `toggleGroup`) and OKLCH theme engine (`shared/theme.js`, `shared/color.js`) as local zero-framework ESM modules in `public/ui/`.
