"use strict";
// Routing, event wiring, startup.

const PAGE_TITLES = { library: "", crates: "Crates", stats: "Stats", wishlist: "Wishlist", friends: "Friends", scan: "Add a record", digger: "Crate Digger" };

async function handleRoute() {
  const route = parseRoute(location.pathname);
  if (route.page !== "scan") stopScanner();
  if (route.page !== "digger") stopDiggerScanner();
  closeMenu();
  if (route.page !== "library") exitSelectMode();
  if (route.page !== "crate" || route.crateId !== currentRoute.crateId) crateEditing = false;
  closeModal("#crateModal");
  currentRoute = route;

  if (route.user) {
    // Your own share link opens your own (editable) library.
    if (currentUser && route.user === currentUser.username) {
      const crate = route.crateId ? `/crates/${encodeURIComponent(route.crateId)}` : "";
      const own = route.page === "album" ? `${crate}/album/${encodeURIComponent(route.id)}`
        : route.page === "stats" ? "/stats" : route.page === "crates" ? "/crates" : route.page === "crate" ? crate : "/";
      return navigate(own, { replace: true });
    }
    if (route.crateId) {
      // A shared crate opens on its own, even when the library itself isn't shared.
      const res = await loadPublicCrate(route.user, route.crateId);
      if (res === "private") {
        renderTopbar(true);
        document.title = `A crate by ${route.user} · Vinyl Library`;
        return showView("viewPrivate");
      }
      if (res === "missing") {
        toast("That crate doesn't exist (any more).", true);
        return navigate(`/u/${encodeURIComponent(route.user)}/crates`, { replace: true });
      }
    } else {
      const res = await loadPublicLibrary(route.user);
      if (res === "private" && route.page !== "crates") {
        renderTopbar(true);
        document.title = `${route.user} · Vinyl Library`;
        return showView("viewPrivate");
      }
      if (res === "missing") {
        toast(`There's no library called “${route.user}”.`, true);
        return navigate("/", { replace: true });
      }
    }
  } else {
    const needsLogin = route.page !== "digger";
    if (!currentUser && needsLogin) {
      viewingUsername = null;
      loadedFor = null;
      renderTopbar();
      document.title = "Log in · Vinyl Library";
      return showView("viewAuth");
    }
    if (currentUser) await Promise.all([loadOwnLibrary(), loadCrates()]);
  }
  renderTopbar();

  const who = viewingUsername ? `${viewingUsername}'s library` : "Vinyl Library";
  switch (route.page) {
    case "album": {
      await openDetail(route.id);
      const a = library.find((x) => x._id === route.id);
      document.title = a ? `${a.title}${a.artist ? " — " + a.artist : ""} · ${who}` : who;
      return;
    }
    case "crates":
      showView("viewCrates");
      await renderCratesPage();
      break;
    case "crate": {
      showView("viewCrate");
      await renderCratePage();
      const c = routeCrate();
      document.title = c ? `${c.title} · ${viewingUsername ? `a crate by ${viewingUsername}` : "My crates"}` : who;
      return;
    }
    case "stats":
      showView("viewStats");
      renderStats();
      break;
    case "wishlist":
      showView("viewWishlist");
      renderWishlistPage();
      break;
    case "friends":
      showView("viewFriends");
      renderFriendsPage();
      break;
    case "scan":
      await startScan();
      break;
    case "digger":
      await startDigger();
      break;
    default:
      showView("viewLibrary");
      renderLibrary();
  }
  document.title = PAGE_TITLES[route.page] ? `${PAGE_TITLES[route.page]} · ${who}` : who;
}

function onGlobalClick(e) {
  // In-app links: keep it a single-page app, but let modified clicks open tabs.
  const link = e.target.closest("[data-nav]");
  if (link && !e.defaultPrevented && e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
    e.preventDefault();
    closeMenu();
    navigate(link.dataset.nav || link.getAttribute("href"));
    return;
  }
  if (e.target.closest("[data-back]")) { goBack(); return; }
  const close = e.target.closest("[data-close]");
  if (close) { close.closest(".modal-overlay").classList.add("hidden"); return; }
  const th = e.target.closest("[data-theme-set]");
  if (th) {
    setTheme(th.dataset.themeSet);
    $$("[data-theme-set]").forEach((b) => { b.classList.toggle("active", b === th); b.setAttribute("aria-checked", b === th); });
    return;
  }
  const act = e.target.closest("[data-action]");
  if (!act) return;
  const a = act.dataset.action;
  if (a === "menu") return $("#menuOverlay").classList.contains("hidden") ? openMenu() : closeMenu();
  closeMenu();
  if (a === "login") { navigate("/", { replace: true }); showView("viewAuth"); }
  else if (a === "logout") doLogout();
  else if (a === "share") openShare();
  else if (a === "discogs") openDiscogs();
  else if (a === "enrich") openEnrich();
  else if (a === "export-csv") exportCsv();
  else if (a === "export-json") exportJson();
  else if (a === "stop-playing") stopPlaying();
  else if (a === "new-crate") openNewCrate();
}

function onKey(e) {
  const tag = e.target && e.target.tagName ? e.target.tagName.toLowerCase() : "";
  if (tag === "input" || tag === "textarea" || tag === "select") return;
  if (e.key === "Escape") {
    closeMenu();
    if (selectMode && $("#crateModal").classList.contains("hidden")) exitSelectMode();
    $$(".modal-overlay").forEach((m) => { if (m.id !== "confirmModal") m.classList.add("hidden"); });
    return;
  }
  if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
  if (document.querySelector(".lightbox")) return;
  const d = e.key === "ArrowRight" ? 1 : -1;
  if (currentRoute.page === "library" && viewMode === "crate" && !$("#viewLibrary").classList.contains("hidden")) {
    e.preventDefault();
    navigateCrate(d);
  } else if (currentRoute.page === "album" && !$("#viewDetail").classList.contains("hidden")) {
    e.preventDefault();
    stepAlbum(d);
  }
}

function bindEvents() {
  document.addEventListener("click", onGlobalClick);
  document.addEventListener("keydown", onKey);
  window.addEventListener("popstate", handleRoute);

  // Account menu: click outside closes.
  $("#menuOverlay").addEventListener("click", (e) => { if (e.target === $("#menuOverlay")) closeMenu(); });

  // Auth
  $("#tabLogin").addEventListener("click", () => setAuthMode("login"));
  $("#tabSignup").addEventListener("click", () => setAuthMode("signup"));
  $("#authSubmit").addEventListener("click", submitAuth);
  $("#authGoogle").addEventListener("click", () => {
    if (googleEnabled) window.location.href = "/api/auth/google";
    else toast("Google sign-in isn't set up on this server.", true);
  });
  $("#authPassword").addEventListener("keydown", (e) => { if (e.key === "Enter") submitAuth(); });
  $("#authUsername").addEventListener("keydown", (e) => { if (e.key === "Enter") submitAuth(); });

  // Library
  $("#btnScanEmpty").addEventListener("click", () => navigate("/scan"));
  let searchTimer = null;
  $("#libSearch").addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { crateIndex = 0; renderLibrary(false); }, 120);
  });
  $("#libSort").value = PREF.get("sort", "artist_asc");
  if (!$("#libSort").value) $("#libSort").value = "artist_asc";
  $("#libSort").addEventListener("change", () => { PREF.set("sort", $("#libSort").value); crateIndex = 0; renderLibrary(); });
  $$(".view-toggle .vt").forEach((b) => {
    b.classList.toggle("active", b.dataset.view === viewMode);
    b.addEventListener("click", () => setViewMode(b.dataset.view));
  });
  $("#gridSize").value = PREF.get("gridSize", "170");
  $("#gridSize").addEventListener("input", () => {
    PREF.set("gridSize", $("#gridSize").value);
    $("#libraryGrid").style.setProperty("--card-min", $("#gridSize").value + "px");
  });
  $("#btnRandom").addEventListener("click", surpriseMe);
  $("#btnToggleFilters").addEventListener("click", toggleFilters);
  $("#viewLibrary").addEventListener("click", onFilterClick);
  $("#libraryGrid").addEventListener("click", onGridSelectClick);
  $("#btnSelect").addEventListener("click", () => (selectMode ? exitSelectMode() : enterSelectMode()));
  $("#selectBar").addEventListener("click", onSelectBarClick);
  addSwipe($("#libraryGrid"), () => { if (viewMode === "crate") navigateCrate(1); }, () => { if (viewMode === "crate") navigateCrate(-1); });

  // Scan / results / preview
  $("#btnManualLookup").addEventListener("click", manualLookup);
  $("#manualBarcode").addEventListener("keydown", (e) => { if (e.key === "Enter") manualLookup(); });
  $("#btnTextSearch").addEventListener("click", textSearch);
  $("#textSearch").addEventListener("keydown", (e) => { if (e.key === "Enter") textSearch(); });
  $("#btnBackFromResults").addEventListener("click", () => navigate(scanOrigin, { replace: true }));
  $("#viewPreview").addEventListener("click", onPreviewClick);

  // Crates
  $("#viewCrates").addEventListener("click", (e) => { if (e.target.closest("[data-new-crate]")) openNewCrate(); });
  $("#viewCrate").addEventListener("click", onCratePageClick);
  $("#crateSort").addEventListener("change", () => { PREF.set("crateSort", $("#crateSort").value); renderCratePage(); });

  // Detail
  $("#viewDetail").addEventListener("click", onDetailClick);
  $("#btnPrevAlbum").addEventListener("click", () => stepAlbum(-1));
  $("#btnNextAlbum").addEventListener("click", () => stepAlbum(1));
  addSwipe($(".detail-nav"), () => stepAlbum(1), () => stepAlbum(-1));

  // Crate digger
  $("#btnDiggerLookup").addEventListener("click", diggerManualLookup);
  $("#diggerBarcode").addEventListener("keydown", (e) => { if (e.key === "Enter") diggerManualLookup(); });
  $("#diggerResult").addEventListener("click", onDiggerClick);

  // Stats, wishlist, friends
  $("#statsBox").addEventListener("click", onStatsClick);
  setupChartTooltip();
  $("#wishlistBox").addEventListener("click", onWishlistClick);
  $("#wishlistBox").addEventListener("change", onWishlistNote);
  const wishSearch = () => {
    const q = $("#wishSearch").value.trim();
    if (!q) return;
    lookupText(q, "/wishlist");
  };
  $("#btnWishSearch").addEventListener("click", wishSearch);
  $("#wishSearch").addEventListener("keydown", (e) => { if (e.key === "Enter") wishSearch(); });
  $("#btnAddFriend").addEventListener("click", addFriend);
  $("#friendInput").addEventListener("keydown", (e) => { if (e.key === "Enter") addFriend(); });
  $("#btnBrowse").addEventListener("click", browseUser);
  $("#browseInput").addEventListener("keydown", (e) => { if (e.key === "Enter") browseUser(); });
  $("#viewFriends").addEventListener("click", onFriendsClick);

  // Modals
  $$(".modal-overlay").forEach((m) => {
    if (m.id === "confirmModal") return;
    m.addEventListener("click", (e) => { if (e.target === m) m.classList.add("hidden"); });
  });
  $("#btnDiscogsConnect").addEventListener("click", () => { window.location.href = "/api/discogs-oauth/start"; });
  $("#btnDiscogsDisconnect").addEventListener("click", discogsDisconnect);
  $("#btnDiscogsImport").addEventListener("click", discogsImport);
  $("#btnDiscogsResync").addEventListener("click", discogsImport);
  $("#btnDiscogsForget").addEventListener("click", discogsForget);
  $("#discogsInput").addEventListener("keydown", (e) => { if (e.key === "Enter") discogsImport(); });
  $("#btnCopyShare").addEventListener("click", copyShare);
  $$('input[name="privacy"]').forEach((r) => r.addEventListener("change", () => setPrivacy(r.value)));
  $("#btnEnrichStart").addEventListener("click", runEnrich);
  $("#btnEnrichStop").addEventListener("click", () => { enriching = false; });

  // Theme follows the system when set to Auto.
  if (window.matchMedia) {
    matchMedia("(prefers-color-scheme: light)").addEventListener("change", () => {
      if (PREF.get("theme", "auto") === "auto") applyTheme();
    });
  }

  // Offline indicator
  const setOnline = () => $("#offlineBanner").classList.toggle("hidden", navigator.onLine);
  window.addEventListener("online", () => { setOnline(); if (currentUser) { loadedFor = null; handleRoute(); } });
  window.addEventListener("offline", setOnline);
  setOnline();
}

function handleQueryMessages() {
  const p = new URLSearchParams(location.search);
  if (!p.toString()) return;
  if (p.get("auth") === "error") toast("Google sign-in didn't work. Please try again.", true);
  if (p.get("discogs") === "connected") toast("Discogs account connected");
  if (p.get("discogs") === "error") toast("Couldn't connect your Discogs account.", true);
  history.replaceState(history.state, "", location.pathname);
}

async function init() {
  applyTheme();
  bindEvents();
  setAuthMode("login");
  history.replaceState({ inApp: true, depth: 0 }, "", location.pathname + location.search);
  handleQueryMessages();

  const [cfg, me] = await Promise.all([api("/api/app/config"), api("/api/auth/me")]);
  googleEnabled = !!(cfg.ok && cfg.data.googleEnabled);
  spotifyEnabled = !!(cfg.ok && cfg.data.spotifyEnabled);
  if (me.ok) {
    currentUser = me.data;
    loadProfile();
    loadWishlist();
  }
  await handleRoute();

  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  }
}

document.addEventListener("DOMContentLoaded", init);
