const S = require("../../lib/store.js");

// Read-only view of a user's library. Visibility follows the owner's privacy
// setting (public / friends only / private).
module.exports = async function handler(req, res) {
  const username = String(req.query.username || "").toLowerCase();
  if (!S.validUsername(username)) {
    return S.json(res, 400, { error: "Invalid username" });
  }
  const user = await S.getUser(username);
  if (!user) return S.json(res, 404, { error: "User not found" });
  const viewer = await S.getSessionUser(req);
  const viewerName = viewer ? viewer.username : null;
  const privacy = S.privacyOf(user);
  if (!(await S.canViewLibrary(user, viewerName))) {
    return S.json(res, 403, {
      error: privacy === "friends"
        ? `${username} shares their library with friends only.`
        : `${username}'s library is private.`,
      private: true,
      privacy,
      username,
    });
  }
  const library = (await S.readJson(`libraries/${username}.json`)) || [];
  // Now playing is shown for a few hours after it was set.
  let nowPlaying = null;
  if (user.nowPlaying && Date.now() - Date.parse(user.nowPlaying.at || 0) < 6 * 3600 * 1000) {
    nowPlaying = user.nowPlaying;
  }
  return S.json(res, 200, { username, exists: true, privacy, nowPlaying, library });
};
