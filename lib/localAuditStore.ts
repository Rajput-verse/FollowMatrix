import fs from "fs";
import path from "path";
import { randomUUID } from "crypto";
import type { IgUser } from "./followStats";

export type LocalAppUser = {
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
  source: "web" | "extension";
  is_demo?: boolean;
  first_seen_at: string;
  last_seen_at: string;
};

export type LocalActivityLog = {
  id: string;
  user_id: string | null;
  ig_username: string | null;
  event_type: string;
  source: "web" | "extension";
  details: Record<string, unknown>;
  ip_hash: string | null;
  user_agent: string | null;
  created_at: string;
};

export type LocalSnapshotRecord = {
  id: string;
  user_id: string;
  account_username: string | null;
  synced_at: string;
  followers_count: number;
  following_count: number;
  mutuals_count: number;
  not_following_back_count: number;
  you_dont_follow_back_count: number;
  not_following_back: IgUser[];
  you_dont_follow_back: IgUser[];
  mutuals: IgUser[];
  source: "web" | "extension";
  is_demo?: boolean;
  created_at: string;
};

export type LocalLicense = {
  key_code: string;
  plan_tier: string;
  max_uses: number;
  used_count: number;
  active: boolean;
  expires_at: string | null;
  notes: string | null;
  created_at: string;
};

export type LocalAuditDb = {
  users: Record<string, LocalAppUser>;
  logs: LocalActivityLog[];
  snapshots: LocalSnapshotRecord[];
  licenses: Record<string, LocalLicense>;
};

const DB_PATH = path.join(process.cwd(), ".followmatrix-audit.json");

function defaultDb(): LocalAuditDb {
  return {
    users: {},
    logs: [],
    snapshots: [],
    licenses: {
      "FM-PRO-2026": {
        key_code: "FM-PRO-2026",
        plan_tier: "demo",
        max_uses: 999999,
        used_count: 0,
        active: true,
        expires_at: null,
        notes: "Default built-in Pro demo key",
        created_at: new Date().toISOString(),
      },
    },
  };
}

export function readLocalAuditDb(dbPath = DB_PATH): LocalAuditDb {
  try {
    if (!fs.existsSync(dbPath)) {
      return defaultDb();
    }
    const raw = fs.readFileSync(dbPath, "utf8");
    const parsed = JSON.parse(raw) as Partial<LocalAuditDb>;
    const base = defaultDb();
    return {
      users: parsed.users || base.users,
      logs: Array.isArray(parsed.logs) ? parsed.logs : base.logs,
      snapshots: Array.isArray(parsed.snapshots) ? parsed.snapshots : base.snapshots,
      licenses: { ...base.licenses, ...(parsed.licenses || {}) },
    };
  } catch {
    return defaultDb();
  }
}

export function writeLocalAuditDb(db: LocalAuditDb, dbPath = DB_PATH): void {
  try {
    fs.writeFileSync(dbPath, JSON.stringify(db, null, 2), "utf8");
  } catch {
    // Ignore write failures in read-only environments
  }
}

export function recordLocalActivity(input: {
  userId?: string | null;
  igUsername?: string | null;
  igUserId?: string | null;
  eventType: string;
  source: "web" | "extension";
  details?: Record<string, unknown>;
  followersCount?: number;
  followingCount?: number;
  plan?: "free" | "pro";
  proKeyUsed?: string | null;
  ipHash?: string | null;
  userAgent?: string | null;
  snapshotData?: {
    id?: string;
    syncedAt?: string;
    notFollowingBack?: IgUser[];
    youDontFollowBack?: IgUser[];
    mutuals?: IgUser[];
  };
  dbPath?: string;
}): void {
  const db = readLocalAuditDb(input.dbPath);
  const nowIso = new Date().toISOString();
  const monthKey = nowIso.slice(0, 7);

  if (input.userId) {
    const existing = db.users[input.userId];
    const isScan =
      input.eventType === "sync_completed" || input.eventType === "demo_scan";
    const isRealSync =
      input.eventType === "sync_completed" || input.eventType === "backfill_snapshot";
    const isPdf = input.eventType === "pdf_downloaded";
    const prevMonthly =
      existing?.usage_month === monthKey ? existing.monthly_scans || 0 : 0;

    const cleanName =
      input.igUsername && !/^ig_\d+$/i.test(input.igUsername)
        ? input.igUsername
        : existing?.ig_username || input.igUsername || null;

    db.users[input.userId] = {
      id: input.userId,
      ig_username: cleanName,
      ig_user_id: input.igUserId || existing?.ig_user_id || null,
      plan: input.plan || existing?.plan || "free",
      pro_key_used: input.proKeyUsed || existing?.pro_key_used || null,
      total_scans:
        (existing?.total_scans || 0) + (isScan ? 1 : 0) + (input.eventType === "backfill_snapshot" && !existing ? 1 : 0),
      monthly_scans: prevMonthly + (isScan ? 1 : 0),
      usage_month: monthKey,
      pdf_downloads: (existing?.pdf_downloads || 0) + (isPdf ? 1 : 0),
      last_followers_count:
        typeof input.followersCount === "number"
          ? input.followersCount
          : existing?.last_followers_count || 0,
      last_following_count:
        typeof input.followingCount === "number"
          ? input.followingCount
          : existing?.last_following_count || 0,
      source: input.source,
      is_demo: isRealSync
        ? false
        : existing?.is_demo ?? input.eventType === "demo_scan",
      first_seen_at: existing?.first_seen_at || nowIso,
      last_seen_at: nowIso,
    };
  }

  db.logs.unshift({
    id: randomUUID(),
    user_id: input.userId || null,
    ig_username: input.igUsername || null,
    event_type: input.eventType,
    source: input.source,
    details: input.details || {},
    ip_hash: input.ipHash || null,
    user_agent: input.userAgent || null,
    created_at: nowIso,
  });
  db.logs = db.logs.slice(0, 1000);

  if (input.snapshotData && input.userId) {
    const snapId = input.snapshotData.id || randomUUID();
    const syncedAt = input.snapshotData.syncedAt || nowIso;
    const nfb = input.snapshotData.notFollowingBack || [];
    const ydfb = input.snapshotData.youDontFollowBack || [];
    const mut = input.snapshotData.mutuals || [];

    // Avoid duplicate snapshot entries for the same user + timestamp
    const alreadyExists = db.snapshots.some(
      (s) =>
        s.user_id === input.userId &&
        (s.id === snapId || s.synced_at === syncedAt)
    );
    if (!alreadyExists) {
      db.snapshots.unshift({
        id: snapId,
        user_id: input.userId,
        account_username: input.igUsername || null,
        synced_at: syncedAt,
        followers_count:
          typeof input.followersCount === "number"
            ? input.followersCount
            : mut.length + ydfb.length,
        following_count:
          typeof input.followingCount === "number"
            ? input.followingCount
            : mut.length + nfb.length,
        mutuals_count: mut.length,
        not_following_back_count: nfb.length,
        you_dont_follow_back_count: ydfb.length,
        not_following_back: nfb,
        you_dont_follow_back: ydfb,
        mutuals: mut,
        source: input.source,
        is_demo: input.eventType === "demo_scan",
        created_at: nowIso,
      });
      db.snapshots = db.snapshots.slice(0, 200);
    }
  }

  writeLocalAuditDb(db, input.dbPath);
}

export function clearDemoAuditData(dbPath = DB_PATH): void {
  const db = readLocalAuditDb(dbPath);
  const demoUserIds = new Set(
    Object.values(db.users)
      .filter((u) => u.is_demo || u.ig_username === "krish_personal")
      .map((u) => u.id)
  );
  for (const id of demoUserIds) {
    delete db.users[id];
  }
  db.snapshots = db.snapshots.filter(
    (s) => !s.is_demo && s.account_username !== "krish_personal"
  );
  db.logs = db.logs.filter(
    (l) => l.event_type !== "demo_scan" && l.ig_username !== "krish_personal"
  );
  writeLocalAuditDb(db, dbPath);
}

export function deleteLocalLicense(keyCode: string, dbPath = DB_PATH): boolean {
  const db = readLocalAuditDb(dbPath);
  const clean = keyCode.trim().toUpperCase();
  if (!db.licenses[clean]) return false;
  delete db.licenses[clean];
  writeLocalAuditDb(db, dbPath);
  return true;
}

export function deleteLocalUser(userId: string, dbPath = DB_PATH): boolean {
  const db = readLocalAuditDb(dbPath);
  const existed = Boolean(db.users[userId]);
  delete db.users[userId];
  db.snapshots = db.snapshots.filter((s) => s.user_id !== userId);
  db.logs = db.logs.filter((l) => l.user_id !== userId);
  writeLocalAuditDb(db, dbPath);
  return existed;
}

export function deleteLocalSnapshot(snapshotId: string, dbPath = DB_PATH): boolean {
  const db = readLocalAuditDb(dbPath);
  const before = db.snapshots.length;
  db.snapshots = db.snapshots.filter((s) => s.id !== snapshotId);
  writeLocalAuditDb(db, dbPath);
  return db.snapshots.length < before;
}

export function clearLocalLogs(dbPath = DB_PATH): number {
  const db = readLocalAuditDb(dbPath);
  const removed = db.logs.length;
  db.logs = [];
  writeLocalAuditDb(db, dbPath);
  return removed;
}
