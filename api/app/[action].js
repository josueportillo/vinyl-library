// One serverless function for the smaller app endpoints (keeps the deployment
// under the Vercel Hobby function limit):
//
//   GET   /api/app/config                 which integrations are enabled
//   GET   /api/app/profile                own settings (privacy, now playing)
//   PATCH /api/app/profile                { privacy } | { nowPlaying: {_id} | null }
//   GET   /api/app/wishlist               own wishlist
//   POST  /api/app/wishlist               add an item
//   PATCH /api/app/wishlist               { id, note }
//   DELETE /api/app/wishlist?id=          remove an item
//   GET   /api/app/cover?url=             same-origin relay for Discogs cover
//                                         images (lets the page sample colors)
//   GET   /api/app/price?id=              Discogs marketplace stats for a release
//   GET   /api/app/discography?artistId=  an artist's main albums (Discogs masters)
//   GET   /api/app/page?u=&album=         index.html with link-preview meta tags

const fs = require("fs");
const path = require("path");
const S = require("../../lib/store.js");
const { discogsFetch } = require("../../lib/discogs.js");

const NOW_PLAYING_TTL = 6 * 3600 * 1000;

async function discogsCreds(req) {
  const session = await S.getSessionUser(req);
  if (session) {
    const u = await S.getUser(session.username);
    if (u && u.discogsToken) return { token: u.discogsToken, tokenSecret: u.discogsTokenSecret };
  }
  if (process.env.DISCOGS_TOKEN) return { personalToken: process.env.DISCOGS_TOKEN };
  return null;
}

function slim(a) {
  return {
    _id: a._id, discogsId: a.discogsId, title: a.title || "", artist: a.artist || "",
    cover: a.thumb || a.cover || "",
  };
}

// ---------- config ----------
function config(req, res) {
  return S.json(res, 200, {
    googleEnabled: !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
    spotifyEnabled: !!(process.env.SPOTIFY_CLIENT_ID && process.env.SPOTIFY_CLIENT_SECRET),
  });
}

// ---------- profile ----------
async function profile(req, res) {
  const me = await S.getSessionUser(req);
  if (!me) return S.json(res, 401, { error: "Not authenticated" });
  const userPath = `users/${me.username}.json`;

  if (req.method === "GET") {
    const u = (await S.getUser(me.username)) || {};
    const np = u.nowPlaying && Date.now() - Date.parse(u.nowPlaying.at || 0) < NOW_PLAYING_TTL ? u.nowPlaying : null;
    return S.json(res, 200, { username: me.username, privacy: S.privacyOf(u), nowPlaying: np });
  }

  if (req.method === "PATCH") {
    const body = S.getBody(req);
    let album = null;
    let library = null;
    if (body.nowPlaying && body.nowPlaying._id) {
      // Putting a record on also counts as a play.
      const id = String(body.nowPlaying._id);
      library = await S.updateJson(`libraries/${me.username}.json`, [], (list) => {
        const a = list.find((x) => x._id === id);
        if (!a) return;
        a.plays = (Number(a.plays) || 0) + 1;
        a.lastPlayedAt = new Date().toISOString();
        album = a;
      });
      if (!album) return S.json(res, 404, { error: "Album not in library" });
    }
    const u = await S.updateJson(userPath, {}, (rec) => {
      if (body.privacy !== undefined) {
        if (!S.PRIVACY.includes(body.privacy)) throw Object.assign(new Error("bad privacy"), { status: 400 });
        rec.privacy = body.privacy;
      }
      if (body.nowPlaying === null) delete rec.nowPlaying;
      if (album) rec.nowPlaying = { at: new Date().toISOString(), album: slim(album) };
    }).catch((e) => { if (e.status === 400) return null; throw e; });
    if (!u) return S.json(res, 400, { error: "Privacy must be public, friends or private." });
    if (album) await S.logActivity(me.username, { type: "now_playing", album: slim(album) });
    return S.json(res, 200, {
      privacy: S.privacyOf(u),
      nowPlaying: u.nowPlaying || null,
      album,
      library,
    });
  }
  return S.json(res, 405, { error: "Method not allowed" });
}

// ---------- wishlist ----------
function cleanWish(b) {
  const s = (v, n) => String(v == null ? "" : v).slice(0, n);
  return {
    id: S.newToken().slice(0, 12).replace(/[^A-Za-z0-9]/g, "x"),
    discogsId: Number(b.discogsId) || 0,
    masterId: Number(b.masterId) || 0,
    artist: s(b.artist, 200),
    title: s(b.title, 300),
    year: s(b.year, 10),
    cover: /^https:\/\/i\.discogs\.com\//.test(String(b.cover || "")) ? s(b.cover, 600) : "",
    note: s(b.note, 500),
    addedAt: new Date().toISOString(),
  };
}

async function wishlist(req, res) {
  const me = await S.getSessionUser(req);
  if (!me) return S.json(res, 401, { error: "Not authenticated" });
  const p = `wishlists/${me.username}.json`;

  if (req.method === "GET") {
    return S.json(res, 200, { wishlist: (await S.readJson(p)) || [] });
  }
  if (req.method === "POST") {
    const item = cleanWish(S.getBody(req));
    if (!item.title) return S.json(res, 400, { error: "Title required" });
    let dup = false;
    const list = await S.updateJson(p, [], (wl) => {
      dup = wl.some((w) =>
        (item.discogsId && w.discogsId === item.discogsId) ||
        (item.masterId && w.masterId === item.masterId));
      if (!dup) wl.unshift(item);
      return wl.slice(0, 500);
    });
    return S.json(res, dup ? 409 : 200, dup ? { error: "Already on your wishlist", wishlist: list } : { wishlist: list, item });
  }
  if (req.method === "PATCH") {
    const b = S.getBody(req);
    const list = await S.updateJson(p, [], (wl) => {
      const w = wl.find((x) => x.id === String(b.id || ""));
      if (w && b.note !== undefined) w.note = String(b.note).slice(0, 500);
    });
    return S.json(res, 200, { wishlist: list });
  }
  if (req.method === "DELETE") {
    const id = String(req.query.id || "");
    const list = await S.updateJson(p, [], (wl) => wl.filter((x) => x.id !== id));
    return S.json(res, 200, { wishlist: list });
  }
  return S.json(res, 405, { error: "Method not allowed" });
}

// ---------- cover relay ----------
async function cover(req, res) {
  const url = String(req.query.url || "");
  let u;
  try { u = new URL(url); } catch (e) { return S.json(res, 400, { error: "Bad url" }); }
  // Only Discogs' image CDN, only https: this is not a general-purpose proxy.
  if (u.protocol !== "https:" || u.hostname !== "i.discogs.com" || u.port) {
    return S.json(res, 400, { error: "Only Discogs images are allowed" });
  }
  let r;
  try {
    r = await fetch(u.toString(), { redirect: "error", headers: { "User-Agent": "VinylLibrary/1.0" } });
  } catch (e) {
    return S.json(res, 502, { error: "Image fetch failed" });
  }
  const type = r.headers.get("content-type") || "";
  if (!r.ok || !/^image\/(jpeg|png|webp|gif|avif)/.test(type)) {
    return S.json(res, 502, { error: "Not an image" });
  }
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > 6 * 1024 * 1024) return S.json(res, 413, { error: "Image too large" });
  res.setHeader("Content-Type", type);
  res.setHeader("Cache-Control", "public, max-age=604800, s-maxage=604800, immutable");
  res.setHeader("X-Content-Type-Options", "nosniff");
  return res.status(200).send(buf);
}

// ---------- price ----------
async function price(req, res) {
  const id = String(req.query.id || "").replace(/[^0-9]/g, "");
  if (!id) return S.json(res, 400, { error: "Release id required" });
  const creds = await discogsCreds(req);
  if (!creds) return S.json(res, 503, { error: "Discogs is not configured on this server." });
  const curr = /^[A-Z]{3}$/.test(String(req.query.currency || "")) ? req.query.currency : "USD";
  const r = await discogsFetch("GET", `https://api.discogs.com/marketplace/stats/${id}?curr_abbr=${curr}`, creds);
  if (r.status === 429) return S.json(res, 429, { error: "Discogs rate limit reached. Wait a minute and try again." });
  if (!r.ok) return S.json(res, 502, { error: `Discogs price lookup failed (${r.status}).` });
  const d = await r.json();
  res.setHeader("Cache-Control", "private, max-age=3600");
  return res.status(200).json({
    lowest: d.lowest_price && typeof d.lowest_price.value === "number"
      ? { value: Math.round(d.lowest_price.value * 100) / 100, currency: d.lowest_price.currency || curr }
      : null,
    numForSale: Number(d.num_for_sale) || 0,
    blocked: !!d.blocked_from_sale,
    at: new Date().toISOString(),
  });
}

// ---------- discography ----------
async function discography(req, res) {
  const artistId = String(req.query.artistId || "").replace(/[^0-9]/g, "");
  if (!artistId) return S.json(res, 400, { error: "artistId required" });
  const creds = await discogsCreds(req);
  if (!creds) return S.json(res, 503, { error: "Discogs is not configured on this server." });
  const out = [];
  for (let page = 1; page <= 3; page++) {
    const r = await discogsFetch("GET",
      `https://api.discogs.com/artists/${artistId}/releases?sort=year&sort_order=asc&per_page=100&page=${page}`, creds);
    if (r.status === 429) return S.json(res, 429, { error: "Discogs rate limit reached. Try again in a minute." });
    if (r.status === 404) return S.json(res, 404, { error: "Artist not found on Discogs." });
    if (!r.ok) return S.json(res, 502, { error: `Discogs lookup failed (${r.status}).` });
    const d = await r.json();
    for (const x of d.releases || []) {
      // Masters credited to the artist as main artist = their own albums/singles.
      if (x.type === "master" && x.role === "Main") {
        out.push({ masterId: x.id, mainRelease: x.main_release || 0, title: x.title || "", year: x.year || "", thumb: x.thumb || "" });
      }
    }
    if (!d.pagination || page >= d.pagination.pages) break;
  }
  res.setHeader("Cache-Control", "private, max-age=21600");
  return res.status(200).json({ artistId: Number(artistId), releases: out });
}

// ---------- link previews ----------
let INDEX_HTML = null;
function indexHtml() {
  if (INDEX_HTML == null) {
    // Bundled via vercel.json "includeFiles"; try next to the repo root first.
    const candidates = [path.join(__dirname, "..", "..", "index.html"), path.join(process.cwd(), "index.html")];
    const file = candidates.find((f) => fs.existsSync(f));
    INDEX_HTML = fs.readFileSync(file, "utf8");
  }
  return INDEX_HTML;
}

function attr(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

async function page(req, res) {
  let html = indexHtml();
  const base = S.baseUrl(req);
  const username = String(req.query.u || "").toLowerCase();
  const albumId = String(req.query.album || "");
  let title = "Vinyl Library";
  let desc = "Catalog your LP collection by scanning barcodes — powered by Discogs.";
  let image = `${base}/icons/icon-512.png`;
  let large = false;

  if (S.validUsername(username)) {
    const owner = await S.getUser(username);
    // Link previews are fetched anonymously: only public libraries get details.
    if (owner && S.privacyOf(owner) === "public") {
      const lib = (await S.readJson(`libraries/${username}.json`)) || [];
      const album = albumId ? lib.find((a) => a._id === albumId) : null;
      if (album) {
        title = `${album.artist ? album.artist + " — " : ""}${album.title}`;
        const bits = [album.year, (album.label || [])[0], (album.color || [])[0]].filter(Boolean);
        desc = `In ${username}'s vinyl library${bits.length ? " · " + bits.join(" · ") : ""}`;
        if (album.cover) { image = album.cover; large = true; }
      } else {
        const artists = new Set(lib.map((a) => a.artist).filter(Boolean));
        title = `${username}'s vinyl library`;
        desc = `${lib.length} record${lib.length === 1 ? "" : "s"} by ${artists.size} artist${artists.size === 1 ? "" : "s"}.`;
        const withCover = lib.filter((a) => a.cover);
        if (withCover.length) {
          const pick = withCover.sort((a, b) => String(b.addedAt).localeCompare(String(a.addedAt)))[0];
          image = pick.cover;
          large = true;
        }
      }
    } else if (owner) {
      title = `${username}'s vinyl library`;
    }
  }

  const meta = [
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="Vinyl Library">`,
    `<meta property="og:title" content="${attr(title)}">`,
    `<meta property="og:description" content="${attr(desc)}">`,
    `<meta property="og:image" content="${attr(image)}">`,
    `<meta name="twitter:card" content="${large ? "summary_large_image" : "summary"}">`,
    `<meta name="twitter:title" content="${attr(title)}">`,
    `<meta name="twitter:description" content="${attr(desc)}">`,
    `<meta name="twitter:image" content="${attr(image)}">`,
  ].join("\n  ");
  html = html
    .replace(/<title>[^<]*<\/title>/, `<title>${attr(title)}</title>`)
    .replace(/<meta name="description" content="[^"]*">/, `<meta name="description" content="${attr(desc)}">`)
    .replace("</head>", `  ${meta}\n</head>`);
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=0, s-maxage=300, stale-while-revalidate=600");
  return res.status(200).send(html);
}

const ROUTES = { config, profile, wishlist, cover, price, discography, page };

module.exports = async function handler(req, res) {
  const action = String(req.query.action || "").toLowerCase();
  const fn = ROUTES[action];
  if (!fn) return S.json(res, 404, { error: "Unknown endpoint" });
  try {
    return await fn(req, res);
  } catch (e) {
    console.error(`api/app/${action} failed:`, e && e.name, e && e.message);
    return S.json(res, 500, { error: "Something went wrong. Please try again." });
  }
};
