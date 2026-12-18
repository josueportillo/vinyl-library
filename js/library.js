"use strict";
// Library: filters, sorting, grid / crate / by-artist views.

let viewMode = PREF.get("view", "crate");
let crateIndex = 0;
let filtersOpen = false;
let filterQuery = "";
let expandedGroups = new Set();
let activeFilters = emptyFilters();
let quick = { colored: false, common: false, unplayed: false };

function emptyFilters() {
  return { genre: new Set(), style: new Set(), country: new Set(), edition: new Set(), tags: new Set(), condition: new Set(), decade: new Set() };
}

const FILTER_GROUPS = [
  { key: "genre", label: "Genre" },
  { key: "style", label: "Style" },
  { key: "decade", label: "Decade" },
  { key: "country", label: "Country" },
  { key: "edition", label: "Release" },
  { key: "condition", label: "Condition" },
  { key: "tags", label: "Your tags" },
];
const GROUP_PREVIEW = 8;

// ---------- Filtering ----------
function fieldValues(a, key) {
  if (key === "edition") return a.edition || [];
  if (key === "country") return a.country ? [a.country] : [];
  if (key === "decade") { const d = decadeOf(a); return d ? [d] : []; }
  if (key === "condition") return a.condition && a.condition.media ? [a.condition.media] : [];
  return a[key] || [];
}

function inCommon(a) {
  return ownLibrary.some((o) =>
    String(o.discogsId) === String(a.discogsId) || (a.masterId && Number(o.masterId) === Number(a.masterId)));
}

function matchesFilters(a) {
  for (const g of FILTER_GROUPS) {
    const active = activeFilters[g.key];
    if (!active.size) continue;
    const vals = fieldValues(a, g.key).map((v) => String(v).toLowerCase());
    if (![...active].some((f) => vals.includes(f))) return false;
  }
  if (quick.colored && !isColoredVinyl(a)) return false;
  if (quick.unplayed && a.plays > 0) return false;
  if (quick.common && !inCommon(a)) return false;
  return true;
}

function compareAlbums(sort) {
  const name = (a) => sortKeyName(a.artist);
  const yr = (a) => Number(a.year) || 0;
  const byArtist = (a, b) => collator.compare(name(a), name(b)) || yr(a) - yr(b) || collator.compare(a.title || "", b.title || "");
  switch (sort) {
    case "title_asc": return (a, b) => collator.compare(sortKeyName(a.title), sortKeyName(b.title)) || byArtist(a, b);
    case "label_asc": return (a, b) => collator.compare(sortKeyName((a.label || [])[0]), sortKeyName((b.label || [])[0])) || byArtist(a, b);
    case "year_asc": return (a, b) => (yr(a) || 9999) - (yr(b) || 9999) || byArtist(a, b);
    case "year_desc": return (a, b) => yr(b) - yr(a) || byArtist(a, b);
    case "added_desc": return (a, b) => String(b.addedAt || "").localeCompare(String(a.addedAt || ""));
    case "plays_desc": return (a, b) => b.plays - a.plays || String(b.lastPlayedAt || "").localeCompare(String(a.lastPlayedAt || "")) || byArtist(a, b);
    case "lastplayed_asc": return (a, b) => String(a.lastPlayedAt || "").localeCompare(String(b.lastPlayedAt || "")) || byArtist(a, b);
    case "value_desc": return (a, b) => ((b.value && b.value.lowest && b.value.lowest.value) || -1) - ((a.value && a.value.lowest && a.value.lowest.value) || -1) || byArtist(a, b);
    default: return byArtist;
  }
}

function getFilteredAndSorted() {
  const q = ($("#libSearch").value || "").trim().toLowerCase();
  const sort = $("#libSort").value;
  let items = library.filter(matchesFilters);
  if (q) {
    const tokens = q.split(/\s+/).filter(Boolean);
    items = items.filter((a) => tokens.every((tok) => (a.searchText || "").includes(tok)));
  }
  return items.sort(compareAlbums(sort));
}

function valueCounts(key) {
  const m = new Map();
  library.forEach((a) => {
    const seen = new Set();
    fieldValues(a, key).forEach((v) => {
      const label = String(v).trim();
      if (!label || seen.has(label.toLowerCase())) return;
      seen.add(label.toLowerCase());
      m.set(label, (m.get(label) || 0) + 1);
    });
  });
  return m;
}

const CONDITION_ORDER = ["M", "NM", "VG+", "VG", "G+", "G", "F", "P"];

function orderedValues(key, counts) {
  const entries = [...counts.entries()];
  if (key === "decade") return entries.sort((a, b) => a[0].localeCompare(b[0]));
  if (key === "condition") return entries.sort((a, b) => CONDITION_ORDER.indexOf(a[0]) - CONDITION_ORDER.indexOf(b[0]));
  return entries.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

function renderFilterPanel() {
  const wrap = $("#filterPanel");
  const fq = filterQuery.trim().toLowerCase();
  let html = `<div class="filter-search"><input id="filterSearch" type="search" class="search-input" placeholder="Find a genre, style, country, tag…" value="${esc(filterQuery)}" aria-label="Search filters"></div>`;
  for (const g of FILTER_GROUPS) {
    const counts = valueCounts(g.key);
    if (!counts.size) continue;
    let entries = orderedValues(g.key, counts);
    if (fq) entries = entries.filter(([v]) => v.toLowerCase().includes(fq));
    if (!entries.length) continue;
    const expanded = fq || expandedGroups.has(g.key) || g.key === "decade" || g.key === "condition";
    // Always keep active values visible even when collapsed.
    const shown = expanded ? entries : entries.filter(([v], i) => i < GROUP_PREVIEW || activeFilters[g.key].has(v.toLowerCase()));
    const hiddenCount = entries.length - shown.length;
    html += `<div class="filter-group"><div class="filter-label">${g.label}</div><div class="filter-chips">` +
      shown.map(([v, n]) => {
        const on = activeFilters[g.key].has(v.toLowerCase());
        return `<button class="chip ${on ? "active" : ""}" data-fkey="${g.key}" data-fval="${esc(v)}" aria-pressed="${on}">${esc(v)} <span class="chip-n">${n}</span></button>`;
      }).join("") +
      (hiddenCount > 0 ? `<button class="chip chip-more" data-more="${g.key}">+${hiddenCount} more</button>` : "") +
      (!fq && expandedGroups.has(g.key) && entries.length > GROUP_PREVIEW ? `<button class="chip chip-more" data-less="${g.key}">Show less</button>` : "") +
      `</div></div>`;
  }
  wrap.innerHTML = html;
  const input = $("#filterSearch");
  input.addEventListener("input", () => {
    filterQuery = input.value;
    const pos = input.selectionStart;
    renderFilterPanel();
    const again = $("#filterSearch");
    again.focus();
    again.setSelectionRange(pos, pos);
  });
}

function renderQuickFilters() {
  const box = $("#quickFilters");
  const chips = [];
  const coloredCount = library.filter(isColoredVinyl).length;
  chips.push(`<button class="qchip ${quick.colored ? "active" : ""}" data-quick="colored" aria-pressed="${quick.colored}"><span class="qdot rainbow" aria-hidden="true"></span>Colored vinyl <span class="chip-n">${coloredCount}</span></button>`);
  const origOn = activeFilters.edition.has("original");
  chips.push(`<button class="qchip ${origOn ? "active" : ""}" data-quick="original" aria-pressed="${origOn}">Original pressings <span class="chip-n">${library.filter((a) => a.edition.includes("Original")).length}</span></button>`);
  if (canEditMode()) {
    chips.push(`<button class="qchip ${quick.unplayed ? "active" : ""}" data-quick="unplayed" aria-pressed="${quick.unplayed}">Never played <span class="chip-n">${library.filter((a) => !a.plays).length}</span></button>`);
  }
  if (viewingUsername && currentUser) {
    chips.push(`<button class="qchip ${quick.common ? "active" : ""}" data-quick="common" aria-pressed="${quick.common}">✓ In common <span class="chip-n">${library.filter(inCommon).length}</span></button>`);
  }
  const decades = orderedValues("decade", valueCounts("decade"));
  if (decades.length > 1) {
    chips.push(`<span class="qsep" aria-hidden="true"></span>`);
    decades.forEach(([d, n]) => {
      const on = activeFilters.decade.has(d.toLowerCase());
      chips.push(`<button class="qchip ${on ? "active" : ""}" data-fkey="decade" data-fval="${esc(d)}" aria-pressed="${on}" title="${plural(n, "record")}">${esc(d)}</button>`);
    });
  }
  box.innerHTML = chips.join("");
}

function activeFilterCount() {
  return Object.values(activeFilters).reduce((n, s) => n + s.size, 0) + (quick.colored ? 1 : 0) + (quick.unplayed ? 1 : 0) + (quick.common ? 1 : 0);
}

function renderActiveFilters(shown) {
  const box = $("#activeFilters");
  const q = ($("#libSearch").value || "").trim();
  const chips = [];
  if (q) chips.push(`<button class="achip" data-clear-search>“${esc(q)}” <span aria-hidden="true">×</span><span class="sr-only">Clear search</span></button>`);
  if (quick.colored) chips.push(`<button class="achip" data-quick="colored">Colored vinyl <span aria-hidden="true">×</span></button>`);
  if (quick.unplayed) chips.push(`<button class="achip" data-quick="unplayed">Never played <span aria-hidden="true">×</span></button>`);
  if (quick.common) chips.push(`<button class="achip" data-quick="common">In common <span aria-hidden="true">×</span></button>`);
  for (const g of FILTER_GROUPS) {
    activeFilters[g.key].forEach((v) => {
      const label = [...valueCounts(g.key).keys()].find((x) => x.toLowerCase() === v) || v;
      chips.push(`<button class="achip" data-fkey="${g.key}" data-fval="${esc(label)}"><small>${g.label}:</small> ${esc(label)} <span aria-hidden="true">×</span></button>`);
    });
  }
  const n = activeFilterCount();
  $("#filterCount").textContent = n ? String(n) : "";
  if (!chips.length) { box.classList.add("hidden"); box.innerHTML = ""; return; }
  box.classList.remove("hidden");
  box.innerHTML = `<span class="af-count"><b>${shown}</b> of ${plural(library.length, "record")}</span>${chips.join("")}<button class="af-clear" data-clear-all>Clear all</button>`;
}

function toggleFilter(key, v) {
  const k = String(v).toLowerCase();
  if (activeFilters[key].has(k)) activeFilters[key].delete(k);
  else activeFilters[key].add(k);
  crateIndex = 0;
  renderLibrary(false);
}

function toggleQuick(name) {
  if (name === "original") return toggleFilter("edition", "Original");
  quick[name] = !quick[name];
  crateIndex = 0;
  renderLibrary(false);
}

function clearFilters() {
  activeFilters = emptyFilters();
  quick = { colored: false, common: false, unplayed: false };
  $("#libSearch").value = "";
  crateIndex = 0;
  renderLibrary(false);
}

// ---------- Rendering ----------
let lastItems = [];

function renderLibrary(animate = true) {
  if (filtersOpen) renderFilterPanel();
  renderQuickFilters();
  const items = getFilteredAndSorted();
  lastItems = items;
  renderActiveFilters(items.length);
  renderCommonBanner();
  const grid = $("#libraryGrid");
  grid.innerHTML = "";
  const canEdit = canEditMode();
  $("#sizeControl").classList.toggle("hidden", viewMode !== "grid");
  $("#btnRandom").classList.toggle("hidden", library.length < 2);
  const cratesLink = $("#vtCrates");
  const cratesHref = `${libBase()}/crates`;
  cratesLink.setAttribute("href", cratesHref);
  cratesLink.dataset.nav = cratesHref;
  cratesLink.textContent = viewingUsername ? "🗂 Crates" : "🗂 My crates";
  cratesLink.classList.toggle("hidden", !currentUser && !viewingUsername);
  if (selectMode && !selectAvailable()) { selectMode = false; selectedIds.clear(); }
  renderSelectBar();

  if (library.length === 0) {
    $("#emptyState").classList.remove("hidden");
    $("#emptyTitle").textContent = canEdit ? "Your shelves are empty" : "No records yet";
    $("#emptyText").textContent = canEdit
      ? "Scan the barcode on an album sleeve to add your first record, or import your Discogs collection from the account menu."
      : `${viewingUsername || "This user"} hasn't added any records yet.`;
    $("#btnScanEmpty").classList.toggle("hidden", !canEdit);
    grid.className = "grid";
    return;
  }
  $("#emptyState").classList.add("hidden");

  if (items.length === 0) {
    grid.className = "grid";
    grid.innerHTML = `<div class="no-results"><p>No records match your search or filters.</p><button class="btn btn-ghost btn-sm" data-clear-all>Clear filters</button></div>`;
    return;
  }

  if (viewMode === "artists") {
    grid.className = "artists-view";
    renderByArtist(items, grid);
  } else if (viewMode === "crate") {
    renderCrate(items, grid, animate);
  } else {
    grid.className = "grid";
    grid.style.setProperty("--card-min", PREF.get("gridSize", "170") + "px");
    const copies = copyCounts();
    const frag = document.createDocumentFragment();
    items.forEach((a, i) => {
      const card = albumCard(a, copies);
      if (animate) card.style.setProperty("--i", Math.min(i, 22));
      frag.appendChild(card);
    });
    grid.appendChild(frag);
  }
  grid.classList.toggle("settle", animate && viewMode === "grid");
  grid.classList.toggle("selecting", selectMode && viewMode === "grid");
  renderSelectBar();
}

function copyCounts() {
  const m = new Map();
  library.forEach((a) => m.set(String(a.discogsId), (m.get(String(a.discogsId)) || 0) + 1));
  return m;
}

function renderCommonBanner() {
  const b = $("#commonBanner");
  if (!viewingUsername || !currentUser || viewingUsername === currentUser.username) { b.classList.add("hidden"); return; }
  const n = library.filter(inCommon).length;
  b.classList.remove("hidden");
  b.innerHTML = n
    ? `You and <b>${esc(viewingUsername)}</b> both own <b>${plural(n, "record")}</b>. <button class="linklike" data-quick="common">${quick.common ? "Show everything" : "Show them"}</button>`
    : `You and <b>${esc(viewingUsername)}</b> don't own any of the same records yet.`;
}

function albumHref(a) {
  // Inside a crate, its records keep the crate in their address so previous /
  // next walk the crate (and a shared crate's records open without the library).
  const c = routeCrate();
  if (c && (viewingUsername || (c.albumIds || []).includes(a._id))) {
    return `${crateBase(c.id)}/album/${encodeURIComponent(a._id)}`;
  }
  return `${libBase()}/album/${encodeURIComponent(a._id)}`;
}

function albumCard(a, copies) {
  const card = document.createElement("a");
  card.className = "album-card";
  card.href = albumHref(a);
  card.dataset.nav = card.getAttribute("href");
  card.dataset.id = a._id;
  if (selectMode && currentRoute.page === "library") {
    const on = selectedIds.has(a._id);
    card.classList.toggle("selected", on);
    card.setAttribute("aria-pressed", on);
  }
  const ci = discColorInfo(albumColorString(a));
  card.style.setProperty("--disc-color", isColoredVinyl(a) ? ci.base : "#0a0a0f");
  const n = copies ? copies.get(String(a.discogsId)) || 1 : 1;
  const common = viewingUsername && currentUser && inCommon(a);
  const subBits = [a.year, a.edition.join(" · "), a.condition && a.condition.media].filter(Boolean);
  card.innerHTML = `
    <div class="cover skel">${coverImgHtml(a)}${colorDiscHtml(a, "on-cover")}
      <span class="card-check" aria-hidden="true">✓</span>
      <div class="card-badges">${n > 1 ? `<span class="cbadge" title="${n} copies">×${n}</span>` : ""}${common ? `<span class="cbadge common" title="You own this too">✓</span>` : ""}</div>
    </div>
    <div class="meta">
      <div class="artist">${esc(a.artist || "Unknown artist")}</div>
      <div class="title">${esc(a.title)}</div>
      <div class="sub">${esc(subBits.join(" · "))}</div>
      ${friendWishCardHtml(a)}
    </div>`;
  card.addEventListener("pointermove", (e) => {
    if (e.pointerType === "touch") return;
    const r = card.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width;
    const py = (e.clientY - r.top) / r.height;
    card.style.setProperty("--rx", ((0.5 - py) * -10).toFixed(2) + "deg");
    card.style.setProperty("--ry", ((px - 0.5) * 12).toFixed(2) + "deg");
    card.style.setProperty("--gx", (px * 100).toFixed(1) + "%");
    card.style.setProperty("--gy", (py * 100).toFixed(1) + "%");
    card.classList.add("tilting");
  });
  card.addEventListener("pointerleave", () => card.classList.remove("tilting"));
  return card;
}

// ---------- By artist: compact rows + A–Z jump bar ----------
function renderByArtist(items, container) {
  const groups = new Map();
  items.forEach((a) => {
    const key = (a.artist || "Unknown artist").trim();
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(a);
  });
  const sorted = [...groups.entries()].sort(([ka], [kb]) => collator.compare(sortKeyName(ka), sortKeyName(kb)));
  const letters = [];
  let html = "";
  let lastLetter = null;
  for (const [artist, albums] of sorted) {
    const L = initialOf(artist);
    if (L !== lastLetter) {
      letters.push(L);
      html += `<div class="letter-head" id="letter-${esc(L)}">${esc(L)}</div>`;
      lastLetter = L;
    }
    albums.sort((x, y) => (Number(x.year) || 0) - (Number(y.year) || 0));
    html += `<div class="artist-row">
      <div class="artist-row-head">
        <button class="artist-name" data-artist="${esc(artist)}" title="Show only ${esc(artist)}">${esc(artist)}</button>
        <span class="artist-count">${albums.length}</span>
      </div>
      <div class="artist-strip">${albums.map((a) => `
        <a class="mini-sleeve" href="${albumHref(a)}" data-nav="${albumHref(a)}" title="${esc(a.title)}${a.year ? " (" + esc(a.year) + ")" : ""}">
          <span class="mini-cover skel">${coverImgHtml(a)}${colorDiscHtml(a, "on-mini")}${friendWishMiniHtml(a)}</span>
          <span class="mini-title">${esc(a.title)}</span>
          <span class="mini-year">${esc(a.year || "")}</span>
        </a>`).join("")}</div>
    </div>`;
  }
  container.innerHTML = `<nav class="az-bar" aria-label="Jump to letter">${letters.map((L) => `<a href="#letter-${esc(L)}" data-jump="${esc(L)}">${esc(L)}</a>`).join("")}</nav><div class="artist-rows">${html}</div>`;
}

// ---------- Crate view ----------
const CRATE_SPREAD = 3;

function renderCrate(items, container, animate) {
  container.className = "crate-wrap";
  if (crateIndex >= items.length) crateIndex = items.length - 1;
  if (crateIndex < 0) crateIndex = 0;
  container.innerHTML = `
    <div class="crate-view ${animate ? "crate-anim" : ""}" id="crateStage" aria-roledescription="carousel">
      <button class="crate-arrow prev" data-crate="-1" aria-label="Previous record">‹</button>
      <button class="crate-arrow next" data-crate="1" aria-label="Next record">›</button>
      <div class="crate-hint"></div>
    </div>
    <div class="crate-scrubber" id="crateScrubber"></div>
    <div class="crate-info" id="crateInfo" aria-live="polite"></div>`;
  syncCrate(items, animate);
  renderScrubber(items);
}

function crateSleeve(a, idx) {
  const sleeve = document.createElement("div");
  sleeve.className = "crate-sleeve";
  sleeve.dataset.index = idx;
  sleeve._albumId = a._id;
  sleeve.innerHTML = `
    <div class="crate-sleeve-inner">
      <div class="crate-cover skel">${coverImgHtml(a, { eager: true })}${colorDiscHtml(a, "on-cover")}</div>
      <div class="crate-meta">
        <div class="crate-artist">${esc(a.artist || "Unknown artist")}</div>
        <div class="crate-title">${esc(a.title)}</div>
      </div>
    </div>`;
  return sleeve;
}

function syncCrate(items, stagger) {
  const stage = $("#crateStage");
  if (!stage) return;
  const n = items.length;
  const existing = new Map();
  stage.querySelectorAll(".crate-sleeve").forEach((s) => existing.set(Number(s.dataset.index), s));
  const wanted = new Set();
  for (let d = -CRATE_SPREAD; d <= CRATE_SPREAD; d++) {
    const idx = crateIndex + d;
    if (idx < 0 || idx >= n) continue; // no wrap-around: the crate has two ends
    wanted.add(idx);
    let s = existing.get(idx);
    if (!s) {
      s = crateSleeve(items[idx], idx);
      stage.appendChild(s);
    }
    applyCrateTransform(s, d, idx, stagger ? Math.abs(d) * 60 : 0);
  }
  existing.forEach((s, idx) => { if (!wanted.has(idx)) s.remove(); });
  stage.querySelector(".prev").disabled = crateIndex <= 0;
  stage.querySelector(".next").disabled = crateIndex >= n - 1;
  const hint = stage.querySelector(".crate-hint");
  if (hint) hint.textContent = n === 1 ? "Click the sleeve to open" : "← → or swipe to flip · click the front sleeve to open";
  renderCrateInfo(items[crateIndex], n);
  const scr = $("#crateScrubber");
  if (scr) {
    const cur = scrubKey(items[crateIndex]);
    scr.querySelectorAll("[data-scrub]").forEach((b) => b.classList.toggle("active", b.dataset.scrub === cur));
  }
}

function applyCrateTransform(sleeve, d, idx, delayMs) {
  sleeve.classList.toggle("front", d === 0);
  sleeve.style.setProperty("--dx", d);
  sleeve.style.setProperty("--sc", d === 0 ? 1.5 : 0.85);
  sleeve.style.setProperty("--op", d === 0 ? 1 : 0.5);
  sleeve.style.setProperty("--z", 100 - Math.abs(d));
  sleeve.style.setProperty("--delay", delayMs + "ms");
  sleeve.onclick = () => {
    if (d === 0) { navigate(`${libBase()}/album/${encodeURIComponent(sleeve._albumId)}`); return; }
    crateIndex = idx;
    syncCrate(lastItems, false);
  };
}

function renderCrateInfo(a, n) {
  const box = $("#crateInfo");
  if (!box || !a) return;
  const ci = discColorInfo(albumColorString(a));
  const bits = [];
  if (a.year) bits.push(`<span>${esc(a.year)}</span>`);
  if (a.label && a.label[0]) bits.push(`<span>${esc(a.label[0])}</span>`);
  if (a.country) bits.push(`<span>${esc(a.country)}</span>`);
  a.edition.forEach((e) => bits.push(`<span class="pill-accent">${esc(e)}</span>`));
  if (isColoredVinyl(a)) bits.push(`<span class="pill-color"><i class="dot" style="background:${ci.base}"></i>${esc(a.color[0])}</span>`);
  if (a.condition && a.condition.media) bits.push(`<span title="Media condition">${esc(a.condition.media)}${a.condition.sleeve ? " / " + esc(a.condition.sleeve) : ""}</span>`);
  const playLine = a.plays ? `Played ${plural(a.plays, "time")}${a.lastPlayedAt ? " · last " + timeAgo(a.lastPlayedAt) : ""}` : (canEditMode() ? "Not played yet" : "");
  const links = streamingLinks(a);
  box.innerHTML = `
    <div class="ci-pos">${crateIndex + 1} / ${n}</div>
    <div class="ci-title"><b>${esc(a.title)}</b> <span class="muted">— ${esc(a.artist || "Unknown artist")}</span></div>
    <div class="ci-meta">${bits.join("")}</div>
    ${playLine ? `<div class="ci-plays muted">${esc(playLine)}</div>` : ""}
    <div class="ci-actions">
      <a class="btn btn-primary btn-sm" href="${albumHref(a)}" data-nav="${albumHref(a)}">Open</a>
      ${canEditMode() ? `<button class="btn btn-ghost btn-sm" data-spin="${esc(a._id)}">▶ Spin it</button>` : ""}
      ${friendWishHtml(a, true)}
      <a class="btn btn-ghost btn-sm" href="${esc(links.spotifyUrl)}" target="_blank" rel="noopener">Spotify ↗</a>
    </div>`;
}

// Scrubber: letters for name sorts, decades for year sorts, hidden otherwise.
function scrubKey(a) {
  if (!a) return "";
  const sort = $("#libSort").value;
  if (sort === "artist_asc") return initialOf(a.artist);
  if (sort === "title_asc") return initialOf(a.title);
  if (sort === "label_asc") return initialOf((a.label || [])[0]);
  if (sort === "year_asc" || sort === "year_desc") return decadeOf(a) || "?";
  return "";
}

function renderScrubber(items) {
  const box = $("#crateScrubber");
  if (!box) return;
  const keys = [];
  const first = new Map();
  items.forEach((a, i) => {
    const k = scrubKey(a);
    if (!k) return;
    if (!first.has(k)) { first.set(k, i); keys.push(k); }
  });
  if (keys.length < 2) { box.innerHTML = ""; box.classList.add("hidden"); return; }
  box.classList.remove("hidden");
  const cur = scrubKey(items[crateIndex]);
  box.innerHTML = keys.map((k) => `<button data-scrub="${esc(k)}" data-idx="${first.get(k)}" class="${k === cur ? "active" : ""}">${esc(k)}</button>`).join("");
}

function navigateCrate(delta) {
  const items = lastItems;
  if (!items.length) return;
  const next = Math.max(0, Math.min(items.length - 1, crateIndex + delta));
  if (next === crateIndex) return;
  crateIndex = next;
  syncCrate(items, false);
}

function surpriseMe() {
  const items = lastItems.length ? lastItems : library;
  if (!items.length) return;
  // Favor records that haven't been played recently.
  const weights = items.map((a) => {
    if (!a.lastPlayedAt) return 3;
    const days = (Date.now() - Date.parse(a.lastPlayedAt)) / 86400000;
    return days > 180 ? 2.5 : days > 30 ? 1.5 : 0.5;
  });
  let r = Math.random() * weights.reduce((s, w) => s + w, 0);
  let idx = 0;
  for (; idx < items.length - 1; idx++) { r -= weights[idx]; if (r <= 0) break; }
  if (viewMode === "crate") {
    crateIndex = idx;
    syncCrate(items, false);
    const front = document.querySelector(".crate-sleeve.front");
    if (front) { front.classList.remove("pop"); void front.offsetWidth; front.classList.add("pop"); }
  } else {
    navigate(albumHref(items[idx]));
  }
}

function setViewMode(mode) {
  viewMode = mode;
  PREF.set("view", mode);
  $$(".view-toggle .vt").forEach((b) => {
    b.classList.toggle("active", b.dataset.view === mode);
    b.setAttribute("aria-selected", b.dataset.view === mode);
  });
  renderLibrary();
}

function toggleFilters() {
  filtersOpen = !filtersOpen;
  $("#filterPanel").classList.toggle("hidden", !filtersOpen);
  $("#btnToggleFilters").setAttribute("aria-expanded", filtersOpen);
  if (filtersOpen) renderFilterPanel();
}

// Delegated clicks for all the filter UI.
function onFilterClick(e) {
  const t = e.target.closest("[data-fkey],[data-quick],[data-more],[data-less],[data-clear-all],[data-clear-search],[data-artist],[data-jump],[data-scrub],[data-crate],[data-spin],[data-wish-friend]");
  if (!t) return;
  if (t.dataset.fkey) return toggleFilter(t.dataset.fkey, t.dataset.fval);
  if (t.dataset.quick) return toggleQuick(t.dataset.quick);
  if (t.dataset.more) { expandedGroups.add(t.dataset.more); return renderFilterPanel(); }
  if (t.dataset.less) { expandedGroups.delete(t.dataset.less); return renderFilterPanel(); }
  if (t.hasAttribute("data-clear-all")) return clearFilters();
  if (t.hasAttribute("data-clear-search")) { $("#libSearch").value = ""; return renderLibrary(false); }
  if (t.dataset.artist) {
    $("#libSearch").value = t.dataset.artist;
    return setViewMode("grid");
  }
  if (t.dataset.jump) {
    e.preventDefault();
    const el = document.getElementById("letter-" + t.dataset.jump);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
    return;
  }
  if (t.dataset.scrub) { crateIndex = Number(t.dataset.idx) || 0; return syncCrate(lastItems, false); }
  if (t.dataset.crate) return navigateCrate(Number(t.dataset.crate));
  if (t.dataset.spin) return spinRecord(t.dataset.spin);
  if (t.dataset.wishFriend) {
    // The grid and by-artist buttons sit inside the album link: don't open it.
    e.preventDefault();
    return addFriendAlbumToWishlist(t.dataset.wishFriend, t);
  }
}
