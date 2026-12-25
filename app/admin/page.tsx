"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { computeAdvancedMetrics, IgUser } from "@/lib/followStats";
import {
  BACKEND_API_CATALOG,
  formatFullDate,
  formatFullDateTime,
} from "@/lib/adminMeta";

type Summary = {
  totalUsers: number;
  proUsers: number;
  freeUsers: number;
  totalScans: number;
  totalPdfs: number;
  totalSnapshots: number;
  activeLicenses: number;
  eventsLast24h: number;
  totalPayments?: number;
  revenueInr?: string;
  revenueUsd?: string;
};

type PaymentRow = {
  payment_id: string;
  order_id: string;
  user_id: string | null;
  ig_username: string | null;
  plan_tier: string;
  plan_label: string;
  currency: "INR" | "USD";
  amount_minor: number;
  display_price: string;
  expires_at: string | null;
  source: string;
  via: string;
  created_at: string;
};

type HealthInfo = {
  connected: boolean;
  latencyMs: number | null;
  error: string | null;
  env: {
    supabaseUrl: boolean;
    supabaseServiceKey: boolean;
    adminSecret: boolean;
    razorpayConfigured?: boolean;
    razorpayMode?: string;
    razorpayWebhook?: boolean;
  };
  razorpay?: {
    configured: boolean;
    mode: "live" | "test" | "unconfigured";
    webhookConfigured: boolean;
  };
  tables: {
    app_users: number;
    snapshots: number;
    activity_logs: number;
    pro_licenses: number;
    payments?: number;
  };
};

type AppUserRow = {
  id: string;
  ig_username: string | null;
  ig_user_id: string | null;
  plan: "free" | "pro";
  pro_key_used: string | null;
  total_scans: number;
  monthly_scans: number;
  usage_month: string | null;
  pdf_downloads: number;
  last_followers_count: number;
  last_following_count: number;
  source: string;
  is_demo?: boolean;
  first_seen_at: string;
  last_seen_at: string;
};

type ActivityLogRow = {
  id: string;
  user_id: string | null;
  ig_username: string | null;
  event_type: string;
  source: string;
  details: Record<string, unknown>;
  ip_hash: string | null;
  user_agent: string | null;
  created_at: string;
};

type LicenseRow = {
  key_code: string;
  plan_tier: string;
  max_uses: number;
  used_count: number;
  active: boolean;
  expires_at: string | null;
  notes: string | null;
  created_at: string;
};

type SnapshotMetaRow = {
  id: string;
  user_id: string;
  account_username: string | null;
  synced_at: string;
  followers_count: number;
  following_count: number;
  mutuals_count: number;
  not_following_back_count?: number;
  you_dont_follow_back_count: number;
  not_following_back?: IgUser[];
  you_dont_follow_back?: IgUser[];
  mutuals?: IgUser[];
  source: string;
  is_demo?: boolean;
};

type OverviewData = {
  storageMode: string;
  health: HealthInfo;
  summary: Summary;
  users: AppUserRow[];
  logs: ActivityLogRow[];
  licenses: LicenseRow[];
  payments?: PaymentRow[];
  snapshots: SnapshotMetaRow[];
};

type ToastState = {
  type: "ok" | "err";
  text: string;
} | null;

const TIER_DEFAULT_DAYS: Record<string, string> = {
  "1w": "7",
  "1m": "30",
  "3m": "90",
  "6m": "180",
  lifetime: "0",
};

const TIER_LABELS: Record<string, string> = {
  "1w": "1 Week (₹9)",
  "1m": "1 Month (₹29)",
  "3m": "3 Months (₹79)",
  "6m": "6 Months (₹149)",
  lifetime: "Lifetime",
  demo: "Demo Key",
};

export default function AdminConsolePage() {
  const [authChecked, setAuthChecked] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [ownerLabel, setOwnerLabel] = useState("Co-Founder Console");
  const [configured, setConfigured] = useState(true);
  const [secretInput, setSecretInput] = useState("");
  const [showSecret, setShowSecret] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [loggingIn, setLoggingIn] = useState(false);

  const [data, setData] = useState<OverviewData | null>(null);
  const [loadingData, setLoadingData] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [tab, setTab] = useState<
    "users" | "snapshots" | "payments" | "licenses" | "logs" | "backend"
  >("users");
  const [search, setSearch] = useState("");
  const [planFilter, setPlanFilter] = useState<"all" | "pro" | "free">("all");
  const [eventFilter, setEventFilter] = useState("");
  const [toast, setToast] = useState<ToastState>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [liveHealthChecking, setLiveHealthChecking] = useState(false);
  const [liveHealthResult, setLiveHealthResult] = useState<string | null>(null);

  // A-to-Z User Inspector state
  const [inspectUserId, setInspectUserId] = useState<string | null>(null);
  const [inspectSnapId, setInspectSnapId] = useState<string | null>(null);
  const [inspectListTab, setInspectListTab] = useState<"nfb" | "ydfb" | "mutuals">(
    "nfb"
  );
  const [inspectSearch, setInspectSearch] = useState("");

  // New license form
  const [newKeyCode, setNewKeyCode] = useState("");
  const [newPlanTier, setNewPlanTier] = useState("1m");
  const [newMaxUses, setNewMaxUses] = useState("1");
  const [newExpiresDays, setNewExpiresDays] = useState("30");
  const [newNotes, setNewNotes] = useState("");
  const [creatingKey, setCreatingKey] = useState(false);

  const notify = useCallback((type: "ok" | "err", text: string) => {
    setToast({ type, text });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  const loadOverview = useCallback(async () => {
    setLoadingData(true);
    try {
      const params = new URLSearchParams();
      if (eventFilter) params.set("event", eventFilter);
      if (search.trim()) params.set("q", search.trim());
      const res = await fetch(`/api/admin/overview?${params.toString()}`, {
        cache: "no-store",
      });
      if (res.status === 401) {
        setAuthenticated(false);
        return;
      }
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        notify("err", err.error || "Failed to load admin overview.");
        return;
      }
      const json = (await res.json()) as OverviewData;
      setData(json);
    } catch {
      notify("err", "Network error loading overview.");
    } finally {
      setLoadingData(false);
    }
  }, [eventFilter, search, notify]);

  useEffect(() => {
    fetch("/api/admin/auth", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        setConfigured(Boolean(d.configured));
        setAuthenticated(Boolean(d.authenticated));
        if (d.ownerLabel) setOwnerLabel(String(d.ownerLabel));
        setAuthChecked(true);
        if (d.authenticated) loadOverview();
      })
      .catch(() => setAuthChecked(true));
  }, [loadOverview]);

  useEffect(() => {
    if (!authenticated || !autoRefresh) return;
    const id = setInterval(() => {
      loadOverview();
    }, 8000);
    return () => clearInterval(id);
  }, [authenticated, autoRefresh, loadOverview]);

  useEffect(() => {
    if (!inspectUserId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setInspectUserId(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [inspectUserId]);

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    setAuthError(null);
    setLoggingIn(true);
    try {
      const res = await fetch("/api/admin/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ secret: secretInput }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setAuthError(d.error || "Invalid admin passphrase.");
        return;
      }
      setSecretInput("");
      setAuthenticated(true);
      if (d.ownerLabel) setOwnerLabel(String(d.ownerLabel));
      loadOverview();
    } catch {
      setAuthError("Could not reach backend server.");
    } finally {
      setLoggingIn(false);
    }
  }

  async function handleLogout() {
    await fetch("/api/admin/auth", { method: "DELETE" });
    setAuthenticated(false);
    setData(null);
  }

  async function handleCreateLicense(e: FormEvent) {
    e.preventDefault();
    setCreatingKey(true);
    try {
      const res = await fetch("/api/admin/licenses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          keyCode: newKeyCode,
          planTier: newPlanTier,
          maxUses: Number(newMaxUses) || 1,
          expiresDays: Number(newExpiresDays) || 0,
          notes: newNotes,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        notify("err", json.error || "Could not create Pro key.");
        return;
      }
      setNewKeyCode("");
      setNewNotes("");
      notify("ok", `Pro key created: ${json.license?.key_code || "Done"}`);
      loadOverview();
    } finally {
      setCreatingKey(false);
    }
  }

  async function toggleLicense(keyCode: string, active: boolean) {
    const res = await fetch("/api/admin/licenses", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ keyCode, active }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      notify("err", json.error || "Failed to update key.");
      return;
    }
    notify("ok", `${keyCode} ${active ? "activated" : "revoked"}.`);
    loadOverview();
  }

  async function deleteLicense(keyCode: string) {
    if (!window.confirm(`Permanently delete license key ${keyCode}?`)) return;
    const res = await fetch(
      `/api/admin/licenses?keyCode=${encodeURIComponent(keyCode)}`,
      { method: "DELETE" }
    );
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      notify("err", json.error || "Failed to delete key.");
      return;
    }
    notify("ok", `Deleted key ${keyCode}.`);
    loadOverview();
  }

  async function copyKey(keyCode: string) {
    try {
      await navigator.clipboard.writeText(keyCode);
      setCopiedKey(keyCode);
      notify("ok", `Copied ${keyCode} to clipboard.`);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      notify("err", "Clipboard permission denied.");
    }
  }

  async function toggleUserPlan(userId: string, nextPlan: "free" | "pro") {
    const res = await fetch("/api/admin/users", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId, plan: nextPlan }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      notify("err", json.error || "Failed to update user plan.");
      return;
    }
    notify("ok", `User plan updated to ${nextPlan.toUpperCase()}.`);
    loadOverview();
  }

  async function deleteUser(user: AppUserRow) {
    const label = user.ig_username ? `@${user.ig_username}` : user.id.slice(0, 8);
    if (
      !window.confirm(
        `Delete user ${label} along with all their snapshots and activity logs?`
      )
    ) {
      return;
    }
    const res = await fetch("/api/admin/users", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId: user.id }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      notify("err", json.error || "Failed to delete user.");
      return;
    }
    if (inspectUserId === user.id) setInspectUserId(null);
    notify("ok", `Deleted user ${label}.`);
    loadOverview();
  }

  async function deleteSnapshot(snap: SnapshotMetaRow) {
    if (!window.confirm("Delete this snapshot permanently?")) return;
    const res = await fetch("/api/admin/users", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ snapshotId: snap.id }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      notify("err", json.error || "Failed to delete snapshot.");
      return;
    }
    notify("ok", "Snapshot deleted.");
    loadOverview();
  }

  async function clearDemoData() {
    const res = await fetch("/api/admin/users", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "clear_demo" }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      notify("err", json.error || "Failed to clear demo data.");
      return;
    }
    notify("ok", "Demo preview rows cleared.");
    loadOverview();
  }

  async function clearAllLogs() {
    if (!window.confirm("Clear all activity logs from the database?")) return;
    const res = await fetch("/api/admin/users", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "clear_logs" }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      notify("err", json.error || "Failed to clear logs.");
      return;
    }
    notify("ok", "Activity logs cleared.");
    loadOverview();
  }

  async function runLiveHealthCheck() {
    setLiveHealthChecking(true);
    setLiveHealthResult(null);
    try {
      const start = performance.now();
      const res = await fetch("/api/health", { cache: "no-store" });
      const elapsed = Math.round(performance.now() - start);
      const json = await res.json().catch(() => ({}));
      setLiveHealthResult(
        `${res.ok ? "HEALTHY" : "DEGRADED"} · HTTP ${res.status} · ${elapsed}ms total · DB ${
          json.database?.latencyMs ?? "?"
        }ms`
      );
      notify(res.ok ? "ok" : "err", res.ok ? "Backend & Supabase 100% healthy!" : "Backend degraded.");
      loadOverview();
    } catch {
      setLiveHealthResult("OFFLINE · Could not reach /api/health");
      notify("err", "Health check failed.");
    } finally {
      setLiveHealthChecking(false);
    }
  }

  function exportAuditJson() {
    if (!data) return;
    const blob = new Blob([JSON.stringify(data, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `followmatrix-admin-export-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    notify("ok", "Exported full admin JSON backup.");
  }

  const filteredUsers = useMemo(() => {
    let list = data?.users || [];
    if (planFilter !== "all") {
      list = list.filter((u) => u.plan === planFilter);
    }
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (u) =>
        (u.ig_username || "").toLowerCase().includes(q) ||
        u.id.toLowerCase().includes(q) ||
        (u.pro_key_used || "").toLowerCase().includes(q)
    );
  }, [data, search, planFilter]);

  const filteredSnapshots = useMemo(() => {
    const list = data?.snapshots || [];
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (sn) =>
        (sn.account_username || "").toLowerCase().includes(q) ||
        sn.user_id.toLowerCase().includes(q) ||
        (sn.not_following_back || []).some((u) =>
          u.username.toLowerCase().includes(q)
        ) ||
        (sn.you_dont_follow_back || []).some((u) =>
          u.username.toLowerCase().includes(q)
        ) ||
        (sn.mutuals || []).some((u) => u.username.toLowerCase().includes(q))
    );
  }, [data, search]);

  const filteredLicenses = useMemo(() => {
    const list = data?.licenses || [];
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (l) =>
        l.key_code.toLowerCase().includes(q) ||
        (l.notes || "").toLowerCase().includes(q) ||
        l.plan_tier.toLowerCase().includes(q)
    );
  }, [data, search]);

  const filteredPayments = useMemo(() => {
    const list = data?.payments || [];
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (p) =>
        (p.ig_username || "").toLowerCase().includes(q) ||
        p.payment_id.toLowerCase().includes(q) ||
        p.order_id.toLowerCase().includes(q) ||
        p.currency.toLowerCase().includes(q)
    );
  }, [data, search]);

  const hasDemoRows = useMemo(
    () =>
      (data?.users || []).some(
        (u) => u.is_demo || u.ig_username === "krish_personal"
      ) ||
      (data?.snapshots || []).some(
        (sn) => sn.is_demo || sn.account_username === "krish_personal"
      ),
    [data]
  );

  const inspectedUser = useMemo(
    () => (data?.users || []).find((u) => u.id === inspectUserId) || null,
    [data, inspectUserId]
  );

  const inspectedSnapshots = useMemo(
    () => (data?.snapshots || []).filter((sn) => sn.user_id === inspectUserId),
    [data, inspectUserId]
  );

  const inspectedLogs = useMemo(
    () => (data?.logs || []).filter((l) => l.user_id === inspectUserId),
    [data, inspectUserId]
  );

  const activeInspectSnap = useMemo(() => {
    if (inspectedSnapshots.length === 0) return null;
    if (inspectSnapId) {
      const found = inspectedSnapshots.find((s) => s.id === inspectSnapId);
      if (found) return found;
    }
    return inspectedSnapshots[0];
  }, [inspectedSnapshots, inspectSnapId]);

  const inspectMetrics = useMemo(() => {
    if (!activeInspectSnap) return null;
    return computeAdvancedMetrics(
      activeInspectSnap.followers_count,
      activeInspectSnap.following_count,
      activeInspectSnap.mutuals_count
    );
  }, [activeInspectSnap]);

  const activeInspectList = useMemo(() => {
    if (!activeInspectSnap) return [];
    const raw =
      inspectListTab === "nfb"
        ? activeInspectSnap.not_following_back || []
        : inspectListTab === "ydfb"
          ? activeInspectSnap.you_dont_follow_back || []
          : activeInspectSnap.mutuals || [];
    const q = inspectSearch.trim().toLowerCase();
    if (!q) return raw;
    return raw.filter(
      (u) =>
        u.username.toLowerCase().includes(q) ||
        (u.full_name || "").toLowerCase().includes(q)
    );
  }, [activeInspectSnap, inspectListTab, inspectSearch]);

  if (!authChecked) {
    return (
      <div className="min-h-screen bg-[#050612] text-white flex items-center justify-center text-sm">
        <div className="flex items-center gap-2.5 text-purple-200">
          <span className="h-2.5 w-2.5 rounded-full bg-purple-400 animate-ping" />
          Checking owner session...
        </div>
      </div>
    );
  }

  if (!authenticated) {
    return (
      <div className="min-h-screen bg-[#050612] text-white flex items-center justify-center p-4 relative overflow-hidden">
        <div className="pointer-events-none absolute -top-32 -left-24 h-96 w-96 rounded-full bg-purple-600/20 blur-[120px]" />
        <div className="pointer-events-none absolute -bottom-32 -right-24 h-96 w-96 rounded-full bg-pink-600/20 blur-[120px]" />
        <form
          onSubmit={handleLogin}
          className="relative w-full max-w-md rounded-2xl border border-purple-400/30 bg-[#0b0e22]/90 backdrop-blur-xl p-7 shadow-[0_0_70px_rgba(139,92,246,0.22)]"
        >
          <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-purple-500/15 border border-purple-400/30 text-[10px] font-bold uppercase tracking-wider text-purple-200 mb-3">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            Krish &amp; Bhumika · Co-Founders
          </div>
          <h1 className="text-2xl font-extrabold bg-gradient-to-r from-purple-300 via-pink-300 to-amber-200 bg-clip-text text-transparent">
            FOLLOWMATRIX ADMIN
          </h1>
          <p className="text-xs text-gray-400 mt-1.5 mb-5 leading-relaxed">
            Unlock with your Co-Founder passphrase (Krish or Bhumika) to manage users,
            snapshots, Pro keys, logs &amp; live backend health.
          </p>

          {!configured && (
            <div className="mb-4 p-3 rounded-xl bg-amber-500/15 border border-amber-500/40 text-xs text-amber-200">
              <code>ADMIN_SECRET</code> is not configured on the server yet.
            </div>
          )}

          <div className="relative mb-3">
            <input
              type={showSecret ? "text" : "password"}
              value={secretInput}
              onChange={(e) => setSecretInput(e.target.value)}
              placeholder="Enter ADMIN_SECRET passphrase..."
              autoFocus
              className="w-full px-3.5 py-2.5 pr-16 rounded-xl bg-black/50 border border-white/15 text-sm focus:outline-none focus:border-purple-400"
            />
            <button
              type="button"
              onClick={() => setShowSecret((v) => !v)}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] text-gray-400 hover:text-white px-2 py-1"
            >
              {showSecret ? "Hide" : "Show"}
            </button>
          </div>

          {authError && (
            <div className="mb-3 px-3 py-2 rounded-lg bg-rose-500/15 border border-rose-500/35 text-xs text-rose-300">
              {authError}
            </div>
          )}

          <div className="flex items-center justify-between gap-2 pt-1">
            <Link
              href="/"
              className="text-xs text-gray-400 hover:text-white transition"
            >
              ← Back to Website
            </Link>
            <button
              type="submit"
              disabled={loggingIn || !secretInput.trim()}
              className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-purple-500 via-pink-500 to-amber-500 text-xs font-bold text-white shadow-lg shadow-pink-500/20 disabled:opacity-50"
            >
              {loggingIn ? "Verifying..." : "Unlock Console →"}
            </button>
          </div>
        </form>
      </div>
    );
  }

  const s = data?.summary;
  const h = data?.health;

  return (
    <div className="min-h-screen bg-[#050612] text-white p-4 sm:p-7 relative">
      {/* Floating Toast */}
      {toast && (
        <div
          className={`fixed top-5 right-5 z-[60] px-4 py-2.5 rounded-xl border text-xs font-semibold shadow-2xl backdrop-blur-xl transition ${
            toast.type === "ok"
              ? "bg-emerald-950/90 border-emerald-400/50 text-emerald-200"
              : "bg-rose-950/90 border-rose-400/50 text-rose-200"
          }`}
        >
          {toast.type === "ok" ? "✓ " : "⚠ "}
          {toast.text}
        </div>
      )}

      <div className="max-w-7xl mx-auto">
        {/* Header Command Bar */}
        <header className="flex flex-wrap items-center justify-between gap-3 mb-6 pb-5 border-b border-white/10">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-2xl font-extrabold tracking-tight bg-gradient-to-r from-purple-400 via-pink-400 to-amber-300 bg-clip-text text-transparent">
                FOLLOWMATRIX ADMIN
              </h1>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase bg-purple-500/15 border border-purple-400/40 text-purple-200">
                {ownerLabel}
              </span>
              {h && (
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                    h.connected
                      ? "bg-emerald-500/15 border-emerald-400/40 text-emerald-300"
                      : "bg-amber-500/15 border-amber-400/40 text-amber-200"
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      h.connected ? "bg-emerald-400 animate-pulse" : "bg-amber-400"
                    }`}
                  />
                  {data?.storageMode}
                  {h.latencyMs !== null ? ` · ${h.latencyMs}ms` : ""}
                </span>
              )}
            </div>
            <p className="text-xs text-gray-400 mt-1">
              Crystal-clear backend control — Users, Snapshots, Pro Keys, Activity Logs & Live Supabase Health
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setAutoRefresh((v) => !v)}
              className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition ${
                autoRefresh
                  ? "border-emerald-400/40 bg-emerald-500/15 text-emerald-300"
                  : "border-white/15 text-gray-400 hover:text-white"
              }`}
            >
              {autoRefresh ? "Live Sync: ON" : "Live Sync: OFF"}
            </button>
            <button
              onClick={loadOverview}
              className="px-3 py-1.5 rounded-lg border border-white/15 text-xs hover:bg-white/10 transition"
            >
              {loadingData ? "Refreshing..." : "Refresh"}
            </button>
            <button
              onClick={exportAuditJson}
              className="px-3 py-1.5 rounded-lg border border-purple-400/40 bg-purple-500/15 text-xs font-semibold text-purple-200 hover:bg-purple-500/25 transition"
            >
              Export JSON
            </button>
            {hasDemoRows && (
              <button
                onClick={clearDemoData}
                className="px-3 py-1.5 rounded-lg border border-amber-400/40 bg-amber-500/15 text-amber-200 text-xs font-semibold hover:bg-amber-500/25 transition"
              >
                Clear Demo
              </button>
            )}
            <Link
              href="/"
              className="px-3 py-1.5 rounded-lg border border-white/15 text-xs hover:bg-white/10 transition"
            >
              Website ↗
            </Link>
            <button
              onClick={handleLogout}
              className="px-3 py-1.5 rounded-lg border border-rose-500/35 text-rose-300 text-xs hover:bg-rose-500/15 transition"
            >
              Lock
            </button>
          </div>
        </header>

        {/* KPI Cards */}
        {s && (
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3 mb-6">
            <Kpi label="Total Users" value={s.totalUsers} />
            <Kpi label="Pro Users" value={s.proUsers} tone="amber" />
            <Kpi label="Total Scans" value={s.totalScans} tone="blue" />
            <Kpi label="Snapshots" value={s.totalSnapshots} tone="green" />
            <Kpi label="PDF Exports" value={s.totalPdfs} tone="purple" />
            <Kpi label="Payments" value={s.totalPayments ?? 0} tone="amber" />
            <Kpi label="INR Revenue" value={s.revenueInr || "₹0"} tone="green" />
            <Kpi label="USD Revenue" value={s.revenueUsd || "$0"} tone="blue" />
          </div>
        )}

        {/* Navigation Tabs & Filters */}
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex flex-wrap gap-2">
            {(
              [
                { id: "users", label: `Users (${data?.users.length ?? 0})` },
                { id: "snapshots", label: `Snapshots (${data?.snapshots.length ?? 0})` },
                { id: "payments", label: `Payments (${data?.payments?.length ?? 0})` },
                { id: "licenses", label: `Pro Keys (${data?.licenses.length ?? 0})` },
                { id: "logs", label: `Activity Logs (${data?.logs.length ?? 0})` },
                { id: "backend", label: `Backend & APIs (${BACKEND_API_CATALOG.length})` },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold border transition ${
                  tab === t.id
                    ? "bg-purple-600/30 border-purple-400 text-white shadow-[0_0_18px_rgba(168,85,247,0.22)]"
                    : "bg-white/[0.03] border-white/10 text-gray-400 hover:text-white"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {tab !== "backend" && (
            <div className="flex flex-wrap items-center gap-2">
              {tab === "users" && (
                <div className="inline-flex rounded-lg border border-white/15 bg-[#0a0d22] p-0.5 text-[11px]">
                  {(["all", "pro", "free"] as const).map((pf) => (
                    <button
                      key={pf}
                      onClick={() => setPlanFilter(pf)}
                      className={`px-2.5 py-1 rounded-md font-semibold uppercase transition ${
                        planFilter === pf
                          ? "bg-purple-500/30 text-white"
                          : "text-gray-400 hover:text-white"
                      }`}
                    >
                      {pf}
                    </button>
                  ))}
                </div>
              )}
              {tab === "logs" && (
                <>
                  <select
                    value={eventFilter}
                    onChange={(e) => setEventFilter(e.target.value)}
                    className="px-3 py-1.5 rounded-lg bg-[#0a0d22] border border-white/15 text-xs"
                  >
                    <option value="">All events</option>
                    <option value="sync_completed">sync_completed</option>
                    <option value="backfill_snapshot">backfill_snapshot</option>
                    <option value="pdf_downloaded">pdf_downloaded</option>
                    <option value="pro_activated">pro_activated</option>
                    <option value="payment_initiated">payment_initiated</option>
                    <option value="payment_completed">payment_completed</option>
                    <option value="plan_switched">plan_switched</option>
                    <option value="sync_failed">sync_failed</option>
                    <option value="demo_scan">demo_scan</option>
                  </select>
                  {(data?.logs.length ?? 0) > 0 && (
                    <button
                      onClick={clearAllLogs}
                      className="px-2.5 py-1.5 rounded-lg border border-rose-500/35 text-rose-300 text-xs hover:bg-rose-500/15"
                    >
                      Clear Logs
                    </button>
                  )}
                </>
              )}
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search @username, key, UUID..."
                className="px-3 py-1.5 rounded-lg bg-[#0a0d22] border border-white/15 text-xs w-56 focus:outline-none focus:border-purple-400"
              />
            </div>
          )}
        </div>

        {/* Tab 1: Users */}
        {tab === "users" && (
          <div className="rounded-2xl border border-white/10 bg-[#090c1e] overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-white/[0.04] text-gray-300 border-b border-white/10">
                <tr>
                  <th className="p-3">Instagram Account</th>
                  <th className="p-3">Plan</th>
                  <th className="p-3">Scans (Total / Mo)</th>
                  <th className="p-3">PDFs</th>
                  <th className="p-3">Followers / Following</th>
                  <th className="p-3">Source</th>
                  <th className="p-3">Pro Key</th>
                  <th className="p-3">Last Seen</th>
                  <th className="p-3">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {filteredUsers.map((u) => (
                  <tr key={u.id} className="hover:bg-white/[0.025]">
                    <td className="p-3">
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold text-white">
                          {u.ig_username ? `@${u.ig_username}` : "Web Visitor"}
                        </span>
                        {(u.is_demo || u.ig_username === "krish_personal") && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[9px] font-bold">
                            DEMO
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-gray-500 font-mono">{u.id}</div>
                    </td>
                    <td className="p-3">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          u.plan === "pro"
                            ? "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                            : "bg-white/10 text-gray-300"
                        }`}
                      >
                        {u.plan.toUpperCase()}
                      </span>
                    </td>
                    <td className="p-3 font-mono">
                      {u.total_scans} / {u.monthly_scans}
                    </td>
                    <td className="p-3 font-mono">{u.pdf_downloads}</td>
                    <td className="p-3 font-mono">
                      {u.last_followers_count} / {u.last_following_count}
                    </td>
                    <td className="p-3 capitalize">{u.source}</td>
                    <td className="p-3 font-mono text-[11px] text-purple-300">
                      {u.pro_key_used || "—"}
                    </td>
                    <td className="p-3 text-gray-400 whitespace-nowrap">
                      {formatFullDateTime(u.last_seen_at)}
                    </td>
                    <td className="p-3">
                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => {
                            setInspectUserId(u.id);
                            setInspectSnapId(null);
                            setInspectSearch("");
                          }}
                          className="px-2.5 py-1 rounded-md bg-purple-600/25 border border-purple-400/40 text-purple-200 hover:bg-purple-600/40 text-[11px] font-semibold"
                        >
                          Inspect A-Z
                        </button>
                        <button
                          onClick={() =>
                            toggleUserPlan(u.id, u.plan === "pro" ? "free" : "pro")
                          }
                          className="px-2.5 py-1 rounded-md border border-white/15 hover:bg-white/10 text-[11px]"
                        >
                          Set {u.plan === "pro" ? "Free" : "Pro"}
                        </button>
                        <button
                          onClick={() => deleteUser(u)}
                          className="px-2 py-1 rounded-md border border-rose-500/30 text-rose-300 hover:bg-rose-500/15 text-[11px]"
                          title="Delete user"
                        >
                          ✕
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {filteredUsers.length === 0 && (
                  <tr>
                    <td colSpan={9} className="p-8 text-center text-gray-500">
                      No users matched your filter. Sync an Instagram account from the Chrome extension to see live records here.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* Tab 2: Snapshots */}
        {tab === "snapshots" && (
          <div className="rounded-2xl border border-white/10 bg-[#090c1e] overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-white/[0.04] text-gray-300 border-b border-white/10">
                <tr>
                  <th className="p-3">Synced At</th>
                  <th className="p-3">Account</th>
                  <th className="p-3">Followers</th>
                  <th className="p-3">Following</th>
                  <th className="p-3">Don&apos;t Follow Back</th>
                  <th className="p-3">You Don&apos;t Follow</th>
                  <th className="p-3">Mutuals</th>
                  <th className="p-3">Source</th>
                  <th className="p-3">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {filteredSnapshots.map((sn) => (
                  <tr key={sn.id} className="hover:bg-white/[0.025]">
                    <td className="p-3 text-gray-400 whitespace-nowrap">
                      {formatFullDateTime(sn.synced_at)}
                    </td>
                    <td className="p-3 font-semibold">
                      <div className="flex items-center gap-1.5">
                        <span>
                          {sn.account_username ? `@${sn.account_username}` : "—"}
                        </span>
                        {(sn.is_demo || sn.account_username === "krish_personal") && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[9px] font-bold">
                            DEMO
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="p-3 font-mono">{sn.followers_count}</td>
                    <td className="p-3 font-mono">{sn.following_count}</td>
                    <td className="p-3 font-mono text-rose-300">
                      {sn.not_following_back_count ??
                        sn.not_following_back?.length ??
                        0}
                    </td>
                    <td className="p-3 font-mono text-sky-300">
                      {sn.you_dont_follow_back_count}
                    </td>
                    <td className="p-3 font-mono text-emerald-300">
                      {sn.mutuals_count}
                    </td>
                    <td className="p-3 capitalize">{sn.source}</td>
                    <td className="p-3">
                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => {
                            setInspectUserId(sn.user_id);
                            setInspectSnapId(sn.id);
                            setInspectSearch("");
                          }}
                          className="px-2.5 py-1 rounded-md bg-purple-600/25 border border-purple-400/40 text-purple-200 hover:bg-purple-600/40 text-[11px] font-semibold"
                        >
                          View Lists
                        </button>
                        <button
                          onClick={() => deleteSnapshot(sn)}
                          className="px-2 py-1 rounded-md border border-rose-500/30 text-rose-300 hover:bg-rose-500/15 text-[11px]"
                          title="Delete snapshot"
                        >
                          ✕
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {filteredSnapshots.length === 0 && (
                  <tr>
                    <td colSpan={9} className="p-8 text-center text-gray-500">
                      No snapshots recorded yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* Tab 2.5: Razorpay Payments & Revenue */}
        {tab === "payments" && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-2xl border border-emerald-400/25 bg-[#090c1e] p-4">
                <div className="text-[10px] uppercase tracking-wider text-emerald-300 font-bold">
                  India Revenue (INR)
                </div>
                <div className="text-2xl font-black text-white mt-1">
                  {s?.revenueInr || "₹0"}
                </div>
                <div className="text-[11px] text-gray-400 mt-0.5">
                  ₹9 / ₹29 / ₹79 / ₹149 passes
                </div>
              </div>
              <div className="rounded-2xl border border-sky-400/25 bg-[#090c1e] p-4">
                <div className="text-[10px] uppercase tracking-wider text-sky-300 font-bold">
                  International Revenue (USD)
                </div>
                <div className="text-2xl font-black text-white mt-1">
                  {s?.revenueUsd || "$0"}
                </div>
                <div className="text-[11px] text-gray-400 mt-0.5">
                  $0.50 / $2 / $5 / $10 passes
                </div>
              </div>
              <div className="rounded-2xl border border-purple-400/25 bg-[#090c1e] p-4">
                <div className="text-[10px] uppercase tracking-wider text-purple-300 font-bold">
                  Razorpay Gateway
                </div>
                <div className="text-lg font-extrabold mt-1">
                  {h?.razorpay?.configured
                    ? h.razorpay.mode === "live"
                      ? "LIVE · Accepting Payments"
                      : "TEST MODE · Active"
                    : "Keys Pending Setup"}
                </div>
                <div className="text-[11px] text-gray-400 mt-0.5">
                  Webhook: {h?.razorpay?.webhookConfigured ? "Configured ✓" : "Optional / Not Set"}
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-white/10 bg-[#090c1e] overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-white/[0.04] text-gray-300 border-b border-white/10">
                  <tr>
                    <th className="p-3">Paid At</th>
                    <th className="p-3">Instagram Account</th>
                    <th className="p-3">Pass</th>
                    <th className="p-3">Amount</th>
                    <th className="p-3">Razorpay Payment ID</th>
                    <th className="p-3">Valid Until</th>
                    <th className="p-3">Verified Via</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {filteredPayments.map((p) => (
                    <tr key={p.payment_id} className="hover:bg-white/[0.025]">
                      <td className="p-3 text-gray-400 whitespace-nowrap">
                        {formatFullDateTime(p.created_at)}
                      </td>
                      <td className="p-3 font-semibold text-white">
                        {p.ig_username ? `@${p.ig_username}` : "—"}
                      </td>
                      <td className="p-3">{p.plan_label}</td>
                      <td className="p-3 font-mono font-bold text-emerald-300">
                        {p.display_price} ({p.currency})
                      </td>
                      <td className="p-3 font-mono text-[11px] text-amber-300">
                        {p.payment_id}
                      </td>
                      <td className="p-3 text-gray-300 whitespace-nowrap">
                        {p.expires_at ? formatFullDate(p.expires_at) : "—"}
                      </td>
                      <td className="p-3">
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-500/20 text-purple-200">
                          {p.via}
                        </span>
                      </td>
                    </tr>
                  ))}
                  {filteredPayments.length === 0 && (
                    <tr>
                      <td colSpan={7} className="p-8 text-center text-gray-500">
                        No Razorpay payments recorded yet. Verified INR &amp; USD payments will appear here automatically.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Tab 3: Pro License Keys */}
        {tab === "licenses" && (
          <div className="space-y-4">
            <form
              onSubmit={handleCreateLicense}
              className="rounded-2xl border border-purple-500/30 bg-[#090c1e] p-4 flex flex-wrap items-end gap-3"
            >
              <div>
                <label className="block text-[10px] text-gray-400 mb-1">
                  Key Code (blank = auto)
                </label>
                <input
                  value={newKeyCode}
                  onChange={(e) => setNewKeyCode(e.target.value)}
                  placeholder="FM-PRO-VIP01"
                  className="px-3 py-1.5 rounded-lg bg-black/50 border border-white/15 text-xs w-40 focus:outline-none focus:border-purple-400"
                />
              </div>
              <div>
                <label className="block text-[10px] text-gray-400 mb-1">Plan Tier</label>
                <select
                  value={newPlanTier}
                  onChange={(e) => {
                    const tier = e.target.value;
                    setNewPlanTier(tier);
                    if (TIER_DEFAULT_DAYS[tier] !== undefined) {
                      setNewExpiresDays(TIER_DEFAULT_DAYS[tier]);
                    }
                  }}
                  className="px-3 py-1.5 rounded-lg bg-black/50 border border-white/15 text-xs"
                >
                  <option value="1w">1 Week (₹9)</option>
                  <option value="1m">1 Month (₹29)</option>
                  <option value="3m">3 Months (₹79)</option>
                  <option value="6m">6 Months (₹149)</option>
                  <option value="lifetime">Lifetime</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] text-gray-400 mb-1">Max Uses</label>
                <input
                  type="number"
                  min={1}
                  value={newMaxUses}
                  onChange={(e) => setNewMaxUses(e.target.value)}
                  className="px-3 py-1.5 rounded-lg bg-black/50 border border-white/15 text-xs w-24"
                />
              </div>
              <div>
                <label className="block text-[10px] text-gray-400 mb-1">
                  Expires (days, 0=never)
                </label>
                <input
                  type="number"
                  min={0}
                  value={newExpiresDays}
                  onChange={(e) => setNewExpiresDays(e.target.value)}
                  className="px-3 py-1.5 rounded-lg bg-black/50 border border-white/15 text-xs w-28"
                />
              </div>
              <div className="flex-1 min-w-[160px]">
                <label className="block text-[10px] text-gray-400 mb-1">
                  Buyer / UPI Notes
                </label>
                <input
                  value={newNotes}
                  onChange={(e) => setNewNotes(e.target.value)}
                  placeholder="Buyer @username / UPI ref"
                  className="w-full px-3 py-1.5 rounded-lg bg-black/50 border border-white/15 text-xs focus:outline-none focus:border-purple-400"
                />
              </div>
              <button
                type="submit"
                disabled={creatingKey}
                className="px-4 py-2 rounded-lg bg-gradient-to-r from-amber-500 to-rose-500 text-xs font-bold text-white shadow-md shadow-rose-500/20 disabled:opacity-60"
              >
                {creatingKey ? "Creating..." : "+ Generate Pro Key"}
              </button>
            </form>

            <div className="rounded-2xl border border-white/10 bg-[#090c1e] overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-white/[0.04] text-gray-300 border-b border-white/10">
                  <tr>
                    <th className="p-3">Key Code</th>
                    <th className="p-3">Tier</th>
                    <th className="p-3">Usage</th>
                    <th className="p-3">Status</th>
                    <th className="p-3">Expires</th>
                    <th className="p-3">Notes</th>
                    <th className="p-3">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {filteredLicenses.map((lic) => {
                    const isExpired =
                      lic.expires_at &&
                      new Date(lic.expires_at).getTime() < Date.now();
                    const isMaxed = lic.used_count >= lic.max_uses;
                    const statusLabel = !lic.active
                      ? "REVOKED"
                      : isExpired
                        ? "EXPIRED"
                        : isMaxed
                          ? "MAXED"
                          : "ACTIVE";
                    const statusClass =
                      statusLabel === "ACTIVE"
                        ? "bg-emerald-500/20 text-emerald-300"
                        : statusLabel === "REVOKED"
                          ? "bg-rose-500/20 text-rose-300"
                          : "bg-amber-500/20 text-amber-300";

                    return (
                      <tr key={lic.key_code} className="hover:bg-white/[0.025]">
                        <td className="p-3 font-mono font-bold text-amber-300 whitespace-nowrap">
                          {lic.key_code}
                        </td>
                        <td className="p-3">
                          {TIER_LABELS[lic.plan_tier] || lic.plan_tier}
                        </td>
                        <td className="p-3 font-mono">
                          {lic.used_count} / {lic.max_uses}
                        </td>
                        <td className="p-3">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${statusClass}`}
                          >
                            {statusLabel}
                          </span>
                        </td>
                        <td className="p-3 text-gray-400 whitespace-nowrap">
                          {lic.expires_at ? formatFullDate(lic.expires_at) : "Never"}
                        </td>
                        <td className="p-3 text-gray-300">{lic.notes || "—"}</td>
                        <td className="p-3">
                          <div className="flex items-center gap-1.5">
                            <button
                              onClick={() => copyKey(lic.key_code)}
                              className="px-2.5 py-1 rounded-md bg-white/[0.06] border border-white/15 hover:bg-white/15 text-[11px]"
                            >
                              {copiedKey === lic.key_code ? "Copied ✓" : "Copy"}
                            </button>
                            <button
                              onClick={() => toggleLicense(lic.key_code, !lic.active)}
                              className="px-2.5 py-1 rounded-md border border-white/15 hover:bg-white/10 text-[11px]"
                            >
                              {lic.active ? "Revoke" : "Activate"}
                            </button>
                            <button
                              onClick={() => deleteLicense(lic.key_code)}
                              className="px-2 py-1 rounded-md border border-rose-500/30 text-rose-300 hover:bg-rose-500/15 text-[11px]"
                              title="Delete key"
                            >
                              ✕
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {filteredLicenses.length === 0 && (
                    <tr>
                      <td colSpan={7} className="p-8 text-center text-gray-500">
                        No Pro keys matched your search.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Tab 4: Activity Logs */}
        {tab === "logs" && (
          <div className="rounded-2xl border border-white/10 bg-[#090c1e] overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-white/[0.04] text-gray-300 border-b border-white/10">
                <tr>
                  <th className="p-3">Time</th>
                  <th className="p-3">User</th>
                  <th className="p-3">Event</th>
                  <th className="p-3">Source</th>
                  <th className="p-3">Details</th>
                  <th className="p-3">IP Hash</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {(data?.logs || []).map((l) => (
                  <tr key={l.id} className="hover:bg-white/[0.025]">
                    <td className="p-3 text-gray-400 whitespace-nowrap">
                      {formatFullDateTime(l.created_at)}
                    </td>
                    <td className="p-3">
                      <div className="font-semibold">
                        {l.ig_username ? `@${l.ig_username}` : "—"}
                      </div>
                      <div className="text-[10px] text-gray-500 font-mono">
                        {l.user_id || "anon"}
                      </div>
                    </td>
                    <td className="p-3">
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-500/20 text-purple-200 border border-purple-400/30">
                        {l.event_type}
                      </span>
                    </td>
                    <td className="p-3 capitalize">{l.source}</td>
                    <td className="p-3 font-mono text-[11px] text-gray-300 max-w-md truncate">
                      {JSON.stringify(l.details)}
                    </td>
                    <td className="p-3 font-mono text-[10px] text-gray-500">
                      {l.ip_hash || "—"}
                    </td>
                  </tr>
                ))}
                {(data?.logs || []).length === 0 && (
                  <tr>
                    <td colSpan={6} className="p-8 text-center text-gray-500">
                      No activity logs recorded yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* Tab 5: Crystal-Clear Backend & APIs Control Panel */}
        {tab === "backend" && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              {/* Database & Storage Status */}
              <div className="rounded-2xl border border-emerald-400/25 bg-[#090c1e] p-5">
                <div className="flex items-center justify-between gap-2 mb-3">
                  <div className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                    Database Engine
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      h?.connected
                        ? "bg-emerald-500/20 text-emerald-300"
                        : "bg-amber-500/20 text-amber-200"
                    }`}
                  >
                    {h?.connected ? "CONNECTED" : "FALLBACK"}
                  </span>
                </div>
                <div className="text-lg font-extrabold">{data?.storageMode || "—"}</div>
                <div className="text-xs text-gray-400 mt-1">
                  Round-trip latency:{" "}
                  <span className="text-white font-mono">
                    {h?.latencyMs !== null && h?.latencyMs !== undefined
                      ? `${h.latencyMs}ms`
                      : "—"}
                  </span>
                </div>
                {h?.error && (
                  <div className="mt-2 p-2 rounded-lg bg-rose-500/15 border border-rose-500/35 text-[11px] text-rose-300">
                    {h.error}
                  </div>
                )}
                <button
                  onClick={runLiveHealthCheck}
                  disabled={liveHealthChecking}
                  className="mt-4 w-full px-3 py-2 rounded-xl bg-emerald-500/15 border border-emerald-400/40 text-emerald-200 text-xs font-bold hover:bg-emerald-500/25 transition"
                >
                  {liveHealthChecking ? "Checking /api/health..." : "⚡ Run Live Health Check"}
                </button>
                {liveHealthResult && (
                  <div className="mt-2 text-[11px] font-mono text-emerald-300/90">
                    {liveHealthResult}
                  </div>
                )}
              </div>

              {/* Environment Checklist */}
              <div className="rounded-2xl border border-purple-400/25 bg-[#090c1e] p-5">
                <div className="text-xs font-bold uppercase tracking-wider text-purple-300 mb-3">
                  Security & Env Config
                </div>
                <div className="space-y-2.5 text-xs">
                  <EnvRow label="SUPABASE_URL" ok={Boolean(h?.env.supabaseUrl)} />
                  <EnvRow
                    label="SUPABASE_SERVICE_ROLE_KEY"
                    ok={Boolean(h?.env.supabaseServiceKey)}
                  />
                  <EnvRow label="ADMIN_SECRET" ok={Boolean(h?.env.adminSecret)} />
                  <EnvRow
                    label={`RAZORPAY (${(h?.razorpay?.mode || "unconfigured").toUpperCase()})`}
                    ok={Boolean(h?.razorpay?.configured)}
                  />
                  <EnvRow
                    label="RAZORPAY_WEBHOOK_SECRET"
                    ok={Boolean(h?.razorpay?.webhookConfigured)}
                  />
                </div>
              </div>

              {/* Active Tables Overview */}
              <div className="rounded-2xl border border-sky-400/25 bg-[#090c1e] p-5">
                <div className="text-xs font-bold uppercase tracking-wider text-sky-300 mb-3">
                  4 Core PostgreSQL Tables
                </div>
                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <TableStat name="app_users" count={h?.tables.app_users ?? 0} />
                  <TableStat name="snapshots" count={h?.tables.snapshots ?? 0} />
                  <TableStat name="pro_licenses" count={h?.tables.pro_licenses ?? 0} />
                  <TableStat name="activity_logs" count={h?.tables.activity_logs ?? 0} />
                </div>
              </div>
            </div>

            {/* Clean 7-Route Backend Directory */}
            <div className="rounded-2xl border border-white/10 bg-[#090c1e] overflow-x-auto">
              <div className="p-4 border-b border-white/10 flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-bold text-white">
                    Complete Backend API Directory ({BACKEND_API_CATALOG.length} Active Routes)
                  </h2>
                  <p className="text-[11px] text-gray-400 mt-0.5">
                    Zero legacy clutter — every endpoint has one clear responsibility.
                  </p>
                </div>
              </div>
              <table className="w-full text-left text-xs">
                <thead className="bg-white/[0.04] text-gray-300 border-b border-white/10">
                  <tr>
                    <th className="p-3">Methods</th>
                    <th className="p-3">Endpoint</th>
                    <th className="p-3">Protection</th>
                    <th className="p-3">Responsibility</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {BACKEND_API_CATALOG.map((api) => (
                    <tr key={api.path} className="hover:bg-white/[0.025]">
                      <td className="p-3 font-mono font-bold text-purple-300 whitespace-nowrap">
                        {api.method}
                      </td>
                      <td className="p-3 font-mono text-white whitespace-nowrap">
                        {api.path}
                      </td>
                      <td className="p-3 whitespace-nowrap">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            api.auth === "Admin Cookie"
                              ? "bg-amber-500/20 text-amber-300"
                              : api.auth === "Public"
                                ? "bg-emerald-500/20 text-emerald-300"
                                : api.auth === "HMAC Signed"
                                  ? "bg-purple-500/20 text-purple-200"
                                  : "bg-sky-500/20 text-sky-300"
                          }`}
                        >
                          {api.auth}
                        </span>
                      </td>
                      <td className="p-3 text-gray-300">{api.purpose}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* A-to-Z User Dossier Modal */}
        {inspectUserId && (
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget) setInspectUserId(null);
            }}
            className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          >
            <div className="w-full max-w-5xl max-h-[90vh] overflow-y-auto rounded-2xl border border-purple-500/40 bg-[#090c1e] p-6 text-white shadow-[0_0_60px_rgba(139,92,246,0.28)]">
              <div className="flex items-start justify-between gap-4 border-b border-white/10 pb-4 mb-4">
                <div>
                  <div className="text-[11px] font-bold text-purple-300 uppercase">
                    A-to-Z User Dossier
                  </div>
                  <h2 className="text-xl font-extrabold mt-0.5">
                    {inspectedUser?.ig_username
                      ? `@${inspectedUser.ig_username}`
                      : activeInspectSnap?.account_username
                        ? `@${activeInspectSnap.account_username}`
                        : "User Account"}
                  </h2>
                  <p className="text-[11px] text-gray-400 font-mono mt-0.5">
                    UUID: {inspectUserId}
                    {inspectedUser?.ig_user_id
                      ? ` · IG ID: ${inspectedUser.ig_user_id}`
                      : ""}
                  </p>
                </div>
                <button
                  onClick={() => setInspectUserId(null)}
                  className="px-3 py-1.5 rounded-lg border border-white/15 text-xs hover:bg-white/10"
                >
                  Close ✕
                </button>
              </div>

              {inspectedUser && (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 mb-5 text-xs">
                  <div className="p-3 rounded-xl bg-white/[0.03] border border-white/10">
                    <div className="text-gray-400 text-[10px]">Plan / Key</div>
                    <div className="font-bold text-amber-300 mt-0.5 truncate">
                      {inspectedUser.plan.toUpperCase()}
                      {inspectedUser.pro_key_used
                        ? ` (${inspectedUser.pro_key_used})`
                        : ""}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-white/[0.03] border border-white/10">
                    <div className="text-gray-400 text-[10px]">Scans (Total/Mo)</div>
                    <div className="font-bold mt-0.5">
                      {inspectedUser.total_scans} / {inspectedUser.monthly_scans}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-white/[0.03] border border-white/10">
                    <div className="text-gray-400 text-[10px]">PDF Exports</div>
                    <div className="font-bold mt-0.5">{inspectedUser.pdf_downloads}</div>
                  </div>
                  <div className="p-3 rounded-xl bg-white/[0.03] border border-white/10">
                    <div className="text-gray-400 text-[10px]">Follow Back Rate</div>
                    <div className="font-bold text-emerald-300 mt-0.5">
                      {inspectMetrics ? `${inspectMetrics.followBackRate}%` : "—"}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-white/[0.03] border border-white/10">
                    <div className="text-gray-400 text-[10px]">Reciprocity / Fan</div>
                    <div className="font-bold text-sky-300 mt-0.5">
                      {inspectMetrics
                        ? `${inspectMetrics.reciprocityScore}% · ${inspectMetrics.fanRatio}x`
                        : "—"}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-white/[0.03] border border-white/10">
                    <div className="text-gray-400 text-[10px]">Last Seen</div>
                    <div className="text-[10px] mt-0.5 text-gray-300">
                      {formatFullDateTime(inspectedUser.last_seen_at)}
                    </div>
                  </div>
                </div>
              )}

              {/* Snapshots Selector + Exact Follower Lists */}
              <div className="mb-6">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <h3 className="text-sm font-bold">
                    Stored Snapshots ({inspectedSnapshots.length})
                  </h3>
                  {inspectedSnapshots.length > 0 && (
                    <select
                      value={activeInspectSnap?.id || ""}
                      onChange={(e) => setInspectSnapId(e.target.value)}
                      className="px-3 py-1.5 rounded-lg bg-black/50 border border-white/15 text-xs"
                    >
                      {inspectedSnapshots.map((sn, i) => (
                        <option key={sn.id} value={sn.id}>
                          {i === 0 ? "Latest · " : ""}
                          {formatFullDateTime(sn.synced_at)} ({sn.followers_count}F /{" "}
                          {sn.following_count}G)
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                {activeInspectSnap ? (
                  <div className="rounded-xl border border-white/10 bg-black/30 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                      <div className="flex flex-wrap gap-2">
                        <button
                          onClick={() => setInspectListTab("nfb")}
                          className={`px-3 py-1 rounded-lg text-xs border ${
                            inspectListTab === "nfb"
                              ? "border-rose-400 bg-rose-500/20 text-rose-200"
                              : "border-white/10 text-gray-400"
                          }`}
                        >
                          Doesn&apos;t Follow Back (
                          {(activeInspectSnap.not_following_back || []).length})
                        </button>
                        <button
                          onClick={() => setInspectListTab("ydfb")}
                          className={`px-3 py-1 rounded-lg text-xs border ${
                            inspectListTab === "ydfb"
                              ? "border-sky-400 bg-sky-500/20 text-sky-200"
                              : "border-white/10 text-gray-400"
                          }`}
                        >
                          You Don&apos;t Follow Back (
                          {(activeInspectSnap.you_dont_follow_back || []).length})
                        </button>
                        <button
                          onClick={() => setInspectListTab("mutuals")}
                          className={`px-3 py-1 rounded-lg text-xs border ${
                            inspectListTab === "mutuals"
                              ? "border-emerald-400 bg-emerald-500/20 text-emerald-200"
                              : "border-white/10 text-gray-400"
                          }`}
                        >
                          Mutuals ({(activeInspectSnap.mutuals || []).length})
                        </button>
                      </div>
                      <input
                        value={inspectSearch}
                        onChange={(e) => setInspectSearch(e.target.value)}
                        placeholder="Search username in snapshot..."
                        className="px-3 py-1 rounded-lg bg-black/50 border border-white/15 text-xs w-52 focus:outline-none focus:border-purple-400"
                      />
                    </div>
                    <div className="flex flex-col gap-1.5 max-h-56 overflow-y-auto pr-1">
                      {activeInspectList.map((person) => (
                        <a
                          key={person.pk || person.username}
                          href={`https://www.instagram.com/${encodeURIComponent(person.username)}/`}
                          target="_blank"
                          rel="noreferrer"
                          className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 text-xs transition"
                        >
                          <span className="flex items-center gap-1.5 min-w-0">
                            <span className="font-semibold text-white">
                              @{person.username}
                            </span>
                            {person.is_verified && (
                              <span
                                className="inline-flex items-center justify-center h-3.5 w-3.5 rounded-full bg-sky-500 text-[9px] text-white font-bold"
                                title="Verified"
                              >
                                ✓
                              </span>
                            )}
                            {person.full_name && (
                              <span className="text-gray-400 truncate">
                                {person.full_name}
                              </span>
                            )}
                          </span>
                          <span className="text-gray-500 text-[11px]">↗</span>
                        </a>
                      ))}
                      {activeInspectList.length === 0 && (
                        <span className="text-xs text-gray-500 py-3 text-center">
                          No accounts in this list.
                        </span>
                      )}
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-gray-500">
                    No snapshots recorded for this user yet.
                  </p>
                )}
              </div>

              {/* Complete Activity Timeline */}
              <div>
                <h3 className="text-sm font-bold mb-2">
                  User Activity Timeline ({inspectedLogs.length})
                </h3>
                <div className="rounded-xl border border-white/10 bg-black/30 max-h-56 overflow-y-auto divide-y divide-white/5 text-xs">
                  {inspectedLogs.map((l) => (
                    <div
                      key={l.id}
                      className="p-2.5 flex flex-wrap items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-500/20 text-purple-200">
                          {l.event_type}
                        </span>
                        <span className="text-gray-400 capitalize">{l.source}</span>
                        <span className="font-mono text-[11px] text-gray-300 truncate max-w-md">
                          {JSON.stringify(l.details)}
                        </span>
                      </div>
                      <span className="text-[11px] text-gray-500 whitespace-nowrap">
                        {formatFullDateTime(l.created_at)}
                      </span>
                    </div>
                  ))}
                  {inspectedLogs.length === 0 && (
                    <div className="p-4 text-center text-gray-500">
                      No activity logs recorded for this user.
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function Kpi({
  label,
  value,
  tone,
}: {
  label: string;
  value: number | string;
  tone?: "amber" | "blue" | "purple" | "green";
}) {
  const color =
    tone === "amber"
      ? "text-amber-300"
      : tone === "blue"
        ? "text-sky-300"
        : tone === "purple"
          ? "text-purple-300"
          : tone === "green"
            ? "text-emerald-300"
            : "text-white";
  return (
    <div className="rounded-xl border border-white/10 bg-[#090c1e] p-3.5">
      <div className={`text-xl font-extrabold tabular-nums ${color}`}>{value}</div>
      <div className="text-[11px] text-gray-400 mt-0.5">{label}</div>
    </div>
  );
}

function EnvRow({ label, ok }: { label: string; ok: boolean }) {
  return (
    <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-white/[0.03] border border-white/10">
      <span className="font-mono text-[11px] text-gray-300">{label}</span>
      <span
        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
          ok
            ? "bg-emerald-500/20 text-emerald-300"
            : "bg-rose-500/20 text-rose-300"
        }`}
      >
        {ok ? "READY" : "MISSING"}
      </span>
    </div>
  );
}

function TableStat({ name, count }: { name: string; count: number }) {
  return (
    <div className="p-3 rounded-xl bg-white/[0.03] border border-white/10">
      <div className="text-lg font-extrabold font-mono text-white">{count}</div>
      <div className="text-[10px] font-mono text-sky-300 mt-0.5">{name}</div>
    </div>
  );
}
