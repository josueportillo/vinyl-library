// Shared helpers for the Vinyl Library serverless functions.
// Storage: Vercel Blob (all blobs private, accessed via @vercel/blob).
// Auth: scrypt password hashing + signed-out sessions stored as blobs.

const crypto = require("crypto");
const blob = require("@vercel/blob");
const { put, get, del, head } = blob;

const SESSION_COOKIE = "vinyl_session";
const SESSION_TTL_MS = 60 * 60 * 24 * 30 * 1000; // 30 days
const USERNAME_RE = /^[a-zA-Z0-9_.-]{2,30}$/;
// Session tokens are 32 random bytes, base64url-encoded => exactly 43 chars.
const SESSION_TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
// Opaque third-party tokens / IDs that end up in a blob pathname
// (Discogs OAuth request tokens, Google account "sub" IDs).
const OPAQUE_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

// ---------- Pathname guard ----------
// Every blob pathname is built from a fixed prefix plus a value that can come
// from a request (cookie, query string, OAuth callback). Refuse anything that
// could step outside its folder: "." / ".." segments, empty segments,
// backslashes, or characters outside a conservative allow-list.
function safePathname(pathname) {
  const p = String(pathname || "");
  if (!/^[A-Za-z0-9_.\/-]+$/.test(p)) return false;
  return p.split("/").every((seg) => seg !== "" && seg !== "." && seg !== "..");
}

function assertSafePathname(pathname) {
  if (!safePathname(pathname)) throw new Error("Unsafe blob pathname");
}

function validSessionToken(t) {
  return typeof t === "string" && SESSION_TOKEN_RE.test(t);
}

function validOpaqueId(t) {
  return typeof t === "string" && OPAQUE_ID_RE.test(t);
}

// ---------- Blob JSON store ----------
async function writeJson(pathname, data) {
  assertSafePathname(pathname);
  await put(pathname, JSON.stringify(data), {
    access: "private",
    contentType: "application/json",
    addRandomSuffix: false,
    allowOverwrite: true,
  });
}

async function readJson(pathname) {
  if (!safePathname(pathname)) return null;
  try {
    const r = await get(pathname, { access: "private", useCache: false });
    if (!r || r.statusCode !== 200 || !r.stream) return null;
    const text = await streamToText(r.stream);
    return JSON.parse(text);
  } catch (e) {
    return null;
  }
}

// Read a JSON blob together with its ETag (for conditional writes).
// The CDN may serve a compressed copy whose ETag is weak (W/"…"); the store
// compares If-Match against the strong value, so strip the prefix.
function strongEtag(etag) {
  return etag ? String(etag).replace(/^W\//, "") : null;
}

// `authoritative`: take the ETag from the Blob API (head) rather than the CDN
// response. head() runs first, so if a write lands in between, the content we
// read is newer than the ETag and the conditional put fails and retries rather
// than overwriting the newer data.
async function readJsonMeta(pathname, { authoritative = false } = {}) {
  if (!safePathname(pathname)) return { data: null, etag: null };
  let headEtag = null;
  if (authoritative) {
    try {
      const h = await head(pathname);
      headEtag = (h && h.etag) || null;
    } catch (e) {
      if (!/NotFound/i.test((e && e.name) || "")) throw e;
    }
  }
  try {
    const r = await get(pathname, { access: "private", useCache: false });
    if (!r || r.statusCode !== 200 || !r.stream) return { data: null, etag: headEtag };
    const text = await streamToText(r.stream);
    return { data: JSON.parse(text), etag: strongEtag(headEtag || (r.blob && r.blob.etag)) };
  } catch (e) {
    return { data: null, etag: headEtag };
  }
}

function isConflict(e) {
  const name = (e && (e.name || (e.constructor && e.constructor.name))) || "";
  return /PreconditionFailed|AlreadyExists/i.test(name) ||
    (blob.BlobPreconditionFailedError && e instanceof blob.BlobPreconditionFailedError);
}

// Read-modify-write with optimistic concurrency: the write only succeeds if the
// blob is unchanged since it was read (ETag match), or still absent if it did
// not exist. On a conflict the read + mutate is retried, so two requests that
// touch the same library at once can no longer silently overwrite each other.
// `mutate(data)` may change `data` in place or return a replacement; it may
// throw to abort. Returns the value that was written.
async function updateJson(pathname, fallback, mutate, { retries = 6 } = {}) {
  assertSafePathname(pathname);
  for (let attempt = 0; ; attempt++) {
    // First try uses the ETag from the read itself; after a conflict, ask the
    // Blob API for it so a CDN/stored ETag mismatch can't fail every retry.
    const { data, etag } = await readJsonMeta(pathname, { authoritative: attempt > 0 });
    const base = data == null ? (typeof fallback === "function" ? fallback() : JSON.parse(JSON.stringify(fallback))) : data;
    const out = await mutate(base);
    const next = out === undefined ? base : out;
    const opts = {
      access: "private",
      contentType: "application/json",
      addRandomSuffix: false,
    };
    if (etag) { opts.allowOverwrite = true; opts.ifMatch = etag; } else { opts.allowOverwrite = false; }
    try {
      await put(pathname, JSON.stringify(next), opts);
      return next;
    } catch (e) {
      if (isConflict(e) && attempt < retries) {
        await new Promise((r) => setTimeout(r, 40 + Math.random() * 120 * (attempt + 1)));
        continue;
      }
      console.error(`updateJson ${pathname} failed after ${attempt + 1} attempt(s):`, e && e.name, e && e.message);
      throw e;
    }
  }
}

// Create a JSON blob only if it does not exist yet. Returns false if it did.
async function createJson(pathname, data) {
  assertSafePathname(pathname);
  try {
    await put(pathname, JSON.stringify(data), {
      access: "private", contentType: "application/json", addRandomSuffix: false, allowOverwrite: false,
    });
    return true;
  } catch (e) {
    if (isConflict(e)) return false;
    throw e;
  }
}

// ---------- Rate limiting (blob-backed, coarse) ----------
// Keeps a list of recent failure timestamps per key. Good enough to stop
// online password guessing; not meant as precise accounting.
function rlKey(kind, id) {
  const clean = String(id || "").toLowerCase().replace(/[^a-z0-9_.-]/g, "_").slice(0, 64) || "_";
  return `ratelimit/${kind}/${clean}.json`;
}

async function rateLimited(kind, id, max, windowMs) {
  const rec = await readJson(rlKey(kind, id));
  if (!rec || !Array.isArray(rec.hits)) return false;
  const now = Date.now();
  return rec.hits.filter((t) => now - t < windowMs).length >= max;
}

async function rateHit(kind, id, windowMs) {
  const now = Date.now();
  try {
    await updateJson(rlKey(kind, id), { hits: [] }, (rec) => {
      rec.hits = (Array.isArray(rec.hits) ? rec.hits : []).filter((t) => now - t < windowMs).slice(-50);
      rec.hits.push(now);
    });
  } catch (e) { /* best-effort */ }
}

async function rateClear(kind, id) {
  await deleteBlob(rlKey(kind, id));
}

function clientIp(req) {
  return String(req.headers["x-forwarded-for"] || req.headers["x-real-ip"] || "unknown").split(",")[0].trim();
}

// ---------- Library visibility ----------
// "public" (default): anyone with the link. "friends": only people the owner has
// added as friends. "private": only the owner.
const PRIVACY = ["public", "friends", "private"];

function privacyOf(user) {
  return PRIVACY.includes(user && user.privacy) ? user.privacy : "public";
}

async function canViewLibrary(owner, viewerUsername) {
  return canViewWith(owner, privacyOf(owner), viewerUsername);
}

// Same rules for anything the owner shares with its own privacy setting
// (e.g. a crate): owner always, then public / friends / private.
async function canViewWith(owner, privacy, viewerUsername) {
  if (!owner) return false;
  if (viewerUsername && viewerUsername === owner.username) return true;
  const p = PRIVACY.includes(privacy) ? privacy : "public";
  if (p === "public") return true;
  if (p === "private" || !viewerUsername) return false;
  const friends = (await readJson(`friends/${owner.username}.json`)) || [];
  return friends.includes(viewerUsername);
}

// ---------- Activity log (for the friends feed) ----------
async function logActivity(username, event) {
  if (!validUsername(username)) return;
  try {
    await updateJson(`activity/${username}.json`, [], (list) => {
      list.unshift({ ...event, at: new Date().toISOString() });
      return list.slice(0, 60);
    });
  } catch (e) { /* best-effort */ }
}

async function deleteBlob(pathname) {
  if (!safePathname(pathname)) return;
  try { await del(pathname); } catch (e) { /* ignore */ }
}

async function streamToText(stream) {
  const chunks = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString("utf8");
}

// ---------- Password hashing (scrypt) ----------
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(String(password), salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  if (!stored || typeof stored !== "string") return false;
  const parts = stored.split(":");
  if (parts.length !== 2) return false;
  const [salt, hash] = parts;
  try {
    const h = crypto.scryptSync(String(password), salt, 64);
    return crypto.timingSafeEqual(h, Buffer.from(hash, "hex"));
  } catch (e) {
    return false;
  }
}

// ---------- Sessions ----------
function newToken() {
  return crypto.randomBytes(32).toString("base64url");
}

async function createSession(res, username) {
  const token = newToken();
  await writeJson(`sessions/${token}.json`, {
    username,
    createdAt: Date.now(),
    expiresAt: Date.now() + SESSION_TTL_MS,
  });
  setSessionCookie(res, token);
  return token;
}

async function destroySession(res, token) {
  if (validSessionToken(token)) await deleteBlob(`sessions/${token}.json`);
  clearSessionCookie(res);
}

// ---------- Cookies ----------
function parseCookies(req) {
  const header = req.headers.cookie || "";
  const out = {};
  header.split(";").forEach((c) => {
    const i = c.indexOf("=");
    if (i > -1) out[c.slice(0, i).trim()] = decodeURIComponent(c.slice(i + 1).trim());
  });
  return out;
}

function setSessionCookie(res, token) {
  const secure = process.env.VERCEL || process.env.NODE_ENV === "production" ? "; Secure" : "";
  res.setHeader(
    "Set-Cookie",
    `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL_MS / 1000}${secure}`
  );
}

function clearSessionCookie(res) {
  res.setHeader("Set-Cookie", `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

// ---------- Auth helpers ----------
async function getSessionUser(req) {
  const cookies = parseCookies(req);
  const token = cookies[SESSION_COOKIE];
  if (!validSessionToken(token)) return null;
  const sess = await readJson(`sessions/${token}.json`);
  if (!sess || !sess.username || !validUsername(sess.username)) return null;
  // Every real session carries an expiry; a blob without one is not a session.
  if (!sess.expiresAt || Date.now() > sess.expiresAt) return null;
  const user = await readJson(`users/${sess.username}.json`);
  if (!user) return null;
  return { username: user.username, email: user.email || "", provider: user.provider || "local" };
}

async function getUser(username) {
  if (!validUsername(username)) return null;
  return readJson(`users/${username}.json`);
}

function getBody(req) {
  if (!req.body) return {};
  if (typeof req.body === "string") {
    try { return JSON.parse(req.body); } catch (e) { return {}; }
  }
  return req.body;
}

function json(res, status, obj) {
  res.setHeader("Cache-Control", "no-store");
  return res.status(status).json(obj);
}

function validUsername(u) {
  return typeof u === "string" && USERNAME_RE.test(u);
}

function baseUrl(req) {
  const proto = (req.headers["x-forwarded-proto"] || "https").split(",")[0].trim();
  const host = req.headers["x-forwarded-host"] || req.headers.host || "";
  return `${proto}://${host}`;
}

module.exports = {
  SESSION_COOKIE,
  SESSION_TTL_MS,
  USERNAME_RE,
  safePathname,
  validSessionToken,
  validOpaqueId,
  writeJson,
  readJson,
  readJsonMeta,
  updateJson,
  createJson,
  rateLimited,
  rateHit,
  rateClear,
  clientIp,
  logActivity,
  PRIVACY,
  privacyOf,
  canViewLibrary,
  canViewWith,
  deleteBlob,
  hashPassword,
  verifyPassword,
  newToken,
  createSession,
  destroySession,
  parseCookies,
  setSessionCookie,
  clearSessionCookie,
  getSessionUser,
  getUser,
  getBody,
  json,
  validUsername,
  baseUrl,
};
