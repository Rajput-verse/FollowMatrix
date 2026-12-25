import fs from "fs";
import os from "os";
import path from "path";
import { describe, expect, it } from "vitest";
import { checkRateLimit } from "./rateLimit";
import {
  authenticateAdminSecret,
  deriveExtensionUserId,
  getAdminActorLabel,
  isUuid,
  sha256Hex,
} from "./security";
import {
  clearLocalLogs,
  deleteLocalLicense,
  deleteLocalSnapshot,
  deleteLocalUser,
  readLocalAuditDb,
  recordLocalActivity,
  writeLocalAuditDb,
} from "./localAuditStore";
import { BACKEND_API_CATALOG, formatFullDate, formatFullDateTime } from "./adminMeta";
import { sanitizeCompactUsers } from "./apiHelpers";

describe("security and rateLimit helpers", () => {
  it("derives deterministic valid UUIDs for extension user IDs", () => {
    const a = deriveExtensionUserId("65206244892");
    const b = deriveExtensionUserId("65206244892");
    const c = deriveExtensionUserId("123456789");
    expect(isUuid(a)).toBe(true);
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });

  it("hashes tokens deterministically with SHA-256", () => {
    const h1 = sha256Hex("sample-token");
    const h2 = sha256Hex("sample-token");
    expect(h1).toHaveLength(64);
    expect(h1).toBe(h2);
  });

  it("enforces sliding window rate limits", () => {
    const key = `test-rl-${Date.now()}`;
    expect(checkRateLimit(key, 2, 10_000).allowed).toBe(true);
    expect(checkRateLimit(key, 2, 10_000).allowed).toBe(true);
    const blocked = checkRateLimit(key, 2, 10_000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSec).toBeGreaterThanOrEqual(1);
  });

  it("records A-to-Z user activity and snapshot lists in localAuditStore", () => {
    const tmpFile = path.join(os.tmpdir(), `fm-audit-test-${Date.now()}.json`);
    const uid = deriveExtensionUserId("99887766");
    recordLocalActivity({
      userId: uid,
      igUsername: "krish_test",
      igUserId: "99887766",
      eventType: "sync_completed",
      source: "extension",
      plan: "pro",
      followersCount: 10,
      followingCount: 9,
      snapshotData: {
        id: "snap-1",
        syncedAt: "2026-12-11T00:00:00.000Z",
        notFollowingBack: [{ username: "celeb_a" }],
        youDontFollowBack: [{ username: "fan_b" }],
        mutuals: [{ username: "friend_c" }],
      },
      dbPath: tmpFile,
    });
    const db = readLocalAuditDb(tmpFile);
    expect(db.users[uid].ig_username).toBe("krish_test");
    expect(db.users[uid].total_scans).toBe(1);
    expect(db.snapshots[0].not_following_back[0].username).toBe("celeb_a");
    expect(db.logs[0].event_type).toBe("sync_completed");

    // Verify full local CRUD helpers
    db.licenses["FM-PRO-TEST01"] = {
      key_code: "FM-PRO-TEST01",
      plan_tier: "1m",
      max_uses: 5,
      used_count: 0,
      active: true,
      expires_at: null,
      notes: "Test buyer",
      created_at: new Date().toISOString(),
    };
    writeLocalAuditDb(db, tmpFile);
    expect(deleteLocalLicense("FM-PRO-TEST01", tmpFile)).toBe(true);
    expect(readLocalAuditDb(tmpFile).licenses["FM-PRO-TEST01"]).toBeUndefined();

    expect(deleteLocalSnapshot("snap-1", tmpFile)).toBe(true);
    expect(readLocalAuditDb(tmpFile).snapshots).toHaveLength(0);

    expect(clearLocalLogs(tmpFile)).toBe(1);
    expect(readLocalAuditDb(tmpFile).logs).toHaveLength(0);

    expect(deleteLocalUser(uid, tmpFile)).toBe(true);
    expect(readLocalAuditDb(tmpFile).users[uid]).toBeUndefined();

    fs.unlinkSync(tmpFile);
  });

  it("formats dates cleanly and sanitizes compact user payloads", () => {
    expect(formatFullDate("2026-12-25T10:30:00.000Z")).toContain("December 2026");
    expect(formatFullDate("invalid-date")).toBe("—");
    expect(formatFullDateTime("2026-12-25T10:30:00.000Z")).toContain("December 2026");
    expect(BACKEND_API_CATALOG).toHaveLength(12);

    const sanitized = sanitizeCompactUsers([
      { username: "  virat.kohli ", pk: 12345, full_name: "Virat", is_verified: true },
      { username: "" },
      null,
    ]);
    expect(sanitized).toEqual([
      { username: "virat.kohli", pk: "12345", full_name: "Virat", is_verified: true },
    ]);
  });

  it("authenticates both Krish and Bhumika co-founder secrets safely", () => {
    const prevK = process.env.ADMIN_SECRET;
    const prevB = process.env.BHUMIKA_ADMIN_SECRET;
    process.env.ADMIN_SECRET = "FM-KRISH-TEST";
    process.env.BHUMIKA_ADMIN_SECRET = "FM-BHUMIKA-TEST";
    try {
      expect(authenticateAdminSecret("FM-KRISH-TEST")).toBe("krish");
      expect(authenticateAdminSecret("FM-BHUMIKA-TEST")).toBe("bhumika");
      expect(authenticateAdminSecret("wrong-secret")).toBeNull();
      expect(getAdminActorLabel("krish")).toContain("Krish Kumar");
      expect(getAdminActorLabel("bhumika")).toContain("Bhumika Rajput");
    } finally {
      if (prevK === undefined) delete process.env.ADMIN_SECRET;
      else process.env.ADMIN_SECRET = prevK;
      if (prevB === undefined) delete process.env.BHUMIKA_ADMIN_SECRET;
      else process.env.BHUMIKA_ADMIN_SECRET = prevB;
    }
  });
});
