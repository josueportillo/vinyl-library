# Vinyl Library

A web-based LP / vinyl record cataloger. Point your phone camera at a barcode on an album sleeve, and Vinyl Library looks the record up on Discogs, fills in the details, and files it in your personal cloud library — searchable, shareable, and styled like flipping through a real record crate.

Live demo: https://vinyl-library-kohl.vercel.app

Built as a 100% web app (no native build) with a responsive mobile + desktop UI. It runs as a multi-user service on Vercel serverless functions with Vercel Blob for storage.

---

## Features

### Adding records

- **Barcode scanning** — use your phone camera to read the barcode on an album sleeve (`html5-qrcode`, vendored locally so there is no CDN dependency). Works over HTTPS on mobile.
- **Manual barcode entry** — type an EAN/UPC when you don't have the sleeve handy.
- **Discogs lookup** — the barcode is resolved against the Discogs API, which auto-fills the artist, title, year, label, catalog number, genre, style, country, cover art, full tracklist, credits, band members, and gallery images.
- **Pressing selection** — when one barcode matches several releases (common with represses), you pick the exact pressing before adding it.
- **Free-text search** — find a record by album name, artist, or label when you don't have the barcode handy.
- **Photo browsing before adding** — flip through every photo in the release (front/back cover, labels, inner sleeve) to confirm it's the right edition before it goes into your library.

### Browsing the collection

- **Three views**:
  - **Grid** — full-width shelf of covers with a cover-size slider. Colored pressings show their disc color on the cover.
  - **Crate** — a 3D record-crate carousel with arrows, swipe, an A–Z (or decade) scrubber, and an info panel for the focused record. It stops at the ends instead of wrapping.
  - **By Artist** — compact rows per artist with an A–Z jump bar.
- **Search** across artist, title, song, band member, label, year, tags, notes, and store.
- **Sort** by artist, title, label, year, recently added, most played, longest unplayed, or highest value. Sorting ignores a leading "The"/"A"/"El"…, and names made of symbols go last.
- **Quick toggles** (colored vinyl, original pressings, never played, decades) plus a **filter panel** (genre, style, country, edition, condition, tags) showing the top values with "+N more" and a search box. Active filters appear as removable chips with a result count.
- **Surprise me** — picks a random record, favoring ones you haven't played in a while.
- **Album pages** have their own URLs (`/album/<id>`) and the back button works. Each page has a sticky cover/player column, an accent color sampled from the cover, previous/next buttons (arrow keys and swipe work too), a tracklist split into sides with side lengths, credits, "More by this artist", and "Missing from your collection" (the artist's discography minus what you own).
- **Loading skeletons**, fade-in covers, and generated placeholder sleeves for records without art.
- **Light, dark, or auto theme** from the account menu.

### My crates

- **Crates** — your own groupings of records (a mood, a party, records to lend out), as many as you want. Each has a required title and an optional description, editable at any time.
- **Fill them three ways** — multi-select in the library grid (☐ Select → Add to crate), the **Add to crate** button on any album page, or **Add albums to this crate** from inside the crate (a searchable picker of your library).
- **Share each crate on its own** — public, friends only, or private, just like the library, with its own link (`/u/<username>/crates/<id>`) and link previews.

### Your copy

- **Condition** (Goldmine grades for media and sleeve), **notes**, **purchase info** (date, store, price), and **tags** on each record.
- **Multiple copies** of the same release, each with its own details.
- **Estimated value** from the lowest Discogs marketplace listing, per record or for the whole collection.
- **Play count and "Spin it"** — marks a record as now playing, which shows in the header and to friends, and counts the play. Each side has a **side timer**.
- **Remove with confirmation and Undo.**
- **Fill in missing details** — a one-time tool that fetches tracklists, barcodes, colors, and master/artist IDs for records imported with basic data. Albums also fill themselves in when opened.

### Wishlist & stats

- **Wishlist** — add from Discogs search, from an artist's missing albums, from Crate Digger, or from a friend's library. Each entry can have a note.
- **Statistics page** — totals, colored vinyl, oldest pressing, plays, estimated value, and money spent, plus charts by decade, month added, genre, style, artist, label, country, and condition (each with a table view). Also shows most played and longest unplayed records.
- **Export** to CSV (spreadsheet) or a full JSON backup.

### Discogs integration

- **Collection import** — paste a Discogs username or collection link to bulk-import a whole collection, skipping records already in your library. Paginated and rate-limit aware.
- **Re-sync / forget** — re-sync any time to pick up new additions, or forget the link and point at a different account.
- **Account connection (OAuth 1.0a)** — connect your Discogs account so newly added records are mirrored back to your Discogs collection automatically, and so private collections can be imported without pasting a link. The OAuth 1.0a HMAC-SHA1 signing is implemented from scratch in `lib/oauth1.js`.

### Streaming links

- **"Listen on" buttons** on every album page — Spotify and YouTube Music search links.
- **Spotify mini player** — when Spotify credentials are configured, the backend resolves an "artist + album" query to a real Spotify album ID (client-credentials flow with token caching) and embeds an in-page player so you can preview tracks without leaving the app.

### Crate Digger

- **Instant in-store preview** — scan any barcode and immediately get a Spotify mini player for that album plus its Wikipedia write-up, without adding it to your library. Built for flipping through unknown crates at a record store.
- **Ownership and wishlist alerts** — tells you straight away if you already own that pressing, own a different pressing, or have it on your wishlist.

### Accounts & sharing

- **Username / password** signup and login — passwords hashed with scrypt and compared with `crypto.timingSafeEqual`; sessions are 30-day signed cookies stored as blobs (`HttpOnly`, `Secure` in production).
- **Google sign-in** — accounts are linked by Google's account ID. A new user's name comes from the part of the email before the `@`; if it's taken, the next free name is used (`alice-2`).
- **Passwords** need at least 8 characters. Logins are rate limited: 5 failures per account and 20 per IP in 15 minutes.
- **Share links** — `/u/<username>` (and `/u/<username>/album/<id>`) give a read-only view, with link previews (cover and title) in chat apps.
- **Privacy** — public, friends only, or private, chosen in Share & privacy.
- **Friends** — add friends by username. An activity feed shows what they add and what they're playing now, and their libraries highlight the records you have in common.

### Platform

- **PWA** — manifest + icons, installable to a home screen. A **service worker** keeps the app and your library available offline.
- **Responsive** — a single codebase serves mobile and desktop. On phones there's a bottom navigation bar with a big scan button.
- **Dark, warm theme** — ambient background light, `Bricolage Grotesque` display font, gradient logo, depth and glow, with `prefers-reduced-motion` support.

---

## Architecture

- **Frontend** — vanilla HTML/CSS/JS single-page app (`index.html`, `style.css`, `js/*.js`, `sw.js`). No framework, no build step.
- **Backend** — thin Vercel serverless functions under `api/` (Node 26).
- **Storage** — Vercel Blob with all blobs private. Each user's data lives in JSON blobs: `users/<u>.json`, `libraries/<u>.json`, `friends/<u>.json`, `wishlists/<u>.json`, `crates/<u>.json`, `activity/<u>.json`. Sessions are stored as `sessions/<token>.json`, login rate-limit counters as `ratelimit/…`. Writes use ETag-conditional updates with retry, so two simultaneous changes never overwrite each other.
- **Auth** — scrypt password hashing + signed sessions; OAuth 1.0a (Discogs) and OAuth 2.0 (Google) implemented server-side.

### Project structure

```
vinyl-library/
├── index.html               # App shell (all views + modals)
├── style.css                # Full styling / theming / animations
├── js/
│   ├── core.js              # State, helpers, routing, theme, auth, top bar/menu
│   ├── library.js           # Grid / crate / by-artist views, filters, sorting
│   ├── detail.js            # Album page, my-copy editing, plays, side timer
│   ├── scan.js              # Barcode scan, search, add, Crate Digger
│   ├── pages.js             # Stats, wishlist, friends, share, enrich, export
│   ├── crates.js            # My crates: list, crate page, add-to-crate, multi-select, sharing
│   └── main.js              # Route handling, event wiring, start-up
├── sw.js                    # Service worker (offline support)
├── manifest.json            # PWA manifest
├── vercel.json              # Vercel config (rewrites, headers, function duration)
├── package.json             # Node 26 engine + @vercel/blob
├── api/
│   ├── auth/[action].js     # signup, login, logout, me, google, google-callback
│   ├── library.js           # CRUD for the logged-in user's library
│   ├── users/[username].js  # Public read-only library view
│   ├── friends.js           # Friends list management
│   ├── discogs.js           # Discogs collection import / re-sync / forget
│   ├── discogs-oauth/[action].js  # Discogs OAuth connect flow
│   ├── search.js            # Discogs barcode → release search proxy
│   ├── release.js           # Discogs release detail proxy
│   ├── spotify.js           # Spotify album resolution (client-credentials)
│   ├── wikipedia.js         # Wikipedia album description proxy
│   └── app/[action].js      # config, profile, wishlist, crates, cover, price, discography, page
├── lib/
│   ├── store.js             # Blob JSON store, scrypt hashing, sessions, cookies
│   ├── discogs.js           # Signed Discogs fetch + collection helpers
│   └── oauth1.js            # OAuth 1.0a HMAC-SHA1 signing
├── vendor/
│   └── html5-qrcode.min.js  # Vendored barcode scanner (v2.3.8)
└── icons/                   # PWA + favicon icons
```

### API endpoints

| Method | Path | Description |
| --- | --- | --- |
| `POST` | `/api/auth/signup` | Create an account |
| `POST` | `/api/auth/login` | Log in |
| `POST` | `/api/auth/logout` | Log out |
| `GET` | `/api/auth/me` | Current user |
| `GET` | `/api/auth/google` | Start Google OAuth (302) |
| `GET` | `/api/auth/google-callback` | Google OAuth callback |
| `GET` | `/api/library` | Get own library |
| `POST` | `/api/library` | Add an album (409 if the pressing is already owned unless `allowDuplicate`; mirrors the first copy to Discogs if connected) |
| `PATCH` | `/api/library` | Update a record's details (condition, notes, purchase, tags, enrichment), `{_id, action:"play"}`, or a batch `{updates:[…]}` |
| `DELETE` | `/api/library?id=` | Remove one copy; returns it so it can be restored |
| `GET` | `/api/users/:username` | Public read-only library |
| `GET` | `/api/friends` | List friends (`?feed=1` for the activity feed) |
| `POST` | `/api/friends` | Add a friend |
| `DELETE` | `/api/friends?username=` | Remove a friend |
| `POST` | `/api/discogs` | Import a Discogs collection |
| `GET` | `/api/discogs` | Get connected Discogs username |
| `DELETE` | `/api/discogs` | Forget the Discogs link |
| `GET` | `/api/discogs-oauth/status` | OAuth connection status |
| `GET` | `/api/discogs-oauth/start` | Begin Discogs OAuth (302) |
| `GET` | `/api/discogs-oauth/callback` | Discogs OAuth callback |
| `POST` | `/api/discogs-oauth/disconnect` | Disconnect Discogs |
| `GET` | `/api/search?barcode=` or `?q=` | Discogs release search (barcode or free text) |
| `GET` | `/api/release?id=` | Discogs release detail (normalized) |
| `GET` | `/api/spotify?q=` | Spotify album resolution |
| `GET` | `/api/wikipedia?title=&artist=` | Wikipedia album description (intro extract) |
| `GET` | `/api/config` | Which integrations are enabled (rewritten to `/api/app/config`) |
| `GET`/`PATCH` | `/api/app/profile` | Privacy setting and now playing |
| `GET`/`POST`/`PATCH`/`DELETE` | `/api/app/wishlist` | Wishlist |
| `GET`/`POST`/`PATCH`/`DELETE` | `/api/app/crates` | My crates (own); `?u=<user>` lists the crates a viewer may see, `?u=<user>&id=<crate>` returns one crate with its records |
| `GET` | `/api/app/cover?url=` | Same-origin relay for Discogs cover images (used for accent colors) |
| `GET` | `/api/app/price?id=` | Lowest Discogs marketplace price |
| `GET` | `/api/app/discography?artistId=` | An artist's main albums (masters) |
| `GET` | `/u/:username[/album/:id]` | App page with link-preview tags (`/api/app/page`) |

---

## Local development

Prerequisites: Node 26, and a Vercel Blob store with a read/write token.

```bash
git clone https://github.com/josueportillo/vinyl-library.git
cd vinyl-library
npm install

# Create your local env file
cp .env.example .env.local
# then fill in BLOB_READ_WRITE_TOKEN (and any optional integration keys)

# Run the dev server
vercel dev
```

`vercel dev` emulates the serverless functions locally. The app also works with a plain static server for the frontend, but the API functions need the Blob token.

---

## Deployment

The app is deployed on Vercel. From the project directory:

```bash
vercel --prod
```

Set the environment variables in `.env.example` under Vercel → Settings → Environment Variables (or `vercel env add`).

---

## Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `BLOB_READ_WRITE_TOKEN` | Yes | Vercel Blob storage access |
| `DISCOGS_TOKEN` | No | Discogs personal access token (read-only fallback) |
| `DISCOGS_CONSUMER_KEY` | No | Discogs OAuth 1.0a (account connection) |
| `DISCOGS_CONSUMER_SECRET` | No | Discogs OAuth 1.0a (account connection) |
| `GOOGLE_CLIENT_ID` | No | Google sign-in |
| `GOOGLE_CLIENT_SECRET` | No | Google sign-in |
| `SPOTIFY_CLIENT_ID` | No | Spotify mini player + direct album links |
| `SPOTIFY_CLIENT_SECRET` | No | Spotify mini player + direct album links |

---

## Security notes

- Passwords are hashed with scrypt (per-user random salt) and verified with `crypto.timingSafeEqual`.
- Sessions are random 256-bit tokens stored as blobs with a 30-day expiry and delivered via `HttpOnly` / `Secure` / `SameSite=Lax` cookies.
- Ownership is enforced server-side — the public `/api/users/:username` endpoint is read-only, and add/remove operations check the session user.
- Third-party API keys (Discogs, Google, Spotify) are read only from `process.env` server-side and never shipped to the client.
- `lib/oauth1.js` implements OAuth 1.0a signing locally so no OAuth library or token is exposed client-side.

---

## License

Personal project — no license specified yet.

---

## Changelog

See [CHANGELOG.md](CHANGELOG.md). Every feature addition or change is recorded there.
