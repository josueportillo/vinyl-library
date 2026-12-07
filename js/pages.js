"use strict";
// Stats, wishlist, friends, Discogs, share & privacy, enrichment, exports.

// ---------- Chart helpers (single-series, one hue, values at the tips) ----------
let chartSeq = 0;

function chartCard(title, subtitle, bodyHtml, tableRows, tableHead) {
  const id = "ch" + (++chartSeq);
  const table = `<table class="chart-table hidden" id="${id}-t"><thead><tr><th>${esc(tableHead[0])}</th><th class="num">${esc(tableHead[1])}</th></tr></thead><tbody>${tableRows.map(([l, v]) => `<tr><td>${esc(l)}</td><td class="num">${esc(v)}</td></tr>`).join("")}</tbody></table>`;
  return `<figure class="chart-card">
    <figcaption><span><b>${esc(title)}</b>${subtitle ? `<small>${esc(subtitle)}</small>` : ""}</span>
      <button class="chart-toggle" data-table="${id}" aria-pressed="false">Table</button></figcaption>
    <div class="chart-body" id="${id}-c">${bodyHtml}</div>${table}</figure>`;
}

// Ranked horizontal bars. rows: [{ label, value, tip, filter? }]
function hbars(rows) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return `<div class="hbars" role="list">${rows.map((r) => `
    <div class="hbar ${r.filter ? "clickable" : ""}" role="listitem" data-tip="${esc(r.tip || `${r.label}: ${r.value}`)}" ${r.filter ? `data-stat-filter="${esc(r.filter[0])}" data-stat-val="${esc(r.filter[1])}"` : ""}>
      <span class="hb-label" title="${esc(r.label)}">${esc(r.label)}</span>
      <span class="hb-track"><span class="hb-bar" style="width:${(r.value / max) * 100}%"></span><span class="hb-val">${esc(r.display != null ? r.display : r.value)}</span></span>
    </div>`).join("")}</div>`;
}

// Columns in natural order. rows: [{ label, value, tip, short? }]
function columns(rows, { showValues = true, labelEvery = 1 } = {}) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  const top = niceMax(max);
  return `<div class="cols-wrap">
    <div class="cols-axis"><span>${top}</span><span>${Math.round(top / 2)}</span><span>0</span></div>
    <div class="cols" style="--n:${rows.length}">${rows.map((r, i) => `
      <div class="col" data-tip="${esc(r.tip || `${r.label}: ${r.value}`)}">
        <span class="col-bar-area"><span class="col-bar" style="height:${(r.value / top) * 100}%">${showValues && r.value ? `<span class="col-val">${r.value}</span>` : ""}</span></span>
        <span class="col-label">${i % labelEvery === 0 ? esc(r.short || r.label) : ""}</span>
      </div>`).join("")}</div></div>`;
}

function niceMax(v) {
  if (v <= 5) return 5;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return v;
}

function statTile(label, value, sub, extra = "") {
  return `<div class="stat-tile"><div class="st-label">${esc(label)}</div><div class="st-value">${value}</div>${sub ? `<div class="st-sub">${sub}</div>` : ""}${extra}</div>`;
}

function topCounts(list, fn, n) {
  const m = new Map();
  list.forEach((a) => {
    const vals = [...new Set((fn(a) || []).filter(Boolean).map((v) => String(v).trim()))];
    vals.forEach((v) => m.set(v, (m.get(v) || 0) + 1));
  });
  return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, n);
}

// ---------- Stats page ----------
function renderStats() {
  const owner = canEditMode();
  const L = library;
  $("#statsTitle").textContent = viewingUsername ? `${viewingUsername}'s collection in numbers` : "Your collection in numbers";
  const box = $("#statsBox");
  if (!L.length) {
    box.innerHTML = `<div class="empty"><div class="empty-icon">📊</div><h2>No records yet</h2><p>Stats appear once there are records in the library.</p></div>`;
    return;
  }
  chartSeq = 0;
  const artists = new Set(L.map((a) => a.artist).filter(Boolean));
  const labels = new Set(L.flatMap((a) => (a.label || []).slice(0, 1)).filter(Boolean));
  const withColorData = L.filter((a) => a.enrichedAt || (a.color && a.color.length));
  const colored = L.filter(isColoredVinyl);
  const plays = L.reduce((s, a) => s + (a.plays || 0), 0);
  const priced = L.filter((a) => a.value && a.value.lowest);
  const valueByCur = {};
  priced.forEach((a) => { const c = a.value.lowest.currency || "USD"; valueByCur[c] = (valueByCur[c] || 0) + a.value.lowest.value; });
  const spentByCur = {};
  L.forEach((a) => { const p = a.purchase; if (p && p.price !== "" && p.price != null) { const c = p.currency || "USD"; spentByCur[c] = (spentByCur[c] || 0) + Number(p.price); } });
  const money = (obj) => Object.entries(obj).sort((a, b) => b[1] - a[1]).map(([c, v]) => fmtMoney(v, c)).join(" + ") || "—";
  const years = L.map((a) => Number(a.year)).filter((y) => y > 1000);
  const oldest = years.length ? Math.min(...years) : null;

  const tiles = [
    statTile("Records", L.length.toLocaleString(), `${plural(artists.size, "artist")} · ${plural(labels.size, "label")}`),
    statTile("Colored vinyl", colored.length.toLocaleString(),
      withColorData.length < L.length ? `Color known for ${withColorData.length} of ${L.length}${owner ? ` · <button class="linklike" data-action="enrich">fill in</button>` : ""}` : `${Math.round((colored.length / L.length) * 100)}% of the collection`),
    statTile("Oldest pressing", oldest ? String(oldest) : "—", years.length ? `Newest ${Math.max(...years)}` : ""),
  ];
  if (owner) {
    tiles.push(statTile("Plays logged", plays.toLocaleString(), `${L.filter((a) => a.plays).length} records played`));
    tiles.push(statTile("Estimated value", priced.length ? money(valueByCur) : "—",
      priced.length ? `Lowest Discogs listings · ${priced.length} of ${L.length} priced` : "Not checked yet",
      `<button class="btn btn-ghost btn-sm" id="btnPriceAll">${priced.length ? "↻ Update prices" : "$ Check prices"}</button><div id="priceProgress" class="st-sub"></div>`));
    if (Object.keys(spentByCur).length) tiles.push(statTile("Spent", money(spentByCur), `On ${L.filter((a) => a.purchase && a.purchase.price !== "" && a.purchase.price != null).length} records with a price`));
  }

  // Decades (natural order)
  const decadeMap = new Map();
  L.forEach((a) => { const d = decadeOf(a); if (d) decadeMap.set(d, (decadeMap.get(d) || 0) + 1); });
  const decades = [...decadeMap.entries()].sort((a, b) => a[0].localeCompare(b[0]));

  // Added per month, last 24 months
  const months = [];
  const now = new Date();
  for (let i = 23; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    months.push({ key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`, d, value: 0 });
  }
  const mIndex = new Map(months.map((m) => [m.key, m]));
  L.forEach((a) => { const k = String(a.addedAt || "").slice(0, 7); if (mIndex.has(k)) mIndex.get(k).value++; });

  const genres = topCounts(L, (a) => a.genre, 8);
  const styles = topCounts(L, (a) => a.style, 10);
  const topArtists = topCounts(L, (a) => [a.artist], 10);
  const topLabels = topCounts(L, (a) => (a.label || []).slice(0, 1), 10);
  const countries = topCounts(L, (a) => [a.country], 8);
  const conds = CONDITION_ORDER.map((c) => [c, L.filter((a) => a.condition && a.condition.media === c).length]).filter(([, n]) => n);

  const charts = [];
  if (decades.length) {
    charts.push(chartCard("Records by decade", "Year of the pressing", columns(decades.map(([d, n]) => ({ label: d, short: d.replace(/^(\d\d)(\d\d)s$/, "’$2s"), value: n, tip: `${d}: ${plural(n, "record")}` }))), decades, ["Decade", "Records"]));
  }
  charts.push(chartCard("Added to the collection", "Records per month, last 24 months",
    columns(months.map((m) => ({ label: m.d.toLocaleDateString(undefined, { month: "short", year: "numeric" }), short: m.d.toLocaleDateString(undefined, { month: "short" }), value: m.value })), { showValues: false, labelEvery: 3 }),
    months.map((m) => [m.d.toLocaleDateString(undefined, { month: "short", year: "numeric" }), m.value]), ["Month", "Records added"]));
  const barChart = (title, sub, rows, key, head) => chartCard(title, sub,
    hbars(rows.map(([l, n]) => ({ label: l, value: n, tip: `${l}: ${plural(n, "record")}`, filter: key ? [key, l] : null }))), rows, head);
  if (genres.length) charts.push(barChart("Top genres", "Click a bar to see those records", genres, "genre", ["Genre", "Records"]));
  if (styles.length) charts.push(barChart("Top styles", "", styles, "style", ["Style", "Records"]));
  if (topArtists.length) charts.push(barChart("Most collected artists", "", topArtists, "artist", ["Artist", "Records"]));
  if (topLabels.length) charts.push(barChart("Top labels", "", topLabels, "label", ["Label", "Records"]));
  if (countries.length > 1) charts.push(barChart("Pressed in", "Country of release", countries, "country", ["Country", "Records"]));
  if (conds.length) charts.push(barChart("Condition of the records", "Media grade", conds, "condition", ["Grade", "Records"]));

  let lists = "";
  if (owner) {
    const most = L.filter((a) => a.plays).sort((a, b) => b.plays - a.plays).slice(0, 5);
    const stale = L.filter((a) => !a.lastPlayedAt || Date.now() - Date.parse(a.lastPlayedAt) > 180 * 86400000)
      .sort((a, b) => String(a.lastPlayedAt || "").localeCompare(String(b.lastPlayedAt || "")) || Math.random() - 0.5).slice(0, 6);
    const row = (a, right) => `<a class="stat-row" href="/album/${encodeURIComponent(a._id)}" data-nav="/album/${encodeURIComponent(a._id)}">
      <span class="mini-cover">${coverImgHtml(a)}</span><span class="sr-text"><b>${esc(a.title)}</b><small>${esc(a.artist)}</small></span><span class="sr-right">${right}</span></a>`;
    lists = `<div class="stat-lists">
      <section class="chart-card"><figcaption><span><b>Most played</b></span></figcaption>
        ${most.length ? most.map((a) => row(a, plural(a.plays, "play"))).join("") : `<p class="muted">Use “▶ Spin it” on a record to start counting plays.</p>`}</section>
      <section class="chart-card"><figcaption><span><b>Haven't played in a while</b><small>Never, or not in 6 months</small></span></figcaption>
        ${stale.map((a) => row(a, a.lastPlayedAt ? timeAgo(a.lastPlayedAt) : "never")).join("")}</section>
    </div>`;
  }

  box.innerHTML = `<div class="stat-tiles">${tiles.join("")}</div>${lists}<div class="charts">${charts.join("")}</div>`;
}

// Global hover tooltip for chart marks.
function setupChartTooltip() {
  const tip = document.createElement("div");
  tip.className = "chart-tip";
  document.body.appendChild(tip);
  document.addEventListener("pointermove", (e) => {
    const t = e.target.closest && e.target.closest("[data-tip]");
    if (!t || !t.closest("#statsBox")) { tip.classList.remove("show"); return; }
    tip.textContent = t.dataset.tip;
    tip.classList.add("show");
    const x = Math.min(window.innerWidth - tip.offsetWidth - 8, e.clientX + 14);
    tip.style.transform = `translate(${x}px, ${e.clientY + 16}px)`;
  });
}

function onStatsClick(e) {
  const tg = e.target.closest("[data-table]");
  if (tg) {
    const id = tg.dataset.table;
    const showTable = tg.getAttribute("aria-pressed") !== "true";
    tg.setAttribute("aria-pressed", showTable);
    tg.textContent = showTable ? "Chart" : "Table";
    $(`#${id}-t`).classList.toggle("hidden", !showTable);
    $(`#${id}-c`).classList.toggle("hidden", showTable);
    return;
  }
  const f = e.target.closest("[data-stat-filter]");
  if (f) {
    clearFilters();
    const key = f.dataset.statFilter, val = f.dataset.statVal;
    if (key === "artist" || key === "label") $("#libSearch").value = val;
    else activeFilters[key].add(val.toLowerCase());
    viewMode = "grid";
    PREF.set("view", "grid");
    $$(".view-toggle .vt").forEach((b) => b.classList.toggle("active", b.dataset.view === "grid"));
    navigate(libBase() || "/");
    return;
  }
  if (e.target.closest("#btnPriceAll")) priceAll();
}

let pricing = false;
async function priceAll() {
  if (pricing) { pricing = false; return; }
  const todo = library.filter((a) => a.discogsId && (!a.value || !a.value.at || Date.now() - Date.parse(a.value.at) > 7 * 86400000));
  if (!todo.length) { toast("All prices were checked in the last week."); return; }
  pricing = true;
  const btn = $("#btnPriceAll");
  if (btn) btn.textContent = "Stop";
  let done = 0, batch = [];
  const flush = async () => {
    if (!batch.length) return;
    const r = await api("/api/library", "PATCH", { updates: batch });
    batch = [];
    if (r.ok) setLibraryData(r.data.library);
  };
  for (const a of todo) {
    if (!pricing) break;
    const r = await api(`/api/app/price?id=${encodeURIComponent(a.discogsId)}&currency=${encodeURIComponent((a.purchase && a.purchase.currency) || "USD")}`);
    if (r.status === 429) { await new Promise((res) => setTimeout(res, 30000)); continue; }
    if (r.ok) batch.push({ _id: a._id, value: { lowest: r.data.lowest, numForSale: r.data.numForSale, at: r.data.at } });
    done++;
    const p = $("#priceProgress");
    if (p) p.textContent = `Checked ${done} of ${todo.length}…`;
    if (batch.length >= 10) await flush();
    await new Promise((res) => setTimeout(res, 1100));
  }
  await flush();
  pricing = false;
  if (currentRoute.page === "stats") renderStats();
  toast(`Checked prices for ${plural(done, "record")}`);
}

// ---------- Wishlist page ----------
async function renderWishlistPage() {
  const box = $("#wishlistBox");
  box.innerHTML = `<div class="loading">Loading…</div>`;
  await loadWishlist(true);
  if (!wishlist.length) {
    box.innerHTML = `<div class="empty"><div class="empty-icon">♡</div><h2>Nothing on your wishlist yet</h2>
      <p>Search above, tap “♡ Want it” on an artist's missing albums, or add records from Crate Digger.</p></div>`;
    return;
  }
  box.innerHTML = wishlist.map((w) => {
    const owned = ownershipNote(w.discogsId, w.masterId);
    return `<div class="wish-item" data-wid="${esc(w.id)}">
      <span class="wish-cover">${w.cover ? `<img src="${esc(w.cover)}" alt="" loading="lazy" onload="this.classList.add('loaded')">` : placeholderHtml(w)}</span>
      <div class="wish-text">
        <div class="preview-artist">${esc(w.artist || "")}</div>
        <div class="wish-title">${esc(w.title)}${w.year ? ` <small class="muted">${esc(w.year)}</small>` : ""}</div>
        ${owned ? `<div class="result-owned ${owned.kind}">✓ ${esc(owned.text)}</div>` : ""}
        <textarea class="wish-note" rows="1" maxlength="500" placeholder="Add a note (max price, preferred pressing…)" data-wnote="${esc(w.id)}">${esc(w.note || "")}</textarea>
      </div>
      <div class="wish-actions">
        <button class="btn btn-primary btn-sm" data-wfind="${esc(w.id)}">Find pressings</button>
        <button class="btn btn-ghost btn-sm" data-wremove="${esc(w.id)}" aria-label="Remove from wishlist">Remove</button>
      </div>
    </div>`;
  }).join("");
}

async function onWishlistClick(e) {
  const f = e.target.closest("[data-wfind]");
  if (f) {
    const w = wishlist.find((x) => x.id === f.dataset.wfind);
    if (w) { navigate("/scan", { replace: false }).then(() => { stopScanner(); lookupText([w.artist, w.title].filter(Boolean).join(" "), "/wishlist"); }); }
    return;
  }
  const rm = e.target.closest("[data-wremove]");
  if (rm) {
    const w = wishlist.find((x) => x.id === rm.dataset.wremove);
    const r = await api(`/api/app/wishlist?id=${encodeURIComponent(rm.dataset.wremove)}`, "DELETE");
    if (r.ok) {
      wishlist = r.data.wishlist || [];
      renderWishlistPage();
      if (w) toast(`Removed “${w.title}” from your wishlist`, false, { label: "Undo", onClick: () => addToWishlist(w).then(() => renderWishlistPage()) });
    }
  }
}

function onWishlistNote(e) {
  const t = e.target.closest("[data-wnote]");
  if (!t) return;
  api("/api/app/wishlist", "PATCH", { id: t.dataset.wnote, note: t.value }).then((r) => {
    if (r.ok) { wishlist = r.data.wishlist || wishlist; toast("Note saved"); }
  });
}

// ---------- Friends page ----------
async function renderFriendsPage() {
  const [fr, feed] = await Promise.all([api("/api/friends"), api("/api/friends?feed=1")]);
  const friends = (fr.ok && fr.data.friends) || [];
  const list = $("#friendsList");
  list.innerHTML = friends.length ? friends.map((f) => `
    <div class="friend-item">
      <a class="friend-name" href="/u/${encodeURIComponent(f)}" data-nav="/u/${encodeURIComponent(f)}">@${esc(f)}</a>
      <span class="friend-actions">
        <a class="btn btn-ghost btn-sm" href="/u/${encodeURIComponent(f)}" data-nav="/u/${encodeURIComponent(f)}">View</a>
        <button class="btn btn-ghost btn-sm" data-unfriend="${esc(f)}" aria-label="Remove ${esc(f)}">✕</button>
      </span>
    </div>`).join("") : `<div class="muted friend-empty">No friends yet. Add one by username above.</div>`;

  const events = (feed.ok && feed.data.events) || [];
  const fl = $("#feedList");
  if (!events.length) {
    fl.innerHTML = `<div class="muted friend-empty">${friends.length ? "Nothing new from your friends yet." : "Add friends to see what they're adding and playing."}</div>`;
    return;
  }
  fl.innerHTML = events.map((ev) => {
    const u = `<a href="/u/${encodeURIComponent(ev.username)}" data-nav="/u/${encodeURIComponent(ev.username)}">@${esc(ev.username)}</a>`;
    const al = ev.album;
    const alLink = al ? `<a href="/u/${encodeURIComponent(ev.username)}/album/${encodeURIComponent(al._id)}" data-nav="/u/${encodeURIComponent(ev.username)}/album/${encodeURIComponent(al._id)}"><i>${esc(al.title)}</i></a>${al.artist ? ` by ${esc(al.artist)}` : ""}` : "";
    let text = "";
    if (ev.type === "added") text = `${u} added ${alLink}`;
    else if (ev.type === "now_playing") text = ev.live ? `${u} is playing ${alLink} <span class="live">● live</span>` : `${u} played ${alLink}`;
    else if (ev.type === "imported") text = `${u} imported ${plural(ev.count || 0, "record")} from Discogs`;
    else return "";
    const own = al && ownsRelease(al.discogsId).length ? `<span class="badge badge-common">✓ you own it</span>` : "";
    return `<div class="feed-item">
      <span class="mini-cover">${al && al.cover ? `<img src="${esc(al.cover)}" alt="" loading="lazy" onload="this.classList.add('loaded')">` : `<span class="cover-placeholder">♪</span>`}</span>
      <span class="feed-text"><span>${text}</span>${own}<small class="muted">${esc(timeAgo(ev.at))}</small></span>
    </div>`;
  }).join("");
}

async function addFriend() {
  const v = $("#friendInput").value.trim();
  if (!v) return;
  const r = await api("/api/friends", "POST", { username: v });
  if (r.ok) { $("#friendInput").value = ""; toast(`Added @${v.toLowerCase()}`); renderFriendsPage(); }
  else toast(r.data?.error || "Could not add friend", true);
}

async function onFriendsClick(e) {
  const t = e.target.closest("[data-unfriend]");
  if (!t) return;
  const ok = await confirmDialog({ title: `Remove @${t.dataset.unfriend}?`, text: "You'll stop seeing their activity. You can add them again any time.", ok: "Remove" });
  if (!ok) return;
  const r = await api(`/api/friends?username=${encodeURIComponent(t.dataset.unfriend)}`, "DELETE");
  if (r.ok) renderFriendsPage();
  else toast(r.data?.error || "Could not remove friend", true);
}

function browseUser() {
  const v = $("#browseInput").value.trim().toLowerCase();
  if (v) navigate(`/u/${encodeURIComponent(v)}`);
}

// ---------- Discogs modal ----------
async function openDiscogs() {
  openModal("#discogsModal");
  $("#discogsResult").textContent = "";
  const [r, oa] = await Promise.all([api("/api/discogs"), api("/api/discogs-oauth/status")]);
  renderDiscogsState((r.ok && r.data.discogsUsername) || null);
  renderOauthState(oa.ok ? oa.data : { configured: false, connected: false, discogsUsername: null });
}

function renderOauthState(s) {
  const connected = !!(s && s.connected);
  const configured = !!(s && s.configured);
  $("#discogsOauthStatus").textContent = connected
    ? `Connected as ${(s && s.discogsUsername) || "your Discogs account"}`
    : (configured ? "Not connected." : "Discogs account connection isn't set up on this server.");
  $("#btnDiscogsConnect").classList.toggle("hidden", connected || !configured);
  $("#btnDiscogsDisconnect").classList.toggle("hidden", !connected);
}

async function discogsDisconnect() {
  const r = await api("/api/discogs-oauth/disconnect", "POST");
  if (r.ok) {
    renderOauthState({ configured: true, connected: false, discogsUsername: null });
    renderDiscogsState(null);
    toast("Disconnected from Discogs.");
  } else {
    toast(r.data?.error || "Could not disconnect", true);
  }
}

function renderDiscogsState(du) {
  $("#discogsStatus").textContent = du
    ? `Linked to Discogs user: ${du}`
    : "Not linked yet. Paste your Discogs collection link (or username) below to import.";
  $("#discogsInput").value = du || "";
  $("#btnDiscogsImport").classList.toggle("hidden", !!du);
  $("#btnDiscogsResync").classList.toggle("hidden", !du);
  $("#btnDiscogsForget").classList.toggle("hidden", !du);
}

async function discogsImport() {
  const url = $("#discogsInput").value.trim();
  if (!url) { toast("Enter a Discogs link or username.", true); return; }
  const btn = $("#btnDiscogsResync").classList.contains("hidden") ? $("#btnDiscogsImport") : $("#btnDiscogsResync");
  const old = btn.textContent;
  btn.textContent = "Working…";
  btn.disabled = true;
  $("#discogsResult").textContent = "Fetching your Discogs collection…";
  const r = await api("/api/discogs", "POST", { url });
  btn.textContent = old;
  btn.disabled = false;
  if (!r.ok) { $("#discogsResult").textContent = r.data?.error || "Import failed."; return; }
  const { added, skipped, total, discogsUsername } = r.data;
  $("#discogsResult").textContent = `Done — added ${added}, skipped ${skipped} (already in your library). Library now has ${total} records.` +
    (added ? " Use “Fill in missing details” in the account menu to get tracklists, colors and barcodes for the new records." : "");
  renderDiscogsState(discogsUsername);
  await loadOwnLibrary(true);
  if (currentRoute.page === "library") renderLibrary();
  toast(`Imported ${plural(added, "record")}`);
}

async function discogsForget() {
  const r = await api("/api/discogs", "DELETE");
  if (r.ok) {
    toast("Forgot the Discogs link.");
    renderDiscogsState(null);
    $("#discogsResult").textContent = "";
  } else {
    toast(r.data?.error || "Could not forget link", true);
  }
}

// ---------- Share & privacy ----------
async function openShare() {
  if (!currentUser) return;
  $("#shareUrl").value = `${window.location.origin}/u/${currentUser.username}`;
  $$('input[name="privacy"]').forEach((r) => { r.checked = r.value === profile.privacy; });
  openModal("#shareModal");
}

async function setPrivacy(value) {
  const r = await api("/api/app/profile", "PATCH", { privacy: value });
  if (r.ok) {
    profile.privacy = r.data.privacy;
    toast(value === "public" ? "Anyone with your link can see your library" : value === "friends" ? "Only your friends can see your library" : "Your library is now private");
  } else {
    toast(r.data?.error || "Could not change privacy", true);
    $$('input[name="privacy"]').forEach((x) => { x.checked = x.value === profile.privacy; });
  }
}

async function copyShare() {
  const url = $("#shareUrl").value;
  try {
    if (navigator.share && /Mobi/i.test(navigator.userAgent)) {
      await navigator.share({ title: `${currentUser.username}'s vinyl library`, url });
      return;
    }
    await navigator.clipboard.writeText(url);
    toast(profile.privacy === "private" ? "Link copied — note your library is private" : "Link copied to clipboard");
  } catch (e) {
    $("#shareUrl").select();
    toast("Select the link and copy it manually", true);
  }
}

// ---------- Fill in missing details ----------
let enriching = false;

function openEnrich() {
  const todo = ownLibrary.filter(needsEnrichment);
  $("#enrichIntro").textContent = todo.length
    ? `${plural(todo.length, "record")} only have basic details (usually from a Discogs import). This fetches each one's tracklist, credits, photos, barcode and vinyl color from Discogs. It takes about a second per record; you can keep using the app.`
    : "Every record already has full details. 🎉";
  $("#enrichBar").style.width = "0%";
  $("#enrichStatus").textContent = "";
  $("#btnEnrichStart").classList.toggle("hidden", !todo.length || enriching);
  $("#btnEnrichStop").classList.toggle("hidden", !enriching);
  openModal("#enrichModal");
}

async function runEnrich() {
  const todo = ownLibrary.filter(needsEnrichment);
  if (!todo.length) return;
  enriching = true;
  $("#btnEnrichStart").classList.add("hidden");
  $("#btnEnrichStop").classList.remove("hidden");
  let done = 0, failed = 0, batch = [];
  const flush = async () => {
    if (!batch.length) return;
    const r = await api("/api/library", "PATCH", { updates: batch });
    batch = [];
    if (r.ok && !viewingUsername) setLibraryData(r.data.library);
  };
  for (const a of todo) {
    if (!enriching) break;
    const r = await api(`/api/release?id=${encodeURIComponent(a.discogsId)}`);
    if (r.status === 429) {
      $("#enrichStatus").textContent = "Discogs asked us to slow down — pausing 30 seconds…";
      await new Promise((res) => setTimeout(res, 30000));
      continue;
    }
    if (r.ok) batch.push({ _id: a._id, ...enrichFields(a, r.data) });
    else failed++;
    done++;
    $("#enrichBar").style.width = `${Math.round((done / todo.length) * 100)}%`;
    $("#enrichStatus").textContent = `${done} of ${todo.length} done${failed ? ` · ${failed} couldn't be loaded` : ""}`;
    if (batch.length >= 8) await flush();
    await new Promise((res) => setTimeout(res, 1100));
  }
  await flush();
  const stopped = !enriching;
  enriching = false;
  $("#btnEnrichStop").classList.add("hidden");
  $("#enrichStatus").textContent = `${stopped ? "Stopped" : "Finished"} — updated ${plural(done - failed, "record")}${failed ? `, ${failed} failed` : ""}.`;
  if (currentRoute.page === "library") renderLibrary(false);
  if (currentRoute.page === "stats") renderStats();
  toast(`Filled in details for ${plural(done - failed, "record")}`);
}

// ---------- Exports ----------
function csvCell(v) {
  let s = String(v == null ? "" : v);
  // Keep spreadsheet apps from treating cell text as a formula.
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function download(name, text, type) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function exportCsv() {
  const head = ["Artist", "Title", "Year", "Label", "Catalog #", "Country", "Format", "Vinyl color", "Edition", "Barcode",
    "Discogs release ID", "Discogs URL", "Record condition", "Sleeve condition", "Plays", "Last played",
    "Purchase date", "Store", "Price paid", "Currency", "Lowest listed price", "Price currency", "Price checked", "Tags", "Notes", "Added"];
  const rows = ownLibrary.slice().sort(compareAlbums("artist_asc")).map((a) => [
    a.artist, a.title, a.year, (a.label || []).join("; "), a.catno, a.country, (a.format || []).join("; "), (a.color || []).join("; "),
    (a.edition || []).join("; "), a.barcode, a.discogsId, a.discogsUrl, a.condition.media, a.condition.sleeve, a.plays || 0,
    a.lastPlayedAt ? a.lastPlayedAt.slice(0, 10) : "", a.purchase.date, a.purchase.store, a.purchase.price, a.purchase.price !== "" ? a.purchase.currency : "",
    a.value && a.value.lowest ? a.value.lowest.value : "", a.value && a.value.lowest ? a.value.lowest.currency : "", a.value && a.value.at ? a.value.at.slice(0, 10) : "",
    (a.tags || []).join("; "), a.notes || "", String(a.addedAt || "").slice(0, 10),
  ]);
  const csv = "﻿" + [head, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n");
  download(`vinyl-library-${currentUser.username}-${new Date().toISOString().slice(0, 10)}.csv`, csv, "text/csv;charset=utf-8");
  toast(`Exported ${plural(rows.length, "record")}`);
}

function exportJson() {
  const clean = ownLibrary.map((a) => { const c = { ...a }; delete c.searchText; delete c.wiki; return c; });
  const data = { exportedAt: new Date().toISOString(), username: currentUser.username, library: clean, wishlist };
  download(`vinyl-library-${currentUser.username}-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(data, null, 2), "application/json");
  toast("Backup downloaded");
}
