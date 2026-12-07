const S = require("../lib/store.js");
const { addToCollection } = require("../lib/discogs.js");

// Fields the client may update on an existing library entry.
// Enrichment (filled in from Discogs) + personal fields (the owner's own data).
const ENRICH_FIELDS = [
  "enrichedAt",
  "color", "descriptions", "formatNames", "tracklist", "credits", "members", "images",
  "cover", "thumb", "label", "genre", "style", "catno", "barcode", "masterId", "artistIds",
  "country", "year", "released", "edition", "format", "value",
];
const PERSONAL_FIELDS = ["condition", "notes", "purchase", "tags"];
const CONDITIONS = ["M", "NM", "VG+", "VG", "G+", "G", "F", "P", ""];

function clampStr(v, max) {
  return String(v == null ? "" : v).slice(0, max);
}

// Validate/normalize the owner's personal fields so the library blob only ever
// holds well-formed, bounded values.
function cleanPersonal(k, v) {
  if (k === "condition") {
    const o = v && typeof v === "object" ? v : {};
    const media = CONDITIONS.includes(o.media) ? o.media : "";
    const sleeve = CONDITIONS.includes(o.sleeve) ? o.sleeve : "";
    return { media, sleeve };
  }
  if (k === "notes") return clampStr(v, 2000);
  if (k === "purchase") {
    const o = v && typeof v === "object" ? v : {};
    const price = o.price === "" || o.price == null ? "" : Number(o.price);
    return {
      date: /^\d{4}-\d{2}-\d{2}$/.test(String(o.date || "")) ? String(o.date) : "",
      store: clampStr(o.store, 120),
      price: Number.isFinite(price) && price >= 0 ? Math.round(price * 100) / 100 : "",
      currency: /^[A-Z]{3}$/.test(String(o.currency || "")) ? String(o.currency) : "USD",
    };
  }
  if (k === "tags") {
    const arr = Array.isArray(v) ? v : String(v || "").split(",");
    return [...new Set(arr.map((t) => clampStr(t, 40).trim()).filter(Boolean))].slice(0, 20);
  }
  return v;
}

function applyFields(album, body) {
  for (const k of ENRICH_FIELDS) {
    if (body[k] !== undefined) album[k] = body[k];
  }
  for (const k of PERSONAL_FIELDS) {
    if (body[k] !== undefined) album[k] = cleanPersonal(k, body[k]);
  }
}

function findAlbum(lib, ref) {
  const id = String((ref && (ref._id || ref.id)) || "");
  if (id) return lib.find((a) => a._id === id) || null;
  // Back-compat: older clients address an album by Discogs id.
  const did = String((ref && ref.discogsId) || "");
  return did ? lib.find((a) => String(a.discogsId) === did) || null : null;
}

class HttpError extends Error {
  constructor(status, body) { super(body.error); this.status = status; this.body = body; }
}

module.exports = async function handler(req, res) {
  const user = await S.getSessionUser(req);
  if (!user) return S.json(res, 401, { error: "Not authenticated" });
  const username = user.username;
  const libPath = `libraries/${username}.json`;

  try {
    if (req.method === "GET") {
      const lib = (await S.readJson(libPath)) || [];
      return S.json(res, 200, { username, library: lib });
    }

    if (req.method === "POST") {
      const album = S.getBody(req);
      if (!album || !album.discogsId || !album.title) {
        return S.json(res, 400, { error: "Invalid album data" });
      }
      const allowDuplicate = !!album.allowDuplicate;
      const restored = !!album.restored; // an "undo" of a removal
      delete album.allowDuplicate;
      delete album.restored;
      delete album.searchText; // derived client-side, never stored
      album._id = /^[a-z0-9]{6,24}$/.test(String(album._id || "")) ? album._id : S.newToken().slice(0, 14).toLowerCase().replace(/[^a-z0-9]/g, "x");
      album.addedAt = album.addedAt || new Date().toISOString();
      for (const k of PERSONAL_FIELDS) if (album[k] !== undefined) album[k] = cleanPersonal(k, album[k]);

      let copies = 0;
      const lib = await S.updateJson(libPath, [], (list) => {
        if (list.some((a) => a._id === album._id)) {
          throw new HttpError(409, { error: "Already in your library" });
        }
        copies = list.filter((a) => String(a.discogsId) === String(album.discogsId)).length;
        if (copies && !allowDuplicate) {
          throw new HttpError(409, { error: "Already in your library", duplicate: true, copies });
        }
        list.push(album);
      });

      if (!restored) {
        await S.logActivity(username, {
          type: "added",
          album: { _id: album._id, discogsId: album.discogsId, title: album.title, artist: album.artist || "", cover: album.thumb || album.cover || "" },
        });
      }

      // Mirror the add to the user's Discogs collection if connected (best-effort,
      // never for an extra copy or an undo).
      let discogs = null;
      const u = await S.getUser(username);
      if (!copies && u && u.discogsToken && u.discogsUsername && album.discogsId && !restored) {
        try {
          const dr = await addToCollection(u, album.discogsId);
          discogs = { synced: dr.ok || dr.status === 409 || dr.status === 201 };
        } catch (e) {
          discogs = { synced: false };
        }
      }
      return S.json(res, 200, { username, library: lib, discogs });
    }

    if (req.method === "PATCH") {
      const body = S.getBody(req);

      // Batch form: { updates: [{ _id, ...fields }] } — used by background enrichment.
      if (Array.isArray(body.updates)) {
        if (body.updates.length > 200) return S.json(res, 400, { error: "Too many updates" });
        let changed = 0;
        const lib = await S.updateJson(libPath, [], (list) => {
          changed = 0;
          for (const up of body.updates) {
            const a = findAlbum(list, up);
            if (!a) continue;
            applyFields(a, up);
            changed++;
          }
        });
        return S.json(res, 200, { username, library: lib, changed });
      }

      // Play tracking: { _id, action: "play" }
      if (body.action === "play") {
        let played = null;
        const lib = await S.updateJson(libPath, [], (list) => {
          const a = findAlbum(list, body);
          if (!a) throw new HttpError(404, { error: "Album not in library" });
          a.plays = (Number(a.plays) || 0) + 1;
          a.lastPlayedAt = new Date().toISOString();
          played = a;
        });
        return S.json(res, 200, { username, library: lib, album: played });
      }

      if (!body._id && !body.discogsId) return S.json(res, 400, { error: "_id required" });
      const lib = await S.updateJson(libPath, [], (list) => {
        const a = findAlbum(list, body);
        if (!a) throw new HttpError(404, { error: "Album not in library" });
        applyFields(a, body);
      });
      return S.json(res, 200, { username, library: lib });
    }

    if (req.method === "DELETE") {
      // Remove exactly one entry by its own id — never every copy of a release.
      const id = String(req.query.id || "");
      if (!id) return S.json(res, 400, { error: "id required" });
      let removed = null;
      const lib = await S.updateJson(libPath, [], (list) => {
        const i = list.findIndex((a) => a._id === id);
        if (i === -1) throw new HttpError(404, { error: "Album not in library" });
        removed = list[i];
        list.splice(i, 1);
      });
      return S.json(res, 200, { username, library: lib, removed });
    }

    return S.json(res, 405, { error: "Method not allowed" });
  } catch (e) {
    if (e instanceof HttpError) return S.json(res, e.status, e.body);
    console.error("api/library failed:", e && e.name, e && e.message);
    return S.json(res, 500, { error: "Could not update your library. Please try again." });
  }
};
