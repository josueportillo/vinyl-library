"use strict";
// Core: state, helpers, theme, dialogs, routing, album helpers, auth, top bar.

// ---------- State ----------
let currentUser = null;      // { username, email, provider } | null
let viewingUsername = null;  // set when viewing someone else's library
let library = [];            // the library currently on screen
let ownLibrary = [];         // the logged-in user's own library (for "in common" / "already own")
let loadedFor = null;        // which library `library` holds: "@own" or a username
let profile = { privacy: "public", nowPlaying: null };
let publicNowPlaying = null; // now playing for the library being viewed
let wishlist = [];
let wishlistLoaded = false;
let googleEnabled = false;
let spotifyEnabled = false;
let authMode = "login";
let currentRoute = { page: "library" };

const PREF = {
  get(k, d) { try { const v = localStorage.getItem("vl." + k); return v == null ? d : v; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem("vl." + k, v); } catch (e) {} },
};

// ---------- DOM + text helpers ----------
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);

function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function esc(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function fmtList(arr) {
  if (!Array.isArray(arr)) return "";
  return arr.filter(Boolean).join(", ");
}

function plural(n, one, many) {
  return `${n} ${n === 1 ? one : (many || one + "s")}`;
}

function fmtMoney(value, currency) {
  if (value === "" || value == null || !Number.isFinite(Number(value))) return "";
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency: currency || "USD", maximumFractionDigits: 2 }).format(Number(value));
  } catch (e) {
    return `${Number(value).toFixed(2)} ${currency || ""}`.trim();
  }
}

function timeAgo(iso) {
  const t = Date.parse(iso || "");
  if (!t) return "";
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  const d = Math.floor(s / 86400);
  if (d < 30) return plural(d, "day") + " ago";
  if (d < 365) return plural(Math.floor(d / 30), "month") + " ago";
  return plural(Math.floor(d / 365), "year") + " ago";
}

// ---------- Toasts (with optional action, e.g. Undo) ----------
function toast(msg, isError = false, action = null) {
  const t = $("#toast");
  t.innerHTML = "";
  const span = document.createElement("span");
  span.textContent = msg;
  t.appendChild(span);
  if (action) {
    const b = document.createElement("button");
    b.className = "toast-action";
    b.textContent = action.label;
    b.addEventListener("click", () => { t.className = "toast"; action.onClick(); });
    t.appendChild(b);
  }
  t.className = "toast show" + (isError ? " error" : "") + (action ? " has-action" : "");
  clearTimeout(t._t);
  t._t = setTimeout(() => (t.className = "toast"), action ? 7000 : 3200);
}

// ---------- Confirm dialog (in-page, never window.confirm) ----------
function confirmDialog({ title, text, ok = "Remove", danger = true }) {
  return new Promise((resolve) => {
    const m = $("#confirmModal");
    $("#confirmTitle").textContent = title;
    $("#confirmText").textContent = text || "";
    const okBtn = $("#confirmOk");
    okBtn.textContent = ok;
    okBtn.className = "btn " + (danger ? "btn-danger" : "btn-primary");
    const done = (v) => {
      m.classList.add("hidden");
      okBtn.removeEventListener("click", yes);
      $("#confirmCancel").removeEventListener("click", no);
      m.removeEventListener("click", outside);
      document.removeEventListener("keydown", key);
      resolve(v);
    };
    const yes = () => done(true);
    const no = () => done(false);
    const outside = (e) => { if (e.target === m) done(false); };
    const key = (e) => { if (e.key === "Escape") done(false); };
    okBtn.addEventListener("click", yes);
    $("#confirmCancel").addEventListener("click", no);
    m.addEventListener("click", outside);
    document.addEventListener("keydown", key);
    m.classList.remove("hidden");
    $("#confirmCancel").focus();
  });
}

function openModal(id) { $(id).classList.remove("hidden"); }
function closeModal(id) { $(id).classList.add("hidden"); }

// ---------- Theme ----------
function resolvedTheme(mode) {
  if (mode === "light" || mode === "dark") return mode;
  return window.matchMedia && matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

function applyTheme() {
  const mode = PREF.get("theme", "auto");
  const t = resolvedTheme(mode);
  document.documentElement.setAttribute("data-theme", t);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", t === "light" ? "#f6f3ee" : "#0e0e12");
}

function setTheme(mode) {
  PREF.set("theme", mode);
  applyTheme();
}

// ---------- Views ----------
function showView(id) {
  $$(".view").forEach((v) => v.classList.add("hidden"));
  const el = document.getElementById(id);
  if (el) el.classList.remove("hidden");
  window.scrollTo(0, 0);
  updateBottomNav();
}

// Attach a horizontal swipe gesture. onLeft fires on a leftward swipe.
function addSwipe(el, onLeft, onRight) {
  if (!el) return;
  let startX = null, startY = null;
  el.addEventListener("touchstart", (e) => {
    const t = e.touches[0];
    startX = t.clientX;
    startY = t.clientY;
  }, { passive: true });
  el.addEventListener("touchend", (e) => {
    if (startX == null) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - startX;
    const dy = t.clientY - startY;
    startX = null; startY = null;
    if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.4) return;
    if (dx < 0) onLeft();
    else onRight();
  }, { passive: true });
}

function canEditMode() {
  return !!currentUser && !viewingUsername;
}

async function api(path, method = "GET", body) {
  const opts = { method, headers: {} };
  if (body !== undefined) {
    opts.headers["Content-Type"] = "application/json";
    opts.body = JSON.stringify(body);
  }
  let data = null;
  try {
    const res = await fetch(path, opts);
    try { data = await res.json(); } catch (e) {}
    return { ok: res.ok, status: res.status, data };
  } catch (e) {
    return { ok: false, status: 0, data: { error: navigator.onLine ? "Network error" : "You're offline." } };
  }
}

// ---------- Routing ----------
// URLs: /  /album/:id  /stats  /wishlist  /friends  /scan  /digger
//       /crates  /crates/:cid  /crates/:cid/album/:id
//       /u/:user  /u/:user/album/:id  /u/:user/stats
//       /u/:user/crates  /u/:user/crates/:cid  /u/:user/crates/:cid/album/:id
function parseRoute(pathname) {
  const p = pathname.replace(/\/+$/, "") || "/";
  let m;
  if ((m = p.match(/^\/u\/([^/]+)(?:\/(.*))?$/))) {
    const user = decodeURIComponent(m[1]).toLowerCase();
    const rest = m[2] || "";
    let mm;
    if ((mm = rest.match(/^album\/([^/]+)$/))) return { user, page: "album", id: decodeURIComponent(mm[1]) };
    if (rest === "stats") return { user, page: "stats" };
    if (rest === "crates") return { user, page: "crates" };
    if ((mm = rest.match(/^crates\/([^/]+)\/album\/([^/]+)$/))) return { user, page: "album", crateId: decodeURIComponent(mm[1]), id: decodeURIComponent(mm[2]) };
    if ((mm = rest.match(/^crates\/([^/]+)$/))) return { user, page: "crate", crateId: decodeURIComponent(mm[1]) };
    return { user, page: "library" };
  }
  if ((m = p.match(/^\/album\/([^/]+)$/))) return { page: "album", id: decodeURIComponent(m[1]) };
  if ((m = p.match(/^\/crates\/([^/]+)\/album\/([^/]+)$/))) return { page: "album", crateId: decodeURIComponent(m[1]), id: decodeURIComponent(m[2]) };
  if ((m = p.match(/^\/crates\/([^/]+)$/))) return { page: "crate", crateId: decodeURIComponent(m[1]) };
  const simple = { "/": "library", "/crates": "crates", "/stats": "stats", "/wishlist": "wishlist", "/friends": "friends", "/scan": "scan", "/digger": "digger" };
  return { page: simple[p] || "library" };
}

function libBase() {
  return viewingUsername ? `/u/${encodeURIComponent(viewingUsername)}` : "";
}

function navigate(path, { replace = false } = {}) {
  const state = { inApp: true, depth: (history.state && history.state.depth || 0) + (replace ? 0 : 1) };
  if (replace) history.replaceState(state, "", path);
  else history.pushState(state, "", path);
  return handleRoute();
}

// "Back" inside the app: go back in history when we came from within the app,
// otherwise to the library this page belongs to.
function goBack() {
  if (history.state && history.state.inApp && history.state.depth > 0) history.back();
  else if (currentRoute.crateId && currentRoute.page === "album") navigate(crateBase(currentRoute.crateId));
  else navigate(libBase() || "/");
}

// ---------- Album helpers ----------
function classifyEdition(descriptions) {
  const d = (descriptions || []).map((s) => String(s).toLowerCase());
  const tags = [];
  if (d.includes("reissue")) tags.push("Reissue");
  if (d.includes("remastered") || d.includes("remaster")) tags.push("Remastered");
  if (d.includes("repress")) tags.push("Repress");
  if (d.includes("compilation")) tags.push("Compilation");
  if (d.includes("live")) tags.push("Live");
  if (d.includes("picture disc")) tags.push("Picture Disc");
  if (tags.length === 0) tags.push("Original");
  return tags;
}

function buildSearchText(a) {
  const flat = [];
  const walk = (x) => {
    if (x == null) return;
    if (Array.isArray(x)) x.forEach(walk);
    else if (typeof x === "object") Object.values(x).forEach(walk);
    else flat.push(String(x));
  };
  walk([
    a.artist, a.title, a.year, a.released, a.label, a.catno, a.barcode, a.country,
    a.genre, a.style, a.format, a.descriptions, a.formatNames, a.color, a.edition, a.members,
    a.tags, a.notes, a.purchase && a.purchase.store,
  ]);
  if (Array.isArray(a.credits)) a.credits.forEach((c) => walk([c.name, c.role]));
  if (Array.isArray(a.tracklist)) a.tracklist.forEach((t) => walk([t.title, t.position]));
  return flat.join(" ").toLowerCase();
}

function normalizeAlbum(a) {
  for (const k of ["genre", "style", "format", "label", "descriptions", "formatNames", "color", "credits", "members", "tracklist", "tags", "artistIds"]) {
    if (!Array.isArray(a[k])) a[k] = [];
  }
  if (!Array.isArray(a.images)) a.images = a.cover ? [{ resource_url: a.cover, type: "primary" }] : [];
  if (!Array.isArray(a.edition) || !a.edition.length) a.edition = classifyEdition(a.descriptions.length ? a.descriptions : a.format);
  if (!a.condition || typeof a.condition !== "object") a.condition = { media: "", sleeve: "" };
  if (!a.purchase || typeof a.purchase !== "object") a.purchase = { date: "", store: "", price: "", currency: "USD" };
  a.plays = Number(a.plays) || 0;
  a.searchText = buildSearchText(a);
  return a;
}

function setLibraryData(list) {
  library = (list || []).map(normalizeAlbum);
  if (!viewingUsername) ownLibrary = library;
  updateCount();
}

// Collator for natural, accent-insensitive sorting.
const collator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });

// Sort key that ignores leading articles and sends names that don't start with
// a letter or digit (e.g. "†††") to the end instead of the start.
function sortKeyName(name) {
  let s = String(name || "").normalize("NFD").replace(/[̀-ͯ]/g, "").trim();
  s = s.replace(/^(the|a|an|los|las|el|la|les|le|die|der|das)\s+/i, "");
  if (!/^[a-z0-9]/i.test(s)) s = "￿" + s;
  return s.toLowerCase();
}

function initialOf(name) {
  const k = sortKeyName(name);
  if (!k || k[0] === "￿") return "#";
  return /[0-9]/.test(k[0]) ? "0–9" : k[0].toUpperCase();
}

function decadeOf(a) {
  const y = Number(a.year);
  return y > 1000 ? `${Math.floor(y / 10) * 10}s` : "";
}

// ---------- Vinyl colors ----------
const VINYL_COLOR_SWATCH = {
  black: "#26292f", blue: "#2b6cf0", red: "#e33b3b", green: "#1fa24f",
  yellow: "#e8c31a", orange: "#f07a1c", purple: "#8b3bd6", pink: "#f26bb8",
  white: "#e8e6ec", clear: "#8b93a3", transparent: "#8b93a3", translucent: "#8b93a3", gold: "#d8b03c",
  silver: "#b8bcc6", brown: "#7c4a1d", grey: "#6b7280", gray: "#6b7280",
  teal: "#18a7a0", turquoise: "#1fc0b0", magenta: "#e039d0", violet: "#7c3aed",
  amber: "#e8a41a", beige: "#d9c9a8", cream: "#efe7cf", mint: "#7fe0b5", lavender: "#b9a2f0",
  burgundy: "#7a1f35", navy: "#23356e", coral: "#f2735d", aqua: "#38d3e0", olive: "#7d8a2e",
};
const COLOR_ORDER = [
  "red", "blue", "green", "yellow", "orange", "purple", "pink", "gold", "silver", "teal", "turquoise",
  "magenta", "violet", "amber", "brown", "beige", "cream", "mint", "lavender", "burgundy", "navy", "coral",
  "aqua", "olive", "white", "clear", "transparent", "translucent", "grey", "gray", "black",
];

function colorWords(colorStr) {
  const c = String(colorStr || "").toLowerCase();
  return COLOR_ORDER.filter((k) => new RegExp(`\\b${k}\\b`).test(c));
}

function colorSwatch(colorStr) {
  const found = colorWords(colorStr);
  return found.length ? VINYL_COLOR_SWATCH[found[0]] : "#f5a524";
}

function hexLum(hex) {
  const h = String(hex || "").replace("#", "");
  const v = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  if (v.length !== 6) return 0.5;
  const n = parseInt(v, 16);
  if (Number.isNaN(n)) return 0.5;
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

// base color, a streak color for marbled pressings, and whether it's marbled.
function discColorInfo(colorStr) {
  const c = String(colorStr || "").toLowerCase();
  const marbled = /\b(marbled|marble|splatter|swirl|smoke)\b/.test(c);
  const found = colorWords(c);
  const base = VINYL_COLOR_SWATCH[found[0]] || "#26292f";
  let streak = found.length > 1 ? VINYL_COLOR_SWATCH[found[1]] : "";
  if (!streak) streak = hexLum(base) > 0.55 ? "#14141a" : "#f2f2f5";
  return { base, streak, marbled };
}

function albumColorString(a) {
  if (Array.isArray(a.color) && a.color.length) return a.color.join(", ");
  const parts = [];
  if (Array.isArray(a.descriptions)) parts.push(...a.descriptions);
  if (Array.isArray(a.format)) parts.push(...a.format);
  return parts.join(", ");
}

// A pressing counts as colored when its color text names anything but black.
function isColoredVinyl(a) {
  if (!Array.isArray(a.color) || !a.color.length) return false;
  const s = a.color.join(" ").toLowerCase();
  if (/picture disc|marbled|marble|splatter|swirl|smoke|multi-?colou?r|colou?red/.test(s)) return true;
  return colorWords(s).some((w) => w !== "black");
}

function colorDiscHtml(a, cls = "") {
  if (!isColoredVinyl(a)) return "";
  const ci = discColorInfo(albumColorString(a));
  return `<span class="color-disc ${cls} ${ci.marbled ? "marbled" : ""}" style="--disc-color:${ci.base};--disc-streak:${ci.streak}" title="${esc(a.color.join(", "))}" aria-label="Colored vinyl: ${esc(a.color.join(", "))}"></span>`;
}

// Generated sleeve for records without a cover image: initials on a gradient
// derived from the title, so every placeholder is distinct.
function placeholderHtml(a, cls = "") {
  const seed = [...String((a.artist || "") + (a.title || ""))].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7);
  const h1 = seed % 360, h2 = (h1 + 40 + (seed % 80)) % 360;
  const initials = String(a.title || a.artist || "♪").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
  return `<div class="cover-placeholder gen ${cls}" style="--ph1:hsl(${h1} 45% 32%);--ph2:hsl(${h2} 50% 20%)" aria-hidden="true">
    <span class="ph-initials">${esc(initials || "♪")}</span><span class="ph-artist">${esc(a.artist || "")}</span></div>`;
}

function coverImgHtml(a, { eager = false } = {}) {
  if (!a.cover) return placeholderHtml(a);
  return `<img src="${esc(a.cover)}" alt="${esc((a.artist ? a.artist + " — " : "") + a.title)}" ${eager ? "" : 'loading="lazy"'} decoding="async" onload="this.classList.add('loaded')" onerror="this.replaceWith(Object.assign(document.createElement('div'),{className:'cover-placeholder',textContent:'♪'}))">`;
}

function ownsRelease(discogsId) {
  return ownLibrary.filter((a) => String(a.discogsId) === String(discogsId));
}

function ownsMaster(masterId) {
  if (!masterId) return [];
  return ownLibrary.filter((a) => Number(a.masterId) === Number(masterId));
}

// ---------- Library loading ----------
async function loadOwnLibrary(force = false) {
  if (!force && loadedFor === "@own") return true;
  const r = await api("/api/library");
  viewingUsername = null;
  publicNowPlaying = null;
  loadedFor = "@own";
  setLibraryData(r.ok ? r.data.library : []);
  return r.ok;
}

// Returns "ok" | "private" | "missing".
async function loadPublicLibrary(username) {
  if (loadedFor === username) return "ok";
  const r = await api(`/api/users/${encodeURIComponent(username)}`);
  if (r.status === 403) {
    viewingUsername = username;
    loadedFor = null;
    library = [];
    $("#privateTitle").textContent = r.data.privacy === "friends" ? "Friends only" : "This library is private";
    $("#privateText").textContent = r.data.error || "";
    return "private";
  }
  if (!r.ok) return "missing";
  viewingUsername = r.data.username;
  loadedFor = r.data.username;
  publicNowPlaying = r.data.nowPlaying || null;
  library = (r.data.library || []).map(normalizeAlbum);
  updateCount();
  // For "records in common", also have our own library at hand.
  if (currentUser && !ownLibrary.length) {
    const own = await api("/api/library");
    if (own.ok) ownLibrary = (own.data.library || []).map(normalizeAlbum);
  }
  // …and the wishlist, so their records can show "On your wishlist".
  if (currentUser) await loadWishlist();
  return "ok";
}

async function loadProfile() {
  if (!currentUser) return;
  const r = await api("/api/app/profile");
  if (r.ok) profile = { privacy: r.data.privacy, nowPlaying: r.data.nowPlaying };
  renderNowPlaying();
}

async function loadWishlist(force = false) {
  if (!currentUser || (wishlistLoaded && !force)) return wishlist;
  const r = await api("/api/app/wishlist");
  if (r.ok) { wishlist = r.data.wishlist || []; wishlistLoaded = true; }
  return wishlist;
}

function updateCount() {
  $("#countLabel").textContent = plural(library.length, "record");
}

// ---------- Auth ----------
async function afterAuth(user) {
  currentUser = user;
  viewingUsername = null;
  loadedFor = null;
  wishlistLoaded = false;
  cratesLoaded = false;
  await Promise.all([loadOwnLibrary(true), loadProfile(), loadCrates(true)]);
  navigate("/", { replace: true });
}

async function doLogin(username, password) {
  const r = await api("/api/auth/login", "POST", { username, password });
  if (!r.ok) return r.data?.error || "Login failed";
  await afterAuth(r.data);
  return null;
}

async function doSignup(username, password) {
  const r = await api("/api/auth/signup", "POST", { username, password });
  if (!r.ok) return r.data?.error || "Signup failed";
  await afterAuth(r.data);
  return null;
}

async function doLogout() {
  await api("/api/auth/logout", "POST");
  currentUser = null;
  viewingUsername = null;
  library = [];
  ownLibrary = [];
  loadedFor = null;
  wishlist = [];
  wishlistLoaded = false;
  crates = [];
  cratesLoaded = false;
  viewedCrate = null;
  profile = { privacy: "public", nowPlaying: null };
  if (navigator.serviceWorker && navigator.serviceWorker.controller) {
    navigator.serviceWorker.controller.postMessage({ type: "clear-api-cache" });
  }
  renderNowPlaying();
  navigate("/", { replace: true });
}

function setAuthMode(mode) {
  authMode = mode;
  $("#tabLogin").classList.toggle("active", mode === "login");
  $("#tabSignup").classList.toggle("active", mode === "signup");
  $("#authTitle").textContent = mode === "signup" ? "Create your account" : "Log in";
  $("#authSubmit").textContent = mode === "signup" ? "Sign up" : "Log in";
  $("#authPassword").autocomplete = mode === "signup" ? "new-password" : "current-password";
  $("#authPwHint").classList.toggle("hidden", mode !== "signup");
  $("#authError").textContent = "";
}

async function submitAuth() {
  const username = $("#authUsername").value.trim();
  const password = $("#authPassword").value;
  const err = $("#authError");
  err.textContent = "";
  if (!username || !password) { err.textContent = "Enter a username and password."; return; }
  if (authMode === "signup" && password.length < 8) { err.textContent = "Password must be at least 8 characters."; return; }
  const btn = $("#authSubmit");
  btn.disabled = true;
  const msg = authMode === "signup" ? await doSignup(username, password) : await doLogin(username, password);
  btn.disabled = false;
  if (msg) err.textContent = msg;
}

// ---------- Top bar, bottom nav, account menu ----------
const NAV_ITEMS = [
  { page: "library", path: "/", label: "Library" },
  { page: "crates", path: "/crates", label: "My crates" },
  { page: "wishlist", path: "/wishlist", label: "Wishlist" },
  { page: "stats", path: "/stats", label: "Stats" },
  { page: "friends", path: "/friends", label: "Friends" },
  { page: "digger", path: "/digger", label: "Crate Digger" },
];

function renderTopbar(blocked = false) {
  const area = $("#authArea");
  const corner = $("#authCorner");
  const active = currentRoute.crateId || currentRoute.page === "crates" ? "crates" : currentRoute.page === "album" ? "library" : currentRoute.page;
  if (viewingUsername) {
    const base = libBase();
    area.innerHTML = `
      ${blocked ? "" : `<a class="nav-link nav-owner ${active === "library" ? "active" : ""}" href="${base}" data-nav="${base}">@${esc(viewingUsername)}</a>
      <a class="nav-link ${active === "crates" ? "active" : ""}" href="${base}/crates" data-nav="${base}/crates">Crates</a>
      <a class="nav-link ${active === "stats" ? "active" : ""}" href="${base}/stats" data-nav="${base}/stats">Stats</a>`}
      ${currentUser ? `<a class="btn btn-ghost btn-sm" href="/" data-nav="/">← My library</a>` : ""}`;
  } else if (currentUser) {
    area.innerHTML = NAV_ITEMS.map((n) =>
      `<a class="nav-link ${active === n.page ? "active" : ""}" href="${n.path}" data-nav="${n.path}">${n.label}</a>`).join("") +
      `<a class="btn btn-primary btn-sm nav-scan" href="/scan" data-nav="/scan">＋ Scan</a>`;
  } else {
    area.innerHTML = "";
  }
  corner.innerHTML = currentUser
    ? `<button class="user-btn" data-action="menu" aria-haspopup="menu" aria-label="Account menu"><span class="avatar" aria-hidden="true">${esc(currentUser.username[0].toUpperCase())}</span><span class="user-name">${esc(currentUser.username)}</span><span aria-hidden="true">▾</span></button>`
    : `<button class="btn btn-primary btn-sm" data-action="login">Log in</button>`;
  $("#bottomNav").classList.toggle("hidden", !currentUser);
  document.body.classList.toggle("has-bottom-nav", !!currentUser);
  renderPublicBanner();
  renderNowPlaying();
}

function updateBottomNav() {
  const page = currentRoute.page === "album" && !currentRoute.crateId ? "library" : currentRoute.page;
  $$("#bottomNav [data-tab]").forEach((el) => {
    el.classList.toggle("active", !viewingUsername && el.dataset.tab === page);
  });
}

function renderPublicBanner() {
  const banner = $("#publicBanner");
  if (viewingUsername && viewedCrate && loadedFor === `${viewingUsername}#crate:${viewedCrate.id}`) {
    banner.classList.remove("hidden");
    banner.innerHTML = `Viewing a crate by <b>${esc(viewingUsername)}</b> — ${plural(library.length, "record")}`;
  } else if (viewingUsername && loadedFor === viewingUsername) {
    banner.classList.remove("hidden");
    const np = publicNowPlaying && publicNowPlaying.album;
    banner.innerHTML = `Viewing <b>${esc(viewingUsername)}</b>'s library — ${plural(library.length, "record")}` +
      (np ? ` · <span class="np-inline">♫ Now spinning: <a href="${libBase()}/album/${encodeURIComponent(np._id)}" data-nav="${libBase()}/album/${encodeURIComponent(np._id)}">${esc(np.title)}</a></span>` : "");
  } else {
    banner.classList.add("hidden");
    banner.innerHTML = "";
  }
}

function renderNowPlaying() {
  const pill = $("#nowPlayingPill");
  const np = currentUser && profile.nowPlaying && profile.nowPlaying.album;
  if (!np || viewingUsername) { pill.classList.add("hidden"); pill.innerHTML = ""; return; }
  pill.classList.remove("hidden");
  pill.innerHTML = `<a href="/album/${encodeURIComponent(np._id)}" data-nav="/album/${encodeURIComponent(np._id)}" title="Now playing">
      <span class="np-disc" aria-hidden="true"></span><span class="np-text"><small>Now playing</small>${esc(np.title)}</span></a>
    <button class="np-stop" data-action="stop-playing" aria-label="Stop now playing" title="Take it off">■</button>`;
}

function openMenu() {
  if (!currentUser) return;
  const theme = PREF.get("theme", "auto");
  const sheet = $("#menuSheet");
  sheet.innerHTML = `
    <div class="menu-head">Signed in as <b>${esc(currentUser.username)}</b></div>
    <div class="menu-group menu-mobile-only">
      <a role="menuitem" href="/crates" data-nav="/crates">🗂 My crates</a>
      <a role="menuitem" href="/stats" data-nav="/stats">📊 Stats</a>
      <a role="menuitem" href="/friends" data-nav="/friends">👥 Friends &amp; activity</a>
    </div>
    <div class="menu-group">
      <button role="menuitem" data-action="share">🔗 Share &amp; privacy</button>
      <button role="menuitem" data-action="discogs">💿 Discogs import &amp; sync</button>
      <button role="menuitem" data-action="enrich">✨ Fill in missing details</button>
      <button role="menuitem" data-action="export-csv">⬇ Export spreadsheet (CSV)</button>
      <button role="menuitem" data-action="export-json">⬇ Export full backup (JSON)</button>
    </div>
    <div class="menu-group">
      <div class="menu-label">Theme</div>
      <div class="seg" role="radiogroup" aria-label="Theme">
        ${["auto", "light", "dark"].map((m) => `<button role="radio" aria-checked="${theme === m}" class="${theme === m ? "active" : ""}" data-theme-set="${m}">${m[0].toUpperCase() + m.slice(1)}</button>`).join("")}
      </div>
    </div>
    <div class="menu-group"><button role="menuitem" data-action="logout" class="menu-danger">Log out</button></div>`;
  $("#menuOverlay").classList.remove("hidden");
}

function closeMenu() {
  $("#menuOverlay").classList.add("hidden");
}
