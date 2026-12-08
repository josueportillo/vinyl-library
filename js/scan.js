"use strict";
// Scanning, Discogs search, add-to-library / wishlist, Crate Digger.

let scanResults = [];
let scanBarcode = "";
let scanQuery = "";
let currentPreview = null;
let scanner = null;
let scanLock = false;
let diggerScanner = null;
let diggerLock = false;
let scanOrigin = "/scan"; // where "back" from results returns to

const BARCODE_FORMATS = () => [
  Html5QrcodeSupportedFormats.EAN_13,
  Html5QrcodeSupportedFormats.EAN_8,
  Html5QrcodeSupportedFormats.UPC_A,
  Html5QrcodeSupportedFormats.UPC_E,
  Html5QrcodeSupportedFormats.CODE_128,
  Html5QrcodeSupportedFormats.CODE_39,
  Html5QrcodeSupportedFormats.ITF,
];

async function startCamera(elId, statusEl, onCode) {
  statusEl.classList.remove("error");
  statusEl.textContent = "Starting camera…";
  if (!window.Html5Qrcode) {
    statusEl.textContent = "Barcode scanner failed to load — type the barcode below instead.";
    statusEl.classList.add("error");
    return null;
  }
  const s = new Html5Qrcode(elId);
  try {
    await s.start(
      { facingMode: "environment" },
      { fps: 10, formatsToSupport: BARCODE_FORMATS(), qrbox: (vw, vh) => ({ width: Math.min(vw * 0.82, 320), height: Math.min(vh * 0.5, 130) }) },
      (decoded) => onCode(String(decoded).replace(/[^0-9]/g, "")),
      () => {}
    );
    statusEl.textContent = "Camera on — line up the barcode inside the box.";
    return s;
  } catch (err) {
    statusEl.textContent = "Couldn't use the camera: " + (err && err.message ? err.message : err) + " — type the barcode below instead.";
    statusEl.classList.add("error");
    try { s.clear(); } catch (e) {}
    return null;
  }
}

async function stopCam(s) {
  if (!s) return;
  try { await s.stop(); } catch (e) {}
  try { s.clear(); } catch (e) {}
}

// ---------- Add-a-record scanning ----------
async function startScan() {
  if (!canEditMode()) return;
  showView("viewScan");
  scanLock = false;
  await stopScanner();
  scanner = await startCamera("qrReader", $("#scanStatus"), (barcode) => {
    if (scanLock) return;
    scanLock = true;
    stopScanner();
    lookupBarcode(barcode);
  });
}

async function stopScanner() {
  const s = scanner;
  scanner = null;
  await stopCam(s);
}

function manualLookup() {
  const v = ($("#manualBarcode").value || "").replace(/[^0-9]/g, "");
  if (!v) { toast("Enter a barcode first.", true); return; }
  stopScanner();
  lookupBarcode(v);
}

async function runDiscogsSearch(qs, loadingSummary) {
  showView("viewResults");
  $("#resultsSummary").textContent = loadingSummary;
  $("#resultsList").innerHTML = `<div class="loading">Searching…</div>`;
  try {
    const r = await api(`/api/search?${qs}`);
    if (!r.ok) throw new Error(r.data?.error || "Search failed");
    if (r.data.barcode) scanBarcode = r.data.barcode;
    if (r.data.query) scanQuery = r.data.query;
    scanResults = r.data.results || [];
    if (scanResults.length === 0) {
      $("#resultsSummary").textContent = "";
      $("#resultsList").innerHTML = noMatchHtml(scanQuery
        ? `No Discogs release found for “${esc(scanQuery)}”.`
        : `No Discogs release found for barcode ${esc(scanBarcode)}.`);
      return;
    }
    if (scanResults.length === 1) { selectRelease(scanResults[0].id); return; }
    renderResults();
  } catch (e) {
    $("#resultsSummary").textContent = "";
    $("#resultsList").innerHTML = noMatchHtml(esc(e.message || "Something went wrong."));
  }
}

function lookupBarcode(barcode) {
  scanQuery = "";
  scanBarcode = barcode;
  scanOrigin = "/scan";
  return runDiscogsSearch(`barcode=${encodeURIComponent(barcode)}`, `Barcode ${barcode} — searching Discogs…`);
}

function lookupText(q, origin = "/scan") {
  scanBarcode = "";
  scanQuery = q;
  scanOrigin = origin;
  return runDiscogsSearch(`q=${encodeURIComponent(q)}`, `Searching Discogs for “${q}”…`);
}

function textSearch() {
  const v = ($("#textSearch").value || "").trim();
  if (!v) { toast("Enter an album, artist, or label to search.", true); return; }
  stopScanner();
  lookupText(v);
}

function noMatchHtml(msg) {
  return `<div class="empty-inline"><p>${msg}</p>
    <a class="btn btn-primary" href="/scan" data-nav="/scan">Try again</a>
    <a class="btn btn-ghost" href="/" data-nav="/">← Library</a></div>`;
}

function ownershipNote(discogsId, masterId) {
  const exact = ownsRelease(discogsId);
  if (exact.length) return { kind: "exact", text: exact.length > 1 ? `You own ${exact.length} copies of this pressing` : "You own this pressing" };
  const other = ownsMaster(masterId);
  if (other.length) return { kind: "other", text: `You own a different pressing${other[0].year ? ` (${other[0].year})` : ""}` };
  return null;
}

function wishMatch(discogsId, masterId) {
  return wishlist.find((w) => (discogsId && Number(w.discogsId) === Number(discogsId)) || (masterId && Number(w.masterId) === Number(masterId)));
}

function renderResults() {
  $("#resultsSummary").textContent = scanQuery
    ? `${scanResults.length} releases matched “${scanQuery}”. Pick yours:`
    : `${scanResults.length} pressings matched barcode ${scanBarcode}. Pick yours:`;
  const list = $("#resultsList");
  list.innerHTML = "";
  scanResults.forEach((x) => {
    const row = document.createElement("button");
    row.className = "result-row";
    const labels = (x.label || []).slice(0, 2).join(", ") || "—";
    const color = Array.isArray(x.color) && x.color.length ? x.color.join(", ") : "";
    const owned = ownershipNote(x.id, x.masterId);
    const wished = wishMatch(x.id, x.masterId);
    row.innerHTML = `
      ${x.thumb ? `<img class="result-thumb" src="${esc(x.thumb)}" alt="" loading="lazy">` : `<span class="result-thumb"></span>`}
      <div class="result-main">
        <div class="result-title">${esc(x.title || "Untitled")}</div>
        <div class="result-sub">${esc(fmtList(x.format))} · ${esc(x.year || "?")} · ${esc(labels)}</div>
        <div class="result-sub">${esc(x.country || "")}${x.catno ? " · " + esc(x.catno) : ""}</div>
        ${color ? `<div class="result-color"><span class="color-disc" style="--disc-color:${colorSwatch(color)}"></span>${esc(color)}</div>` : ""}
        ${owned ? `<div class="result-owned ${owned.kind}">✓ ${esc(owned.text)}</div>` : ""}
        ${wished ? `<div class="result-owned wish">♡ On your wishlist</div>` : ""}
      </div>
      <div class="result-arrow">›</div>`;
    row.addEventListener("click", () => selectRelease(x.id));
    list.appendChild(row);
  });
}

async function selectRelease(id) {
  showView("viewPreview");
  $("#previewBox").innerHTML = `<div class="loading">Loading release details…</div>`;
  try {
    const r = await api(`/api/release?id=${encodeURIComponent(id)}`);
    if (!r.ok) throw new Error(r.data?.error || "Lookup failed");
    currentPreview = r.data;
    renderPreview(r.data);
  } catch (e) {
    $("#previewBox").innerHTML = `<div class="error-inline"><p>${esc(e.message)}</p>
      <button class="btn btn-ghost" data-preview-back>← Back</button></div>`;
  }
}

function renderPreview(d) {
  const edition = classifyEdition(d.descriptions || []);
  const owned = ownershipNote(d.id, d.masterId);
  const wished = wishMatch(d.id, d.masterId);
  const box = $("#previewBox");
  let primary;
  if (owned && owned.kind === "exact") {
    primary = `<div class="already">✓ ${esc(owned.text)}</div>
      <button class="btn btn-ghost" data-add-preview="dup">＋ Add another copy</button>`;
  } else {
    primary = `<button class="btn btn-primary" data-add-preview="add">Add to library</button>
      ${wished ? `<span class="already">♡ On your wishlist</span>` : `<button class="btn btn-ghost" data-wish-preview>♡ Add to wishlist</button>`}
      ${owned ? `<span class="muted">${esc(owned.text)}</span>` : ""}`;
  }
  box.innerHTML = `
    <div class="preview-layout">
      <div class="preview-media">
        ${(d.images || []).length ? galleryHtml(d.images) : `<div class="preview-cover">${d.cover ? `<img src="${esc(d.cover)}" alt="${esc(d.title)}">` : `<div class="cover-placeholder lg">♪</div>`}</div>`}
        <div class="media-note">${plural((d.images || []).length, "image")} — tap a thumbnail to browse, click to enlarge</div>
      </div>
      <div class="preview-info">
        <div class="preview-artist">${esc(d.artist || "Unknown artist")}</div>
        <h2 class="preview-title">${esc(d.title)}</h2>
        <div class="preview-meta">
          <span>${esc(d.year || "?")}</span>
          ${d.format && d.format.length ? `<span>${esc(fmtList(d.format))}</span>` : ""}
          ${d.country ? `<span>${esc(d.country)}</span>` : ""}
        </div>
        <div class="badge-row">${badgesHtml(edition)}${d.color && d.color.length ? `<span class="badge badge-color"><span class="color-disc inline" style="--disc-color:${colorSwatch(d.color.join(" "))}"></span> ${esc(d.color.join(", "))}</span>` : ""}</div>
        ${d.label && d.label.length ? `<div class="preview-line"><b>Label:</b> ${esc(d.label.join(", "))}</div>` : ""}
        ${d.catno ? `<div class="preview-line"><b>Cat#:</b> ${esc(d.catno)}</div>` : ""}
        ${d.genres && d.genres.length ? `<div class="preview-line"><b>Genre:</b> ${esc(d.genres.join(", "))}</div>` : ""}
        ${d.styles && d.styles.length ? `<div class="preview-line"><b>Style:</b> ${esc(d.styles.join(", "))}</div>` : ""}
        <div class="preview-line muted"><b>Barcode:</b> ${esc(d.barcode || scanBarcode || "—")}</div>
        <div class="preview-actions">${primary}
          <button class="btn btn-ghost" data-preview-back>← Back</button></div>
        ${tracklistHtml(d.tracklist, { open: true })}
        ${creditsHtml(d.credits)}
      </div>
    </div>`;
  setupGallery(box, d.images);
}

function onPreviewClick(e) {
  const t = e.target.closest("[data-add-preview],[data-wish-preview],[data-preview-back]");
  if (!t || !currentPreview) {
    if (t && t.hasAttribute("data-preview-back")) showView("viewResults");
    return;
  }
  if (t.dataset.addPreview) return addToLibrary(currentPreview, t.dataset.addPreview === "dup");
  if (t.hasAttribute("data-wish-preview")) {
    const d = currentPreview;
    return addToWishlist({ discogsId: d.id, masterId: d.masterId, title: d.title, artist: d.artist, year: d.year, cover: d.thumb || d.cover })
      .then((ok) => { if (ok) t.outerHTML = `<span class="already">♡ On your wishlist</span>`; });
  }
  if (t.hasAttribute("data-preview-back")) {
    if (scanResults.length > 1) showView("viewResults");
    else navigate(scanOrigin, { replace: true });
  }
}

async function addToLibrary(d, allowDuplicate = false) {
  const album = {
    _id: uid(),
    discogsId: d.id,
    masterId: d.masterId || 0,
    artistIds: d.artistIds || [],
    barcode: d.barcode || scanBarcode || "",
    artist: d.artist || "",
    title: d.title || "",
    year: d.year || "",
    released: d.released || "",
    format: d.format || [],
    label: d.label || [],
    catno: d.catno || "",
    genre: d.genres || [],
    style: d.styles || [],
    country: d.country || "",
    cover: d.cover || "",
    thumb: d.thumb || "",
    images: d.images || [],
    credits: d.credits || [],
    members: d.members || [],
    descriptions: d.descriptions || [],
    formatNames: d.formatNames || [],
    color: d.color || [],
    edition: classifyEdition(d.descriptions || []),
    tracklist: d.tracklist || [],
    discogsUrl: d.uri ? d.uri.replace("api.discogs.com", "www.discogs.com").replace("/releases/", "/release/") : "",
    enrichedAt: new Date().toISOString(),
    addedAt: new Date().toISOString(),
    allowDuplicate,
  };
  const r = await api("/api/library", "POST", album);
  if (!r.ok) {
    if (r.data && r.data.duplicate) {
      const yes = await confirmDialog({ title: "You already own this pressing", text: "Add another copy of it to your library?", ok: "Add another copy", danger: false });
      if (yes) return addToLibrary(d, true);
      return;
    }
    toast(r.data?.error || "Could not add album", true);
    return;
  }
  setLibraryData(r.data.library);
  // Drop it from the wishlist if it was there.
  const w = wishMatch(d.id, d.masterId);
  if (w) {
    const wr = await api(`/api/app/wishlist?id=${encodeURIComponent(w.id)}`, "DELETE");
    if (wr.ok) wishlist = wr.data.wishlist || [];
  }
  toast(r.data.discogs && r.data.discogs.synced
    ? `Added “${d.title}” — and to your Discogs collection`
    : `Added “${d.title}” to your library${w ? " (and crossed it off your wishlist)" : ""}`);
  resetScanState();
  navigate(`/album/${encodeURIComponent(album._id)}`);
}

function resetScanState() {
  scanBarcode = "";
  scanQuery = "";
  scanResults = [];
  currentPreview = null;
}

async function addToWishlist(item) {
  if (!currentUser) { toast("Log in to keep a wishlist.", true); return false; }
  const r = await api("/api/app/wishlist", "POST", item);
  if (r.data && r.data.wishlist) { wishlist = r.data.wishlist; wishlistLoaded = true; }
  if (!r.ok) { toast(r.data?.error || "Could not add to wishlist", r.status !== 409); return r.status === 409; }
  toast(`Added “${item.title}” to your wishlist`);
  return true;
}

// ---------- Wishlist from someone else's library ----------
// Shown only when signed in, browsing another user's library, and the record
// isn't already in your own collection. Returns "", "add" or "wished".
function friendWishState(a) {
  if (!currentUser || !viewingUsername || inCommon(a)) return "";
  return wishMatch(a.discogsId, a.masterId) ? "wished" : "add";
}

function friendWishHtml(a, small = false) {
  const state = friendWishState(a);
  if (!state) return "";
  const size = small ? " btn-sm" : "";
  if (state === "wished") {
    return `<button class="btn btn-ghost${size}" disabled>♥ On your wishlist</button>`;
  }
  return `<button class="btn btn-ghost${size}" data-wish-friend="${esc(a._id)}">♡ Add to my wishlist</button>`;
}

// Compact versions for the grid cards and the by-artist sleeves. These sit
// inside the album link, so "On your wishlist" is a plain label (a click on it
// still opens the album) and only "Add" is a button.
function friendWishCardHtml(a) {
  const state = friendWishState(a);
  if (state === "wished") return `<span class="card-wish on">♥ On your wishlist</span>`;
  if (state === "add") return `<button type="button" class="card-wish" data-wish-friend="${esc(a._id)}">♡ Add to my wishlist</button>`;
  return "";
}

function friendWishMiniHtml(a) {
  const state = friendWishState(a);
  if (state === "wished") return `<span class="mini-wish on" title="On your wishlist" aria-label="On your wishlist">♥</span>`;
  if (state === "add") return `<button type="button" class="mini-wish" data-wish-friend="${esc(a._id)}" title="Add to my wishlist" aria-label="Add ${esc(a.title)} to my wishlist">♡</button>`;
  return "";
}

async function addFriendAlbumToWishlist(_id, btn) {
  const a = library.find((x) => x._id === _id);
  if (!a || !viewingUsername) return;
  if (btn) btn.disabled = true;
  const ok = await addToWishlist({
    discogsId: a.discogsId,
    masterId: a.masterId || 0,
    artist: a.artist,
    title: a.title,
    year: a.year,
    cover: a.thumb || a.cover || "",
    note: `Seen in @${viewingUsername}'s library`,
  });
  if (btn && !ok) btn.disabled = false;
  // Re-render whatever shows the button so it flips to "On your wishlist".
  if (currentRoute.page === "album" && detailAlbumId === _id) renderDetail(a);
  else if (viewMode === "crate") renderCrateInfo(lastItems[crateIndex], lastItems.length);
  else if (ok && btn) {
    // Grid / by-artist: swap just this button, so scroll positions stay put.
    btn.outerHTML = btn.classList.contains("mini-wish") ? friendWishMiniHtml(a) : friendWishCardHtml(a);
  }
}

// ---------- Crate Digger ----------
async function startDigger() {
  showView("viewCrateDigger");
  diggerLock = false;
  $("#diggerResult").innerHTML = "";
  if (currentUser) loadWishlist();
  await stopDiggerScanner();
  diggerScanner = await startCamera("diggerReader", $("#diggerStatus"), (barcode) => {
    if (diggerLock) return;
    diggerLock = true;
    stopDiggerScanner();
    diggerLookup(barcode);
  });
}

async function stopDiggerScanner() {
  const s = diggerScanner;
  diggerScanner = null;
  await stopCam(s);
}

function diggerManualLookup() {
  const v = ($("#diggerBarcode").value || "").replace(/[^0-9]/g, "");
  if (!v) { toast("Enter a barcode first.", true); return; }
  stopDiggerScanner();
  diggerLookup(v);
}

async function diggerLookup(barcode) {
  const box = $("#diggerResult");
  box.innerHTML = `<div class="loading">Looking up barcode ${esc(barcode)}…</div>`;
  try {
    const sr = await api(`/api/search?barcode=${encodeURIComponent(barcode)}`);
    if (!sr.ok) throw new Error(sr.data?.error || "Lookup failed");
    const results = sr.data.results || [];
    if (!results.length) throw new Error(`No Discogs release found for barcode ${barcode}.`);

    const rel = await api(`/api/release?id=${encodeURIComponent(results[0].id)}`);
    if (!rel.ok || !rel.data) throw new Error(rel.data?.error || "Could not load release details.");
    const d = rel.data;
    const q = [d.artist, d.title].filter(Boolean).join(" ").trim() || d.title;
    const [spot, wiki] = await Promise.all([
      api(`/api/spotify?q=${encodeURIComponent(q)}`),
      api(`/api/wikipedia?title=${encodeURIComponent(d.title || "")}&artist=${encodeURIComponent(d.artist || "")}`),
    ]);
    renderDiggerResult(box, d, q, spot, wiki, results.length);
  } catch (e) {
    box.innerHTML = `<div class="error-inline"><p>${esc(e.message || "Something went wrong.")}</p>
      <button class="btn btn-ghost" data-digger-again>Scan again</button></div>`;
  }
}

function renderDiggerResult(box, d, q, spot, wiki, nResults) {
  currentPreview = d;
  const spotId = spot.ok && spot.data && spot.data.id ? spot.data.id : null;
  const spotUrl = spotId ? spot.data.url : `https://open.spotify.com/search/${encodeURIComponent(q)}`;
  const spotFallback = spot.status === 501
    ? `<div class="muted" style="padding:12px">Spotify isn't set up — use the link above.</div>`
    : `<div class="muted" style="padding:12px">No Spotify match — use the link above.</div>`;
  const owned = currentUser ? ownershipNote(d.id, d.masterId) : null;
  const wished = currentUser ? wishMatch(d.id, d.masterId) : null;
  let banner = "";
  if (wished) banner = `<div class="dig-banner wish">🎯 <b>It's on your wishlist!</b>${wished.note ? ` <span>“${esc(wished.note)}”</span>` : ""}</div>`;
  if (owned && owned.kind === "exact") banner += `<div class="dig-banner own">✓ <b>${esc(owned.text)}</b> — no need to buy it again.</div>`;
  else if (owned) banner += `<div class="dig-banner other">◐ <b>${esc(owned.text)}</b> — this one is a different edition.</div>`;
  const wikiHtml = (wiki.ok && wiki.data && wiki.data.extract)
    ? `<div class="wiki-blurb"><div class="wiki-label">About this album</div><p class="wiki-text">${esc(wiki.data.extract)}</p>
        ${wiki.data.url ? `<a class="wiki-source" href="${esc(wiki.data.url)}" target="_blank" rel="noopener">Source: Wikipedia ↗</a>` : ""}</div>`
    : "";
  box.innerHTML = `
    ${banner}
    <div class="digger-card">
      <div class="digger-head">
        ${d.cover ? `<img class="digger-cover" src="${esc(d.cover)}" alt="${esc(d.title)}">` : `<div class="digger-cover placeholder">♪</div>`}
        <div class="digger-info">
          <div class="preview-artist">${esc(d.artist || "Unknown artist")}</div>
          <h2 class="preview-title">${esc(d.title)}</h2>
          <div class="preview-meta">
            ${d.year ? `<span>${esc(d.year)}</span>` : ""}
            ${d.country ? `<span>${esc(d.country)}</span>` : ""}
            ${d.label && d.label.length ? `<span>${esc(d.label.join(", "))}</span>` : ""}
            ${d.color && d.color.length ? `<span>${esc(d.color.join(", "))}</span>` : ""}
          </div>
          ${nResults > 1 ? `<div class="muted small">One of ${nResults} pressings with this barcode.</div>` : ""}
          ${currentUser ? `<div class="discogs-actions">
            ${owned && owned.kind === "exact" ? "" : `<button class="btn btn-primary btn-sm" data-digger-add>Add to library</button>`}
            ${wished ? "" : `<button class="btn btn-ghost btn-sm" data-digger-wish>♡ Wishlist</button>`}
          </div>` : ""}
        </div>
      </div>
      <div class="streaming">
        <div class="streaming-title">Listen now</div>
        <div class="streaming-links"><a class="streaming-btn spotify" href="${esc(spotUrl)}" target="_blank" rel="noopener">Open in Spotify</a></div>
        <div class="spotify-embed">${spotId ? spotifyIframe(spotId) : spotFallback}</div>
      </div>
      ${wikiHtml}
      <div class="discogs-actions" style="margin-top:14px"><button class="btn btn-ghost" data-digger-again>Scan another</button></div>
    </div>`;
}

function onDiggerClick(e) {
  const t = e.target.closest("[data-digger-add],[data-digger-wish],[data-digger-again]");
  if (!t) return;
  if (t.hasAttribute("data-digger-again")) return startDigger();
  const d = currentPreview;
  if (!d) return;
  if (t.hasAttribute("data-digger-add")) {
    scanBarcode = ($("#diggerBarcode").value || "").replace(/[^0-9]/g, "") || scanBarcode;
    scanResults = [];
    scanOrigin = "/digger";
    showView("viewPreview");
    renderPreview(d);
    return;
  }
  if (t.hasAttribute("data-digger-wish")) {
    addToWishlist({ discogsId: d.id, masterId: d.masterId, title: d.title, artist: d.artist, year: d.year, cover: d.thumb || d.cover })
      .then((ok) => { if (ok) t.outerHTML = `<span class="already">♡ On your wishlist</span>`; });
  }
}
