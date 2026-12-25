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
const DEFAULT_BACKEND_URL = "https://followmatrix.vercel.app";
const FALLBACK_BACKEND_URLS = [
  "https://follomatrix.vercel.app",
  "https://follow-matrix.vercel.app",
  "http://127.0.0.1:3000",
  "http://localhost:3000",
];

// Salted SHA-256 hashes of permanent Owner VIP accounts (zero keys, zero plaintext handles)
const OWNER_VIP_HASHES = new Set([
  "22091687ce27fdecd44150015116ec5044b10c74c83096622ae2250f6280b3e0",
  "93554a8b73c5992d9a6778324dd776d12ed18195dba003f7fb75752c13224ab0",
]);

async function isOwnerVipHandle(username) {
  const clean = String(username || "").trim().replace(/^@/, "").toLowerCase();
  if (!clean) return false;
  try {
    const bytes = new TextEncoder().encode(`fm_owner_v1:${clean}`);
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    const hex = Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
    return OWNER_VIP_HASHES.has(hex);
  } catch {
    return false;
  }
}

async function applyOwnerVipLocally(state, extraUsername = "") {
  if (!state) return false;
  const activeProfile =
    (state.activeProfileId && state.profiles?.[state.activeProfileId]) || null;
  const candidates = [extraUsername, activeProfile?.username].filter(Boolean);
  let matched = false;
  for (const name of candidates) {
    if (await isOwnerVipHandle(name)) {
      matched = true;
      break;
    }
  }
  if (matched) {
    const changed = state.plan !== "pro" || !state.ownerVip;
    state.plan = "pro";
    state.ownerVip = true;
    if (changed) {
      await saveState(state);
    }
    return true;
  }
  return false;
}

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

async function postToBackend(state, path, body, timeoutMs = 3500) {
  const candidates = getBackendCandidates(state);
  const attempts = candidates.map(async (base) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`${base}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      clearTimeout(timer);
      const ct = (res.headers.get("content-type") || "").toLowerCase();
      if (
        ct.includes("application/json") &&
        (res.ok || (res.status >= 400 && res.status < 500 && res.status !== 404 && res.status !== 405))
      ) {
        return res;
      }
      throw new Error(`Invalid backend response (${res.status})`);
    } catch (err) {
      clearTimeout(timer);
      throw err;
    }
  });
  try {
    return await Promise.any(attempts);
  } catch {
    return null;
  }
}

async function getFromBackend(state, path, timeoutMs = 3500) {
  const candidates = getBackendCandidates(state);
  const attempts = candidates.map(async (base) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`${base}${path}`, {
        method: "GET",
        signal: controller.signal,
      });
      clearTimeout(timer);
      const ct = (res.headers.get("content-type") || "").toLowerCase();
      if (res.ok && ct.includes("application/json")) {
        return res;
      }
      throw new Error(`Invalid backend GET response (${res.status})`);
    } catch (err) {
      clearTimeout(timer);
      throw err;
    }
  });
  try {
    return await Promise.any(attempts);
  } catch {
    return null;
  }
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
  const reported = [];
  for (const p of Object.values(state.profiles)) {
    for (const s of p?.snapshots || []) {
      if (s._reportedAs === p.username && !isFallbackIgUsername(p.username)) continue;
      if (s._reportedToAdmin && s._reportedAs === p.username) continue;
      const ok = await trackBackendEvent(state, {
        eventType: "backfill_snapshot",
        igUserId: p.userId,
        igUsername: p.username,
        plan: state.plan,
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
        reported.push({ userId: p.userId, snapId: s.id, username: p.username });
      }
    }
  }
  if (reported.length > 0) {
    const fresh = await loadState();
    for (const item of reported) {
      const snap = (fresh.profiles?.[item.userId]?.snapshots || []).find(
        (x) => x.id === item.snapId
      );
      if (snap) {
        snap._reportedToAdmin = true;
        snap._reportedAs = item.username;
      }
    }
    await saveState(fresh);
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

async function syncPlanFromBackend(state) {
  if (await applyOwnerVipLocally(state)) {
    return { ok: true, found: true, plan: "pro", ownerVip: true, state };
  }
  const activeProfile =
    (state?.activeProfileId && state.profiles?.[state.activeProfileId]) || null;
  if (!activeProfile?.userId && !activeProfile?.username) {
    return { ok: true, found: false, plan: state?.plan || "free", state };
  }

  try {
    const res = await postToBackend(state, "/api/plan/status", {
      igUserId: activeProfile.userId || null,
      igUsername: activeProfile.username || null,
    });
    if (!res || !res.ok) {
      return { ok: false, error: "Could not reach server.", state };
    }
    const data = await res.json().catch(() => null);
    if (!data?.ok) {
      return { ok: false, error: data?.error || "Status check failed.", state };
    }

    const fresh = await loadState();
    if (data.found) {
      const serverPlan = data.plan === "pro" ? "pro" : "free";
      const isOwnerVip = Boolean(data.ownerVip);
      let changed = false;

      if (fresh.plan !== serverPlan) {
        fresh.plan = serverPlan;
        if (serverPlan === "free") fresh.theme = "nebula";
        changed = true;
      }
      if (Boolean(fresh.ownerVip) !== isOwnerVip) {
        fresh.ownerVip = isOwnerVip;
        if (!isOwnerVip) fresh.ownerPreviewFree = false;
        changed = true;
      }

      if (changed) {
        await saveState(fresh);
        chrome.runtime.sendMessage({ type: "STATE_UPDATED", state: fresh }).catch(() => {});
      }
      return { ok: true, found: true, plan: serverPlan, ownerVip: isOwnerVip, state: fresh };
    }
    return { ok: true, found: false, plan: fresh.plan, ownerVip: Boolean(fresh.ownerVip), state: fresh };
  } catch {
    return { ok: false, error: "Network error checking Pro status.", state };
  }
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
      const rawPk = u.pk || u.id;
      const pk = rawPk ? String(rawPk).trim() : "";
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

    // Re-load fresh state before persisting so concurrent user theme/plan changes are never overwritten
    const freshState = await loadState();
    const freshProfile = activeId ? freshState.profiles?.[activeId] : null;
    const freshSnap = (freshProfile?.snapshots || []).find((s) => s.id === snap.id) || freshProfile?.snapshots?.[0];
    if (!freshSnap) return false;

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

    applyTo(freshSnap.notFollowingBack);
    applyTo(freshSnap.youDontFollowBack);
    applyTo(freshSnap.mutuals);
    applyTo(freshSnap.followers);
    freshSnap._verifiedEnriched = true;

    // Also mirror updates back onto caller's in-memory state reference
    applyTo(snap.notFollowingBack);
    applyTo(snap.youDontFollowBack);
    applyTo(snap.mutuals);
    applyTo(snap.followers);
    snap._verifiedEnriched = true;

    await saveState(freshState);
    if (changed) {
      chrome.runtime.sendMessage({ type: "STATE_UPDATED", state: freshState }).catch(() => {});
    }
    return changed;
  } finally {
    isEnrichingVerified = false;
  }
}

async function runSync(tabId) {
  if (isSyncing) {
    await broadcastStatus(tabId, currentStatus || "Sync already in progress...");
    return;
  }

  isSyncing = true;
  try {
    const state = await loadState();
    await applyOwnerVipLocally(state);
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
    await applyOwnerVipLocally(state, profileInfo.username);

    let fCount = 0;
    let gCount = 0;
    const emitProgress = () => {
      broadcastStatus(
        tabId,
        `Syncing @${profileInfo.username} (Followers: ${fCount} · Following: ${gCount})...`
      );
    };

    await broadcastStatus(tabId, `Syncing @${profileInfo.username}...`);
    const [followers, following] = await Promise.all([
      fetchIgList(userId, "followers", csrfToken, (count) => {
        fCount = count;
        emitProgress();
      }),
      fetchIgList(userId, "following", csrfToken, (count) => {
        gCount = count;
        emitProgress();
      }),
    ]);

    const diff = computeFollowDiff(followers, following);
    const snapshot = {
      id: `${Date.now()}`,
      syncedAt: new Date().toISOString(),
      followersCount: followers.length,
      followingCount: following.length,
      notFollowingBack: diff.notFollowingBack,
      youDontFollowBack: diff.youDontFollowBack,
      mutuals: diff.mutuals,
      followers,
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
    }).then(async (ok) => {
      if (!ok) return;
      try {
        const fresh = await loadState();
        const freshSnap = (fresh.profiles?.[userId]?.snapshots || []).find(
          (s) => s.id === snapshot.id
        );
        if (freshSnap) {
          freshSnap._reportedToAdmin = true;
          freshSnap._reportedAs = profileInfo.username;
          await saveState(fresh);
        }
      } catch {
        // Ignore persistence errors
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
      .then(async (state) => {
        let finalState = state;
        const isLocalOwner = await applyOwnerVipLocally(finalState);
        if (!isLocalOwner && (finalState.plan !== "pro" || !finalState.ownerVip)) {
          const synced = await Promise.race([
            syncPlanFromBackend(finalState).catch(() => null),
            sleep(2500).then(() => null),
          ]);
          if (synced?.state) finalState = synced.state;
        } else if (!isLocalOwner) {
          syncPlanFromBackend(finalState).catch(() => {});
        }
        sendResponse({ isSyncing, text: currentStatus, state: finalState });
        backfillLocalSnapshotsToAdmin(finalState).catch(() => {});
        enrichSnapshotVerifiedFlags(finalState, false).catch(() => {});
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
      await applyOwnerVipLocally(state, cleanUsername);
    });
    return false;
  }

  if (msg?.type === "GET_PRICING") {
    loadState().then(async (state) => {
      const res = await getFromBackend(state, "/api/pricing", 3000);
      if (!res) {
        sendResponse({ ok: false });
        return;
      }
      const data = await res.json().catch(() => null);
      if (data?.ok) {
        sendResponse({
          ok: true,
          country: data.country,
          currency: data.currency,
          plans: data.plans,
        });
      } else {
        sendResponse({ ok: false });
      }
    });
    return true;
  }

  if (msg?.type === "CHECK_PRO_STATUS") {
    loadState().then(async (state) => {
      const result = await syncPlanFromBackend(state);
      if (!result.ok) {
        sendResponse({ ok: false, error: result.error || "Could not verify status." });
        return;
      }
      if (result.state?.plan === "pro" && result.state?.ownerPreviewFree) {
        result.state.ownerPreviewFree = false;
        await saveState(result.state);
      }
      sendResponse({
        ok: true,
        isPro: result.state?.plan === "pro",
        state: result.state,
      });
    });
    return true;
  }

  if (msg?.type === "TOGGLE_OWNER_PREVIEW") {
    loadState().then(async (state) => {
      if (!state.ownerVip) {
        sendResponse({ ok: false, error: "Owner VIP access required." });
        return;
      }
      state.ownerPreviewFree = Boolean(msg.previewFree);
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
    .then(async (state) => {
      await applyOwnerVipLocally(state);
      return state;
    })
    .then((state) => backfillLocalSnapshotsToAdmin(state))
    .catch(() => {});
});

chrome.runtime.onStartup.addListener(() => {
  loadState()
    .then((state) => healFallbackProfileUsernames(state))
    .then(async (state) => {
      await applyOwnerVipLocally(state);
      return state;
    })
    .then((state) => backfillLocalSnapshotsToAdmin(state))
    .catch(() => {});
});
