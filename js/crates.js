"use strict";
// My crates: the owner's own groupings of records inside their library.
// Each crate has a title (required), an optional description, its own privacy
// (public / friends / private, like the library) and an ordered list of
// library record ids.

let crates = [];            // own crates (full records from the server)
let cratesLoaded = false;
let viewedCrate = null;     // the crate on screen when viewing someone else's
let crateEditing = false;   // inline title/description editor open
let selectMode = false;     // multi-select in the library grid
const selectedIds = new Set();

const CRATE_PRIVACY_TEXT = {
  public: { icon: "🌐", label: "Anyone with the link" },
  friends: { icon: "👥", label: "Friends only" },
  private: { icon: "🔒", label: "Only me" },
};

// ---------- Data ----------
async function loadCrates(force = false) {
  if (!currentUser) return crates;
  if (cratesLoaded && !force) return crates;
  const r = await api("/api/app/crates");
  if (r.ok) { crates = r.data.crates || []; cratesLoaded = true; }
  return crates;
}

function setCrates(list) {
  if (Array.isArray(list)) { crates = list; cratesLoaded = true; }
}

function ownCrate(id) {
  return crates.find((c) => c.id === id) || null;
}

// Records of an own crate that are still in the library, in crate order.
function ownCrateAlbums(c) {
  if (!c) return [];
  const byId = new Map(ownLibrary.map((a) => [a._id, a]));
  return (c.albumIds || []).map((id) => byId.get(id)).filter(Boolean);
}

function cratesWithAlbum(_id) {
  return crates.filter((c) => (c.albumIds || []).includes(_id));
}

// Returns "ok" | "private" | "missing".
async function loadPublicCrate(username, id) {
  const key = `${username}#crate:${id}`;
  if (loadedFor === key && viewedCrate) return "ok";
  const r = await api(`/api/app/crates?u=${encodeURIComponent(username)}&id=${encodeURIComponent(id)}`);
  if (r.status === 403) {
    viewingUsername = username;
    loadedFor = null;
    library = [];
    viewedCrate = null;
    $("#privateTitle").textContent = r.data.privacy === "friends" ? "Friends only" : "This crate is private";
    $("#privateText").textContent = r.data.error || "";
    return "private";
  }
  if (!r.ok) return "missing";
  viewingUsername = r.data.username;
  loadedFor = key;
  viewedCrate = r.data.crate;
  publicNowPlaying = null;
  library = (r.data.albums || []).map(normalizeAlbum);
  updateCount();
  if (currentUser && !ownLibrary.length) {
    const own = await api("/api/library");
    if (own.ok) ownLibrary = (own.data.library || []).map(normalizeAlbum);
  }
  if (currentUser) await loadWishlist();
  return "ok";
}

// ---------- URLs ----------
function crateBase(id) {
  return `${libBase()}/crates/${encodeURIComponent(id)}`;
}

// The crate the current page belongs to (own or someone else's), or null.
function routeCrate() {
  if (!currentRoute.crateId) return null;
  if (viewingUsername) return viewedCrate && viewedCrate.id === currentRoute.crateId ? viewedCrate : null;
  return ownCrate(currentRoute.crateId);
}

// Albums of the crate the current page belongs to, sorted like the crate page.
function routeCrateAlbums() {
  const c = routeCrate();
  if (!c) return [];
  const list = viewingUsername ? library.slice() : ownCrateAlbums(c);
  return sortCrateAlbums(list);
}

function sortCrateAlbums(list) {
  const sort = PREF.get("crateSort", "crate_added");
  if (sort === "crate_added") return list.slice().reverse(); // newest additions first
  return list.slice().sort(compareAlbums(sort));
}

// ---------- Privacy helpers ----------
function cratePrivacyBadge(c) {
  if (!c || !c.privacy) return "";
  const p = CRATE_PRIVACY_TEXT[c.privacy] || CRATE_PRIVACY_TEXT.public;
  return `<span class="crate-privacy" title="Who can see it: ${esc(p.label)}"><span aria-hidden="true">${p.icon}</span> ${esc(p.label)}</span>`;
}

function mosaicHtml(covers) {
  const cs = (covers || []).filter(Boolean).slice(0, 4);
  if (!cs.length) return `<div class="crate-mosaic is-empty" aria-hidden="true"><span>♪</span></div>`;
  const cls = cs.length >= 4 ? "four" : cs.length === 1 ? "one" : "few";
  return `<div class="crate-mosaic ${cls}" aria-hidden="true">${cs.slice(0, cs.length >= 4 ? 4 : 1).map((u) => `<img src="${esc(u)}" alt="" loading="lazy" decoding="async" onload="this.classList.add('loaded')">`).join("")}</div>`;
}

function ownCrateSummary(c) {
  const albums = ownCrateAlbums(c);
  return {
    id: c.id, title: c.title, description: c.description || "", privacy: c.privacy,
    count: albums.length,
    covers: albums.slice(-4).reverse().map((a) => a.thumb || a.cover || "").filter(Boolean),
    updatedAt: c.updatedAt,
  };
}

// ---------- Crates list page ----------
async function renderCratesPage() {
  const box = $("#cratesBox");
  const own = !viewingUsername;
  $("#cratesTitle").textContent = own ? "My crates" : `${viewingUsername}'s crates`;
  $("#cratesHint").textContent = own
    ? "Your own groupings of records: a mood, a party, records to lend out. Each crate can be shared on its own."
    : `Crates ${viewingUsername} has put together from their library.`;
  $("#btnNewCrate").classList.toggle("hidden", !own);
  box.innerHTML = `<div class="loading">Loading…</div>`;

  let list;
  if (own) {
    await loadCrates(true);
    list = crates.map(ownCrateSummary).sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")));
  } else {
    const r = await api(`/api/app/crates?u=${encodeURIComponent(viewingUsername)}`);
    if (!r.ok) { box.innerHTML = `<div class="empty-inline"><p>${esc(r.data?.error || "Couldn't load the crates.")}</p></div>`; return; }
    list = r.data.crates || [];
  }
  if (!list.length) {
    box.innerHTML = own
      ? `<div class="empty"><div class="empty-icon">🗂</div><h2>No crates yet</h2>
          <p>Make a crate, then fill it from the library: tap <b>Select</b> in the grid view, or <b>Add to crate</b> on any record.</p>
          <button class="btn btn-primary" data-new-crate>＋ New crate</button></div>`
      : `<div class="empty"><div class="empty-icon">🗂</div><h2>No crates to show</h2><p>${esc(viewingUsername)} hasn't shared any crates with you.</p></div>`;
    return;
  }
  box.innerHTML = `<div class="crates-grid">${list.map((c) => {
    const href = crateBase(c.id);
    return `<a class="crate-card" href="${href}" data-nav="${href}">
      ${mosaicHtml(c.covers)}
      <div class="crate-card-meta">
        <div class="crate-card-title">${esc(c.title)}</div>
        <div class="crate-card-sub">${plural(c.count, "record")}${own ? ` · ${cratePrivacyBadge(c)}` : ""}</div>
        ${c.description ? `<div class="crate-card-desc">${esc(c.description)}</div>` : ""}
      </div>
    </a>`;
  }).join("")}</div>`;
}

// ---------- Single crate page ----------
async function renderCratePage() {
  const head = $("#crateHead");
  const grid = $("#crateAlbums");
  const own = !viewingUsername;
  if (own) await loadCrates();
  const c = routeCrate();
  if (!c) {
    head.innerHTML = `<div class="empty"><div class="empty-icon">🗂</div><h2>That crate doesn't exist (any more)</h2>
      <a class="btn btn-ghost" href="${libBase()}/crates" data-nav="${libBase()}/crates">${own ? "Back to My crates" : "See their crates"}</a></div>`;
    grid.innerHTML = "";
    $("#crateToolbar").classList.add("hidden");
    return;
  }
  const albums = routeCrateAlbums();
  lastItems = albums; // the album page's previous/next walks the crate
  const backHref = `${libBase()}/crates`;

  if (own && crateEditing) {
    head.innerHTML = `
      <a class="btn btn-ghost btn-back" href="${backHref}" data-nav="${backHref}">← My crates</a>
      <form id="crateEditForm" class="crate-form">
        <label>Title <small class="muted">required</small>
          <input name="title" type="text" maxlength="120" required value="${esc(c.title)}"></label>
        <label>Description <small class="muted">optional</small>
          <textarea name="description" rows="3" maxlength="1000" placeholder="What's this crate for?">${esc(c.description || "")}</textarea></label>
        <div class="discogs-actions">
          <button type="submit" class="btn btn-primary">Save</button>
          <button type="button" class="btn btn-ghost" data-crate-cancel>Cancel</button>
          <button type="button" class="btn btn-danger crate-delete" data-crate-delete>Delete crate</button>
        </div>
      </form>`;
    const f = $("#crateEditForm");
    f.addEventListener("submit", (e) => { e.preventDefault(); saveCrateEdit(c.id, f); });
    f.title.focus();
  } else {
    head.innerHTML = `
      <a class="btn btn-ghost btn-back" href="${backHref}" data-nav="${backHref}">← ${own ? "My crates" : `${esc(viewingUsername)}'s crates`}</a>
      <div class="crate-head">
        ${mosaicHtml(albums.slice(0, 4).map((a) => a.thumb || a.cover))}
        <div class="crate-head-text">
          <div class="preview-artist">${own ? "Crate" : `A crate by @${esc(viewingUsername)}`}</div>
          <h2 class="crate-title">${esc(c.title)}</h2>
          ${c.description ? `<p class="crate-desc">${esc(c.description)}</p>` : own ? `<p class="crate-desc muted"><button class="linklike" data-crate-edit>Add a description</button></p>` : ""}
          <div class="crate-sub muted">${plural(albums.length, "record")}${own ? ` · ${cratePrivacyBadge(c)}` : ""}</div>
          ${own ? `<div class="crate-actions">
            <button class="btn btn-primary btn-sm" data-crate-add-albums>＋ Add albums to this crate</button>
            <button class="btn btn-ghost btn-sm" data-crate-edit>✎ Edit</button>
            <button class="btn btn-ghost btn-sm" data-crate-share>🔗 Share</button>
          </div>` : ""}
        </div>
      </div>`;
  }

  $("#crateToolbar").classList.toggle("hidden", !albums.length);
  $("#crateSortWrap").classList.toggle("hidden", albums.length < 2);
  $("#crateSort").value = PREF.get("crateSort", "crate_added");
  const layout = PREF.get("crateView", "grid");
  $$("[data-crate-view]").forEach((b) => {
    b.classList.toggle("active", b.dataset.crateView === layout);
    b.setAttribute("aria-selected", b.dataset.crateView === layout);
  });
  if (!albums.length) {
    grid.className = "";
    grid.innerHTML = own
      ? `<div class="empty"><div class="empty-icon">♪</div><h2>This crate is empty</h2>
          <p>Pick records from your library to put in it.</p>
          <button class="btn btn-primary" data-crate-add-albums>＋ Add albums to this crate</button></div>`
      : `<div class="empty"><p>Nothing in this crate yet.</p></div>`;
    return;
  }
  if (layout === "detailed") {
    renderCrateDetailed(albums, grid, own);
    return;
  }
  grid.className = "grid";
  grid.style.setProperty("--card-min", PREF.get("gridSize", "170") + "px");
  const copies = copyCounts();
  const frag = document.createDocumentFragment();
  albums.forEach((a, i) => {
    const card = albumCard(a, copies);
    card.style.setProperty("--i", Math.min(i, 22));
    if (own) {
      const rm = document.createElement("button");
      rm.type = "button";
      rm.className = "card-remove";
      rm.dataset.crateRemove = a._id;
      rm.title = "Take out of this crate";
      rm.setAttribute("aria-label", `Take ${a.title} out of this crate`);
      rm.textContent = "✕";
      card.querySelector(".cover").appendChild(rm);
    }
    frag.appendChild(card);
  });
  grid.innerHTML = "";
  grid.appendChild(frag);
  grid.classList.add("settle");
}

// ---------- Detailed layout: one record per line ----------
// Track count and running time come from the tracklist. Headings (no position)
// aren't tracks.
function albumTrackStats(a) {
  const tl = Array.isArray(a.tracklist) ? a.tracklist : [];
  const withPos = tl.filter((t) => String(t.position || "").trim());
  const tracks = withPos.length ? withPos : tl;
  const seconds = tracks.reduce((s, t) => s + parseDuration(t.duration), 0);
  const timed = tracks.filter((t) => parseDuration(t.duration) > 0).length;
  return { tracks: tracks.length, seconds, partial: timed > 0 && timed < tracks.length };
}

function fmtHms(sec) {
  sec = Math.max(0, Math.round(sec));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return [h, m, s].map((n) => String(n).padStart(2, "0")).join(":");
}

function detailedRowHtml(a, own) {
  const href = albumHref(a);
  const st = albumTrackStats(a);
  const loading = !st.tracks && needsEnrichment(a) && !enrichTried.has(a);
  const genre = [...(a.genre || []), ...(a.style || [])].slice(0, 3).join(", ");
  const trackText = st.tracks ? plural(st.tracks, "song") : loading ? "Loading…" : "—";
  const timeText = st.seconds ? `${st.partial ? "≈ " : ""}${fmtHms(st.seconds)}` : loading ? "Loading…" : "—";
  return `<a class="drow" href="${href}" data-nav="${href}" data-id="${esc(a._id)}">
    <span class="drow-cover skel">${coverImgHtml(a)}${colorDiscHtml(a, "on-mini")}</span>
    <span class="drow-main">
      <span class="drow-artist">${esc(a.artist || "Unknown artist")}</span>
      <span class="drow-title">${esc(a.title)}</span>
      <span class="drow-facts">
        <span><small>Genre</small>${esc(genre || "—")}</span>
        <span><small>Year</small>${esc(a.year || "—")}</span>
        <span><small>Songs</small><b data-stat="tracks">${esc(trackText)}</b></span>
        <span><small>Length</small><b data-stat="time" title="${st.partial ? "Some tracks have no length on Discogs" : ""}">${esc(timeText)}</b></span>
      </span>
      ${friendWishCardHtml(a)}
    </span>
    ${own ? `<button type="button" class="drow-remove" data-crate-remove="${esc(a._id)}" title="Take out of this crate" aria-label="Take ${esc(a.title)} out of this crate">✕</button>` : ""}
  </a>`;
}

let crateEnrichToken = 0;
const enrichTried = new WeakSet();

function renderCrateDetailed(albums, box, own) {
  box.className = "crate-detailed";
  box.innerHTML = albums.map((a) => detailedRowHtml(a, own)).join("");
  // Records imported with basic data have no tracklist yet: fetch it from
  // Discogs (a few at a time) so the song count and length can show.
  const missing = albums.filter((a) => needsEnrichment(a) && !(a.tracklist || []).length && !enrichTried.has(a));
  if (missing.length) fillCrateTracklists(missing, own);
}

async function fillCrateTracklists(list, own) {
  const token = ++crateEnrichToken;
  const updates = [];
  for (const a of list.slice(0, 30)) {
    if (token !== crateEnrichToken || currentRoute.page !== "crate") return;
    const r = await api(`/api/release?id=${encodeURIComponent(a.discogsId)}`);
    if (token !== crateEnrichToken) return;
    enrichTried.add(a);
    if (r.ok) updates.push({ _id: a._id, ...enrichFields(a, r.data) });
    const row = document.querySelector(`.drow[data-id="${CSS.escape(a._id)}"]`);
    if (row) {
      const tmp = document.createElement("div");
      tmp.innerHTML = detailedRowHtml(a, own);
      row.replaceWith(tmp.firstElementChild);
    }
  }
  if (own && updates.length) api("/api/library", "PATCH", { updates });
}

async function saveCrateEdit(id, form) {
  const title = form.title.value.trim();
  if (!title) { toast("Give the crate a title.", true); form.title.focus(); return; }
  const btn = form.querySelector("[type=submit]");
  btn.disabled = true;
  const r = await api("/api/app/crates", "PATCH", { id, title, description: form.description.value });
  btn.disabled = false;
  if (!r.ok) { toast(r.data?.error || "Could not save", true); return; }
  setCrates(r.data.crates);
  crateEditing = false;
  toast("Saved");
  renderCratePage();
  document.title = `${r.data.crate.title} · My crates`;
}

async function removeFromCrate(crateId, albumId) {
  const a = ownLibrary.find((x) => x._id === albumId);
  const r = await api("/api/app/crates", "PATCH", { id: crateId, remove: [albumId] });
  if (!r.ok) { toast(r.data?.error || "Could not update the crate", true); return; }
  setCrates(r.data.crates);
  renderCratePage();
  toast(`Took “${a ? a.title : "the record"}” out of the crate`, false, {
    label: "Undo",
    onClick: async () => {
      const u = await api("/api/app/crates", "PATCH", { id: crateId, add: [albumId] });
      if (u.ok) { setCrates(u.data.crates); if (currentRoute.page === "crate") renderCratePage(); }
    },
  });
}

async function deleteCrate(id) {
  const c = ownCrate(id);
  if (!c) return;
  const ok = await confirmDialog({
    title: `Delete “${c.title}”?`,
    text: "The crate goes away, and its share link stops working. The records stay in your library.",
    ok: "Delete",
  });
  if (!ok) return;
  const r = await api(`/api/app/crates?id=${encodeURIComponent(id)}`, "DELETE");
  if (!r.ok) { toast(r.data?.error || "Could not delete the crate", true); return; }
  setCrates(r.data.crates);
  crateEditing = false;
  toast(`Deleted “${c.title}”`);
  navigate("/crates", { replace: true });
}

function onCratePageClick(e) {
  const t = e.target.closest("[data-crate-view],[data-crate-edit],[data-crate-cancel],[data-crate-delete],[data-crate-share],[data-crate-add-albums],[data-crate-remove],[data-wish-friend]");
  if (!t) return;
  const id = currentRoute.crateId;
  if (t.dataset.wishFriend) { e.preventDefault(); return addFriendAlbumToWishlist(t.dataset.wishFriend, t); }
  if (t.dataset.crateRemove) { e.preventDefault(); return removeFromCrate(id, t.dataset.crateRemove); }
  if (t.dataset.crateView) {
    PREF.set("crateView", t.dataset.crateView);
    return renderCratePage();
  }
  if (t.hasAttribute("data-crate-edit")) { crateEditing = true; return renderCratePage(); }
  if (t.hasAttribute("data-crate-cancel")) { crateEditing = false; return renderCratePage(); }
  if (t.hasAttribute("data-crate-delete")) return deleteCrate(id);
  if (t.hasAttribute("data-crate-share")) return openCrateShare(id);
  if (t.hasAttribute("data-crate-add-albums")) return openAlbumPicker(id);
}

// ---------- Crate modal (one dialog, several uses) ----------
function openCrateModal(title, bodyHtml, { wide = false } = {}) {
  $("#crateModalTitle").textContent = title;
  $("#crateModalBody").innerHTML = bodyHtml;
  $("#crateModal .modal").classList.toggle("modal-wide", wide);
  openModal("#crateModal");
  return $("#crateModalBody");
}

function crateFormHtml({ submit = "Create crate" } = {}) {
  return `<form id="newCrateForm" class="crate-form">
    <label>Title <small class="muted">required</small>
      <input name="title" type="text" maxlength="120" required placeholder="e.g. Sunday morning"></label>
    <label>Description <small class="muted">optional</small>
      <textarea name="description" rows="2" maxlength="1000" placeholder="What's this crate for?"></textarea></label>
    <div class="discogs-actions"><button type="submit" class="btn btn-primary">${esc(submit)}</button></div>
  </form>`;
}

async function createCrate(form, albumIds = []) {
  const title = form.title.value.trim();
  if (!title) { toast("Give the crate a title.", true); form.title.focus(); return null; }
  const btn = form.querySelector("[type=submit]");
  btn.disabled = true;
  const r = await api("/api/app/crates", "POST", { title, description: form.description.value, albumIds });
  btn.disabled = false;
  if (!r.ok) { toast(r.data?.error || "Could not create the crate", true); return null; }
  setCrates(r.data.crates);
  return r.data.crate;
}

// "＋ New crate" from the crates page.
function openNewCrate() {
  const body = openCrateModal("New crate", crateFormHtml());
  const f = body.querySelector("#newCrateForm");
  f.title.focus();
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const c = await createCrate(f);
    if (!c) return;
    closeModal("#crateModal");
    toast(`Created “${c.title}”`);
    navigate(`/crates/${encodeURIComponent(c.id)}`);
  });
}

// "Add to crate": pick a crate for one record (album page) or several
// (library grid selection). With one record each crate toggles in place.
async function openCratePicker(albumIds) {
  if (!albumIds.length) return;
  await loadCrates();
  const single = albumIds.length === 1;
  const a = single ? ownLibrary.find((x) => x._id === albumIds[0]) : null;
  const subtitle = single ? `“${a ? a.title : "This record"}”` : plural(albumIds.length, "record");
  const render = () => {
    const list = crates.map(ownCrateSummary).sort((x, y) => String(y.updatedAt || "").localeCompare(String(x.updatedAt || "")));
    const rows = list.map((c) => {
      const full = ownCrate(c.id);
      const inIt = albumIds.filter((id) => (full.albumIds || []).includes(id)).length;
      const all = inIt === albumIds.length;
      const state = all ? (single ? "✓ In this crate" : "✓ All in here") : inIt ? `${inIt} already in` : "";
      return `<button type="button" class="pick-row ${all ? "on" : ""}" data-pick-crate="${esc(c.id)}" aria-pressed="${all}">
        ${mosaicHtml(c.covers)}
        <span class="pick-text"><b>${esc(c.title)}</b><small class="muted">${plural(c.count, "record")}</small></span>
        <span class="pick-state">${esc(state)}</span>
      </button>`;
    }).join("");
    return `<p class="share-note">Adding ${esc(subtitle)}${single ? ". Tap a crate to put it in or take it out." : "."}</p>
      ${rows ? `<div class="pick-list">${rows}</div>` : `<p class="muted">You don't have any crates yet. Make the first one:</p>`}
      <details class="pick-new" ${rows ? "" : "open"}><summary>＋ New crate</summary>${crateFormHtml({ submit: single ? "Create and add" : `Create and add ${plural(albumIds.length, "record")}` })}</details>`;
  };
  const body = openCrateModal("Add to crate", render());
  const bind = () => {
    const f = body.querySelector("#newCrateForm");
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      const c = await createCrate(f, albumIds);
      if (!c) return;
      afterCrateAdd(c, albumIds.length, single);
    });
    if (!crates.length) f.title.focus();
  };
  bind();
  body.onclick = async (e) => {
    const row = e.target.closest("[data-pick-crate]");
    if (!row) return;
    const c = ownCrate(row.dataset.pickCrate);
    if (!c) return;
    const allIn = albumIds.every((id) => (c.albumIds || []).includes(id));
    row.disabled = true;
    const payload = single && allIn ? { id: c.id, remove: albumIds } : { id: c.id, add: albumIds };
    const r = await api("/api/app/crates", "PATCH", payload);
    row.disabled = false;
    if (!r.ok) { toast(r.data?.error || "Could not update the crate", true); return; }
    setCrates(r.data.crates);
    if (single) {
      toast(allIn ? `Took it out of “${c.title}”` : `Added to “${c.title}”`);
      body.innerHTML = render();
      bind();
      refreshAfterCrateChange();
    } else {
      afterCrateAdd(r.data.crate, r.data.added, false);
    }
  };
}

function afterCrateAdd(c, n, single) {
  closeModal("#crateModal");
  if (!single) exitSelectMode();
  refreshAfterCrateChange();
  const href = `/crates/${encodeURIComponent(c.id)}`;
  toast(single ? `Added to “${c.title}”` : n ? `Added ${plural(n, "record")} to “${c.title}”` : `They were all in “${c.title}” already`,
    false, { label: "Open", onClick: () => navigate(href) });
}

function refreshAfterCrateChange() {
  if (currentRoute.page === "album" && detailAlbumId) {
    const box = $("#albumCrates");
    if (box) box.innerHTML = albumCratesHtml(detailAlbumId);
  } else if (currentRoute.page === "crate") {
    renderCratePage();
  }
}

// "In your crates" line on the album page.
function albumCratesHtml(_id) {
  const list = cratesWithAlbum(_id);
  if (!list.length) return "";
  return `<span class="muted">In your crates:</span> ${list.map((c) =>
    `<a class="crate-chip" href="/crates/${encodeURIComponent(c.id)}" data-nav="/crates/${encodeURIComponent(c.id)}">🗂 ${esc(c.title)}</a>`).join("")}`;
}

// ---------- "Add albums to this crate": pick records from the library ----------
function openAlbumPicker(crateId) {
  const c = ownCrate(crateId);
  if (!c) return;
  const chosen = new Set();
  const inCrate = new Set(c.albumIds || []);
  const all = ownLibrary.slice().sort(compareAlbums("artist_asc"));
  const LIMIT = 240;
  const body = openCrateModal(`Add albums to “${c.title}”`, `
    <div class="picker-top">
      <input id="pickerSearch" type="search" class="search-input" placeholder="Search your library…" autocomplete="off" aria-label="Search your library">
    </div>
    <div id="pickerGrid" class="picker-grid"></div>
    <div class="picker-foot">
      <span id="pickerCount" class="muted">Nothing picked yet</span>
      <button id="pickerAdd" class="btn btn-primary" disabled>Add to crate</button>
    </div>`, { wide: true });
  const gridEl = body.querySelector("#pickerGrid");
  const draw = () => {
    const q = body.querySelector("#pickerSearch").value.trim().toLowerCase();
    const tokens = q.split(/\s+/).filter(Boolean);
    const items = tokens.length ? all.filter((a) => tokens.every((t) => (a.searchText || "").includes(t))) : all;
    if (!all.length) { gridEl.innerHTML = `<p class="muted">Your library is empty. Scan some records first.</p>`; return; }
    if (!items.length) { gridEl.innerHTML = `<p class="muted">No records match “${esc(q)}”.</p>`; return; }
    gridEl.innerHTML = items.slice(0, LIMIT).map((a) => {
      const already = inCrate.has(a._id);
      const on = chosen.has(a._id);
      return `<button type="button" class="pick-album ${on ? "on" : ""} ${already ? "already" : ""}" data-pick-album="${esc(a._id)}" ${already ? "disabled" : ""} aria-pressed="${on || already}">
        <span class="pick-cover">${coverImgHtml(a)}<span class="pick-check" aria-hidden="true">✓</span></span>
        <span class="pick-a">${esc(a.artist || "Unknown artist")}</span>
        <span class="pick-t">${esc(a.title)}</span>
        ${already ? `<span class="pick-in">In this crate</span>` : ""}
      </button>`;
    }).join("") + (items.length > LIMIT ? `<p class="muted picker-more">Showing ${LIMIT} of ${items.length}. Search to narrow it down.</p>` : "");
  };
  const update = () => {
    body.querySelector("#pickerCount").textContent = chosen.size ? `${plural(chosen.size, "record")} picked` : "Nothing picked yet";
    const btn = body.querySelector("#pickerAdd");
    btn.disabled = !chosen.size;
    btn.textContent = chosen.size ? `Add ${plural(chosen.size, "record")}` : "Add to crate";
  };
  draw();
  let t = null;
  body.querySelector("#pickerSearch").addEventListener("input", () => { clearTimeout(t); t = setTimeout(draw, 120); });
  body.onclick = async (e) => {
    const b = e.target.closest("[data-pick-album]");
    if (b) {
      const id = b.dataset.pickAlbum;
      if (chosen.has(id)) chosen.delete(id); else chosen.add(id);
      b.classList.toggle("on", chosen.has(id));
      b.setAttribute("aria-pressed", chosen.has(id));
      update();
      return;
    }
    if (e.target.closest("#pickerAdd")) {
      const btn = body.querySelector("#pickerAdd");
      btn.disabled = true;
      const r = await api("/api/app/crates", "PATCH", { id: crateId, add: [...chosen] });
      if (!r.ok) { btn.disabled = false; toast(r.data?.error || "Could not update the crate", true); return; }
      setCrates(r.data.crates);
      closeModal("#crateModal");
      toast(`Added ${plural(r.data.added, "record")} to “${c.title}”`);
      if (currentRoute.page === "crate") renderCratePage();
    }
  };
}

// ---------- Share a crate ----------
function openCrateShare(id) {
  const c = ownCrate(id);
  if (!c) return;
  const url = `${location.origin}/u/${encodeURIComponent(currentUser.username)}/crates/${encodeURIComponent(c.id)}`;
  const opt = (v, title, sub) => `<label class="privacy-opt"><input type="radio" name="cratePrivacy" value="${v}" ${c.privacy === v ? "checked" : ""}><span><b>${title}</b><small>${sub}</small></span></label>`;
  const body = openCrateModal(`Share “${c.title}”`, `
    <div class="discogs-section-title">Who can see this crate</div>
    <div class="privacy-options" role="radiogroup" aria-label="Crate visibility">
      ${opt("public", "Anyone with the link", "The link works for everyone, and link previews show the crate's covers.")}
      ${opt("friends", "Friends only", "Only people you've added as friends, while logged in.")}
      ${opt("private", "Only me", "Nobody else can open this crate.")}
    </div>
    <p class="discogs-hint" id="crateShareNote"></p>
    <hr class="discogs-divider">
    <div class="discogs-section-title">Crate link</div>
    <div class="share-url-row">
      <input id="crateShareUrl" type="text" readonly aria-label="Crate link" value="${esc(url)}">
      <button id="btnCopyCrate" class="btn btn-primary">Copy</button>
    </div>`);
  const note = () => {
    const cur = ownCrate(id);
    const lib = profile.privacy;
    const p = cur ? cur.privacy : "public";
    const rank = { private: 0, friends: 1, public: 2 };
    body.querySelector("#crateShareNote").textContent = rank[p] > rank[lib]
      ? "This crate is more open than your library: people who can open it see the records in it, even though they can't browse your whole library."
      : "";
  };
  note();
  body.onchange = async (e) => {
    const r0 = e.target.closest('input[name="cratePrivacy"]');
    if (!r0) return;
    const r = await api("/api/app/crates", "PATCH", { id, privacy: r0.value });
    if (!r.ok) {
      toast(r.data?.error || "Could not change who can see it", true);
      body.querySelectorAll('input[name="cratePrivacy"]').forEach((x) => { x.checked = x.value === ownCrate(id).privacy; });
      return;
    }
    setCrates(r.data.crates);
    note();
    toast(r0.value === "public" ? "Anyone with the link can see this crate" : r0.value === "friends" ? "Only your friends can see this crate" : "This crate is now private");
    if (currentRoute.page === "crate") renderCratePage();
  };
  body.onclick = async (e) => {
    if (!e.target.closest("#btnCopyCrate")) return;
    try {
      if (navigator.share && /Mobi/i.test(navigator.userAgent)) {
        await navigator.share({ title: `${c.title} · a crate by ${currentUser.username}`, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      toast(ownCrate(id).privacy === "private" ? "Link copied — note this crate is private" : "Link copied to clipboard");
    } catch (err) {
      body.querySelector("#crateShareUrl").select();
      toast("Select the link and copy it manually", true);
    }
  };
}

// ---------- Multi-select in the library grid ----------
function selectAvailable() {
  return canEditMode() && viewMode === "grid" && library.length > 0;
}

function enterSelectMode() {
  selectMode = true;
  selectedIds.clear();
  renderLibrary(false);
}

function exitSelectMode() {
  if (!selectMode) return;
  selectMode = false;
  selectedIds.clear();
  renderSelectBar();
  if (currentRoute.page === "library") renderLibrary(false);
}

function renderSelectBar() {
  const bar = $("#selectBar");
  const btn = $("#btnSelect");
  if (btn) {
    btn.classList.toggle("hidden", !selectAvailable());
    btn.textContent = selectMode ? "Done" : "☐ Select";
    btn.setAttribute("aria-pressed", selectMode);
  }
  const show = selectMode && currentRoute.page === "library" && !$("#viewLibrary").classList.contains("hidden");
  bar.classList.toggle("hidden", !show);
  document.body.classList.toggle("selecting", show);
  if (!show) return;
  const n = selectedIds.size;
  const shown = lastItems.length;
  const allShown = shown > 0 && lastItems.every((a) => selectedIds.has(a._id));
  bar.innerHTML = `
    <span class="sb-count"><b>${n}</b> selected</span>
    <button class="btn btn-ghost btn-sm" data-select-all>${allShown ? "Select none" : `Select all ${shown}`}</button>
    <button class="btn btn-primary btn-sm" data-select-add ${n ? "" : "disabled"}>🗂 Add to crate</button>
    <button class="btn btn-ghost btn-sm" data-select-cancel>Cancel</button>`;
}

function toggleSelected(id, card) {
  if (selectedIds.has(id)) selectedIds.delete(id); else selectedIds.add(id);
  if (card) {
    card.classList.toggle("selected", selectedIds.has(id));
    card.setAttribute("aria-pressed", selectedIds.has(id));
  }
  renderSelectBar();
}

// In select mode a click on a card picks it instead of opening the album.
function onGridSelectClick(e) {
  if (!selectMode || viewMode !== "grid") return;
  const card = e.target.closest(".album-card");
  if (!card) return;
  e.preventDefault();
  e.stopPropagation();
  toggleSelected(card.dataset.id, card);
}

function onSelectBarClick(e) {
  const t = e.target.closest("[data-select-all],[data-select-add],[data-select-cancel]");
  if (!t) return;
  if (t.hasAttribute("data-select-cancel")) return exitSelectMode();
  if (t.hasAttribute("data-select-all")) {
    const allShown = lastItems.every((a) => selectedIds.has(a._id));
    lastItems.forEach((a) => { if (allShown) selectedIds.delete(a._id); else selectedIds.add(a._id); });
    $$("#libraryGrid .album-card").forEach((c) => c.classList.toggle("selected", selectedIds.has(c.dataset.id)));
    return renderSelectBar();
  }
  if (t.hasAttribute("data-select-add")) return openCratePicker([...selectedIds]);
}
