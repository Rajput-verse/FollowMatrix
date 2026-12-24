const FREE_LIMIT = 5;

const syncBtn = document.getElementById("syncBtn");
const sidePanelBtn = document.getElementById("sidePanelBtn");
const upgradeBtn = document.getElementById("upgradeBtn");
const teaserUpgradeBtn = document.getElementById("teaserUpgradeBtn");
const planBadge = document.getElementById("planBadge");
const healthGradeBadge = document.getElementById("healthGradeBadge");
const healthGradeText = document.getElementById("healthGradeText");
const unfollowerAlert = document.getElementById("unfollowerAlert");
const unfollowerAlertText = document.getElementById("unfollowerAlertText");
const unfollowerInspectBtn = document.getElementById("unfollowerInspectBtn");
const unfollowerDismissBtn = document.getElementById("unfollowerDismissBtn");
const statusBar = document.getElementById("statusBar");
const syncedAtText = document.getElementById("syncedAtText");

const profileSelect = document.getElementById("profileSelect");
const proToolbar = document.getElementById("proToolbar");
const themeSelect = document.getElementById("themeSelect");
const historySelect = document.getElementById("historySelect");
const pdfBtn = document.getElementById("pdfBtn");
const switchFreeBtn = document.getElementById("switchFreeBtn");

const statFollowers = document.getElementById("statFollowers");
const statFollowing = document.getElementById("statFollowing");
const statNotFollowingBack = document.getElementById("statNotFollowingBack");
const statYouDontFollowBack = document.getElementById("statYouDontFollowBack");
const statMutuals = document.getElementById("statMutuals");

const proAnalytics = document.getElementById("proAnalytics");
const metricFollowBackRate = document.getElementById("metricFollowBackRate");
const metricReciprocity = document.getElementById("metricReciprocity");
const metricFanRatio = document.getElementById("metricFanRatio");
const mutualsPctPill = document.getElementById("mutualsPctPill");
const gaugeMutuals = document.getElementById("gaugeMutuals");
const gaugeFollowBack = document.getElementById("gaugeFollowBack");
const gaugeReciprocity = document.getElementById("gaugeReciprocity");
const gaugeFanRatio = document.getElementById("gaugeFanRatio");
const historyDiffBox = document.getElementById("historyDiffBox");
const timelineCard = document.getElementById("timelineCard");
const timelineList = document.getElementById("timelineList");
const timelineToggleBtn = document.getElementById("timelineToggleBtn");

const barCard = document.getElementById("barCard");
const barSubtitle = document.getElementById("barSubtitle");
const proTeaser = document.getElementById("proTeaser");
const galaxySection = document.getElementById("galaxySection");
const galaxyCanvas = document.getElementById("galaxyCanvas");
const galaxyTooltip = document.getElementById("galaxyTooltip");
const emptyState = document.getElementById("emptyState");

const tabNfbCount = document.getElementById("tabNfbCount");
const tabYdfbCount = document.getElementById("tabYdfbCount");
const tabMutCount = document.getElementById("tabMutCount");
const tabSentCount = document.getElementById("tabSentCount");
const searchInput = document.getElementById("searchInput");
const downloadListBtn = document.getElementById("downloadListBtn");
const userList = document.getElementById("userList");
const tabButtons = Array.from(document.querySelectorAll(".tab"));
const verifiedFilterBar = document.getElementById("verifiedFilterBar");
const sentFilterBar = document.getElementById("sentFilterBar");
const vfButtons = Array.from(document.querySelectorAll(".vf-pill[data-vf]"));
const sfButtons = Array.from(document.querySelectorAll(".vf-pill[data-sf]"));
const vfAllCount = document.getElementById("vfAllCount");
const vfVerifiedCount = document.getElementById("vfVerifiedCount");
const vfNormalCount = document.getElementById("vfNormalCount");
const sfAllCount = document.getElementById("sfAllCount");
const sfPendingCount = document.getElementById("sfPendingCount");
const sfRejectedCount = document.getElementById("sfRejectedCount");
const sfAcceptedCount = document.getElementById("sfAcceptedCount");
const sfHintText = document.getElementById("sfHintText");
const sentToolsRow = document.getElementById("sentToolsRow");
const sentCheckInput = document.getElementById("sentCheckInput");
const sentCheckBtn = document.getElementById("sentCheckBtn");
const sentImportBtn = document.getElementById("sentImportBtn");
const sentImportFile = document.getElementById("sentImportFile");
const clearCheckedBtn = document.getElementById("clearCheckedBtn");
const checkedCountEl = document.getElementById("checkedCount");
const vfHintText = document.getElementById("vfHintText");
const modePills = Array.from(document.querySelectorAll(".mode-pill"));

const proModal = document.getElementById("proModal");
const syncLoaderOverlay = document.getElementById("syncLoaderOverlay");
const syncLoaderStatus = document.getElementById("syncLoaderStatus");
const licenseInput = document.getElementById("licenseInput");
const licenseErr = document.getElementById("licenseErr");
const closeModalBtn = document.getElementById("closeModalBtn");
const demoProBtn = document.getElementById("demoProBtn");
const activateKeyBtn = document.getElementById("activateKeyBtn");
const planOptButtons = Array.from(document.querySelectorAll(".plan-opt"));

planOptButtons.forEach((btn) => {
  btn.addEventListener("click", () => {
    planOptButtons.forEach((b) => b.classList.remove("selected"));
    btn.classList.add("selected");
  });
});

const USER_META_KEY = "followmatrix_user_meta";

let appState = null;
let selectedSnapshotIndex = 0;
let activeTab = "notFollowingBack";
let activeVerifiedFilter = "all";
let activeSentFilter = "all";
let latestNewUnfollowers = new Set();
let dismissedAlertKey = "";
let timelineExpanded = false;
let userMeta = { checked: {} };

function loadUserMeta() {
  try {
    chrome.storage.local.get([USER_META_KEY], (res) => {
      if (chrome.runtime.lastError) return;
      const raw = res?.[USER_META_KEY];
      if (raw && typeof raw === "object") {
        userMeta = {
          checked: raw.checked && typeof raw.checked === "object" ? raw.checked : {},
        };
        renderList();
      }
    });
  } catch {
    // Ignore storage errors outside extension context
  }
}

function saveUserMeta() {
  try {
    chrome.storage.local.set({ [USER_META_KEY]: userMeta });
  } catch {
    // Ignore
  }
}

loadUserMeta();

// #3 Smooth 60fps rolling number counter (tracks last value per element)
const counterState = new WeakMap();
function animateCounter(el, targetValue, opts = {}) {
  if (!el) return;
  const { decimals = 0, suffix = "", duration = 520 } = opts;
  const target = Number(targetValue) || 0;
  const prev = counterState.get(el);
  if (prev && prev.raf) cancelAnimationFrame(prev.raf);

  const startVal = prev ? prev.val : 0;
  const format = (v) =>
    decimals > 0 ? `${v.toFixed(decimals)}${suffix}` : `${Math.round(v)}${suffix}`;

  if (Math.abs(target - startVal) < 0.001) {
    el.textContent = format(target);
    counterState.set(el, { val: target, raf: 0 });
    return;
  }

  const startTime = performance.now();
  const state = { val: startVal, raf: 0 };
  counterState.set(el, state);

  function tick(now) {
    const t = Math.min(1, (now - startTime) / duration);
    const eased = 1 - Math.pow(1 - t, 3);
    const current = startVal + (target - startVal) * eased;
    state.val = current;
    el.textContent = format(current);
    if (t < 1) {
      state.raf = requestAnimationFrame(tick);
    } else {
      state.val = target;
      state.raf = 0;
      el.textContent = format(target);
    }
  }
  state.raf = requestAnimationFrame(tick);
}

// #5 Account Health Grade Calculator
function updateHealthGrade(snap) {
  if (!healthGradeBadge || !healthGradeText) return;
  if (!snap || (snap.followersCount === 0 && snap.followingCount === 0)) {
    healthGradeBadge.classList.remove("visible");
    return;
  }
  const mutLen = (snap.mutuals || []).length;
  const followBackRate =
    snap.followingCount > 0 ? Math.round((mutLen / snap.followingCount) * 100) : 100;

  healthGradeBadge.classList.remove("grade-s", "grade-a", "grade-b", "grade-c", "grade-d");
  let cls = "grade-d";
  let label = `D · Imbalanced (${followBackRate}%)`;
  if (followBackRate >= 90) {
    cls = "grade-s";
    label = `S+ · Elite Circle (${followBackRate}%)`;
  } else if (followBackRate >= 75) {
    cls = "grade-a";
    label = `A+ · Strong Ratio (${followBackRate}%)`;
  } else if (followBackRate >= 55) {
    cls = "grade-b";
    label = `B+ · Balanced (${followBackRate}%)`;
  } else if (followBackRate >= 35) {
    cls = "grade-c";
    label = `C · Needs Cleanup (${followBackRate}%)`;
  }
  healthGradeBadge.classList.add("visible", cls);
  healthGradeText.textContent = label;
}

// #7 Slide-In Unfollower Alert Banner
function updateUnfollowerAlert(snap, diff) {
  if (!unfollowerAlert || !unfollowerAlertText) return;
  if (!snap || !diff) {
    latestNewUnfollowers = new Set();
    unfollowerAlert.classList.remove("visible", "danger", "positive");
    return;
  }
  latestNewUnfollowers = new Set(diff.newUnfollowers.map((u) => u.toLowerCase()));
  const alertKey = `${snap.id || snap.syncedAt}:${diff.newUnfollowers.join(",")}:${diff.newFollowers.length}`;
  if (dismissedAlertKey === alertKey) {
    unfollowerAlert.classList.remove("visible");
    return;
  }

  unfollowerAlert.dataset.alertKey = alertKey;
  unfollowerAlert.classList.remove("danger", "positive");

  if (diff.newUnfollowers.length > 0) {
    const preview = diff.newUnfollowers
      .slice(0, 3)
      .map((u) => `@${u}`)
      .join(", ");
    const more = diff.newUnfollowers.length > 3 ? ` +${diff.newUnfollowers.length - 3}` : "";
    unfollowerAlertText.innerHTML = `<strong>⚠ ${diff.newUnfollowers.length} new unfollower${
      diff.newUnfollowers.length === 1 ? "" : "s"
    }:</strong> <span>${preview}${more}</span>`;
    unfollowerInspectBtn.style.display = "inline-block";
    unfollowerAlert.classList.add("visible", "danger");
  } else if (diff.newFollowers.length > 0) {
    unfollowerAlertText.innerHTML = `<strong>✦ +${diff.newFollowers.length} new follower${
      diff.newFollowers.length === 1 ? "" : "s"
    }</strong> <span>· 0 unfollowers since last scan</span>`;
    unfollowerInspectBtn.style.display = "none";
    unfollowerAlert.classList.add("visible", "positive");
  } else {
    unfollowerAlert.classList.remove("visible");
  }
}

if (!chrome.sidePanel || window.innerWidth < 540) {
  sidePanelBtn.style.display = "none";
}

sidePanelBtn.addEventListener("click", async () => {
  try {
    const win = await chrome.windows.getCurrent();
    if (win?.id !== undefined) {
      await chrome.sidePanel.open({ windowId: win.id });
      window.close();
    }
  } catch (err) {
    showStatus(`Error: ${err?.message || "Could not open Side Panel."}`, true);
  }
});

function showStatus(text, isError = false) {
  if (!text) {
    statusBar.style.display = "none";
    return;
  }
  statusBar.style.display = "block";
  statusBar.textContent = text;
  statusBar.classList.toggle("error", Boolean(isError));
}

function getActiveProfile() {
  if (!appState?.profiles) return null;
  const ids = Object.keys(appState.profiles);
  if (ids.length === 0) return null;
  const id =
    appState.activeProfileId && appState.profiles[appState.activeProfileId]
      ? appState.activeProfileId
      : ids[0];
  return appState.profiles[id] || null;
}

function getActiveSnapshots() {
  const profile = getActiveProfile();
  return profile?.snapshots || [];
}

function getCurrentSnapshot() {
  const snaps = getActiveSnapshots();
  return snaps[selectedSnapshotIndex] || snaps[0] || null;
}

function computeHistoryDiff(currentSnap, prevSnap) {
  if (!currentSnap || !prevSnap) return null;
  const currFollowers = currentSnap.followers || [
    ...(currentSnap.mutuals || []),
    ...(currentSnap.youDontFollowBack || []),
  ];
  const prevFollowers = prevSnap.followers || [
    ...(prevSnap.mutuals || []),
    ...(prevSnap.youDontFollowBack || []),
  ];

  // Match by permanent Instagram numeric user ID (`pk`) first so username renames
  // NEVER appear as false unfollowers or false new followers!
  const currByPk = new Map();
  const currByUser = new Map();
  for (const u of currFollowers) {
    if (!u?.username) continue;
    const pk = u.pk ? String(u.pk).trim() : "";
    if (pk) currByPk.set(pk, u);
    currByUser.set(u.username.toLowerCase(), u);
  }

  const prevByPk = new Map();
  const prevByUser = new Map();
  for (const u of prevFollowers) {
    if (!u?.username) continue;
    const pk = u.pk ? String(u.pk).trim() : "";
    if (pk) prevByPk.set(pk, u);
    prevByUser.set(u.username.toLowerCase(), u);
  }

  const newUnfollowers = [];
  const renamedUsers = [];
  for (const prev of prevFollowers) {
    if (!prev?.username) continue;
    const pk = prev.pk ? String(prev.pk).trim() : "";
    if (pk && currByPk.has(pk)) {
      const curr = currByPk.get(pk);
      if (curr.username.toLowerCase() !== prev.username.toLowerCase()) {
        renamedUsers.push({
          oldUsername: prev.username,
          newUsername: curr.username,
          pk,
        });
      }
      continue;
    }
    if (currByUser.has(prev.username.toLowerCase())) continue;
    newUnfollowers.push(prev.username);
  }

  const newFollowers = [];
  for (const curr of currFollowers) {
    if (!curr?.username) continue;
    const pk = curr.pk ? String(curr.pk).trim() : "";
    if (pk && prevByPk.has(pk)) continue;
    if (prevByUser.has(curr.username.toLowerCase())) continue;
    newFollowers.push(curr.username);
  }

  return { newUnfollowers, newFollowers, renamedUsers };
}

function renderBarGraph(snapshot) {
  const followers = snapshot?.followersCount ?? 0;
  const following = snapshot?.followingCount ?? 0;
  const mutuals = snapshot?.mutuals?.length ?? 0;
  const nfb = snapshot?.notFollowingBack?.length ?? 0;
  const ydfb = snapshot?.youDontFollowBack?.length ?? 0;

  const max = Math.max(followers, following, mutuals, nfb, ydfb, 1);
  const setBar = (barId, valId, val) => {
    document.getElementById(barId).style.width = `${Math.round((val / max) * 100)}%`;
    document.getElementById(valId).textContent = String(val);
  };

  setBar("barFollowers", "barFollowersVal", followers);
  setBar("barFollowing", "barFollowingVal", following);
  setBar("barMutuals", "barMutualsVal", mutuals);
  setBar("barNfb", "barNfbVal", nfb);
  setBar("barYdfb", "barYdfbVal", ydfb);

  barSubtitle.textContent = snapshot
    ? `Comparison across ${followers + following} total edges`
    : "Sync to populate graph";
}

function setSyncLoading(active, statusText) {
  if (!syncLoaderOverlay) return;
  syncLoaderOverlay.classList.toggle("open", Boolean(active));
  if (statusText && syncLoaderStatus) {
    syncLoaderStatus.textContent = statusText;
  }
}

function getActiveSentRequests() {
  const profile = getActiveProfile();
  return Array.isArray(profile?.sentRequests) ? profile.sentRequests : [];
}

function getFilteredUsers() {
  const snap = getCurrentSnapshot();
  const sentReqs = getActiveSentRequests();
  const q = searchInput.value.trim().toLowerCase();
  if (q) {
    const matches = [];
    const pushMatches = (arr, section, tone) => {
      for (const u of arr || []) {
        if (
          u.username.toLowerCase().includes(q) ||
          (u.full_name || "").toLowerCase().includes(q)
        ) {
          matches.push({ user: u, section, tone });
        }
      }
    };
    if (snap) {
      pushMatches(snap.notFollowingBack, "Doesn't follow back", "red");
      pushMatches(snap.youDontFollowBack, "You don't follow back", "blue");
      pushMatches(snap.mutuals, "Mutuals", "green");
    }
    for (const r of sentReqs) {
      if (
        r.username.toLowerCase().includes(q) ||
        (r.full_name || "").toLowerCase().includes(q)
      ) {
        const tone = r.status === "rejected" ? "rejected" : r.status === "accepted" ? "accepted" : "amber";
        const sec =
          r.status === "rejected"
            ? "Rejected Request"
            : r.status === "accepted"
              ? "Accepted Request"
              : "Pending Request";
        matches.push({ user: r, section: sec, tone, isSentRequest: true });
      }
    }
    return matches;
  }

  if (activeTab === "sentRequests") {
    return sentReqs.map((r) => ({
      user: r,
      section: null,
      tone: r.status === "rejected" ? "rejected" : r.status === "accepted" ? "accepted" : "amber",
      isSentRequest: true,
    }));
  }

  if (!snap) return [];
  const tone =
    activeTab === "notFollowingBack"
      ? "red"
      : activeTab === "youDontFollowBack"
        ? "blue"
        : "green";
  return (snap[activeTab] || []).map((u) => ({ user: u, section: null, tone }));
}

function createVerifiedBadgeElement() {
  const wrap = document.createElement("span");
  wrap.className = "verified-badge";
  wrap.title = "Verified Instagram Account";
  wrap.setAttribute("aria-label", "Verified Instagram Account");

  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", "15");
  svg.setAttribute("height", "15");
  svg.setAttribute("fill", "none");

  const bg = document.createElementNS(NS, "path");
  bg.setAttribute(
    "d",
    "M12 2l2.39 1.66 2.89-.15 1.18 2.64 2.55 1.37-.37 2.88 1.56 2.45-1.56 2.45.37 2.88-2.55 1.37-1.18 2.64-2.89-.15L12 22l-2.39-1.66-2.89.15-1.18-2.64-2.55-1.37.37-2.88L1.8 12.85l1.56-2.45-.37-2.88 2.55-1.37 1.18-2.64 2.89.15L12 2z"
  );
  bg.setAttribute("fill", "#0095F6");

  const tick = document.createElementNS(NS, "path");
  tick.setAttribute("d", "M9.3 12.2l1.9 1.9 3.9-4.3");
  tick.setAttribute("stroke", "#ffffff");
  tick.setAttribute("stroke-width", "2.3");
  tick.setAttribute("stroke-linecap", "round");
  tick.setAttribute("stroke-linejoin", "round");

  svg.appendChild(bg);
  svg.appendChild(tick);
  wrap.appendChild(svg);
  return wrap;
}

function renderTimeline(snaps) {
  if (!timelineCard || !timelineList) return;
  if (!Array.isArray(snaps) || snaps.length < 2) {
    timelineCard.classList.remove("visible");
    timelineList.innerHTML = "";
    return;
  }

  const events = [];
  for (let i = 0; i < snaps.length - 1; i++) {
    const curr = snaps[i];
    const prev = snaps[i + 1];
    const d = computeHistoryDiff(curr, prev);
    if (!d) continue;
    events.push({
      syncedAt: curr.syncedAt,
      newUnfollowers: d.newUnfollowers,
      newFollowers: d.newFollowers,
      renamedUsers: d.renamedUsers || [],
    });
  }

  if (events.length === 0) {
    timelineCard.classList.remove("visible");
    return;
  }

  timelineCard.classList.add("visible");
  const visibleEvents = timelineExpanded ? events : events.slice(0, 2);
  timelineList.classList.toggle("expanded", timelineExpanded);
  if (timelineToggleBtn) {
    if (events.length <= 2) {
      timelineToggleBtn.style.display = "none";
    } else {
      timelineToggleBtn.style.display = "inline-block";
      timelineToggleBtn.textContent = timelineExpanded
        ? "Show Less"
        : `Show All (${events.length})`;
    }
  }

  const frag = document.createDocumentFragment();
  for (const ev of visibleEvents) {
    const item = document.createElement("div");
    item.className = "tl-item";

    const dot = document.createElement("span");
    dot.className =
      ev.newUnfollowers.length > 0
        ? "tl-dot red"
        : ev.newFollowers.length > 0
          ? "tl-dot green"
          : "tl-dot";
    item.appendChild(dot);

    const dt = document.createElement("div");
    dt.className = "tl-date";
    dt.textContent = new Date(ev.syncedAt).toLocaleString();
    item.appendChild(dt);

    const summary = document.createElement("div");
    const renCount = (ev.renamedUsers || []).length;
    if (ev.newUnfollowers.length === 0 && ev.newFollowers.length === 0 && renCount === 0) {
      summary.innerHTML = '<span style="color:var(--muted);">No follower changes in this scan</span>';
    } else {
      const parts = [];
      if (ev.newUnfollowers.length > 0 || ev.newFollowers.length > 0) {
        parts.push(`<span class="red">-${ev.newUnfollowers.length} unfollowed</span>`);
        parts.push(`<span class="green">+${ev.newFollowers.length} new followers</span>`);
      }
      if (renCount > 0) {
        parts.push(`<span style="color:#c084fc;font-weight:700;">✎ ${renCount} renamed</span>`);
      }
      summary.innerHTML = parts.join(" · ");
    }
    item.appendChild(summary);

    if (ev.newUnfollowers.length > 0 || ev.newFollowers.length > 0 || renCount > 0) {
      const chips = document.createElement("div");
      chips.className = "tl-users";
      ev.newUnfollowers.slice(0, 5).forEach((uname) => {
        const a = document.createElement("a");
        a.className = "tl-chip unfollow";
        a.href = `https://www.instagram.com/${encodeURIComponent(uname)}/`;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        a.textContent = `-@${uname}`;
        chips.appendChild(a);
      });
      ev.newFollowers.slice(0, 4).forEach((uname) => {
        const a = document.createElement("a");
        a.className = "tl-chip follow";
        a.href = `https://www.instagram.com/${encodeURIComponent(uname)}/`;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        a.textContent = `+@${uname}`;
        chips.appendChild(a);
      });
      (ev.renamedUsers || []).slice(0, 4).forEach((r) => {
        const a = document.createElement("a");
        a.className = "tl-chip renamed";
        a.href = `https://www.instagram.com/${encodeURIComponent(r.newUsername)}/`;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        a.title = `Renamed from @${r.oldUsername} to @${r.newUsername} (still following)`;
        a.textContent = `✎ @${r.oldUsername} → @${r.newUsername}`;
        chips.appendChild(a);
      });
      item.appendChild(chips);
    }

    frag.appendChild(item);
  }

  timelineList.innerHTML = "";
  timelineList.appendChild(frag);
}

function renderSentRequestsList(rawEntries) {
  const pendingCount = rawEntries.filter((e) => e.user.status === "pending").length;
  const rejectedCount = rawEntries.filter((e) => e.user.status === "rejected").length;
  const acceptedCount = rawEntries.filter((e) => e.user.status === "accepted").length;

  if (sfAllCount) sfAllCount.textContent = String(rawEntries.length);
  if (sfPendingCount) sfPendingCount.textContent = String(pendingCount);
  if (sfRejectedCount) sfRejectedCount.textContent = String(rejectedCount);
  if (sfAcceptedCount) sfAcceptedCount.textContent = String(acceptedCount);
  sfButtons.forEach((b) => b.classList.toggle("active", b.dataset.sf === activeSentFilter));

  const profile = getActiveProfile();
  if (sfHintText) {
    if (rejectedCount > 0) {
      sfHintText.textContent = `${pendingCount} pending · ${rejectedCount} rejected`;
    } else if (profile?.sentRequestsSource === "unavailable" && rawEntries.length === 0) {
      sfHintText.textContent = "Visit any 'Requested' profile or click Sync to track";
    } else {
      sfHintText.textContent = "Click any row to open profile & cancel/view";
    }
  }

  const entries = rawEntries.filter((e) =>
    activeSentFilter === "all" ? true : e.user.status === activeSentFilter
  );

  userList.innerHTML = "";
  if (entries.length === 0) {
    const emptyMsg =
      rawEntries.length === 0
        ? "Meta retired Instagram's bulk sent-requests API — so FOLLOWMATRIX tracks them 3 zero-token ways: (1) Automatically whenever you open or send a 'Requested' profile on instagram.com, (2) Type any @username above & click Check to see Pending/Rejected/Accepted live, or (3) Click 'Import IG' to load your pending_follow_requests.json/.html from Instagram Download Your Info!"
        : `No ${activeSentFilter} follow requests yet.`;
    userList.innerHTML = `<span style="font-size:11.5px;color:var(--muted);line-height:1.55;">${emptyMsg}</span>`;
    return;
  }

  const frag = document.createDocumentFragment();
  for (const { user: r, tone } of entries) {
    const st = r.status || "pending";
    const pill = document.createElement("div");
    pill.className = `pill ${tone}`;

    const leftWrap = document.createElement("div");
    leftWrap.className = "pill-left";

    const dot = document.createElement("span");
    dot.className = `req-status-dot ${st}`;
    dot.textContent = st === "rejected" ? "✕" : st === "accepted" ? "✓" : "⏳";
    leftWrap.appendChild(dot);

    const a = document.createElement("a");
    a.className = "pill-link";
    a.href = `https://www.instagram.com/${encodeURIComponent(r.username)}/`;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.title = `Open @${r.username} on Instagram`;

    const handleSpan = document.createElement("span");
    handleSpan.className = "pill-handle";
    handleSpan.textContent = `@${r.username}`;
    a.appendChild(handleSpan);

    if (r.is_verified) {
      a.appendChild(createVerifiedBadgeElement());
    }

    const whenIso = r.statusChangedAt || r.firstSeenAt;
    if (whenIso) {
      const dt = new Date(whenIso);
      if (!isNaN(dt.getTime())) {
        const metaSpan = document.createElement("span");
        metaSpan.className = "pill-fullname";
        const shortDate = dt.toLocaleDateString(undefined, { month: "short", day: "numeric" });
        metaSpan.textContent =
          st === "rejected"
            ? `Declined ${shortDate}`
            : st === "accepted"
              ? `Accepted ${shortDate}`
              : `Tracked ${shortDate}`;
        a.appendChild(metaSpan);
      }
    }
    leftWrap.appendChild(a);
    pill.appendChild(leftWrap);

    const rightWrap = document.createElement("div");
    rightWrap.className = "pill-right";

    const statusBadge = document.createElement("span");
    statusBadge.className = `req-badge ${st}`;
    statusBadge.textContent =
      st === "rejected" ? "Rejected" : st === "accepted" ? "Accepted" : "Pending";
    rightWrap.appendChild(statusBadge);

    const arrow = document.createElement("a");
    arrow.className = "pill-open-arrow";
    arrow.href = a.href;
    arrow.target = "_blank";
    arrow.rel = "noopener noreferrer";
    arrow.style.cssText = "color:inherit;text-decoration:none;";
    arrow.textContent = "↗";
    arrow.title = `Open @${r.username} on Instagram`;
    rightWrap.appendChild(arrow);

    if (st !== "pending") {
      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "pill-act-btn";
      delBtn.title = "Remove from list";
      delBtn.textContent = "×";
      delBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        chrome.runtime.sendMessage(
          { type: "DISMISS_SENT_REQUEST", username: r.username },
          (res) => {
            if (res?.state) {
              appState = res.state;
              renderAll();
            }
          }
        );
      });
      rightWrap.appendChild(delBtn);
    }

    pill.appendChild(rightWrap);
    frag.appendChild(pill);
  }
  userList.appendChild(frag);
}

function renderList() {
  const snap = getCurrentSnapshot();
  const rawEntries = getFilteredUsers();
  const q = searchInput.value.trim();

  const isSentMode = activeTab === "sentRequests" && !q;
  if (verifiedFilterBar) verifiedFilterBar.style.display = isSentMode ? "none" : "flex";
  if (sentFilterBar) sentFilterBar.style.display = isSentMode ? "flex" : "none";
  if (sentToolsRow) sentToolsRow.classList.toggle("visible", isSentMode);

  if (isSentMode) {
    renderSentRequestsList(rawEntries);
    return;
  }

  const isChecked = (u) => Boolean(userMeta.checked[u.username.toLowerCase()]);

  const verifiedTotal = rawEntries.filter((e) => Boolean(e.user?.is_verified)).length;
  const normalTotal = rawEntries.length - verifiedTotal;
  const checkedTotal = Object.keys(userMeta.checked).length;

  if (vfAllCount) vfAllCount.textContent = String(rawEntries.length);
  if (vfVerifiedCount) vfVerifiedCount.textContent = String(verifiedTotal);
  if (vfNormalCount) vfNormalCount.textContent = String(normalTotal);

  if (clearCheckedBtn && checkedCountEl) {
    checkedCountEl.textContent = String(checkedTotal);
    clearCheckedBtn.classList.toggle("visible", checkedTotal > 0);
  }

  if (vfHintText) {
    vfHintText.textContent =
      verifiedTotal > 0
        ? `${verifiedTotal} verified account${verifiedTotal === 1 ? "" : "s"} in view`
        : "No verified accounts in this view";
  }
  vfButtons.forEach((b) => b.classList.toggle("active", b.dataset.vf === activeVerifiedFilter));

  const entries = rawEntries.filter((e) => {
    if (activeVerifiedFilter === "verified") return Boolean(e.user?.is_verified);
    if (activeVerifiedFilter === "normal") return !e.user?.is_verified;
    return true;
  });

  userList.innerHTML = "";

  if (!snap) {
    userList.innerHTML =
      '<span style="font-size:12px;color:var(--muted);">Click "Sync Instagram" to load your comparison.</span>';
    return;
  }

  if (entries.length === 0) {
    if (activeVerifiedFilter === "verified") {
      userList.innerHTML =
        '<span style="font-size:12px;color:var(--muted);">No verified accounts found in this list.</span>';
    } else if (activeVerifiedFilter === "normal") {
      userList.innerHTML =
        '<span style="font-size:12px;color:var(--muted);">Only verified accounts in this list.</span>';
    } else {
      userList.innerHTML = q
        ? `<span style="font-size:12px;color:var(--muted);">No accounts matched "${q}" across any section.</span>`
        : '<span style="font-size:12px;color:var(--muted);">No matching accounts in this tab.</span>';
    }
    return;
  }

  const frag = document.createDocumentFragment();
  if (q) {
    const info = document.createElement("div");
    info.style.cssText = "width:100%;font-size:10.5px;color:var(--muted);margin-bottom:2px;";
    info.textContent = `Showing ${entries.length} match${entries.length === 1 ? "" : "es"} across all lists:`;
    frag.appendChild(info);
  }

  for (const { user: u, section, tone } of entries) {
    const lower = u.username.toLowerCase();
    const checked = isChecked(u);
    const isFreshUnfollower = latestNewUnfollowers.has(lower);

    const pill = document.createElement("div");
    pill.className = `pill ${tone}${isFreshUnfollower ? " unfollow-flash" : ""}${
      checked ? " is-checked" : ""
    }`;

    const leftWrap = document.createElement("div");
    leftWrap.className = "pill-left";

    // Track-As-You-Go Checkmark button
    const chkBtn = document.createElement("button");
    chkBtn.type = "button";
    chkBtn.className = `pill-act-btn${checked ? " check-active" : ""}`;
    chkBtn.title = checked ? "Mark as unchecked" : "Mark as checked / handled";
    chkBtn.textContent = "✓";
    chkBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (userMeta.checked[lower]) delete userMeta.checked[lower];
      else userMeta.checked[lower] = true;
      saveUserMeta();
      renderList();
    });
    leftWrap.appendChild(chkBtn);

    // Clickable Instagram profile link (1 full row per account)
    const a = document.createElement("a");
    a.className = "pill-link";
    a.href = `https://www.instagram.com/${encodeURIComponent(u.username)}/`;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    const baseTitle = u.full_name || `@${u.username}`;
    a.title = u.is_verified ? `${baseTitle} · Verified Account` : baseTitle;

    const nameSpan = document.createElement("span");
    nameSpan.className = "pill-handle";
    nameSpan.textContent = `@${u.username}`;
    a.appendChild(nameSpan);

    if (u.is_verified) {
      a.appendChild(createVerifiedBadgeElement());
    }

    if (u.full_name) {
      const fnSpan = document.createElement("span");
      fnSpan.className = "pill-fullname";
      fnSpan.textContent = u.full_name;
      a.appendChild(fnSpan);
    }
    leftWrap.appendChild(a);
    pill.appendChild(leftWrap);

    const rightWrap = document.createElement("div");
    rightWrap.className = "pill-right";
    if (section) {
      const badge = document.createElement("span");
      badge.className = "sec-tag";
      badge.textContent = section;
      rightWrap.appendChild(badge);
    }
    const arrow = document.createElement("a");
    arrow.className = "pill-open-arrow";
    arrow.href = a.href;
    arrow.target = "_blank";
    arrow.rel = "noopener noreferrer";
    arrow.style.cssText = "color:inherit;text-decoration:none;";
    arrow.textContent = "↗";
    arrow.title = `Open @${u.username} on Instagram`;
    rightWrap.appendChild(arrow);
    pill.appendChild(rightWrap);

    frag.appendChild(pill);
  }
  userList.appendChild(frag);
}

function formatProfileHandle(username) {
  if (!username || /^ig_\d+$/i.test(String(username).trim())) {
    return "instagram_user";
  }
  return username;
}

function renderAll() {
  if (!appState) return;
  const isPro = appState.plan === "pro";

  // Theme
  document.body.dataset.theme = isPro ? appState.theme || "nebula" : "nebula";
  themeSelect.value = appState.theme || "nebula";

  // Plan Badge & Header buttons
  const used = appState.scanUsage?.count ?? 0;
  const left = Math.max(FREE_LIMIT - used, 0);
  if (isPro) {
    planBadge.textContent = "PRO ✦ UNLIMITED";
    planBadge.classList.add("pro");
    upgradeBtn.style.display = "none";
  } else {
    planBadge.textContent = `FREE · ${left}/${FREE_LIMIT} scans left`;
    planBadge.classList.remove("pro");
    upgradeBtn.style.display = "inline-block";
  }

  proToolbar.classList.toggle("visible", isPro);
  proAnalytics.classList.toggle("visible", isPro);
  galaxySection.classList.toggle("visible", isPro);
  proTeaser.style.display = isPro ? "none" : "flex";
  barCard.style.display = isPro ? "none" : "block";
  downloadListBtn.textContent = isPro ? "✦ Download PDF" : "🔒 Download PDF";

  // Multi-profile switcher
  const profiles = Object.values(appState.profiles || {});
  const activeProfile = getActiveProfile();
  if (isPro && profiles.length > 0) {
    profileSelect.style.display = "inline-block";
    profileSelect.innerHTML = profiles
      .map(
        (p) =>
          `<option value="${p.userId}" ${
            p.userId === activeProfile?.userId ? "selected" : ""
          }>@${formatProfileHandle(p.username)} (${(p.snapshots || []).length})</option>`
      )
      .join("");
  } else {
    profileSelect.style.display = "none";
  }

  // History dropdown
  const snaps = getActiveSnapshots();
  if (selectedSnapshotIndex >= snaps.length) selectedSnapshotIndex = 0;
  historySelect.innerHTML =
    snaps.length === 0
      ? '<option value="0">No scans yet</option>'
      : snaps
          .map(
            (s, idx) =>
              `<option value="${idx}" ${
                idx === selectedSnapshotIndex ? "selected" : ""
              }>${idx === 0 ? "Latest · " : ""}${new Date(
                s.syncedAt
              ).toLocaleString()}</option>`
          )
          .join("");

  const snap = getCurrentSnapshot();
  if (!snap) {
    syncedAtText.textContent = activeProfile
      ? `@${formatProfileHandle(activeProfile.username)}`
      : "100% local in-extension analytics";
    animateCounter(statFollowers, 0);
    animateCounter(statFollowing, 0);
    animateCounter(statNotFollowingBack, 0);
    animateCounter(statYouDontFollowBack, 0);
    animateCounter(statMutuals, 0);
    if (mutualsPctPill) mutualsPctPill.textContent = "0% mutual";
    if (gaugeMutuals) gaugeMutuals.style.width = "0%";
    if (gaugeFollowBack) gaugeFollowBack.style.width = "0%";
    if (gaugeReciprocity) gaugeReciprocity.style.width = "0%";
    if (gaugeFanRatio) gaugeFanRatio.style.width = "0%";
    tabNfbCount.textContent = "0";
    tabYdfbCount.textContent = "0";
    tabMutCount.textContent = "0";
    if (tabSentCount) tabSentCount.textContent = String(getActiveSentRequests().length);
    updateHealthGrade(null);
    updateUnfollowerAlert(null, null);
    renderTimeline([]);
    emptyState.style.display = "flex";
    historyDiffBox.classList.remove("visible");
    renderBarGraph(null);
    if (window.FollowMatrixGalaxy) {
      window.FollowMatrixGalaxy.mountGalaxy(galaxyCanvas, [], galaxyTooltip);
    }
    renderList();
    return;
  }

  emptyState.style.display = "none";
  syncedAtText.textContent = `@${formatProfileHandle(activeProfile?.username)} · ${new Date(
    snap.syncedAt
  ).toLocaleString()}`;

  const nfb = snap.notFollowingBack || [];
  const ydfb = snap.youDontFollowBack || [];
  const mut = snap.mutuals || [];

  animateCounter(statFollowers, snap.followersCount ?? 0);
  animateCounter(statFollowing, snap.followingCount ?? 0);
  animateCounter(statNotFollowingBack, nfb.length);
  animateCounter(statYouDontFollowBack, ydfb.length);
  animateCounter(statMutuals, mut.length);

  const mutualRate =
    snap.followingCount > 0 ? Math.min(100, Math.round((mut.length / snap.followingCount) * 100)) : 0;
  if (mutualsPctPill) mutualsPctPill.textContent = `${mutualRate}% mutual`;
  if (gaugeMutuals) gaugeMutuals.style.width = `${mutualRate}%`;

  tabNfbCount.textContent = String(nfb.length);
  tabYdfbCount.textContent = String(ydfb.length);
  tabMutCount.textContent = String(mut.length);
  if (tabSentCount) tabSentCount.textContent = String(getActiveSentRequests().length);

  updateHealthGrade(snap);
  const prevSnap = snaps[selectedSnapshotIndex + 1];
  const diff = computeHistoryDiff(snap, prevSnap);
  updateUnfollowerAlert(snap, diff);

  renderBarGraph(snap);

  if (isPro) {
    const followBackRate =
      snap.followingCount > 0
        ? Math.round((mut.length / snap.followingCount) * 100)
        : 0;
    const totalUnique = Math.max(
      snap.followersCount + snap.followingCount - mut.length,
      1
    );
    const reciprocity = Math.round((mut.length / totalUnique) * 100);
    const fanRatioNum =
      snap.followingCount > 0
        ? snap.followersCount / snap.followingCount
        : snap.followersCount;

    animateCounter(metricFollowBackRate, followBackRate, { suffix: "%" });
    animateCounter(metricReciprocity, reciprocity, { suffix: "%" });
    animateCounter(metricFanRatio, fanRatioNum, { decimals: 2, suffix: "x" });

    if (gaugeFollowBack) gaugeFollowBack.style.width = `${Math.min(100, followBackRate)}%`;
    if (gaugeReciprocity) gaugeReciprocity.style.width = `${Math.min(100, reciprocity)}%`;
    if (gaugeFanRatio) {
      // Scale 0x..2x cleanly onto 0%..100% meter (1.0x sits nicely around 65%)
      const ratioPct = Math.min(100, Math.max(8, Math.round((fanRatioNum / 1.5) * 100)));
      gaugeFanRatio.style.width = `${ratioPct}%`;
    }

    renderTimeline(snaps);
    if (diff) {
      historyDiffBox.classList.add("visible");
      historyDiffBox.innerHTML = `<b>Since previous scan:</b> <span class="red">-${diff.newUnfollowers.length} unfollowed</span> (${
        diff.newUnfollowers.slice(0, 6).map((u) => `@${u}`).join(", ") || "none"
      }) · <span class="green">+${diff.newFollowers.length} new followers</span>`;
    } else {
      historyDiffBox.classList.remove("visible");
    }

    const mode = appState.galaxyMode || "vortex";
    modePills.forEach((p) => p.classList.toggle("active", p.dataset.mode === mode));
    const accentHex =
      appState.theme === "cyber"
        ? "#06b6d4"
        : appState.theme === "emerald"
          ? "#10b981"
          : appState.theme === "royal"
            ? "#f59e0b"
            : "#a855f7";

    const galaxyPeople = [
      ...nfb.map((u) => ({ username: u.username, relation: "not_following_back" })),
      ...ydfb.map((u) => ({ username: u.username, relation: "you_dont_follow_back" })),
      ...mut.map((u) => ({ username: u.username, relation: "mutual" })),
    ];
    if (window.FollowMatrixGalaxy) {
      window.FollowMatrixGalaxy.mountGalaxy(
        galaxyCanvas,
        galaxyPeople,
        galaxyTooltip,
        mode,
        accentHex,
        {
          snapshots: snaps.map((s) => ({
            syncedAt: s.syncedAt,
            notFollowingBackCount: (s.notFollowingBack || []).length,
            youDontFollowBackCount: (s.youDontFollowBack || []).length,
            mutualsCount: (s.mutuals || []).length,
          })),
          onSelectRelation: (rel) => {
            const tabName =
              rel === "not_following_back"
                ? "notFollowingBack"
                : rel === "you_dont_follow_back"
                  ? "youDontFollowBack"
                  : "mutuals";
            activeTab = tabName;
            tabButtons.forEach((b) =>
              b.classList.toggle("active", b.dataset.tab === tabName)
            );
            renderList();
            userList.scrollIntoView({ behavior: "smooth", block: "nearest" });
          },
        }
      );
    }
  } else {
    historyDiffBox.classList.remove("visible");
    renderTimeline([]);
  }

  renderList();
}

// Event listeners
tabButtons.forEach((btn) => {
  btn.addEventListener("click", () => {
    tabButtons.forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    activeTab = btn.dataset.tab;
    renderList();
  });
});

modePills.forEach((pill) => {
  pill.addEventListener("click", () => {
    const mode = pill.dataset.mode;
    chrome.runtime.sendMessage({ type: "SET_PREFS", galaxyMode: mode }, (res) => {
      if (res?.state) {
        appState = res.state;
        renderAll();
      }
    });
  });
});

themeSelect.addEventListener("change", () => {
  chrome.runtime.sendMessage(
    { type: "SET_PREFS", theme: themeSelect.value },
    (res) => {
      if (res?.state) {
        appState = res.state;
        renderAll();
      }
    }
  );
});

profileSelect.addEventListener("change", () => {
  selectedSnapshotIndex = 0;
  chrome.runtime.sendMessage(
    { type: "SET_PREFS", activeProfileId: profileSelect.value },
    (res) => {
      if (res?.state) {
        appState = res.state;
        renderAll();
      }
    }
  );
});

historySelect.addEventListener("change", () => {
  selectedSnapshotIndex = Number(historySelect.value) || 0;
  renderAll();
});

searchInput.addEventListener("input", renderList);

function triggerPdfDownload() {
  if (!appState || appState.plan !== "pro") {
    openUpgradeModal();
    return;
  }
  const snap = getCurrentSnapshot();
  const profile = getActiveProfile();
  if (!snap || !window.FollowMatrixPdf) return;
  const snaps = getActiveSnapshots();
  const diff = computeHistoryDiff(snap, snaps[selectedSnapshotIndex + 1]);
  const mut = snap.mutuals || [];
  const followBackRate =
    snap.followingCount > 0 ? Math.round((mut.length / snap.followingCount) * 100) : 0;
  const totalUnique = Math.max(snap.followersCount + snap.followingCount - mut.length, 1);
  const reciprocityScore = Math.round((mut.length / totalUnique) * 100);
  const fanRatio =
    snap.followingCount > 0
      ? Number((snap.followersCount / snap.followingCount).toFixed(2))
      : snap.followersCount;

  window.FollowMatrixPdf.downloadFollowMatrixPdf({
    accountName: formatProfileHandle(profile?.username),
    syncedAt: snap.syncedAt,
    followersCount: snap.followersCount,
    followingCount: snap.followingCount,
    notFollowingBack: snap.notFollowingBack || [],
    youDontFollowBack: snap.youDontFollowBack || [],
    mutuals: mut,
    newUnfollowers: diff?.newUnfollowers || [],
    newFollowers: diff?.newFollowers || [],
    followBackRate,
    reciprocityScore,
    fanRatio,
  });

  chrome.runtime.sendMessage({
    type: "TRACK_PDF",
    username: formatProfileHandle(profile?.username),
    followersCount: snap.followersCount,
    followingCount: snap.followingCount,
  });
}

downloadListBtn.addEventListener("click", triggerPdfDownload);
pdfBtn.addEventListener("click", triggerPdfDownload);

// Timeline Expand / Collapse
if (timelineToggleBtn) {
  timelineToggleBtn.addEventListener("click", () => {
    timelineExpanded = !timelineExpanded;
    renderTimeline(getActiveSnapshots());
  });
}

// Clear Checked Marks
if (clearCheckedBtn) {
  clearCheckedBtn.addEventListener("click", () => {
    userMeta.checked = {};
    saveUserMeta();
    renderList();
  });
}

syncBtn.addEventListener("click", () => {
  syncBtn.disabled = true;
  syncBtn.textContent = "Syncing...";
  showStatus("Starting Instagram sync...");
  setSyncLoading(true, "Connecting to Instagram session...");
  chrome.runtime.sendMessage({ type: "START_SYNC" });
});

function openUpgradeModal() {
  licenseErr.style.display = "none";
  proModal.classList.add("open");
}

upgradeBtn.addEventListener("click", openUpgradeModal);
teaserUpgradeBtn.addEventListener("click", openUpgradeModal);
closeModalBtn.addEventListener("click", () => proModal.classList.remove("open"));

activateKeyBtn.addEventListener("click", () => {
  chrome.runtime.sendMessage(
    { type: "ACTIVATE_PRO", key: licenseInput.value },
    (res) => {
      if (!res?.ok) {
        licenseErr.textContent = res?.error || "Invalid key.";
        licenseErr.style.display = "block";
        return;
      }
      appState = res.state;
      proModal.classList.remove("open");
      renderAll();
    }
  );
});

demoProBtn.addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "ACTIVATE_PRO", demo: true }, (res) => {
    if (res?.ok) {
      appState = res.state;
      proModal.classList.remove("open");
      renderAll();
    }
  });
});

switchFreeBtn.addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "SET_PLAN", plan: "free" }, (res) => {
    if (res?.ok) {
      appState = res.state;
      renderAll();
    }
  });
});

chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.type === "STATE_UPDATED" && msg.state) {
    appState = msg.state;
    renderAll();
    return;
  }
  if (msg?.type !== "SYNC_STATUS") return;
  showStatus(msg.text, Boolean(msg.error || msg.text?.startsWith("Error")));
  if (msg.isSyncing) {
    setSyncLoading(true, msg.text);
  }

  if (msg.limitReached) {
    syncBtn.disabled = false;
    syncBtn.textContent = "Sync Instagram";
    setSyncLoading(false);
    openUpgradeModal();
    return;
  }

  if (msg.done && msg.state) {
    syncBtn.disabled = false;
    syncBtn.textContent = "Sync Instagram";
    setSyncLoading(false);
    selectedSnapshotIndex = 0;
    appState = msg.state;
    renderAll();
  } else if (msg.error || msg.text?.startsWith("Error")) {
    syncBtn.disabled = false;
    syncBtn.textContent = "Sync Instagram";
    setSyncLoading(false);
  }
});

chrome.runtime.sendMessage({ type: "GET_SYNC_STATE" }, (res) => {
  if (chrome.runtime.lastError || !res) return;
  appState = res.state;
  if (res.isSyncing) {
    syncBtn.disabled = true;
    syncBtn.textContent = "Syncing...";
    showStatus(res.text || "Sync in progress...");
    setSyncLoading(true, res.text || "Sync in progress...");
  }
  renderAll();
});

// Zero-lag 60fps interactive 3D cursor tilt for centered FOLLOWMATRIX title
(function initBrand3DTilt() {
  const headerZone = document.getElementById("headerZone");
  const tiltRig = document.getElementById("brandTiltRig");
  if (!headerZone || !tiltRig) return;

  let rafId = 0;
  let targetRx = 8;
  let targetRy = 0;
  let targetTx = 0;
  let targetTy = 0;
  let targetSx = 0;
  let targetSy = 0.8;
  let targetHx = 50;
  let targetHy = 32;

  function applyTransform() {
    rafId = 0;
    tiltRig.style.setProperty("--rx", `${targetRx.toFixed(2)}deg`);
    tiltRig.style.setProperty("--ry", `${targetRy.toFixed(2)}deg`);
    tiltRig.style.setProperty("--tx", `${targetTx.toFixed(2)}px`);
    tiltRig.style.setProperty("--ty", `${targetTy.toFixed(2)}px`);
    tiltRig.style.setProperty("--sx", `${targetSx.toFixed(2)}px`);
    tiltRig.style.setProperty("--sy", `${targetSy.toFixed(2)}px`);
    headerZone.style.setProperty("--hx", `${targetHx.toFixed(1)}%`);
    headerZone.style.setProperty("--hy", `${targetHy.toFixed(1)}%`);
  }

  headerZone.addEventListener("pointermove", (e) => {
    const rect = headerZone.getBoundingClientRect();
    const nx = Math.max(-1, Math.min(1, ((e.clientX - rect.left) / rect.width) * 2 - 1));
    const ny = Math.max(-1, Math.min(1, ((e.clientY - rect.top) / rect.height) * 2 - 1));

    tiltRig.classList.add("is-tracking");
    targetRx = -ny * 18;
    targetRy = nx * 22;
    targetTx = nx * 4;
    targetTy = ny * 2.5;
    // Solid attached 3D extrusion pivots cleanly opposite to tilt direction (zero gap)
    targetSx = -nx * 0.7;
    targetSy = 0.75 - ny * 0.4;
    targetHx = 50 + nx * 28;
    targetHy = 35 + ny * 22;

    if (!rafId) rafId = requestAnimationFrame(applyTransform);
  });

  headerZone.addEventListener("pointerleave", () => {
    tiltRig.classList.remove("is-tracking");
    targetRx = 8;
    targetRy = 0;
    targetTx = 0;
    targetTy = 0;
    targetSx = 0;
    targetSy = 0.8;
    targetHx = 50;
    targetHy = 32;
    if (!rafId) rafId = requestAnimationFrame(applyTransform);
  });
})();

// #2 Verified / Normal & Sent Requests Filter Pill Listeners
vfButtons.forEach((btn) => {
  btn.addEventListener("click", () => {
    activeVerifiedFilter = btn.dataset.vf || "all";
    renderList();
  });
});
sfButtons.forEach((btn) => {
  btn.addEventListener("click", () => {
    activeSentFilter = btn.dataset.sf || "all";
    renderList();
  });
});

// Live Check @username Sent Request Status (Pending / Accepted / Rejected)
function handleSentCheck() {
  if (!sentCheckInput || !sentCheckBtn) return;
  const username = sentCheckInput.value.trim().replace(/^@/, "");
  if (!username) return;
  sentCheckBtn.disabled = true;
  sentCheckBtn.textContent = "Checking...";
  chrome.runtime.sendMessage({ type: "CHECK_SENT_USERNAME", username }, (res) => {
    sentCheckBtn.disabled = false;
    sentCheckBtn.textContent = "Check";
    if (!res?.ok) {
      showStatus(res?.error || "Could not check username.", true);
      return;
    }
    sentCheckInput.value = "";
    appState = res.state;
    const st = res.record?.status || "pending";
    showStatus(
      `@${res.record.username} → ${
        st === "accepted" ? "Accepted ✓" : st === "rejected" ? "Rejected / Not Pending ✕" : "Still Pending ⏳"
      }`
    );
    renderAll();
  });
}

if (sentCheckBtn) {
  sentCheckBtn.addEventListener("click", handleSentCheck);
}
if (sentCheckInput) {
  sentCheckInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      handleSentCheck();
    }
  });
}

// 1-Click Import Instagram Official pending_follow_requests.json or .html (100% browser-local)
function parseInstagramPendingExport(text) {
  const items = [];
  const seen = new Set();
  const pushItem = (username, ts) => {
    const clean = String(username || "").trim().replace(/^@/, "");
    if (!clean || !/^[a-zA-Z0-9._]{1,64}$/.test(clean)) return;
    const k = clean.toLowerCase();
    if (seen.has(k)) return;
    seen.add(k);
    let sentAt = new Date().toISOString();
    if (typeof ts === "number" && ts > 1_000_000_000) {
      sentAt = new Date(ts * 1000).toISOString();
    } else if (typeof ts === "string" && ts) {
      const d = new Date(ts);
      if (!isNaN(d.getTime())) sentAt = d.toISOString();
    }
    items.push({ username: clean, sentAt });
  };

  // Try JSON format (connections/followers_and_following/pending_follow_requests.json)
  try {
    const json = JSON.parse(text);
    const list =
      json?.relationships_follow_requests_sent ||
      json?.relationships_permanent_follow_requests ||
      (Array.isArray(json) ? json : []);
    if (Array.isArray(list)) {
      for (const entry of list) {
        const sld = Array.isArray(entry?.string_list_data) ? entry.string_list_data[0] : null;
        if (sld?.value) {
          pushItem(sld.value, sld.timestamp);
        } else if (entry?.title) {
          pushItem(entry.title, sld?.timestamp);
        } else if (entry?.username) {
          pushItem(entry.username, entry.timestamp);
        }
      }
      if (items.length > 0) return items;
    }
  } catch {
    // Fall through to HTML parser
  }

  // HTML export fallback (pending_follow_requests.html)
  const linkMatches = text.matchAll(/https?:\/\/(?:www\.)?instagram\.com\/(?:_u\/)?([a-zA-Z0-9._]+)\/?/gi);
  for (const m of linkMatches) {
    if (m[1]) pushItem(m[1]);
  }
  return items;
}

if (sentImportBtn && sentImportFile) {
  sentImportBtn.addEventListener("click", () => sentImportFile.click());
  sentImportFile.addEventListener("change", async () => {
    const file = sentImportFile.files?.[0];
    sentImportFile.value = "";
    if (!file) return;
    try {
      const content = await file.text();
      const items = parseInstagramPendingExport(content);
      if (items.length === 0) {
        showStatus("No usernames found. Select Instagram's pending_follow_requests.json or .html file.", true);
        return;
      }
      sentImportBtn.disabled = true;
      sentImportBtn.textContent = "Verifying...";
      chrome.runtime.sendMessage({ type: "IMPORT_SENT_REQUESTS", items }, (res) => {
        sentImportBtn.disabled = false;
        sentImportBtn.textContent = "Import IG";
        if (!res?.ok) {
          showStatus(res?.error || "Import failed.", true);
          return;
        }
        appState = res.state;
        showStatus(`Imported & live-checked ${res.count} sent follow requests!`);
        renderAll();
      });
    } catch {
      showStatus("Could not read selected file.", true);
    }
  });
}

// #7 Unfollower Alert Banner Inspect & Dismiss
if (unfollowerInspectBtn) {
  unfollowerInspectBtn.addEventListener("click", () => {
    activeTab = "notFollowingBack";
    activeVerifiedFilter = "all";
    searchInput.value = "";
    tabButtons.forEach((b) =>
      b.classList.toggle("active", b.dataset.tab === "notFollowingBack")
    );
    renderList();
    userList.scrollIntoView({ behavior: "smooth", block: "center" });
  });
}
if (unfollowerDismissBtn) {
  unfollowerDismissBtn.addEventListener("click", () => {
    dismissedAlertKey = unfollowerAlert?.dataset?.alertKey || "";
    unfollowerAlert?.classList.remove("visible");
  });
}

// #1 Linear/Apple Cursor-Following Neon Spotlight on Stat & Metric Cards (60fps, zero lag)
(function initSpotlightCards() {
  const cards = Array.from(document.querySelectorAll(".stat"));
  cards.forEach((card) => {
    let raf = 0;
    let mx = -200;
    let my = -200;
    card.addEventListener("pointermove", (e) => {
      const rect = card.getBoundingClientRect();
      mx = e.clientX - rect.left;
      my = e.clientY - rect.top;
      if (!raf) {
        raf = requestAnimationFrame(() => {
          raf = 0;
          card.style.setProperty("--mx", `${mx.toFixed(1)}px`);
          card.style.setProperty("--my", `${my.toFixed(1)}px`);
        });
      }
    });
  });

  // Clicking color-coded Don't Follow Back / You Don't Follow Back / Mutuals stat cards jumps straight to that tab
  document.querySelectorAll("[data-jump-tab]").forEach((card) => {
    card.addEventListener("click", () => {
      const targetTab = card.getAttribute("data-jump-tab");
      if (!targetTab) return;
      activeTab = targetTab;
      tabButtons.forEach((b) => b.classList.toggle("active", b.dataset.tab === targetTab));
      renderList();
      userList.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
  });
})();
