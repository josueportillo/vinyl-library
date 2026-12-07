const S = require("../lib/store.js");

// GET    /api/friends            → { friends }
// GET    /api/friends?feed=1     → { events } recent activity from friends
// POST   /api/friends {username} → add a friend
// DELETE /api/friends?username=  → remove a friend
module.exports = async function handler(req, res) {
  const user = await S.getSessionUser(req);
  if (!user) return S.json(res, 401, { error: "Not authenticated" });
  const username = user.username;
  const path = `friends/${username}.json`;

  try {
    if (req.method === "GET" && req.query.feed) {
      const friends = ((await S.readJson(path)) || []).filter(S.validUsername).slice(0, 40);
      const events = [];
      await Promise.all(friends.map(async (f) => {
        const owner = await S.getUser(f);
        if (!owner || !(await S.canViewLibrary(owner, username))) return;
        const list = (await S.readJson(`activity/${f}.json`)) || [];
        list.slice(0, 20).forEach((ev) => events.push({ ...ev, username: f }));
        if (owner.nowPlaying && Date.now() - Date.parse(owner.nowPlaying.at || 0) < 6 * 3600 * 1000) {
          events.push({ type: "now_playing", username: f, at: owner.nowPlaying.at, album: owner.nowPlaying.album, live: true });
        }
      }));
      events.sort((a, b) => String(b.at).localeCompare(String(a.at)));
      return S.json(res, 200, { events: events.slice(0, 60) });
    }

    if (req.method === "GET") {
      const friends = (await S.readJson(path)) || [];
      return S.json(res, 200, { friends });
    }

    if (req.method === "POST") {
      const target = String((S.getBody(req).username) || "").trim().toLowerCase();
      if (!S.validUsername(target)) return S.json(res, 400, { error: "Invalid username" });
      if (target === username) return S.json(res, 400, { error: "You can't add yourself" });
      const tu = await S.getUser(target);
      if (!tu) return S.json(res, 404, { error: "User not found" });
      const friends = await S.updateJson(path, [], (list) => {
        if (!list.includes(target)) list.push(target);
      });
      return S.json(res, 200, { friends });
    }

    if (req.method === "DELETE") {
      const target = String(req.query.username || "").trim().toLowerCase();
      const friends = await S.updateJson(path, [], (list) => list.filter((f) => f !== target));
      return S.json(res, 200, { friends });
    }

    return S.json(res, 405, { error: "Method not allowed" });
  } catch (e) {
    return S.json(res, 500, { error: "Could not update friends. Please try again." });
  }
};
