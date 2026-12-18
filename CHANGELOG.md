# Changelog

All notable changes to the Vinyl Library app are documented in this file.

Every time a feature is added or changed, add a new entry under `[Unreleased]`, then move it into a dated release when it ships. Format follows [Keep a Changelog](https://keepachangelog.com/), and the project uses date-based versioning.

---

## [Unreleased]

### Added
- **Detailed layout inside crates** — next to Grid, a crate can show one record per line: cover on the left, then artist, title, genre, year, number of songs and total length (hh:mm:ss, from the Discogs tracklist; "≈" when some tracks have no length). Records imported without a tracklist get it fetched from Discogs when the layout opens. The choice is remembered.
- **"🗂 My crates" in the library's view selector** for quick access to crates ("Crates" when browsing someone else's library).

### Changed
- The library's 3D "Crate" view button is now labelled **"Crate view"**, so it isn't confused with My crates.

- **My crates** — your own groupings of records inside the library, as many as you like. Each crate has a title (required) and an optional description, both editable any time from the crate page (✎ Edit), and the crate can be deleted without touching the records.
  - **From the library grid:** tap **☐ Select**, pick any number of records (or "Select all" for what's shown), then **🗂 Add to crate**, either into an existing crate or a new one made on the spot.
  - **From an album page:** **🗂 Add to crate** puts the record in (or takes it out of) any crate, and the page lists the crates it's in.
  - **From a crate:** **＋ Add albums to this crate** opens a searchable picker of your library; records already in the crate are marked. Each record in a crate has a ✕ to take it out (with Undo).
  - **Sharing:** every crate has its own privacy, the same three choices as the library (anyone with the link, friends only, only me), and a share link `/u/<username>/crates/<id>` with link previews. A new crate starts with your library's setting. A shared crate opens on its own, even if the library itself is private, and its records open inside the crate (`…/crates/<id>/album/<record>`), where previous/next walk the crate.
  - Friends can see your shared crates under **Crates** when they visit your library.
- **"♡ Add to my wishlist" in the grid and By Artist views** — when browsing a friend's library, grid cards show an "Add to my wishlist" button and By Artist sleeves show a ♡ on the cover. Same rules as the album page: hidden for records you own, and "♥ On your wishlist" for ones you've already saved. Adding flips the button in place without reloading the view.

### Changed
- (none yet)

---

## [2.1.0] — 2026-12-07 — Wishlist from a friend's library

### Added
- **"♡ Add to my wishlist" on other people's records** — when you're signed in and browsing a friend's (or any shared) library, the album page and the crate's info panel offer to add that record to your wishlist. The entry's note says where you saw it ("Seen in @friend's library"). Records you already own don't show the button, and ones already on your wishlist show "♥ On your wishlist".

---

## [2.0.2] — 2026-12-07 — Smoother swiping on phones

### Fixed
- **Swiping the crate stretched the whole page sideways** on Android (Chrome's overscroll "stretch" effect). Sideways swipes on the crate, photo gallery, lightbox and album stepper now belong to the app (`touch-action: pan-y`), and the page no longer overscrolls horizontally.

---

## [2.0.1] — 2026-12-07 — Saving fixed in production

### Fixed
- **Every save failed in production after 2.0.0** ("Spin it", editing a record, adding, removing, wishlist, privacy). Conditional writes compared against the ETag from the CDN response, which can be a weak/compressed variant (`W/"…"`) that the store never matches, so each write was rejected as a conflict until retries ran out. ETags are now normalized, and after a conflict the ETag is read from the Blob API (`head`, before the content) so retries can always succeed without risking lost updates.
- **Login rate limiting** was silently not counting failures in production for the same reason; it works again.
- Server errors from writes are now logged, so failures show up in the Vercel logs.

---

## [2.0.0] — 2026-12-07 — Collector overhaul

### Added
- **Album URLs and a working back button** — every album has its own address (`/album/<id>`, `/u/<user>/album/<id>`), and the app uses real browser history throughout (#2, #7).
- **Album page** — sticky cover/player column, "More by this artist", previous/next buttons with arrow keys and swipe, tracklist grouped into sides with side lengths, and an accent color sampled from the cover (#6, #8, #11, #20).
- **Grid** — fills the full width, with a cover-size slider, and colored pressings show their disc color (#9, #19).
- **By Artist** — compact rows with an A–Z jump bar (#10).
- **Crate** — info panel for the focused record, an A–Z/decade scrubber, and arrow buttons (#12, #13).
- **Surprise me** — a random pick that favors records you haven't played in a while (#14).
- **Filters** — top values per group with "+N more" and a search box; quick toggles for colored vinyl, original pressings, never played, and decades; removable chips for active filters with a result count (#15, #16, #17).
- **New sorts** — label, most played, longest unplayed, highest value, in a styled menu (#18).
- **Loading skeletons, fade-in covers, generated placeholder sleeves** (#21).
- **Light theme** plus Auto/Light/Dark switch (#22).
- **Phone layout** — bottom navigation with a large scan button; the account menu becomes a bottom sheet (#23, #24).
- **Offline support** — service worker caches the app, your library, and covers (#25).
- **Your copy** — condition grading, notes, purchase info, and tags (#26, #27, #29); estimated value from Discogs prices (#28); multiple copies of the same release (#30).
- **Fill in missing details** — a tool that completes records imported with basic data (tracklists, barcodes, colors, IDs) (#31).
- **Plays** — play count, last played, "Spin it" / now playing (shown in the header and to friends), and a side timer (#32, #33, #34).
- **Wishlist**, with alerts in Crate Digger; Crate Digger also says whether you own that pressing or a different one (#35, #36).
- **Missing from your collection** — the artist's albums you don't own, with one-tap "Want it" (#37).
- **Statistics page** with charts (each with a table view) and lists (#38).
- **Link previews** (cover and title) for shared libraries and albums (#39).
- **Friends** — activity feed with live now-playing, and records in common highlighted on friends' libraries (#40).
- **Privacy** — public, friends only, or private (#41).
- **CSV export** alongside the JSON backup (#42).

### Changed
- **Removing a record** asks for confirmation and offers Undo (#3).
- **Sorting** ignores leading articles ("The Beatles" sorts under B), and names made only of symbols go last (#4).
- **The crate stops at the first and last record** instead of wrapping around (#5).
- **Login screen** — the Google sign-in note now matches how accounts actually work (#1).
- **Frontend split into modules** (`js/core.js`, `library.js`, `detail.js`, `scan.js`, `pages.js`, `main.js`); `app.js` removed. `api/config.js` merged into `api/app/[action].js` to stay within Vercel Hobby's 12-function limit; `/api/config` still works through a rewrite.

### Fixed / Security
- **Simultaneous writes no longer lose data** — every write is an ETag-conditional update with retry; new accounts are created with no-overwrite (#43).
- **Login rate limiting** (5 failures per account, 20 per IP, per 15 minutes), signup limits per IP, and an 8-character minimum password (#44).
- **Node version** aligned to 26.x across `package.json` and the docs (#45).

---

## [1.4.1] — 2026-12-07 — Security fixes

### Fixed
- **Google sign-in could take over existing accounts** — Google accounts were matched to users by the email's local-part alone, so `alice@gmail.com` (or `alice@anything`) signed in as any existing `alice` account, including password accounts created by someone else. Google accounts are now identified by Google's stable account ID (`sub`), stored as a `google_accounts/<sub>.json` link. A new Google user whose name is taken gets the next free one (`alice-2`, …). Accounts previously created by Google sign-in are claimed only by the same verified email. Unverified Google emails are rejected.
- **Request values used unchecked in storage paths** — the session cookie and the Discogs OAuth `oauth_token` callback parameter were placed directly into blob pathnames, so a crafted value containing `../` could have read another user's record as a session or deleted arbitrary blobs (e.g. a user's library) if the storage layer resolved it. Session tokens must now match the exact generated format, Discogs tokens and Google IDs are validated, and every blob read/write/delete goes through a pathname guard that rejects `.`/`..`/empty segments and unexpected characters. Sessions without an expiry are no longer accepted.

### Changed
- **Discogs auth hardening** (shipped 2026-12-05, previously undocumented) — search and release lookups use the signed-in user's connected Discogs OAuth token, then the server's `DISCOGS_TOKEN`, and otherwise return a clear 503 "not configured" instead of a bare 401.

---

## [1.4.0] — 2026-11-26 — Colored vinyl rendering & editorial typography

### Added
- **Rendered vinyl disc in the actual pressing color** — the album detail turntable now draws the vinyl in the edition's real color (read from Discogs' format free-text) instead of a generic black disc, with the grooves etched over the color. Works for existing library albums too, backfilled automatically on open.
- **Marbled / splatter / swirl rendering** — pressings whose color text contains "marbled", "marble", "splatter", "swirl", or "smoke" now render with a layered marble streak pattern in the pressing's colors (two-color pressings use the second color as the streak; single-color pressings auto-pick a contrasting streak).
- **Shared color-extraction helper (`lib/colors.js`)** — word-boundary color matching with a "white label" exclusion and a full keyword list, used consistently across search, release, and collection import.
- **Color persisted on add & import** — the release endpoint and the Discogs collection import now extract and store the vinyl color (previously only search results had it).
- **`PATCH /api/library`** — new endpoint to persist the automatic color backfill for existing albums.
- **Design-token CSS variables block** — a Plastic-inspired palette (`--plastic-bg`, `--plastic-ink`, `--plastic-accent`, `--plastic-muted`, `--plastic-sleeve`) and a full fluid `clamp()` type scale (`--fs-display` … `--fs-small`) dropped into `:root`, ready to drive a future light theme.
- **Archivo typography** — replaced Bricolage Grotesque + Inter with Archivo (400/500/600/700/800), headings at medium weight (500) with the fluid type scale.

### Changed
- **Square covers** — album cards, preview covers, gallery main image, Crate Digger cover, and crate sleeves no longer round their corners, driven by a new `--radius-cover: 0px` token.
- **Spinning disc in search results** — the search-result color swatch (a flat colored dot) is now a small rendered vinyl disc in the pressing's color with a continuous spin animation.

### Fixed
- **Colored discs showed black** — three compounding causes: (1) the "black" swatch `#15171a` was indistinguishable from the dark card background, (2) substring matching checked "black" first so multi-color pressings like "Red / Black" collapsed to black, and (3) the disc was drawn too dark to read. All three corrected.
- **Color never stored for added/imported albums** — the release and collection paths ignored Discogs' `formats[].text` free-text (where the color lives), so library albums had no color at all and the turntable fell back to black.
- **"Remastered" no longer false-matches "red"** — word-boundary matching fixed latent false positives.

---

## [1.3.0] — 2026-11-26 — Richer search results (year, label, country & vinyl color)

### Added
- **Vinyl color in search results** — each vinyl pressing now shows a small color swatch dot plus the color text (e.g. "Mint", "Crystal Clear", "Red / Blue Splatter") when the edition has a non-black vinyl color, so you can tell it's the right edition before opening it.
- **Year, label & country in search results** — search result rows now also show the release year, label, and country/region, alongside the existing artist/title/format, making it easier to identify the exact edition at a glance.

### Changed
- **Search endpoint enrichment** — the server-side Discogs search proxy now fetches each vinyl result's release detail (concurrency-limited and time-bounded) to extract the vinyl color from the format's free-text field, with word-boundary matching so words like "Remastered" (→ "red") and "White Label" (→ "white", a promo pressing) aren't misread as colors. Falls back to an empty color when Discogs rate-limits.

### Fixed
- Fixed vinyl color never appearing — the color was being read from Discogs' `descriptions` field (which holds "LP", "Album", etc.) instead of the `text` field where the actual color lives.

---

## [1.2.1] — 2026-11-26 — Mobile topbar fixes

### Changed
- **Mobile topbar** — on small screens the header now stacks into two rows: "Vinyl Library" (with record count) on the first line, and the nav buttons (Discogs, Friends, Share, Crate Digger, Scan) on the second line in a single horizontally scrollable strip, so they no longer wrap and spill under the title.
- **Log in / Log out pinned top-right** — the account control now sits in the top-right corner on the same line as the app title (instead of at the end of the scrollable nav strip), so it's always visible without scrolling.

### Fixed
- Topbar buttons no longer wrap out of place or overlap the "Vinyl Library" title on mobile.

---

## [1.2.0] — 2026-11-26 — Free-text search, photo browsing & Crate Digger

### Added
- **Free-text Discogs search** — add a record by searching album name, artist, or label (no barcode needed). The scan screen now offers a "search" box alongside barcode scanning; results flow through the same pressing-selection and preview screens.
- **Photo browsing before you add** — the pre-add preview now shows a browsable gallery of every photo in the release (front/back cover, labels, inner sleeve), so you can confirm it's the right edition before adding it — thumbnails plus a click-to-enlarge lightbox with swipe.
- **Crate Digger** — a new section that turns any barcode into an instant preview: a Spotify mini player for the album plus its Wikipedia write-up, without adding it to your library. Built for flipping through unknown crates at a record store.
- **Wikipedia description** on the album detail view — a short "About this album" paragraph pulled from the album's Wikipedia article (the intro extract, resolved server-side by searching artist + title), shown below the turntable animation and above the tracklist, with a "Source: Wikipedia" link for attribution.

### Changed
- **Release detail now returns the barcode** (from Discogs identifiers) so albums added by text search also record their barcode, and the preview shows the edition's real barcode.

---

## [1.1.0] — 2026-11-17 — Visual & interaction overhaul

### Added
- **Crate view** — a 3D record-crate carousel. Navigate with left/right arrow keys on desktop or a finger swipe on mobile; the focused album enlarges while its neighbors recede.
- **Turntable spin** animation on the album detail view.
- **Image gallery + lightbox** on album detail, with touch-swipe navigation.
- **Ambient warm background lighting**, a gradient brand logo, the `Bricolage Grotesque` display font, glow rings on focused inputs, and a styled scrollbar and text selection.
- **Vinyl reveal on hover** — the album sleeve slides aside to reveal a spinning record (with a rotating light-shine so the motion reads).

### Changed
- **Grid**: album cards are now straight (removed the resting micro-rotation and entrance tilt).
- **Crate**: covers stay straight (removed the tilt and spinning-disc reveal inside the crate).
- **Default sort** changed from "Recently added" to **Artist A–Z**.
- **Default view** changed from Grid to **Crate**.
- **Crate focus scaling** tuned over several iterations — final values: focused sleeve scales to **1.1**, side sleeves to **0.85** (side sleeves also dim to 50% opacity).

### Fixed
- Added `prefers-reduced-motion` support so all new animations respect the user's accessibility setting.
- Live search no longer triggers the card-stagger animation, keeping keystrokes instant and free of flicker.

---

## [1.0.0] — 2026-11-01 — Initial release

### Added
- **Barcode scanning** via the phone camera (`html5-qrcode` v2.3.8, vendored locally — no CDN dependency).
- **Manual EAN/UPC barcode entry** as a fallback.
- **Discogs lookup** through serverless proxies: barcode → release search, and full release detail (artist, title, year, label, catalog number, genre, style, country, cover art, tracklist, credits, band members, gallery images).
- **Pressing selection** when a barcode matches multiple releases (common with represses).
- **PWA** — manifest + generated icons, installable to a home screen.
- **Responsive dark theme** for mobile and desktop.
- **Username / password accounts** — scrypt-hashed passwords, timing-safe comparison, 30-day `HttpOnly` session cookies.
- **Google OAuth sign-in** — username derived from the part of the email before the `@`.
- **Cloud sync** — library moved from `localStorage` to a private Vercel Blob JSON store, so it's the same on every device.
- **Friends system** — add/remove friends and view their libraries.
- **Browse any user's library** by username.
- **Public share links** (`/u/<username>`) — read-only, no login required.
- **Discogs collection import** from a username or collection link — paginated and rate-limit aware, skipping records already in the library.
- **Re-sync + "forget link"** controls for the Discogs import.
- **Discogs OAuth 1.0a account connection** — from-scratch HMAC-SHA1 signing (`lib/oauth1.js`), auto-mirrors newly added records to the user's Discogs collection and enables private-collection imports.
- **"Listen on" links** — Spotify and YouTube Music search links on every album page.
- **Spotify mini player** — backend resolves an "artist + album" query to a Spotify album ID (client-credentials flow with token caching) and embeds an in-page player.

### Fixed
- Relaxed the username minimum from 3 to 2 characters so two-letter usernames (e.g. "jp") work.
