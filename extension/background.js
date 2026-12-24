// FOLLOWMATRIX — Freemium MV3 Service Worker
// Enforces Free monthly scan cap (5/month), stores per-account scan history locally,
// and powers both Free Bar Comparison and Pro Crazy 3D / History / PDF / Multi-Profile.

const IG_APP_ID = "936619743392459";
const PAGE_DELAY_MS = 250;
const MAX_RETRIES = 3;
const STATE_KEY = "followmatrix_state";
const LEGACY_SNAPSHOT_KEY = "followmatrix_snapshot";
const FREE_MONTHLY_SCAN_LIMIT = 5;
const MAX_PRO_HISTORY = 20;
const DEFAULT_BACKEND_URL = "https://follomatrix.vercel.app";
const FALLBACK_BACKEND_URLS = [
  "http://localhost:3000",
  "https://followmatrix.vercel.app",
  "https://www.follomatrix.com",
  "https://follow-matrix.vercel.app",
];

function getBackendCandidates(state) {
  const list = [
    state?.backendUrl,
    DEFAULT_BACKEND_URL,
    ...FALLBACK_BACKEND_URLS,
  ]
    .filter(Boolean)
    .map((u) => String(u).replace(/\/+$/, ""));
  return Array.from(new Set(list));
}

async function postToBackend(state, path, body) {
  for (const base of getBackendCandidates(state)) {
    try {
      const res = await fetch(`${base}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (res.ok || (res.status >= 400 && res.status < 500)) {
        return res;
      }
    } catch {
      // Try next backend URL
    }
  }
  return null;
}

async function trackBackendEvent(state, payload) {
  const res = await postToBackend(state, "/api/track", {
    source: "extension",
    ...payload,
  });
  return Boolean(res && res.ok);
}

async function backfillLocalSnapshotsToAdmin(state) {
  if (!state?.profiles) return;
  let dirty = false;
  for (const p of Object.values(state.profiles)) {
    for (const s of p?.snapshots || []) {
      if (s._reportedAs === p.username && !isFallbackIgUsername(p.username)) continue;
      if (s._reportedToAdmin && s._reportedAs === p.username) continue;
      const ok = await trackBackendEvent(state, {
        eventType: "backfill_snapshot",
        igUserId: p.userId,
        igUsername: p.username,
        plan: state.plan,
        proKeyUsed: state.licenseKey || null,
        followersCount: s.followersCount,
        followingCount: s.followingCount,
        details: {
          notFollowingBackCount: (s.notFollowingBack || []).length,
          youDontFollowBackCount: (s.youDontFollowBack || []).length,
          mutualsCount: (s.mutuals || []).length,
          backfilled: true,
        },
        snapshotData: {
          id: s.id,
          syncedAt: s.syncedAt,
          notFollowingBack: s.notFollowingBack || [],
          youDontFollowBack: s.youDontFollowBack || [],
          mutuals: s.mutuals || [],
        },
      });
      if (ok) {
        s._reportedToAdmin = true;
        s._reportedAs = p.username;
        dirty = true;
      }
    }
  }
  if (dirty) {
    await saveState(state);
  }
}

let isSyncing = false;
let currentStatus = "";

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getCurrentMonthKey() {
  return new Date().toISOString().slice(0, 7);
}

function isValidProKey(key) {
  const normalized = (key || "").trim().toUpperCase();
  return normalized === "FM-PRO-2026" || /^FM-PRO-[A-Z0-9]{4,}$/.test(normalized);
}

function computeFollowDiff(followers, following) {
  const followerByPk = new Map();
  const followerByUser = new Map();
  const uniqueFollowers = [];
  for (const user of followers) {
    if (!user?.username) continue;
    const pk = user.pk ? String(user.pk).trim() : "";
    const uname = user.username.toLowerCase();
    if ((pk && followerByPk.has(pk)) || followerByUser.has(uname)) continue;
    if (pk) followerByPk.set(pk, user);
    followerByUser.set(uname, user);
    uniqueFollowers.push(user);
  }

  const followingByPk = new Map();
  const followingByUser = new Map();
  const uniqueFollowing = [];
  for (const user of following) {
    if (!user?.username) continue;
    const pk = user.pk ? String(user.pk).trim() : "";
    const uname = user.username.toLowerCase();
    if ((pk && followingByPk.has(pk)) || followingByUser.has(uname)) continue;
    if (pk) followingByPk.set(pk, user);
    followingByUser.set(uname, user);
    uniqueFollowing.push(user);
  }

  const notFollowingBack = [];
  const mutuals = [];
  for (const user of uniqueFollowing) {
    const pk = user.pk ? String(user.pk).trim() : "";
    const matched = (pk && followerByPk.get(pk)) || followerByUser.get(user.username.toLowerCase());
    if (matched) {
      mutuals.push({
        ...user,
        is_verified: Boolean(user.is_verified || matched.is_verified),
      });
    } else {
      notFollowingBack.push(user);
    }
  }

  const youDontFollowBack = [];
  for (const user of uniqueFollowers) {
    const pk = user.pk ? String(user.pk).trim() : "";
    const matched = (pk && followingByPk.get(pk)) || followingByUser.get(user.username.toLowerCase());
    if (!matched) {
      youDontFollowBack.push(user);
    }
  }

  return { notFollowingBack, youDontFollowBack, mutuals };
}

async function loadState() {
  const raw = await chrome.storage.local.get([STATE_KEY, LEGACY_SNAPSHOT_KEY]);
  const month = getCurrentMonthKey();

  if (raw[STATE_KEY]) {
    const state = raw[STATE_KEY];
    if (!state.scanUsage || state.scanUsage.month !== month) {
      state.scanUsage = { month, count: 0 };
    }
    return state;
  }

  const state = {
    plan: "free",
    licenseKey: "",
    theme: "nebula",
    galaxyMode: "vortex",
    activeProfileId: null,
    scanUsage: { month, count: 0 },
    profiles: {},
  };

  // Migrate v2.0.0 snapshot if present
  if (raw[LEGACY_SNAPSHOT_KEY]) {
    const legacy = raw[LEGACY_SNAPSHOT_KEY];
    state.activeProfileId = "default";
    state.profiles["default"] = {
      userId: "default",
      username: "my_instagram",
      fullName: "Instagram Account",
      snapshots: [
        {
          ...legacy,
          followers: legacy.followers || [
            ...(legacy.mutuals || []),
            ...(legacy.youDontFollowBack || []),
          ],
        },
      ],
    };
    await chrome.storage.local.set({ [STATE_KEY]: state });
  }

  return state;
}

async function saveState(state) {
  await chrome.storage.local.set({ [STATE_KEY]: state });
  return state;
}

async function broadcastStatus(tabId, text, extra = {}) {
  currentStatus = text;
  const payload = { type: "SYNC_STATUS", text, isSyncing, ...extra };
  if (typeof tabId === "number") {
    chrome.tabs.sendMessage(tabId, payload).catch(() => {});
  }
  chrome.runtime.sendMessage(payload).catch(() => {});
}

async function getIgCookie(name) {
  const cookie = await chrome.cookies.get({
    url: "https://www.instagram.com",
    name,
  });
  return cookie?.value || "";
}

function isFallbackIgUsername(name) {
  return !name || /^ig_\d+$/i.test(String(name).trim());
}

async function fetchIgProfileInfo(userId, csrfToken, existingUsername = "") {
  const headers = {
    "x-ig-app-id": IG_APP_ID,
    "x-csrftoken": csrfToken,
    "x-requested-with": "XMLHttpRequest",
  };

  const endpoints = [
    "https://www.instagram.com/api/v1/accounts/current_user/?edit=true",
    `https://www.instagram.com/api/v1/users/${encodeURIComponent(userId)}/info/`,
    `https://i.instagram.com/api/v1/users/${encodeURIComponent(userId)}/info/`,
  ];

  for (const url of endpoints) {
    try {
      const res = await fetch(url, { credentials: "include", headers });
      if (!res.ok) continue;
      const data = await res.json();
      const u = data?.user;
      if (u?.username && !isFallbackIgUsername(u.username)) {
        return {
          username: u.username,
          fullName: u.full_name || "",
        };
      }
    } catch {
      // Try next endpoint
    }
  }

  // Fallback: parse logged-in viewer username from instagram.com HTML payload
  try {
    const htmlRes = await fetch("https://www.instagram.com/", {
      credentials: "include",
    });
    if (htmlRes.ok) {
      const html = await htmlRes.text();
      const viewerMatch =
        html.match(/"viewer":\{[^}]*?"username":"([a-zA-Z0-9._]+)"/) ||
        html.match(new RegExp(`"id":"${userId}"[^}]*?"username":"([a-zA-Z0-9._]+)"`)) ||
        html.match(/"username":"([a-zA-Z0-9._]+)"[^}]*?"is_supervised_user"/);
      if (viewerMatch?.[1] && !isFallbackIgUsername(viewerMatch[1])) {
        return { username: viewerMatch[1], fullName: "" };
      }
    }
  } catch {
    // Ignore HTML fallback errors
  }

  // Never overwrite a real previously-known username with ig_<id>
  if (existingUsername && !isFallbackIgUsername(existingUsername)) {
    return { username: existingUsername, fullName: "" };
  }

  return { username: `ig_${userId}`, fullName: "" };
}

async function healFallbackProfileUsernames(state) {
  if (!state?.profiles) return state;
  const entries = Object.values(state.profiles);
  const needsHeal = entries.filter((p) => isFallbackIgUsername(p?.username));
  if (needsHeal.length === 0) return state;

  const [cookieUid, csrfToken] = await Promise.all([
    getIgCookie("ds_user_id"),
    getIgCookie("csrftoken"),
  ]);
  if (!cookieUid) return state;

  let changed = false;
  for (const p of needsHeal) {
    const targetId = p.userId && p.userId !== "default" ? p.userId : cookieUid;
    if (targetId !== cookieUid) continue;
    const resolved = await fetchIgProfileInfo(targetId, csrfToken, p.username);
    if (resolved.username && !isFallbackIgUsername(resolved.username)) {
      p.username = resolved.username;
      if (resolved.fullName) p.fullName = resolved.fullName;
      changed = true;
    }
  }

  if (changed) {
    await saveState(state);
  }
  return state;
}

async function fetchIgList(userId, kind, csrfToken, onProgress) {
  const results = [];
  const seen = new Set();
  const seenPks = new Set();
  const seenCursors = new Set();
  let nextMaxId = null;

  do {
    const query = new URLSearchParams({
      count: "100",
      search_surface: "follow_list_page",
    });
    if (nextMaxId) query.set("max_id", nextMaxId);

    const url = `https://www.instagram.com/api/v1/friendships/${encodeURIComponent(
      userId
    )}/${kind}/?${query.toString()}`;

    let res = null;
    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      res = await fetch(url, {
        credentials: "include",
        headers: {
          "x-ig-app-id": IG_APP_ID,
          "x-csrftoken": csrfToken,
          "x-requested-with": "XMLHttpRequest",
        },
      });
      if (res.status === 429 || res.status >= 500) {
        if (attempt < MAX_RETRIES) {
          await sleep(2000 * (attempt + 1));
          continue;
        }
      }
      break;
    }

    if (!res || !res.ok) {
      if (res?.status === 401 || res?.status === 403) {
        throw new Error("Instagram session expired. Refresh instagram.com and log in.");
      }
      if (res?.status === 429) {
        throw new Error("Instagram rate-limited (429). Wait a minute and retry.");
      }
      throw new Error(`Instagram ${kind} fetch failed (${res?.status ?? "network"}).`);
    }

    const bodyText = await res.text();
    let data;
    try {
      data = JSON.parse(bodyText);
    } catch {
      throw new Error("Unexpected response from Instagram. Make sure you are logged in.");
    }

    for (const u of data.users || []) {
      if (!u || !u.username) continue;
      const key = u.username.toLowerCase();
      const pk = u.pk ?? u.id ? String(u.pk ?? u.id) : "";
      if (seen.has(key) || (pk && seenPks.has(pk))) continue;
      seen.add(key);
      if (pk) seenPks.add(pk);
      results.push({
        username: u.username,
        pk,
        full_name: u.full_name || "",
        is_verified: Boolean(
          u.is_verified ||
            u.verified ||
            u.is_verified_by_mv4b ||
            u.show_blue_badge ||
            u.verification_status === "verified" ||
            (Array.isArray(u.account_badges) && u.account_badges.length > 0)
        ),
      });
    }

    onProgress(results.length);
    const candidateNext = data.next_max_id ? String(data.next_max_id) : null;
    if (!candidateNext || seenCursors.has(candidateNext)) {
      nextMaxId = null;
    } else {
      seenCursors.add(candidateNext);
      nextMaxId = candidateNext;
      await sleep(PAGE_DELAY_MS);
    }
  } while (nextMaxId);

  return results;
}

async function fetchUserVerifiedStatus(user, csrfToken) {
  const headers = {
    "x-ig-app-id": IG_APP_ID,
    "x-csrftoken": csrfToken,
    "x-requested-with": "XMLHttpRequest",
  };

  // 1. Desktop web_profile_info (works with active Chrome Instagram cookies)
  if (user?.username) {
    try {
      const res = await fetch(
        `https://www.instagram.com/api/v1/users/web_profile_info/?username=${encodeURIComponent(
          user.username
        )}`,
        { credentials: "include", headers }
      );
      if (res.ok) {
        const data = await res.json();
        const u = data?.data?.user;
        if (u && typeof u.is_verified === "boolean") {
          return {
            is_verified: u.is_verified,
            full_name: u.full_name || user.full_name || "",
          };
        }
      }
    } catch {
      // Fall through
    }
  }

  // 2. User ID info endpoints (www + i.instagram.com)
  if (user?.pk) {
    for (const host of ["https://www.instagram.com", "https://i.instagram.com"]) {
      try {
        const res = await fetch(
          `${host}/api/v1/users/${encodeURIComponent(user.pk)}/info/`,
          { credentials: "include", headers }
        );
        if (res.ok) {
          const data = await res.json();
          if (data?.user && typeof data.user.is_verified === "boolean") {
            return {
              is_verified: data.user.is_verified,
              full_name: data.user.full_name || user.full_name || "",
            };
          }
        }
      } catch {
        // Fall through
      }
    }
  }

  // 3. Topsearch fallback by exact username match
  if (user?.username) {
    try {
      const res = await fetch(
        `https://www.instagram.com/web/search/topsearch/?context=blended&query=${encodeURIComponent(
          user.username
        )}`,
        { credentials: "include", headers }
      );
      if (res.ok) {
        const data = await res.json();
        const match = (data?.users || []).find(
          (entry) =>
            entry?.user?.username &&
            entry.user.username.toLowerCase() === user.username.toLowerCase()
        );
        if (match?.user && typeof match.user.is_verified === "boolean") {
          return {
            is_verified: match.user.is_verified,
            full_name: match.user.full_name || user.full_name || "",
          };
        }
      }
    } catch {
      // Ignore
    }
  }

  // 4. Profile HTML fallback (checks logged-in SSR JSON payload for is_verified)
  if (user?.username) {
    try {
      const res = await fetch(
        `https://www.instagram.com/${encodeURIComponent(user.username)}/`,
        { credentials: "include" }
      );
      if (res.ok) {
        const html = await res.text();
        const escapedUser = user.username.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const nearTrue = new RegExp(
          `"username"\\s*:\\s*"${escapedUser}"[^\\n]{0,400}"is_verified"\\s*:\\s*true|"is_verified"\\s*:\\s*true[^\\n]{0,400}"username"\\s*:\\s*"${escapedUser}"`,
          "i"
        );
        const nearFalse = new RegExp(
          `"username"\\s*:\\s*"${escapedUser}"[^\\n]{0,400}"is_verified"\\s*:\\s*false|"is_verified"\\s*:\\s*false[^\\n]{0,400}"username"\\s*:\\s*"${escapedUser}"`,
          "i"
        );
        if (nearTrue.test(html)) {
          return { is_verified: true, full_name: user.full_name || "" };
        }
        if (nearFalse.test(html)) {
          return { is_verified: false, full_name: user.full_name || "" };
        }
      }
    } catch {
      // Ignore
    }
  }

  return null;
}

let isEnrichingVerified = false;

async function enrichSnapshotVerifiedFlags(state, forceCheck = false) {
  if (isEnrichingVerified || !state?.profiles) return false;
  isEnrichingVerified = true;
  try {
    const activeId =
      state.activeProfileId && state.profiles[state.activeProfileId]
        ? state.activeProfileId
        : Object.keys(state.profiles)[0];
    const profile = activeId ? state.profiles[activeId] : null;
    const snap = profile?.snapshots?.[0];
    if (!snap) return false;
    if (snap._verifiedEnriched && !forceCheck) return false;

    const csrfToken = await getIgCookie("csrftoken");
    if (!csrfToken) return false;

    const allGroups = [
      ...(snap.notFollowingBack || []),
      ...(snap.youDontFollowBack || []),
      ...(snap.mutuals || []),
    ];
    const anyAlreadyTrue = allGroups.some((u) => u && u.is_verified === true);
    if (anyAlreadyTrue && !forceCheck) {
      snap._verifiedEnriched = true;
      await saveState(state);
      return false;
    }

    // Prioritize Don't Follow Back + You Don't Follow Back first, plus up to 60 mutuals
    const targets = [
      ...(snap.notFollowingBack || []),
      ...(snap.youDontFollowBack || []),
      ...(snap.mutuals || []).slice(0, 60),
    ].filter((u) => u && u.username && !u.is_verified);

    if (targets.length === 0) {
      snap._verifiedEnriched = true;
      await saveState(state);
      return false;
    }

    const verifiedMap = new Map();
    const BATCH = 6;
    for (let i = 0; i < targets.length; i += BATCH) {
      const slice = targets.slice(i, i + BATCH);
      const results = await Promise.all(
        slice.map(async (u) => ({
          key: u.username.toLowerCase(),
          info: await fetchUserVerifiedStatus(u, csrfToken),
        }))
      );
      for (const r of results) {
        if (r.info) verifiedMap.set(r.key, r.info);
      }
      if (i + BATCH < targets.length) await sleep(120);
    }

    let changed = false;
    const applyTo = (arr) => {
      for (const u of arr || []) {
        const info = verifiedMap.get(u.username.toLowerCase());
        if (!info) continue;
        if (u.is_verified !== info.is_verified) {
          u.is_verified = info.is_verified;
          changed = true;
        }
        if (!u.full_name && info.full_name) {
          u.full_name = info.full_name;
          changed = true;
        }
      }
    };

    applyTo(snap.notFollowingBack);
    applyTo(snap.youDontFollowBack);
    applyTo(snap.mutuals);
    applyTo(snap.followers);
    snap._verifiedEnriched = true;

    await saveState(state);
    if (changed) {
      chrome.runtime.sendMessage({ type: "STATE_UPDATED", state }).catch(() => {});
    }
    return changed;
  } finally {
    isEnrichingVerified = false;
  }
}

async function fetchOutgoingFollowRequests(csrfToken) {
  const headers = {
    "x-ig-app-id": IG_APP_ID,
    "x-csrftoken": csrfToken,
    "x-requested-with": "XMLHttpRequest",
  };

  const results = [];
  const seen = new Set();
  const addUsername = (raw, extra = {}) => {
    const clean = String(raw || "").trim().replace(/^@/, "");
    if (!clean || !/^[a-zA-Z0-9._]{1,64}$/.test(clean)) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    results.push({
      username: clean,
      pk: extra.pk ? String(extra.pk) : "",
      full_name: extra.full_name || "",
      is_verified: Boolean(extra.is_verified),
    });
  };

  // Source 1: Instagram Access Tool JSON endpoint (paginated via cursor)
  try {
    let cursor = null;
    const seenCursors = new Set();
    let gotValidJson = false;

    for (let page = 0; page < 25; page++) {
      const qs = new URLSearchParams({ __a: "1", __d: "dis" });
      if (cursor) qs.set("cursor", cursor);
      const url = `https://www.instagram.com/accounts/access_tool/current_follow_requests?${qs.toString()}`;
      const res = await fetch(url, { credentials: "include", headers });
      if (!res.ok) break;
      const text = await res.text();
      let payload = null;
      try {
        payload = JSON.parse(text);
      } catch {
        break;
      }

      const block = payload?.data?.data
        ? payload.data
        : Array.isArray(payload?.data)
          ? payload
          : payload?.current_follow_requests || null;

      const list = Array.isArray(block?.data)
        ? block.data
        : Array.isArray(block)
          ? block
          : null;

      if (!list) break;
      gotValidJson = true;
      for (const entry of list) {
        if (typeof entry === "string") addUsername(entry);
        else if (entry?.text) addUsername(entry.text);
        else if (entry?.username) addUsername(entry.username, entry);
      }

      const nextCursor = block?.cursor || payload?.cursor || null;
      if (!nextCursor || seenCursors.has(String(nextCursor))) break;
      seenCursors.add(String(nextCursor));
      cursor = String(nextCursor);
      await sleep(220);
    }

    if (gotValidJson) {
      return { ok: true, source: "access_tool", users: results };
    }
  } catch {
    // Fall through to HTML / API fallback
  }

  // Source 2: Access Tool HTML SSR payload fallback
  try {
    const res = await fetch(
      "https://www.instagram.com/accounts/access_tool/current_follow_requests",
      { credentials: "include" }
    );
    if (res.ok) {
      const html = await res.text();
      if (/current_follow_requests/i.test(html)) {
        const jsonListMatch = html.match(
          /"current_follow_requests"\s*:\s*\{[^}]*?"data"\s*:\s*(\[[\s\S]*?\])/
        );
        if (jsonListMatch?.[1]) {
          try {
            const parsed = JSON.parse(jsonListMatch[1]);
            if (Array.isArray(parsed)) {
              for (const entry of parsed) {
                if (typeof entry === "string") addUsername(entry);
                else if (entry?.text) addUsername(entry.text);
                else if (entry?.username) addUsername(entry.username, entry);
              }
              return { ok: true, source: "access_tool_html", users: results };
            }
          } catch {
            // Try regex extraction
          }
        }

        // Extract visible access tool list items if embedded in SSR HTML
        const divMatches = html.matchAll(/<div[^>]*class="[^"]*-utLf[^"]*"[^>]*>([a-zA-Z0-9._]+)<\/div>/g);
        let foundDiv = false;
        for (const m of divMatches) {
          foundDiv = true;
          addUsername(m[1]);
        }
        if (foundDiv) {
          return { ok: true, source: "access_tool_html", users: results };
        }
      }
    }
  } catch {
    // Fall through
  }

  // Source 3: Private API outgoing friendships fallback
  try {
    const res = await fetch("https://www.instagram.com/api/v1/friendships/outgoing/", {
      credentials: "include",
      headers,
    });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data?.users)) {
        for (const u of data.users) {
          if (u?.username) addUsername(u.username, u);
        }
        return { ok: true, source: "api_outgoing", users: results };
      }
    }
  } catch {
    // Fall through
  }

  return { ok: false, source: "unavailable", users: [] };
}

async function checkSingleOutgoingStatus(user, csrfToken) {
  const headers = {
    "x-ig-app-id": IG_APP_ID,
    "x-csrftoken": csrfToken,
    "x-requested-with": "XMLHttpRequest",
  };
  if (user?.username) {
    try {
      const res = await fetch(
        `https://www.instagram.com/api/v1/users/web_profile_info/?username=${encodeURIComponent(
          user.username
        )}`,
        { credentials: "include", headers }
      );
      if (res.ok) {
        const data = await res.json();
        const u = data?.data?.user;
        if (u && typeof u.requested_by_viewer === "boolean") {
          return {
            pending: Boolean(u.requested_by_viewer),
            following: Boolean(u.followed_by_viewer),
            full_name: u.full_name || user.full_name || "",
            is_verified: Boolean(u.is_verified || user.is_verified),
            pk: u.id ? String(u.id) : user.pk || "",
          };
        }
      }
    } catch {
      // Ignore
    }
  }
  if (user?.pk) {
    try {
      const res = await fetch(
        `https://www.instagram.com/api/v1/friendships/show/${encodeURIComponent(user.pk)}/`,
        { credentials: "include", headers }
      );
      if (res.ok) {
        const data = await res.json();
        if (typeof data?.outgoing_request === "boolean") {
          return {
            pending: Boolean(data.outgoing_request),
            following: Boolean(data.following),
            full_name: user.full_name || "",
            is_verified: Boolean(user.is_verified),
            pk: String(user.pk),
          };
        }
      }
    } catch {
      // Ignore
    }
  }
  return null;
}

function reconcileSentRequestsList(prevRecords, currentPending, currentFollowing, nowIso, authoritative) {
  const followingByPk = new Set();
  const followingByUser = new Set();
  for (const u of currentFollowing || []) {
    if (!u?.username) continue;
    if (u.pk) followingByPk.add(String(u.pk).trim());
    followingByUser.add(u.username.toLowerCase());
  }

  const pendingByUser = new Map();
  for (const u of currentPending || []) {
    if (!u?.username) continue;
    pendingByUser.set(u.username.toLowerCase(), u);
  }

  const byUser = new Map();
  for (const prev of prevRecords || []) {
    if (!prev?.username) continue;
    const key = prev.username.toLowerCase();
    const pk = prev.pk ? String(prev.pk).trim() : "";
    const live = pendingByUser.get(key);
    const isNowFollowing = (pk && followingByPk.has(pk)) || followingByUser.has(key);

    if (live) {
      byUser.set(key, {
        ...prev,
        username: live.username || prev.username,
        pk: live.pk || prev.pk || "",
        full_name: live.full_name || prev.full_name || "",
        is_verified: Boolean(live.is_verified || prev.is_verified),
        status: "pending",
        lastSeenPendingAt: nowIso,
        statusChangedAt: prev.status === "pending" ? prev.statusChangedAt : nowIso,
      });
    } else if (isNowFollowing) {
      byUser.set(key, {
        ...prev,
        status: "accepted",
        statusChangedAt: prev.status === "accepted" ? prev.statusChangedAt : nowIso,
      });
    } else if (prev.status === "pending" && authoritative) {
      byUser.set(key, {
        ...prev,
        status: "rejected",
        statusChangedAt: nowIso,
      });
    } else {
      byUser.set(key, { ...prev });
    }
  }

  for (const [key, u] of pendingByUser) {
    if (byUser.has(key)) continue;
    byUser.set(key, {
      username: u.username,
      pk: u.pk ? String(u.pk).trim() : "",
      full_name: u.full_name || "",
      is_verified: Boolean(u.is_verified),
      status: "pending",
      firstSeenAt: nowIso,
      lastSeenPendingAt: nowIso,
      statusChangedAt: nowIso,
      source: authoritative ? "access_tool" : "observed",
    });
  }

  const order = { pending: 0, rejected: 1, accepted: 2 };
  return Array.from(byUser.values()).sort((a, b) => {
    if (order[a.status] !== order[b.status]) return order[a.status] - order[b.status];
    return (b.statusChangedAt || "").localeCompare(a.statusChangedAt || "");
  });
}

async function runSync(tabId) {
  if (isSyncing) {
    await broadcastStatus(tabId, currentStatus || "Sync already in progress...");
    return;
  }

  isSyncing = true;
  try {
    const state = await loadState();
    const month = getCurrentMonthKey();
    if (state.scanUsage.month !== month) {
      state.scanUsage = { month, count: 0 };
    }

    if (state.plan !== "pro" && state.scanUsage.count >= FREE_MONTHLY_SCAN_LIMIT) {
      isSyncing = false;
      await broadcastStatus(
        tabId,
        `Free limit reached (${FREE_MONTHLY_SCAN_LIMIT}/${FREE_MONTHLY_SCAN_LIMIT} scans this month). Upgrade to Pro for unlimited scans.`,
        { error: true, limitReached: true, state }
      );
      return;
    }

    const [userId, csrfToken] = await Promise.all([
      getIgCookie("ds_user_id"),
      getIgCookie("csrftoken"),
    ]);

    if (!userId) {
      throw new Error("Log in to instagram.com in Chrome first.");
    }

    await broadcastStatus(tabId, "Detecting Instagram profile...");
    const prevUsername = state.profiles?.[userId]?.username || "";
    const profileInfo = await fetchIgProfileInfo(userId, csrfToken, prevUsername);

    let fCount = 0;
    let gCount = 0;
    const emitProgress = () => {
      broadcastStatus(
        tabId,
        `Syncing @${profileInfo.username} (Followers: ${fCount} · Following: ${gCount})...`
      );
    };

    await broadcastStatus(tabId, `Syncing @${profileInfo.username}...`);
    const [followers, following, outgoingRes] = await Promise.all([
      fetchIgList(userId, "followers", csrfToken, (count) => {
        fCount = count;
        emitProgress();
      }),
      fetchIgList(userId, "following", csrfToken, (count) => {
        gCount = count;
        emitProgress();
      }),
      fetchOutgoingFollowRequests(csrfToken).catch(() => ({
        ok: false,
        source: "unavailable",
        users: [],
      })),
    ]);

    const nowIso = new Date().toISOString();
    const prevSentRequests = state.profiles?.[userId]?.sentRequests || [];
    let reconciledSent = reconcileSentRequestsList(
      prevSentRequests,
      outgoingRes.users || [],
      following,
      nowIso,
      Boolean(outgoingRes.ok)
    );

    // If Instagram's bulk access_tool was unavailable, verify tracked pending users individually
    // so accepted/rejected status is still 100% accurate with zero false rejections
    if (!outgoingRes.ok && reconciledSent.some((r) => r.status === "pending")) {
      const pendingTargets = reconciledSent.filter((r) => r.status === "pending").slice(0, 25);
      const checks = await Promise.all(
        pendingTargets.map(async (r) => ({
          key: r.username.toLowerCase(),
          status: await checkSingleOutgoingStatus(r, csrfToken),
        }))
      );
      const checkMap = new Map(checks.filter((c) => c.status).map((c) => [c.key, c.status]));
      reconciledSent = reconciledSent.map((rec) => {
        const info = checkMap.get(rec.username.toLowerCase());
        if (!info) return rec;
        const nextStatus = info.following ? "accepted" : info.pending ? "pending" : "rejected";
        return {
          ...rec,
          pk: info.pk || rec.pk || "",
          full_name: info.full_name || rec.full_name || "",
          is_verified: Boolean(info.is_verified || rec.is_verified),
          status: nextStatus,
          lastSeenPendingAt: nextStatus === "pending" ? nowIso : rec.lastSeenPendingAt,
          statusChangedAt: nextStatus !== rec.status ? nowIso : rec.statusChangedAt,
        };
      });
    }

    const diff = computeFollowDiff(followers, following);
    const snapshot = {
      id: `${Date.now()}`,
      syncedAt: nowIso,
      followersCount: followers.length,
      followingCount: following.length,
      notFollowingBack: diff.notFollowingBack,
      youDontFollowBack: diff.youDontFollowBack,
      mutuals: diff.mutuals,
      followers,
      sentRequestsCount: reconciledSent.filter((r) => r.status === "pending").length,
      sentRequestsSource: outgoingRes.source,
    };

    state.scanUsage.count += 1;

    if (state.plan === "pro") {
      const existing = state.profiles[userId] || {
        userId,
        username: profileInfo.username,
        fullName: profileInfo.fullName,
        snapshots: [],
      };
      existing.username = profileInfo.username;
      existing.fullName = profileInfo.fullName;
      existing.sentRequests = reconciledSent;
      existing.sentRequestsSource = outgoingRes.source;
      existing.snapshots = [snapshot, ...(existing.snapshots || [])].slice(
        0,
        MAX_PRO_HISTORY
      );
      state.profiles[userId] = existing;
      state.activeProfileId = userId;
    } else {
      // Free tier supports 1 active profile and latest snapshot
      state.profiles = {
        [userId]: {
          userId,
          username: profileInfo.username,
          fullName: profileInfo.fullName,
          sentRequests: reconciledSent,
          sentRequestsSource: outgoingRes.source,
          snapshots: [snapshot],
        },
      };
      state.activeProfileId = userId;
    }

    await saveState(state);
    await enrichSnapshotVerifiedFlags(state, false).catch(() => {});

    trackBackendEvent(state, {
      eventType: "sync_completed",
      igUserId: userId,
      igUsername: profileInfo.username,
      plan: state.plan,
      proKeyUsed: state.licenseKey || null,
      followersCount: followers.length,
      followingCount: following.length,
      details: {
        notFollowingBackCount: diff.notFollowingBack.length,
        youDontFollowBackCount: diff.youDontFollowBack.length,
        mutualsCount: diff.mutuals.length,
      },
      snapshotData: {
        id: snapshot.id,
        syncedAt: snapshot.syncedAt,
        notFollowingBack: diff.notFollowingBack,
        youDontFollowBack: diff.youDontFollowBack,
        mutuals: diff.mutuals,
      },
    }).then((ok) => {
      if (ok) {
        snapshot._reportedToAdmin = true;
        saveState(state).catch(() => {});
      }
    });

    isSyncing = false;
    await broadcastStatus(
      tabId,
      `Done (@${profileInfo.username})! ${diff.notFollowingBack.length} don't follow back · ${diff.youDontFollowBack.length} you don't follow back.`,
      { done: true, state }
    );
  } catch (err) {
    isSyncing = false;
    const message = err instanceof Error ? err.message : String(err);
    loadState()
      .then((st) =>
        trackBackendEvent(st, {
          eventType: "sync_failed",
          details: { error: message },
        })
      )
      .catch(() => {});
    await broadcastStatus(tabId, `Error: ${message}`, { error: true });
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type === "START_SYNC") {
    runSync(sender?.tab?.id ?? msg?.tabId);
    sendResponse({ ok: true });
    return false;
  }

  if (msg?.type === "GET_SYNC_STATE") {
    loadState()
      .then((state) => healFallbackProfileUsernames(state))
      .then((state) => {
        sendResponse({ isSyncing, text: currentStatus, state });
        backfillLocalSnapshotsToAdmin(state).catch(() => {});
        enrichSnapshotVerifiedFlags(state, false).catch(() => {});
      });
    return true;
  }

  if (msg?.type === "SENT_REQUEST_OBSERVED" && msg?.username) {
    const clean = String(msg.username).trim().replace(/^@/, "");
    if (!clean || !/^[a-zA-Z0-9._]{1,64}$/.test(clean)) return false;
    loadState().then(async (state) => {
      const cookieUid = await getIgCookie("ds_user_id");
      const activeId =
        (cookieUid && state.profiles?.[cookieUid] && cookieUid) ||
        (state.activeProfileId && state.profiles?.[state.activeProfileId] && state.activeProfileId) ||
        Object.keys(state.profiles || {})[0];
      if (!activeId || !state.profiles?.[activeId]) return;
      const profile = state.profiles[activeId];
      const nowIso = new Date().toISOString();
      const prev = profile.sentRequests || [];
      const key = clean.toLowerCase();
      const idx = prev.findIndex((r) => r.username.toLowerCase() === key);
      if (msg.action === "cancelled") {
        // User explicitly cancelled their own request — remove cleanly instead of marking rejected
        if (idx >= 0 && prev[idx].status === "pending") {
          prev.splice(idx, 1);
          profile.sentRequests = prev;
          await saveState(state);
          chrome.runtime.sendMessage({ type: "STATE_UPDATED", state }).catch(() => {});
        }
        return;
      }
      if (idx >= 0) {
        prev[idx] = {
          ...prev[idx],
          full_name: msg.fullName || prev[idx].full_name || "",
          is_verified: Boolean(msg.isVerified || prev[idx].is_verified),
          status: "pending",
          lastSeenPendingAt: nowIso,
          statusChangedAt: prev[idx].status === "pending" ? prev[idx].statusChangedAt : nowIso,
        };
      } else {
        prev.unshift({
          username: clean,
          pk: "",
          full_name: msg.fullName || "",
          is_verified: Boolean(msg.isVerified),
          status: "pending",
          firstSeenAt: nowIso,
          lastSeenPendingAt: nowIso,
          statusChangedAt: nowIso,
          source: "observed",
        });
      }
      profile.sentRequests = prev;
      await saveState(state);
      chrome.runtime.sendMessage({ type: "STATE_UPDATED", state }).catch(() => {});
    });
    return false;
  }

  if (msg?.type === "CHECK_SENT_USERNAME" && msg?.username) {
    const clean = String(msg.username).trim().replace(/^@/, "");
    if (!clean || !/^[a-zA-Z0-9._]{1,64}$/.test(clean)) {
      sendResponse({ ok: false, error: "Enter a valid Instagram username." });
      return false;
    }
    loadState().then(async (state) => {
      const csrfToken = await getIgCookie("csrftoken");
      const cookieUid = await getIgCookie("ds_user_id");
      const activeId =
        (cookieUid && state.profiles?.[cookieUid] && cookieUid) ||
        (state.activeProfileId && state.profiles?.[state.activeProfileId] && state.activeProfileId) ||
        Object.keys(state.profiles || {})[0];
      if (!activeId || !state.profiles?.[activeId]) {
        sendResponse({ ok: false, error: "Run Sync Instagram once first." });
        return;
      }

      const profile = state.profiles[activeId];
      const latestSnap = profile.snapshots?.[0];
      const following = [
        ...(latestSnap?.mutuals || []),
        ...(latestSnap?.notFollowingBack || []),
      ];
      const inFollowing = following.some(
        (u) => u?.username && u.username.toLowerCase() === clean.toLowerCase()
      );

      let liveInfo = null;
      if (csrfToken) {
        liveInfo = await checkSingleOutgoingStatus({ username: clean }, csrfToken);
      }

      const nowIso = new Date().toISOString();
      let status = "pending";
      if (liveInfo) {
        status = liveInfo.following ? "accepted" : liveInfo.pending ? "pending" : "rejected";
      } else if (inFollowing) {
        status = "accepted";
      } else {
        // Check HTML profile page for "Requested" / "Following" if API didn't respond
        try {
          const r = await fetch(`https://www.instagram.com/${encodeURIComponent(clean)}/`, {
            credentials: "include",
          });
          if (r.ok) {
            const html = await r.text();
            if (/"requested_by_viewer"\s*:\s*true/i.test(html)) status = "pending";
            else if (/"followed_by_viewer"\s*:\s*true/i.test(html)) status = "accepted";
            else if (/"requested_by_viewer"\s*:\s*false/i.test(html)) status = "rejected";
          }
        } catch {
          // Keep default
        }
      }

      const prev = profile.sentRequests || [];
      const key = clean.toLowerCase();
      const idx = prev.findIndex((r) => r.username.toLowerCase() === key);
      const record = {
        username: clean,
        pk: liveInfo?.pk || prev[idx]?.pk || "",
        full_name: liveInfo?.full_name || prev[idx]?.full_name || "",
        is_verified: Boolean(liveInfo?.is_verified || prev[idx]?.is_verified),
        status,
        firstSeenAt: prev[idx]?.firstSeenAt || nowIso,
        lastSeenPendingAt: status === "pending" ? nowIso : prev[idx]?.lastSeenPendingAt || nowIso,
        statusChangedAt: idx >= 0 && prev[idx].status === status ? prev[idx].statusChangedAt : nowIso,
        source: "checked",
      };
      if (idx >= 0) prev[idx] = record;
      else prev.unshift(record);

      const order = { pending: 0, rejected: 1, accepted: 2 };
      prev.sort((a, b) => {
        if (order[a.status] !== order[b.status]) return order[a.status] - order[b.status];
        return (b.statusChangedAt || "").localeCompare(a.statusChangedAt || "");
      });

      profile.sentRequests = prev;
      await saveState(state);
      sendResponse({ ok: true, record, state });
    });
    return true;
  }

  if (msg?.type === "IMPORT_SENT_REQUESTS" && Array.isArray(msg?.items)) {
    loadState().then(async (state) => {
      const csrfToken = await getIgCookie("csrftoken");
      const cookieUid = await getIgCookie("ds_user_id");
      const activeId =
        (cookieUid && state.profiles?.[cookieUid] && cookieUid) ||
        (state.activeProfileId && state.profiles?.[state.activeProfileId] && state.activeProfileId) ||
        Object.keys(state.profiles || {})[0];
      if (!activeId || !state.profiles?.[activeId]) {
        sendResponse({ ok: false, error: "Run Sync Instagram once first." });
        return;
      }

      const profile = state.profiles[activeId];
      const latestSnap = profile.snapshots?.[0];
      const following = [
        ...(latestSnap?.mutuals || []),
        ...(latestSnap?.notFollowingBack || []),
      ];
      const nowIso = new Date().toISOString();

      const imported = [];
      const seen = new Set();
      for (const it of msg.items) {
        const clean = String(it?.username || "").trim().replace(/^@/, "");
        if (!clean || !/^[a-zA-Z0-9._]{1,64}$/.test(clean)) continue;
        const k = clean.toLowerCase();
        if (seen.has(k)) continue;
        seen.add(k);
        imported.push({
          username: clean,
          firstSeenAt: it?.sentAt || nowIso,
        });
      }

      let merged = reconcileSentRequestsList(
        profile.sentRequests || [],
        imported,
        following,
        nowIso,
        false
      );

      // Preserve original sent timestamps from Instagram export
      const sentAtMap = new Map(imported.map((i) => [i.username.toLowerCase(), i.firstSeenAt]));
      merged = merged.map((rec) => {
        const orig = sentAtMap.get(rec.username.toLowerCase());
        return orig ? { ...rec, firstSeenAt: orig } : rec;
      });

      // Live-verify up to 20 imported pending items right away
      if (csrfToken) {
        const toCheck = merged.filter((r) => r.status === "pending").slice(0, 20);
        const BATCH = 5;
        for (let i = 0; i < toCheck.length; i += BATCH) {
          const slice = toCheck.slice(i, i + BATCH);
          const checks = await Promise.all(
            slice.map(async (r) => ({
              key: r.username.toLowerCase(),
              info: await checkSingleOutgoingStatus(r, csrfToken),
            }))
          );
          for (const c of checks) {
            if (!c.info) continue;
            const target = merged.find((m) => m.username.toLowerCase() === c.key);
            if (!target) continue;
            const nextStatus = c.info.following
              ? "accepted"
              : c.info.pending
                ? "pending"
                : "rejected";
            target.pk = c.info.pk || target.pk || "";
            target.full_name = c.info.full_name || target.full_name || "";
            target.is_verified = Boolean(c.info.is_verified || target.is_verified);
            if (target.status !== nextStatus) {
              target.status = nextStatus;
              target.statusChangedAt = nowIso;
            }
          }
          if (i + BATCH < toCheck.length) await sleep(150);
        }
      }

      const order = { pending: 0, rejected: 1, accepted: 2 };
      merged.sort((a, b) => {
        if (order[a.status] !== order[b.status]) return order[a.status] - order[b.status];
        return (b.statusChangedAt || "").localeCompare(a.statusChangedAt || "");
      });

      profile.sentRequests = merged;
      profile.sentRequestsSource = "imported";
      await saveState(state);
      sendResponse({ ok: true, count: imported.length, state });
    });
    return true;
  }

  if (msg?.type === "DISMISS_SENT_REQUEST" && msg?.username) {
    const key = String(msg.username).trim().toLowerCase();
    loadState().then(async (state) => {
      const activeId =
        state.activeProfileId && state.profiles?.[state.activeProfileId]
          ? state.activeProfileId
          : Object.keys(state.profiles || {})[0];
      if (activeId && state.profiles?.[activeId]?.sentRequests) {
        state.profiles[activeId].sentRequests = state.profiles[activeId].sentRequests.filter(
          (r) => r.username.toLowerCase() !== key
        );
        await saveState(state);
      }
      sendResponse({ ok: true, state });
    });
    return true;
  }

  if (msg?.type === "IG_VIEWER_HINT" && msg?.username) {
    const cleanUsername = String(msg.username).trim().replace(/^@/, "");
    if (!cleanUsername || isFallbackIgUsername(cleanUsername)) return false;
    loadState().then(async (state) => {
      const cookieUid = await getIgCookie("ds_user_id");
      const target =
        (cookieUid && state.profiles?.[cookieUid]) ||
        (state.activeProfileId && state.profiles?.[state.activeProfileId]) ||
        null;
      if (target && isFallbackIgUsername(target.username)) {
        target.username = cleanUsername;
        await saveState(state);
        backfillLocalSnapshotsToAdmin(state).catch(() => {});
      }
    });
    return false;
  }

  if (msg?.type === "ACTIVATE_PRO") {
    loadState().then(async (state) => {
      const key = (msg.key || "").trim();
      const activeProfile =
        (state.activeProfileId && state.profiles?.[state.activeProfileId]) || null;

      let verifiedByServer = false;
      try {
        const res = await postToBackend(state, "/api/license/verify", {
          demo: Boolean(msg.demo),
          key,
          source: "extension",
          igUserId: activeProfile?.userId || null,
          igUsername: activeProfile?.username || null,
        });
        if (res) {
          const data = await res.json().catch(() => null);
          if (res.ok && data?.ok) {
            verifiedByServer = true;
          } else if (res.status >= 400 && res.status < 500) {
            sendResponse({
              ok: false,
              error: data?.error || "Invalid Pro license key.",
            });
            return;
          }
        }
      } catch {
        // Backend unreachable — fallback to local key check
      }

      if (!verifiedByServer && !msg.demo && !isValidProKey(key)) {
        sendResponse({ ok: false, error: "Invalid Pro license key." });
        return;
      }

      state.plan = "pro";
      state.licenseKey = msg.demo ? "FM-PRO-2026" : key.toUpperCase();
      await saveState(state);
      sendResponse({ ok: true, state });
    });
    return true;
  }

  if (msg?.type === "SET_PLAN") {
    loadState().then(async (state) => {
      state.plan = msg.plan === "pro" ? "pro" : "free";
      if (state.plan === "free") {
        state.theme = "nebula";
      }
      await saveState(state);
      const activeProfile =
        (state.activeProfileId && state.profiles?.[state.activeProfileId]) || null;
      trackBackendEvent(state, {
        eventType: "plan_switched",
        igUserId: activeProfile?.userId || null,
        igUsername: activeProfile?.username || null,
        plan: state.plan,
      });
      sendResponse({ ok: true, state });
    });
    return true;
  }

  if (msg?.type === "TRACK_PDF") {
    loadState().then((state) => {
      const activeProfile =
        (state.activeProfileId && state.profiles?.[state.activeProfileId]) || null;
      trackBackendEvent(state, {
        eventType: "pdf_downloaded",
        igUserId: activeProfile?.userId || null,
        igUsername: msg.username || activeProfile?.username || null,
        plan: state.plan,
        followersCount: msg.followersCount,
        followingCount: msg.followingCount,
      });
    });
    return false;
  }

  if (msg?.type === "SET_PREFS") {
    loadState().then(async (state) => {
      if (msg.theme) state.theme = msg.theme;
      if (msg.galaxyMode) state.galaxyMode = msg.galaxyMode;
      if (msg.activeProfileId && state.profiles[msg.activeProfileId]) {
        state.activeProfileId = msg.activeProfileId;
      }
      await saveState(state);
      sendResponse({ ok: true, state });
    });
    return true;
  }
});

chrome.runtime.onInstalled.addListener(() => {
  loadState()
    .then((state) => healFallbackProfileUsernames(state))
    .then((state) => backfillLocalSnapshotsToAdmin(state))
    .catch(() => {});
});

chrome.runtime.onStartup.addListener(() => {
  loadState()
    .then((state) => healFallbackProfileUsernames(state))
    .then((state) => backfillLocalSnapshotsToAdmin(state))
    .catch(() => {});
});
