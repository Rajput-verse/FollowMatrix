// FOLLOWMATRIX — Content script on instagram.com
// Provides a convenient floating Sync button on Instagram; sync + storage run in background.js.

function sendViewerUsernameHint() {
  try {
    const reserved = new Set([
      "explore",
      "reels",
      "direct",
      "accounts",
      "stories",
      "notifications",
      "create",
      "p",
      "reel",
      "tv",
    ]);
    const imgs = Array.from(document.querySelectorAll('a[href^="/"] img[alt*="profile picture"]'));
    for (const img of imgs) {
      const link = img.closest("a[href]");
      const href = link?.getAttribute("href") || "";
      const m = href.match(/^\/([a-zA-Z0-9._]+)\/?$/);
      if (m?.[1] && !reserved.has(m[1].toLowerCase())) {
        chrome.runtime.sendMessage({ type: "IG_VIEWER_HINT", username: m[1] }, () => {
          void chrome.runtime.lastError;
        });
        return;
      }
    }
  } catch {
    // Ignore DOM detection errors
  }
}

function injectButton() {
  sendViewerUsernameHint();
  if (document.getElementById("followmatrix-sync-btn")) return;

  const btn = document.createElement("button");
  btn.id = "followmatrix-sync-btn";
  btn.textContent = "Sync to FOLLOWMATRIX";
  Object.assign(btn.style, {
    position: "fixed",
    bottom: "20px",
    right: "20px",
    zIndex: 999999,
    padding: "12px 18px",
    borderRadius: "999px",
    border: "none",
    background: "linear-gradient(135deg,#833ab4,#fd1d1d,#fcb045)",
    color: "white",
    fontWeight: "600",
    fontSize: "14px",
    cursor: "pointer",
    boxShadow: "0 4px 14px rgba(0,0,0,0.3)",
  });

  const status = document.createElement("div");
  Object.assign(status.style, {
    position: "fixed",
    bottom: "68px",
    right: "20px",
    zIndex: 999999,
    background: "rgba(0,0,0,0.85)",
    color: "white",
    padding: "8px 12px",
    borderRadius: "8px",
    fontSize: "12px",
    display: "none",
    maxWidth: "290px",
    border: "1px solid rgba(255,255,255,0.15)",
  });

  btn.addEventListener("click", () => {
    status.style.display = "block";
    status.textContent = "Starting sync...";
    btn.disabled = true;
    try {
      chrome.runtime.sendMessage({ type: "START_SYNC" }, () => {
        if (chrome.runtime.lastError) {
          status.textContent = `Error: ${chrome.runtime.lastError.message}`;
          btn.disabled = false;
        }
      });
    } catch {
      status.textContent = "Error: Extension reloaded — refresh this page.";
      btn.disabled = false;
    }
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === "SYNC_STATUS") {
      status.style.display = "block";
      status.textContent = msg.done
        ? `${msg.text} Click the FOLLOWMATRIX extension icon to view Follow Matrix dashboard.`
        : msg.text;
      if (msg.done || msg.error || msg.text?.startsWith("Error")) {
        btn.disabled = false;
      }
    }
  });

  document.body.appendChild(btn);
  document.body.appendChild(status);
}

injectButton();
new MutationObserver(injectButton).observe(document.body, { childList: true, subtree: true });

// Passive Sent Follow Request observer (zero tokens, zero extra API calls):
// Detects when the user views or sends a follow request ("Requested") on any private Instagram profile.
(function initSentRequestObserver() {
  const RESERVED = new Set([
    "explore",
    "reels",
    "direct",
    "accounts",
    "stories",
    "notifications",
    "create",
    "p",
    "reel",
    "tv",
    "about",
    "legal",
  ]);
  let lastObservedKey = "";

  function getProfileHandleFromPath() {
    const m = window.location.pathname.match(/^\/([a-zA-Z0-9._]+)\/?$/);
    if (!m?.[1]) return "";
    const handle = m[1];
    if (RESERVED.has(handle.toLowerCase())) return "";
    return handle;
  }

  function scanProfileRequestedButton() {
    const handle = getProfileHandleFromPath();
    if (!handle) return;
    const header = document.querySelector("header") || document.querySelector("main");
    if (!header) return;

    const buttons = Array.from(header.querySelectorAll('button, [role="button"]'));
    const hasRequested = buttons.some(
      (b) => (b.textContent || "").trim().toLowerCase() === "requested"
    );
    if (!hasRequested) return;

    const key = `${handle.toLowerCase()}:pending`;
    if (key === lastObservedKey) return;
    lastObservedKey = key;

    const isVerified = Boolean(
      header.querySelector('svg[aria-label="Verified"], title') &&
        Array.from(header.querySelectorAll("svg")).some((s) =>
          /verified/i.test(s.getAttribute("aria-label") || s.textContent || "")
        )
    );
    try {
      chrome.runtime.sendMessage(
        {
          type: "SENT_REQUEST_OBSERVED",
          username: handle,
          action: "pending",
          isVerified,
        },
        () => {
          void chrome.runtime.lastError;
        }
      );
    } catch {
      // Ignore if extension reloaded
    }
  }

  // Also detect clicks on Follow / Unfollow (cancel pending request) on profile pages
  document.addEventListener(
    "click",
    (e) => {
      const btn = e.target instanceof Element ? e.target.closest("button") : null;
      if (!btn) return;
      const txt = (btn.textContent || "").trim().toLowerCase();
      const handle = getProfileHandleFromPath();
      if (!handle) return;

      if (txt === "follow" || txt === "follow back") {
        setTimeout(scanProfileRequestedButton, 900);
        setTimeout(scanProfileRequestedButton, 2000);
      } else if (txt === "unfollow") {
        // Confirm if user cancelled their own pending request in the confirmation dialog
        if (lastObservedKey === `${handle.toLowerCase()}:pending`) {
          lastObservedKey = "";
          try {
            chrome.runtime.sendMessage(
              { type: "SENT_REQUEST_OBSERVED", username: handle, action: "cancelled" },
              () => {
                void chrome.runtime.lastError;
              }
            );
          } catch {
            // Ignore
          }
        }
      }
    },
    true
  );

  let scanTimer = 0;
  new MutationObserver(() => {
    if (scanTimer) return;
    scanTimer = setTimeout(() => {
      scanTimer = 0;
      scanProfileRequestedButton();
    }, 650);
  }).observe(document.body, { childList: true, subtree: true });

  setTimeout(scanProfileRequestedButton, 1200);
})();
