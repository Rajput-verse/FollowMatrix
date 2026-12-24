import { describe, expect, it } from "vitest";
import {
  computeAdvancedMetrics,
  computeFollowDiff,
  computeHistoryDiff,
  isValidProKey,
  reconcileSentRequests,
} from "./followStats";

describe("computeFollowDiff", () => {
  it("separates notFollowingBack, youDontFollowBack, and mutuals case-insensitively", () => {
    const followers = [
      { username: "Alice", full_name: "Alice" },
      { username: "fan_one", full_name: "Fan One" },
      { username: "alice", full_name: "Alice Dup" },
    ];
    const following = [
      { username: "alice", full_name: "Alice" },
      { username: "celeb_x", full_name: "Celeb X" },
    ];

    const diff = computeFollowDiff(followers, following);

    expect(diff.notFollowingBack.map((u) => u.username)).toEqual(["celeb_x"]);
    expect(diff.youDontFollowBack.map((u) => u.username)).toEqual(["fan_one"]);
    expect(diff.mutuals.map((u) => u.username)).toEqual(["alice"]);
  });

  it("computes scan-to-scan unfollowers and new followers", () => {
    const prev = [{ username: "a", pk: "1" }, { username: "b", pk: "2" }];
    const curr = [{ username: "b", pk: "2" }, { username: "c", pk: "3" }];
    const hist = computeHistoryDiff(curr, prev);
    expect(hist.newUnfollowers).toEqual(["a"]);
    expect(hist.newFollowers).toEqual(["c"]);
    expect(hist.renamedUsers).toEqual([]);
  });

  it("never flags username-changed accounts as unfollowers when pk matches", () => {
    const prev = [
      { username: "old_rahul", pk: "998877" },
      { username: "real_unfollower", pk: "112233" },
    ];
    const curr = [
      { username: "rahul_official", pk: "998877" },
      { username: "brand_new_fan", pk: "445566" },
    ];
    const hist = computeHistoryDiff(curr, prev);
    expect(hist.newUnfollowers).toEqual(["real_unfollower"]);
    expect(hist.newFollowers).toEqual(["brand_new_fan"]);
    expect(hist.renamedUsers).toEqual([
      { oldUsername: "old_rahul", newUsername: "rahul_official", pk: "998877" },
    ]);

    // Also verify computeFollowDiff matches by pk even if handle changed mid-sync
    const diff = computeFollowDiff(
      [{ username: "old_rahul", pk: "998877" }],
      [{ username: "rahul_official", pk: "998877" }]
    );
    expect(diff.notFollowingBack).toEqual([]);
    expect(diff.youDontFollowBack).toEqual([]);
    expect(diff.mutuals.length).toBe(1);
  });

  it("computes advanced metrics and validates pro keys", () => {
    const metrics = computeAdvancedMetrics(150, 100, 80);
    expect(metrics.followBackRate).toBe(80);
    expect(metrics.fanRatio).toBe(1.5);
    expect(isValidProKey("FM-PRO-2026")).toBe(true);
    expect(isValidProKey("invalid")).toBe(false);
  });

  it("accurately tracks pending, accepted, and rejected sent requests with zero false rejections", () => {
    const t1 = "2026-12-25T05:00:00.000Z";
    const t2 = "2026-12-25T06:00:00.000Z";

    // Sync 1: 3 outgoing requests pending
    const r1 = reconcileSentRequests(
      [],
      [{ username: "pvt_still" }, { username: "pvt_accepted" }, { username: "pvt_rejected" }],
      [],
      t1,
      true
    );
    expect(r1.map((r) => [r.username, r.status])).toEqual([
      ["pvt_still", "pending"],
      ["pvt_accepted", "pending"],
      ["pvt_rejected", "pending"],
    ]);

    // If authoritative fetch failed (authoritativeList=false), NEVER falsely reject!
    const rFailedFetch = reconcileSentRequests(r1, [], [{ username: "pvt_accepted" }], t2, false);
    expect(rFailedFetch.find((r) => r.username === "pvt_accepted")?.status).toBe("accepted");
    expect(rFailedFetch.find((r) => r.username === "pvt_rejected")?.status).toBe("pending");

    // Authoritative Sync 2: pvt_still stays pending, pvt_accepted joined following, pvt_rejected declined
    const r2 = reconcileSentRequests(
      r1,
      [{ username: "pvt_still" }],
      [{ username: "pvt_accepted" }],
      t2,
      true
    );
    expect(r2.find((r) => r.username === "pvt_still")?.status).toBe("pending");
    expect(r2.find((r) => r.username === "pvt_rejected")?.status).toBe("rejected");
    expect(r2.find((r) => r.username === "pvt_accepted")?.status).toBe("accepted");
  });
});
