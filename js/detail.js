"use strict";
// Album detail page: turntable, my-copy panel, plays, side timer, discography.

let detailAlbumId = null;
let editingCopy = false;
const accentCache = new Map();
const discographyCache = new Map();

const CONDITIONS = [
  ["", "—"], ["M", "Mint (M)"], ["NM", "Near Mint (NM)"], ["VG+", "Very Good Plus (VG+)"], ["VG", "Very Good (VG)"],
  ["G+", "Good Plus (G+)"], ["G", "Good (G)"], ["F", "Fair (F)"], ["P", "Poor (P)"],
];

// ---------- Shared display helpers ----------
function badgesHtml(items) {
  if (!Array.isArray(items) || !items.length) return "";
  return items.map((t) => `<span class="badge">${esc(t)}</span>`).join("");
}

function parseDuration(s) {
  const m = String(s || "").trim().match(/^(?:(\d+):)?(\d+):(\d{2})$/);
  if (!m) return 0;
  return (Number(m[1] || 0) * 3600) + Number(m[2]) * 60 + Number(m[3]);
}

function fmtDuration(sec) {
  sec = Math.max(0, Math.round(sec));
  const m = Math.floor(sec / 60), s = sec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

// Group a tracklist into vinyl sides from the position prefix (A1, A2, B1…).
function tracklistSides(tl) {
  const sides = [];
  let cur = null;
  (tl || []).forEach((t) => {
    const m = String(t.position || "").match(/^([A-Z])/i);
    const name = m ? m[1].toUpperCase() : "";
    if (!cur || cur.name !== name) { cur = { name, tracks: [], seconds: 0 }; sides.push(cur); }
    cur.tracks.push(t);
    cur.seconds += parseDuration(t.duration);
  });
  return sides;
}

function tracklistHtml(tl, { open = true, timers = false } = {}) {
  if (!Array.isArray(tl) || !tl.length) return "";
  const sides = tracklistSides(tl);
  const hasSides = sides.length > 1 || (sides[0] && sides[0].name);
  const total = sides.reduce((s, x) => s + x.seconds, 0);
  const body = sides.map((side, i) => {
    const rows = side.tracks.map((t) => `
      <div class="track"><span class="pos">${esc(t.position || "")}</span><span class="tt">${esc(t.title)}</span><span class="dur">${esc(t.duration || "")}</span></div>`).join("");
    if (!hasSides) return rows;
    const timerBtn = timers && side.seconds
      ? `<button class="side-play" data-side="${i}" title="Start a timer for side ${esc(side.name)}">⏱ Start side</button>` : "";
    return `<div class="side">
      <div class="side-head"><span class="side-name">Side ${esc(side.name)}</span>
        <span class="side-len">${side.seconds ? fmtDuration(side.seconds) : ""}</span>${timerBtn}</div>${rows}</div>`;
  }).join("");
  return `<details class="tracklist" ${open ? "open" : ""}><summary>Tracklist · ${plural(tl.length, "track")}${total ? " · " + fmtDuration(total) : ""}</summary>${body}</details>`;
}

function creditsHtml(credits) {
  if (!Array.isArray(credits) || !credits.length) return "";
  const rows = credits.map((c) => `
    <div class="credit"><span class="c-role">${esc(c.role || "—")}</span><span class="c-name">${esc(c.name)}</span></div>`).join("");
  return `<details class="credits"><summary>Credits (${credits.length})</summary>${rows}</details>`;
}

function galleryHtml(images) {
  if (!Array.isArray(images) || !images.length) return "";
  const thumbs = images.map((im, i) =>
    `<button class="thumb ${i === 0 ? "active" : ""}" data-i="${i}" aria-label="Image ${i + 1}"
       style="background-image:url('${esc(im.uri150 || im.resource_url || "")}')"></button>`).join("");
  return `<div class="gallery"><div class="gallery-main skel"></div><div class="gallery-thumbs">${thumbs}</div></div>`;
}

function setupGallery(container, images) {
  if (!Array.isArray(images) || images.length < 1) return;
  const main = container.querySelector(".gallery-main");
  const thumbs = container.querySelectorAll(".thumb");
  let current = 0;
  const show = (i) => {
    current = i;
    main.innerHTML = `<img src="${esc(images[i].resource_url || images[i].uri150 || "")}" alt="Image ${i + 1}" onload="this.classList.add('loaded')">`;
    container.querySelectorAll(".thumb").forEach((t, idx) => t.classList.toggle("active", idx === i));
  };
  show(0);
  thumbs.forEach((t, idx) => t.addEventListener("click", () => show(idx)));
  if (images.length > 1) {
    main.addEventListener("click", () => openLightbox(images, current));
    addSwipe(main, () => show((current + 1) % images.length), () => show((current - 1 + images.length) % images.length));
  }
}

function openLightbox(images, start) {
  let i = start;
  const lb = document.createElement("div");
  lb.className = "lightbox";
  lb.setAttribute("role", "dialog");
  lb.innerHTML = `<button class="lb-close" aria-label="Close">✕</button>
    <button class="lb-nav lb-prev" aria-label="Previous">‹</button>
    <div class="lb-img"></div>
    <button class="lb-nav lb-next" aria-label="Next">›</button>
    <div class="lb-count"></div>`;
  const imgBox = lb.querySelector(".lb-img");
  const show = (n) => {
    i = (n + images.length) % images.length;
    imgBox.innerHTML = `<img src="${esc(images[i].resource_url || images[i].uri150 || "")}" alt="Image ${i + 1}">`;
    lb.querySelector(".lb-count").textContent = `${i + 1} / ${images.length}`;
  };
  const close = () => { lb.remove(); document.removeEventListener("keydown", onKey, true); };
  const onKey = (ev) => {
    if (ev.key === "Escape") { ev.stopPropagation(); close(); }
    else if (ev.key === "ArrowRight") { ev.stopPropagation(); show(i + 1); }
    else if (ev.key === "ArrowLeft") { ev.stopPropagation(); show(i - 1); }
  };
  show(start);
  lb.querySelector(".lb-prev").addEventListener("click", (e) => { e.stopPropagation(); show(i - 1); });
  lb.querySelector(".lb-next").addEventListener("click", (e) => { e.stopPropagation(); show(i + 1); });
  lb.querySelector(".lb-close").addEventListener("click", close);
  lb.addEventListener("click", (e) => { if (e.target === lb) close(); });
  addSwipe(lb, () => show(i + 1), () => show(i - 1));
  document.addEventListener("keydown", onKey, true);
  document.body.appendChild(lb);
}

// ---------- Streaming ----------
function streamingLinks(a) {
  const q = [a.artist, a.title].filter(Boolean).join(" ").trim() || a.title;
  const enc = encodeURIComponent(q);
  return {
    spotifyUrl: a.spotifyUrl || `https://open.spotify.com/search/${enc}`,
    youtubeMusicUrl: `https://music.youtube.com/search?q=${enc}`,
  };
}

async function enrichSpotify(a) {
  const embed = document.getElementById("spotifyEmbed");
  if (!embed) return;
  if (a.spotifyId) { embed.innerHTML = spotifyIframe(a.spotifyId); return; }
  if (!spotifyEnabled) { embed.classList.add("hidden"); return; }
  const q = [a.artist, a.title].filter(Boolean).join(" ").trim() || a.title;
  const r = await api(`/api/spotify?q=${encodeURIComponent(q)}`);
  if (document.getElementById("spotifyEmbed") !== embed) return;
  if (r.ok && r.data.id) {
    a.spotifyId = r.data.id;
    a.spotifyUrl = r.data.url;
    embed.innerHTML = spotifyIframe(r.data.id);
    const link = document.querySelector("#detailBox .streaming-btn.spotify");
    if (link) link.href = r.data.url;
  } else {
    embed.classList.add("hidden");
  }
}

function spotifyIframe(id) {
  return `<iframe src="https://open.spotify.com/embed/album/${esc(id)}" width="100%" height="352" frameborder="0" allowtransparency="true" allow="encrypted-media" loading="lazy" title="Spotify preview"></iframe>`;
}

// ---------- Turntable ----------
function turntableHtml(a) {
  const art = a.cover || "";
  const labelStyle = art ? `style="background-image:url('${esc(art)}')"` : "";
  const labelText = art ? "" : `<span>${esc(a.title || "♪")}</span>`;
  const ci = discColorInfo(albumColorString(a));
  const recCls = `tt-record spinning${ci.marbled ? " marbled" : ""}`;
  return `
    <div class="turntable" aria-label="Turntable: ${esc(a.title || "album")}">
      <div class="tt-base"></div>
      <div class="tt-platter"></div>
      <div class="${recCls}" style="--vinyl-color:${ci.base};--vinyl-streak:${ci.streak}">
        <div class="tt-label ${art ? "has-art" : ""}" ${labelStyle}>${labelText}</div>
        <div class="tt-spindle"></div>
      </div>
      <div class="tt-tonearm"></div>
      <div class="tt-rpm">33⅓ RPM</div>
      <button class="tt-toggle" aria-label="Pause turntable">⏸</button>
    </div>`;
}

function turntableThumbsHtml(images) {
  if (!Array.isArray(images) || images.length < 2) return "";
  const thumbs = images.map((im, i) =>
    `<button class="thumb" data-i="${i}" aria-label="Image ${i + 1}" style="background-image:url('${esc(im.uri150 || im.resource_url || "")}')"></button>`).join("");
  return `<div class="gallery-thumbs tt-thumbs">${thumbs}</div>`;
}

function setupTurntable(box, a) {
  const rec = box.querySelector(".tt-record");
  const btn = box.querySelector(".tt-toggle");
  if (btn && rec) {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const spinning = rec.classList.toggle("spinning");
      btn.textContent = spinning ? "⏸" : "▶";
      btn.setAttribute("aria-label", spinning ? "Pause turntable" : "Play turntable");
    });
  }
  box.querySelectorAll(".tt-thumbs .thumb").forEach((t) => {
    t.addEventListener("click", () => openLightbox(a.images, Number(t.dataset.i)));
  });
}

// ---------- Accent color from the cover ----------
// Covers come through a same-origin relay so the canvas can read the pixels.
function sampleAccent(url) {
  if (accentCache.has(url)) return Promise.resolve(accentCache.get(url));
  return new Promise((resolve) => {
    if (!/^https:\/\/i\.discogs\.com\//.test(url)) return resolve(null);
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      try {
        const c = document.createElement("canvas");
        c.width = c.height = 24;
        const ctx = c.getContext("2d", { willReadFrequently: true });
        ctx.drawImage(img, 0, 0, 24, 24);
        const px = ctx.getImageData(0, 0, 24, 24).data;
        // Bucket by hue; score = saturation-weighted count, skipping near-gray and extremes.
        const buckets = new Array(12).fill(null).map(() => ({ w: 0, r: 0, g: 0, b: 0 }));
        for (let i = 0; i < px.length; i += 4) {
          const r = px[i], g = px[i + 1], b = px[i + 2];
          const max = Math.max(r, g, b), min = Math.min(r, g, b);
          const l = (max + min) / 510, sat = max === min ? 0 : (max - min) / (255 - Math.abs(max + min - 255));
          if (sat < 0.25 || l < 0.12 || l > 0.9) continue;
          let h;
          if (max === r) h = ((g - b) / (max - min)) % 6;
          else if (max === g) h = (b - r) / (max - min) + 2;
          else h = (r - g) / (max - min) + 4;
          const bi = Math.floor((((h * 60) + 360) % 360) / 30);
          const w = sat * sat;
          const bk = buckets[bi];
          bk.w += w; bk.r += r * w; bk.g += g * w; bk.b += b * w;
        }
        const best = buckets.reduce((x, y) => (y.w > x.w ? y : x));
        if (best.w < 1.5) { accentCache.set(url, null); return resolve(null); }
        const col = [best.r / best.w, best.g / best.w, best.b / best.w].map((v) => Math.round(v));
        const out = `rgb(${col[0]} ${col[1]} ${col[2]})`;
        accentCache.set(url, out);
        resolve(out);
      } catch (e) { resolve(null); }
    };
    img.onerror = () => resolve(null);
    img.src = `/api/app/cover?url=${encodeURIComponent(url)}`;
  });
}

async function applyAccent(a) {
  const box = $("#detailBox");
  box.style.removeProperty("--album-accent");
  box.classList.remove("has-accent");
  if (!a.cover) return;
  const col = await sampleAccent(a.thumb || a.cover);
  if (col && detailAlbumId === a._id) {
    box.style.setProperty("--album-accent", col);
    box.classList.add("has-accent");
  }
}

// ---------- Enrichment from Discogs release data ----------
function needsEnrichment(a) {
  return !!a.discogsId && !a.enrichedAt;
}

function enrichFields(a, d) {
  const up = {};
  const set = (k, v) => { if (v !== undefined) { up[k] = v; a[k] = v; } };
  if (d.images && d.images.length) set("images", d.images);
  if (d.tracklist && d.tracklist.length) set("tracklist", d.tracklist);
  if (d.credits && d.credits.length) set("credits", d.credits);
  if (d.members && d.members.length) set("members", d.members);
  if (d.descriptions && d.descriptions.length) set("descriptions", d.descriptions);
  if (d.formatNames && d.formatNames.length) set("formatNames", d.formatNames);
  set("color", d.color || []);
  if (!a.cover && d.cover) set("cover", d.cover);
  if (!a.thumb && d.thumb) set("thumb", d.thumb);
  if ((!a.label || !a.label.length) && d.label) set("label", d.label);
  if ((!a.genre || !a.genre.length) && d.genres) set("genre", d.genres);
  if ((!a.style || !a.style.length) && d.styles) set("style", d.styles);
  if (!a.catno && d.catno) set("catno", d.catno);
  if (!a.country && d.country) set("country", d.country);
  if (!a.barcode && d.barcode) set("barcode", d.barcode);
  if (d.masterId) set("masterId", d.masterId);
  if (d.artistIds && d.artistIds.length) set("artistIds", d.artistIds);
  set("edition", classifyEdition((a.descriptions && a.descriptions.length) ? a.descriptions : a.format));
  set("enrichedAt", new Date().toISOString());
  a.searchText = buildSearchText(a);
  return up;
}

// ---------- Detail page ----------
async function openDetail(_id) {
  const a = library.find((x) => x._id === _id);
  if (!a) {
    showView("viewDetail");
    $("#viewDetail [data-back]").textContent = "← Back";
    $("#detailBox").innerHTML = `<div class="empty-inline"><p>That record isn't in this library (any more).</p><a class="btn btn-ghost" href="${libBase() || "/"}" data-nav="${libBase() || "/"}">Back to the library</a></div>`;
    $("#detailPos").textContent = "";
    return;
  }
  detailAlbumId = _id;
  editingCopy = false;
  const c = routeCrate();
  $("#viewDetail [data-back]").textContent = c ? `← ${c.title}` : "← Library";
  showView("viewDetail");
  updateStepper();

  if (needsEnrichment(a)) {
    $("#detailBox").innerHTML = `<div class="loading">Loading full details…</div>`;
    const r = await api(`/api/release?id=${encodeURIComponent(a.discogsId)}`);
    if (detailAlbumId !== _id) return;
    if (r.ok) {
      const up = enrichFields(a, r.data);
      if (canEditMode()) api("/api/library", "PATCH", { _id: a._id, ...up });
    }
  }
  renderDetail(a);
}

function detailSequence() {
  if (currentRoute.crateId) return routeCrateAlbums();
  return lastItems.length ? lastItems : getFilteredAndSorted();
}

function updateStepper() {
  const seq = detailSequence();
  const i = seq.findIndex((x) => x._id === detailAlbumId);
  $("#detailPos").textContent = i >= 0 ? `${i + 1} / ${seq.length}` : "";
  $("#btnPrevAlbum").disabled = i <= 0;
  $("#btnNextAlbum").disabled = i < 0 || i >= seq.length - 1;
}

function stepAlbum(delta) {
  const seq = detailSequence();
  const i = seq.findIndex((x) => x._id === detailAlbumId);
  const next = seq[i + delta];
  if (i >= 0 && next) navigate(`${libBase()}/album/${encodeURIComponent(next._id)}`, { replace: true });
}

function conditionLabel(code) {
  const c = CONDITIONS.find(([k]) => k === code);
  return c ? c[1] : code;
}

function myCopyHtml(a) {
  const c = a.condition || {};
  const p = a.purchase || {};
  const rows = [];
  if (c.media || c.sleeve) rows.push(`<div class="mc-row"><span>Condition</span><b>Record ${esc(c.media || "—")} · Sleeve ${esc(c.sleeve || "—")}</b></div>`);
  if (p.date || p.store || p.price !== "") {
    const bits = [p.store, p.date ? new Date(p.date + "T00:00:00").toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) : "", p.price !== "" ? fmtMoney(p.price, p.currency) : ""].filter(Boolean);
    rows.push(`<div class="mc-row"><span>Bought</span><b>${esc(bits.join(" · "))}</b></div>`);
  }
  if (a.value && a.value.lowest) {
    rows.push(`<div class="mc-row"><span>Value</span><b>${esc(fmtMoney(a.value.lowest.value, a.value.lowest.currency))} <small class="muted">lowest listed on Discogs · ${esc(timeAgo(a.value.at))}</small></b></div>`);
  } else if (a.value && a.value.at) {
    rows.push(`<div class="mc-row"><span>Value</span><b class="muted">Nobody is selling a copy on Discogs right now</b></div>`);
  }
  rows.push(`<div class="mc-row"><span>Plays</span><b>${a.plays ? `${plural(a.plays, "time")}${a.lastPlayedAt ? " · last " + esc(timeAgo(a.lastPlayedAt)) : ""}` : "Not played yet"}</b></div>`);
  if (a.tags && a.tags.length) rows.push(`<div class="mc-row"><span>Tags</span><b>${a.tags.map((t) => `<button class="tag" data-tag="${esc(t)}">${esc(t)}</button>`).join("")}</b></div>`);
  if (a.notes) rows.push(`<div class="mc-notes">${esc(a.notes)}</div>`);
  return rows.join("");
}

function myCopyFormHtml(a) {
  const c = a.condition || {};
  const p = a.purchase || {};
  const opt = (sel) => CONDITIONS.map(([k, l]) => `<option value="${esc(k)}" ${sel === k ? "selected" : ""}>${esc(l)}</option>`).join("");
  const allTags = [...new Set(ownLibrary.flatMap((x) => x.tags || []))].sort(collator.compare);
  return `<form id="copyForm" class="copy-form">
    <div class="cf-grid">
      <label>Record condition<select name="media">${opt(c.media)}</select></label>
      <label>Sleeve condition<select name="sleeve">${opt(c.sleeve)}</select></label>
      <label>Bought on<input type="date" name="date" value="${esc(p.date || "")}"></label>
      <label>Store<input type="text" name="store" maxlength="120" value="${esc(p.store || "")}" placeholder="e.g. Amoeba Music"></label>
      <label>Price paid<input type="number" name="price" min="0" step="0.01" inputmode="decimal" value="${esc(p.price === "" || p.price == null ? "" : p.price)}"></label>
      <label>Currency<input type="text" name="currency" maxlength="3" value="${esc(p.currency || "USD")}" style="text-transform:uppercase"></label>
    </div>
    <label class="cf-wide">Tags <small class="muted">comma-separated</small>
      <input type="text" name="tags" list="tagSuggestions" value="${esc((a.tags || []).join(", "))}" placeholder="Sunday morning, Signed, Lent to Carlos">
      <datalist id="tagSuggestions">${allTags.map((t) => `<option value="${esc(t)}">`).join("")}</datalist>
    </label>
    <label class="cf-wide">Notes<textarea name="notes" rows="3" maxlength="2000" placeholder="Anything worth remembering about this copy">${esc(a.notes || "")}</textarea></label>
    <div class="discogs-actions">
      <button type="submit" class="btn btn-primary">Save</button>
      <button type="button" class="btn btn-ghost" data-cancel-edit>Cancel</button>
    </div>
  </form>`;
}

function renderDetail(a) {
  const box = $("#detailBox");
  const canEdit = canEditMode();
  const copies = library.filter((x) => String(x.discogsId) === String(a.discogsId));
  const others = library.filter((x) => x._id !== a._id && x.artist && x.artist === a.artist)
    .sort((x, y) => (Number(x.year) || 0) - (Number(y.year) || 0));
  const ownsToo = viewingUsername && currentUser && inCommon(a);
  const links = streamingLinks(a);
  const colorText = isColoredVinyl(a) ? a.color.join(", ") : "";

  box.innerHTML = `
    <div class="detail-layout">
      <aside class="detail-media">
        ${turntableHtml(a)}
        ${turntableThumbsHtml(a.images)}
        <div class="media-note">${plural((a.images || []).length, "image")} in this release</div>
        <div class="streaming">
          <div class="streaming-title">Listen on</div>
          <div class="streaming-links">
            <a class="streaming-btn spotify" href="${esc(links.spotifyUrl)}" target="_blank" rel="noopener">Spotify</a>
            <a class="streaming-btn ytm" href="${esc(links.youtubeMusicUrl)}" target="_blank" rel="noopener">YouTube Music</a>
          </div>
          <div id="spotifyEmbed" class="spotify-embed"></div>
        </div>
      </aside>
      <div class="preview-info">
        <button class="preview-artist linklike" data-artist-filter="${esc(a.artist || "")}" title="Show all records by this artist">${esc(a.artist || "Unknown artist")}</button>
        <h2 class="preview-title">${esc(a.title)}</h2>
        <div class="preview-meta">
          <span>${esc(a.year || "?")}</span>
          ${a.format && a.format.length ? `<span>${esc(fmtList(a.format))}</span>` : ""}
          ${a.country ? `<span>${esc(a.country)}</span>` : ""}
        </div>
        <div class="badge-row">${badgesHtml(a.edition)}${colorText ? `<span class="badge badge-color">${colorDiscHtml(a, "inline")} ${esc(colorText)}</span>` : ""}${ownsToo ? `<span class="badge badge-common">✓ You own this too</span>` : ""}</div>
        ${friendWishHtml(a) ? `<div class="play-row">${friendWishHtml(a)}</div>` : ""}
        ${canEdit ? `<div class="play-row">
            <button class="btn btn-primary" data-spin="${esc(a._id)}">▶ Spin it</button>
            <span class="muted play-hint">Puts it on as “now playing” and counts a play.</span>
          </div>
          <div class="play-row crate-row">
            <button class="btn btn-ghost" data-add-to-crate="${esc(a._id)}">🗂 Add to crate</button>
            <span id="albumCrates" class="album-crates">${albumCratesHtml(a._id)}</span>
          </div>` : ""}
        ${a.label && a.label.length ? `<div class="preview-line"><b>Label:</b> ${esc(a.label.join(", "))}</div>` : ""}
        ${a.catno ? `<div class="preview-line"><b>Cat#:</b> ${esc(a.catno)}</div>` : ""}
        ${a.genre && a.genre.length ? `<div class="preview-line"><b>Genre:</b> ${esc(a.genre.join(", "))}</div>` : ""}
        ${a.style && a.style.length ? `<div class="preview-line"><b>Style:</b> ${esc(a.style.join(", "))}</div>` : ""}
        ${a.barcode ? `<div class="preview-line muted"><b>Barcode:</b> ${esc(a.barcode)}</div>` : ""}
        <div class="preview-line muted"><b>Added:</b> ${esc(new Date(a.addedAt).toLocaleDateString())}</div>

        ${canEdit ? `<section class="my-copy" aria-label="My copy">
          <div class="mc-head"><h3>My copy${copies.length > 1 ? ` <small class="muted">(${copies.findIndex((x) => x._id === a._id) + 1} of ${copies.length})</small>` : ""}</h3>
            <div class="mc-actions">
              <button class="btn btn-ghost btn-sm" data-price="${esc(a._id)}">${a.value && a.value.at ? "↻ Update value" : "$ Check value"}</button>
              <button class="btn btn-ghost btn-sm" data-edit-copy>${editingCopy ? "Close" : "✎ Edit"}</button>
            </div></div>
          <div id="myCopyBody">${editingCopy ? myCopyFormHtml(a) : myCopyHtml(a)}</div>
          ${copies.length > 1 ? `<div class="copies-switch">Your copies: ${copies.map((x, i) => `<a href="/album/${encodeURIComponent(x._id)}" data-nav="/album/${encodeURIComponent(x._id)}" class="${x._id === a._id ? "active" : ""}">Copy ${i + 1}${x.condition && x.condition.media ? " · " + esc(x.condition.media) : ""}</a>`).join("")}</div>` : ""}
        </section>` : ""}

        <div id="wikiBlurb" class="wiki-blurb hidden"></div>
        ${tracklistHtml(a.tracklist, { open: true, timers: canEdit })}
        ${creditsHtml(a.credits)}

        ${others.length ? `<section class="more-by">
          <h3 class="section-title">More by ${esc(a.artist)} ${viewingUsername ? `in ${esc(viewingUsername)}'s` : "in your"} library</h3>
          <div class="artist-strip">${others.map((x) => `
            <a class="mini-sleeve" href="${albumHref(x)}" data-nav="${albumHref(x)}" title="${esc(x.title)}">
              <span class="mini-cover skel">${coverImgHtml(x)}${colorDiscHtml(x, "on-mini")}</span>
              <span class="mini-title">${esc(x.title)}</span><span class="mini-year">${esc(x.year || "")}</span></a>`).join("")}</div>
        </section>` : ""}

        ${canEdit && a.artistIds && a.artistIds.length ? `<section class="missing" id="missingBox">
          <h3 class="section-title">Missing from your collection</h3>
          <div id="missingList" class="muted">Looking up ${esc(a.artist)}'s albums on Discogs…</div>
        </section>` : ""}

        ${a.discogsUrl ? `<a class="discogs-link" href="${esc(a.discogsUrl)}" target="_blank" rel="noopener">View on Discogs ↗</a>` : ""}
      </div>
    </div>
    ${canEdit ? `<div class="preview-actions detail-danger">
      <button class="btn btn-ghost" data-add-copy="${esc(a._id)}">＋ Add another copy</button>
      <button class="btn btn-danger" data-remove="${esc(a._id)}">Remove from library</button>
    </div>` : ""}`;

  setupTurntable(box, a);
  enrichSpotify(a);
  loadWikipedia(a);
  applyAccent(a);
  if (canEdit && a.artistIds && a.artistIds.length) loadMissing(a);
  if (editingCopy) bindCopyForm(a);
}

// ---------- My copy: edit + save ----------
function bindCopyForm(a) {
  const f = $("#copyForm");
  if (!f) return;
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(f);
    const body = {
      _id: a._id,
      condition: { media: fd.get("media"), sleeve: fd.get("sleeve") },
      purchase: { date: fd.get("date"), store: fd.get("store"), price: fd.get("price"), currency: String(fd.get("currency") || "USD").toUpperCase() },
      tags: String(fd.get("tags") || "").split(",").map((t) => t.trim()).filter(Boolean),
      notes: fd.get("notes"),
    };
    const btn = f.querySelector("[type=submit]");
    btn.disabled = true;
    const r = await api("/api/library", "PATCH", body);
    btn.disabled = false;
    if (!r.ok) { toast(r.data?.error || "Could not save", true); return; }
    setLibraryData(r.data.library);
    editingCopy = false;
    toast("Saved");
    const fresh = library.find((x) => x._id === a._id);
    if (fresh) renderDetail(fresh);
  });
}

async function checkValue(_id) {
  const a = library.find((x) => x._id === _id);
  if (!a) return;
  const btn = document.querySelector(`[data-price="${CSS.escape(_id)}"]`);
  if (btn) { btn.disabled = true; btn.textContent = "Checking…"; }
  const r = await api(`/api/app/price?id=${encodeURIComponent(a.discogsId)}&currency=${encodeURIComponent((a.purchase && a.purchase.currency) || "USD")}`);
  if (!r.ok) {
    toast(r.data?.error || "Could not get a price", true);
    if (btn) { btn.disabled = false; btn.textContent = "$ Check value"; }
    return;
  }
  const value = { lowest: r.data.lowest, numForSale: r.data.numForSale, at: r.data.at };
  const s = await api("/api/library", "PATCH", { _id, value });
  if (s.ok) setLibraryData(s.data.library);
  const fresh = library.find((x) => x._id === _id);
  if (fresh && detailAlbumId === _id) renderDetail(fresh);
  toast(r.data.lowest ? `Lowest listed: ${fmtMoney(r.data.lowest.value, r.data.lowest.currency)} (${plural(r.data.numForSale, "copy", "copies")} for sale)` : "No copies for sale on Discogs right now");
}

// ---------- Plays + now playing ----------
async function spinRecord(_id) {
  const r = await api("/api/app/profile", "PATCH", { nowPlaying: { _id } });
  if (!r.ok) { toast(r.data?.error || "Could not update", true); return; }
  profile.nowPlaying = r.data.nowPlaying;
  if (r.data.library) setLibraryData(r.data.library);
  renderNowPlaying();
  const a = library.find((x) => x._id === _id);
  toast(`Now playing: ${a ? a.title : "record"}`);
  if (currentRoute.page === "album" && detailAlbumId === _id && a) renderDetail(a);
  else if (currentRoute.page === "library") renderLibrary(false);
}

async function stopPlaying() {
  const r = await api("/api/app/profile", "PATCH", { nowPlaying: null });
  if (r.ok) { profile.nowPlaying = null; renderNowPlaying(); }
}

// ---------- Side timer ----------
let sideTimer = null;

function startSideTimer(a, sideIndex) {
  const side = tracklistSides(a.tracklist)[sideIndex];
  if (!side || !side.seconds) return;
  stopSideTimer();
  const end = Date.now() + side.seconds * 1000;
  const box = $("#sideTimer");
  const tick = () => {
    const left = Math.max(0, (end - Date.now()) / 1000);
    box.innerHTML = `<span class="st-disc" aria-hidden="true"></span>
      <span><b>Side ${esc(side.name)}</b> · ${esc(a.title)}<br><small>${fmtDuration(left)} left</small></span>
      <button class="st-stop" aria-label="Stop timer">■</button>`;
    box.querySelector(".st-stop").onclick = stopSideTimer;
    if (left <= 0) {
      stopSideTimer();
      toast(`Side ${side.name} is done — time to flip the record!`);
      if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
    }
  };
  box.classList.remove("hidden");
  tick();
  sideTimer = setInterval(tick, 1000);
}

function stopSideTimer() {
  clearInterval(sideTimer);
  sideTimer = null;
  $("#sideTimer").classList.add("hidden");
}

// ---------- Missing albums (artist discography on Discogs) ----------
async function loadMissing(a) {
  const listEl = $("#missingList");
  const artistId = a.artistIds[0];
  let data = discographyCache.get(artistId);
  if (!data) {
    const r = await api(`/api/app/discography?artistId=${encodeURIComponent(artistId)}`);
    if (!r.ok) { if (listEl) listEl.textContent = r.data?.error || "Couldn't load the discography."; return; }
    data = r.data.releases || [];
    discographyCache.set(artistId, data);
  }
  if (detailAlbumId !== a._id || !$("#missingList")) return;
  const ownedMasters = new Set(ownLibrary.map((x) => Number(x.masterId)).filter(Boolean));
  const ownedTitles = new Set(ownLibrary.filter((x) => x.artist === a.artist).map((x) => sortKeyName(x.title)));
  const wishedMasters = new Set(wishlist.map((w) => Number(w.masterId)).filter(Boolean));
  const missing = data.filter((m) => !ownedMasters.has(Number(m.masterId)) && !ownedTitles.has(sortKeyName(m.title)));
  if (!missing.length) { $("#missingList").innerHTML = `You have everything ${esc(a.artist)} released as main artist on Discogs. 🎉`; return; }
  $("#missingList").outerHTML = `<div class="missing-list">${missing.map((m) => `
    <div class="missing-item">
      <span class="mini-cover">${m.thumb ? `<img src="${esc(m.thumb)}" alt="" loading="lazy" onload="this.classList.add('loaded')">` : placeholderHtml({ title: m.title, artist: a.artist })}</span>
      <span class="mi-text"><b>${esc(m.title)}</b><small class="muted">${esc(m.year || "")}</small></span>
      ${wishedMasters.has(Number(m.masterId))
        ? `<span class="muted mi-on">♡ On wishlist</span>`
        : `<button class="btn btn-ghost btn-sm" data-wish-master="${esc(m.masterId)}" data-title="${esc(m.title)}" data-year="${esc(m.year || "")}" data-thumb="${esc(m.thumb || "")}" data-artist="${esc(a.artist)}">♡ Want it</button>`}
    </div>`).join("")}</div>`;
}

// ---------- Wikipedia ----------
function renderWiki(box, wiki) {
  box.classList.remove("hidden");
  box.innerHTML = `
    <div class="wiki-label">About this album</div>
    <p class="wiki-text">${esc(wiki.extract)}</p>
    ${wiki.url ? `<a class="wiki-source" href="${esc(wiki.url)}" target="_blank" rel="noopener">Source: Wikipedia ↗</a>` : ""}`;
}

async function loadWikipedia(a) {
  const box = document.getElementById("wikiBlurb");
  if (!box) return;
  if (a.wiki) { renderWiki(box, a.wiki); return; }
  const q = [a.artist, a.title].filter(Boolean).join(" ").trim();
  if (!q) return;
  box.classList.remove("hidden");
  box.innerHTML = `<div class="wiki-loading">Loading description…</div>`;
  const r = await api(`/api/wikipedia?title=${encodeURIComponent(a.title || "")}&artist=${encodeURIComponent(a.artist || "")}`);
  if (document.getElementById("wikiBlurb") !== box) return;
  if (r.ok && r.data && r.data.extract) {
    a.wiki = { title: r.data.title, extract: r.data.extract, url: r.data.url };
    renderWiki(box, a.wiki);
  } else {
    box.classList.add("hidden");
  }
}

// ---------- Remove (confirm + undo) / extra copy ----------
async function removeAlbum(_id) {
  const a = library.find((x) => x._id === _id);
  if (!a) return;
  const ok = await confirmDialog({
    title: `Remove “${a.title}”?`,
    text: "It will be taken out of your library, including your notes, condition and play count for this copy. It stays in your Discogs collection.",
    ok: "Remove",
  });
  if (!ok) return;
  const r = await api(`/api/library?id=${encodeURIComponent(_id)}`, "DELETE");
  if (!r.ok) { toast(r.data?.error || "Could not remove", true); return; }
  setLibraryData(r.data.library);
  const removed = r.data.removed || a;
  navigate("/", { replace: true });
  toast(`Removed “${removed.title}”`, false, {
    label: "Undo",
    onClick: async () => {
      const back = { ...removed, restored: true, allowDuplicate: true };
      delete back.searchText;
      const u = await api("/api/library", "POST", back);
      if (u.ok) {
        setLibraryData(u.data.library);
        toast(`Restored “${removed.title}”`);
        if (currentRoute.page === "library") renderLibrary(false);
      } else {
        toast(u.data?.error || "Could not restore", true);
      }
    },
  });
}

async function addAnotherCopy(_id) {
  const a = library.find((x) => x._id === _id);
  if (!a) return;
  const copy = { ...a, _id: uid(), addedAt: new Date().toISOString(), allowDuplicate: true };
  for (const k of ["searchText", "plays", "lastPlayedAt", "condition", "purchase", "notes", "tags", "value", "wiki", "spotifyId", "spotifyUrl"]) delete copy[k];
  const r = await api("/api/library", "POST", copy);
  if (!r.ok) { toast(r.data?.error || "Could not add the copy", true); return; }
  setLibraryData(r.data.library);
  toast("Added another copy — set its condition below");
  editingCopy = true;
  navigate(`/album/${encodeURIComponent(copy._id)}`);
}

// Delegated clicks inside the detail page.
function onDetailClick(e) {
  const t = e.target.closest("[data-add-to-crate],[data-spin],[data-price],[data-edit-copy],[data-cancel-edit],[data-remove],[data-add-copy],[data-side],[data-wish-master],[data-artist-filter],[data-tag],[data-wish-friend]");
  if (!t) return;
  const a = library.find((x) => x._id === detailAlbumId);
  if (t.dataset.addToCrate) return openCratePicker([t.dataset.addToCrate]);
  if (t.dataset.spin) return spinRecord(t.dataset.spin);
  if (t.dataset.wishFriend) return addFriendAlbumToWishlist(t.dataset.wishFriend);
  if (t.dataset.price) return checkValue(t.dataset.price);
  if (t.hasAttribute("data-edit-copy") || t.hasAttribute("data-cancel-edit")) {
    editingCopy = t.hasAttribute("data-edit-copy") ? !editingCopy : false;
    if (a) renderDetail(a);
    return;
  }
  if (t.dataset.remove) return removeAlbum(t.dataset.remove);
  if (t.dataset.addCopy) return addAnotherCopy(t.dataset.addCopy);
  if (t.dataset.side && a) return startSideTimer(a, Number(t.dataset.side));
  if (t.dataset.wishMaster) {
    return addToWishlist({ masterId: Number(t.dataset.wishMaster), title: t.dataset.title, artist: t.dataset.artist, year: t.dataset.year, cover: t.dataset.thumb })
      .then((ok) => { if (ok) { t.outerHTML = `<span class="muted mi-on">♡ On wishlist</span>`; } });
  }
  if (t.dataset.artistFilter !== undefined || t.dataset.tag) {
    clearFilters();
    if (t.dataset.tag) activeFilters.tags.add(t.dataset.tag.toLowerCase());
    else $("#libSearch").value = t.dataset.artistFilter;
    viewMode = "grid";
    PREF.set("view", "grid");
    $$(".view-toggle .vt").forEach((b) => b.classList.toggle("active", b.dataset.view === "grid"));
    navigate(libBase() || "/");
  }
}
