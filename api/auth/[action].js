const S = require("../../lib/store.js");

// Single dynamic-route function handling all /api/auth/* actions:
// signup, login, logout, me, google, google-callback

// Username suggestion from an email's local-part, reduced to allowed characters.
function googleBaseUsername(email) {
  let base = email.split("@")[0].replace(/[^a-z0-9_.-]/g, "").slice(0, 24);
  if (base.length < 2) base = "user";
  return base;
}

// First unused username among base, base-2, base-3, ... (then a random suffix).
async function freeUsername(base) {
  for (let n = 1; n <= 20; n++) {
    const candidate = n === 1 ? base : `${base}-${n}`;
    if (!(await S.getUser(candidate))) return candidate;
  }
  for (let i = 0; i < 5; i++) {
    const candidate = `${base}-${Math.random().toString(36).slice(2, 7)}`;
    if (!(await S.getUser(candidate))) return candidate;
  }
  return null;
}

module.exports = async function handler(req, res) {
  const action = String(req.query.action || "").toLowerCase();

  if (action === "signup") {
    if (req.method !== "POST") return S.json(res, 405, { error: "Method not allowed" });
    const { username, password } = S.getBody(req);
    const u = String(username || "").trim().toLowerCase();
    if (!S.validUsername(u)) {
      return S.json(res, 400, { error: "Username must be 2-30 chars: letters, numbers, _ . -" });
    }
    if (!password || String(password).length < 8) {
      return S.json(res, 400, { error: "Password must be at least 8 characters." });
    }
    if (String(password).length > 200) {
      return S.json(res, 400, { error: "Password is too long." });
    }
    const ip = S.clientIp(req);
    if (await S.rateLimited("signup-ip", ip, 10, 60 * 60 * 1000)) {
      return S.json(res, 429, { error: "Too many sign-ups from this network. Try again later." });
    }
    // createJson refuses to overwrite, so two simultaneous sign-ups for the
    // same name cannot both succeed.
    const created = await S.createJson(`users/${u}.json`, {
      username: u,
      email: "",
      provider: "local",
      passwordHash: S.hashPassword(password),
      createdAt: Date.now(),
    });
    if (!created) return S.json(res, 409, { error: "That username is already taken." });
    await S.rateHit("signup-ip", ip, 60 * 60 * 1000);
    await S.writeJson(`libraries/${u}.json`, []);
    await S.writeJson(`friends/${u}.json`, []);
    await S.createSession(res, u);
    return S.json(res, 200, { username: u, email: "", provider: "local" });
  }

  if (action === "login") {
    if (req.method !== "POST") return S.json(res, 405, { error: "Method not allowed" });
    const { username, password } = S.getBody(req);
    const u = String(username || "").trim().toLowerCase();
    // Throttle password guessing: 5 failures per account and 20 per network
    // address within 15 minutes lock further attempts for the rest of the window.
    const WINDOW = 15 * 60 * 1000;
    const ip = S.clientIp(req);
    const limitedUser = S.validUsername(u) && (await S.rateLimited("login-user", u, 5, WINDOW));
    const limitedIp = await S.rateLimited("login-ip", ip, 20, WINDOW);
    if (limitedUser || limitedIp) {
      return S.json(res, 429, { error: "Too many failed attempts. Wait 15 minutes and try again." });
    }
    const user = S.validUsername(u) ? await S.getUser(u) : null;
    if (!user || !user.passwordHash || !S.verifyPassword(String(password || "").slice(0, 200), user.passwordHash)) {
      if (S.validUsername(u)) await S.rateHit("login-user", u, WINDOW);
      await S.rateHit("login-ip", ip, WINDOW);
      return S.json(res, 401, { error: "Invalid username or password." });
    }
    await S.rateClear("login-user", u);
    await S.createSession(res, u);
    return S.json(res, 200, { username: u, email: user.email || "", provider: user.provider || "local" });
  }

  if (action === "logout") {
    const token = S.parseCookies(req)[S.SESSION_COOKIE];
    await S.destroySession(res, token);
    return S.json(res, 200, { ok: true });
  }

  if (action === "me") {
    const user = await S.getSessionUser(req);
    if (!user) return S.json(res, 401, { error: "Not authenticated" });
    return S.json(res, 200, user);
  }

  if (action === "google") {
    const clientId = process.env.GOOGLE_CLIENT_ID;
    if (!clientId) {
      return S.json(res, 501, { error: "Google sign-in is not configured yet." });
    }
    const redirectUri = `${S.baseUrl(req)}/api/auth/google-callback`;
    const state = S.newToken();
    res.setHeader(
      "Set-Cookie",
      `vinyl_oauth_state=${state}; Path=/; HttpOnly; SameSite=Lax; Max-Age=600; Secure`
    );
    const url =
      "https://accounts.google.com/o/oauth2/v2/auth?" +
      new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: "code",
        scope: "openid email profile",
        state,
      }).toString();
    res.setHeader("Location", url);
    return res.status(302).end();
  }

  if (action === "google-callback") {
    const { code, state, error } = req.query;
    if (error || !code) {
      res.setHeader("Location", "/");
      return res.status(302).end();
    }
    const clientId = process.env.GOOGLE_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
    if (!clientId || !clientSecret) {
      return S.json(res, 501, { error: "Google sign-in is not configured yet." });
    }
    const cookies = S.parseCookies(req);
    if (!cookies.vinyl_oauth_state || cookies.vinyl_oauth_state !== state) {
      res.setHeader("Location", "/?auth=error");
      return res.status(302).end();
    }
    const redirectUri = `${S.baseUrl(req)}/api/auth/google-callback`;

    let tokenData;
    try {
      const tr = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: redirectUri,
          grant_type: "authorization_code",
        }),
      });
      tokenData = await tr.json();
    } catch (e) {
      res.setHeader("Location", "/?auth=error");
      return res.status(302).end();
    }
    if (!tokenData.access_token) {
      res.setHeader("Location", "/?auth=error");
      return res.status(302).end();
    }

    let info;
    try {
      const ir = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
      });
      info = await ir.json();
    } catch (e) {
      res.setHeader("Location", "/?auth=error");
      return res.status(302).end();
    }

    // Identify the Google account by its stable "sub" ID, never by the email
    // local-part alone: "alice@gmail.com" must not be able to sign in as an
    // existing "alice" account that somebody else created.
    const sub = String(info.sub || "");
    const email = String(info.email || "").toLowerCase();
    if (!S.validOpaqueId(sub) || !email || !(info.email_verified === true || info.email_verified === "true")) {
      res.setHeader("Location", "/?auth=error");
      return res.status(302).end();
    }

    let username = null;
    const link = await S.readJson(`google_accounts/${sub}.json`);
    if (link && S.validUsername(link.username) && (await S.getUser(link.username))) {
      username = link.username;
    }

    if (!username) {
      const base = googleBaseUsername(email);
      // Accounts created by Google sign-in before account links existed:
      // claim one only if it was itself a Google account for this exact email.
      const legacy = await S.getUser(base);
      if (
        legacy && legacy.provider === "google" &&
        String(legacy.email || "").toLowerCase() === email &&
        (!legacy.googleSub || legacy.googleSub === sub)
      ) {
        username = base;
        await S.updateJson(`users/${username}.json`, legacy, (rec) => { rec.googleSub = sub; });
      } else {
        username = await freeUsername(base);
        if (!username) {
          res.setHeader("Location", "/?auth=error");
          return res.status(302).end();
        }
        const created = await S.createJson(`users/${username}.json`, {
          username, email, provider: "google", googleSub: sub, createdAt: Date.now(),
        });
        if (!created) {
          res.setHeader("Location", "/?auth=error");
          return res.status(302).end();
        }
        await S.writeJson(`libraries/${username}.json`, []);
        await S.writeJson(`friends/${username}.json`, []);
      }
      await S.writeJson(`google_accounts/${sub}.json`, { username, email, linkedAt: Date.now() });
    }

    await S.createSession(res, username);
    res.setHeader("Location", "/");
    return res.status(302).end();
  }

  return S.json(res, 404, { error: "Unknown auth action" });
};
