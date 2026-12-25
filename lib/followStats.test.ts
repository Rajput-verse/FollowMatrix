import { describe, expect, it } from "vitest";
import {
  computeAdvancedMetrics,
  computeFollowDiff,
  computeHistoryDiff,
  isValidProKey,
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
    expect(isValidProKey("FM-PRO-VIP01")).toBe(true);
    expect(isValidProKey("invalid")).toBe(false);
  });

  it("handles empty lists, duplicate pks, and preserves is_verified across mutual merge", () => {
    const emptyDiff = computeFollowDiff([], []);
    expect(emptyDiff).toEqual({
      notFollowingBack: [],
      youDontFollowBack: [],
      mutuals: [],
    });

    const zeroMetrics = computeAdvancedMetrics(0, 0, 0);
    expect(zeroMetrics.followBackRate).toBe(0);
    expect(zeroMetrics.reciprocityScore).toBe(0);
    expect(zeroMetrics.fanRatio).toBe(0);

    const diff = computeFollowDiff(
      [
        { username: "star_user", pk: "777", is_verified: true },
        { username: "star_user_dup", pk: "777", is_verified: false },
      ],
      [{ username: "star_user", pk: "777", is_verified: false }]
    );
    expect(diff.mutuals).toHaveLength(1);
    expect(diff.mutuals[0].is_verified).toBe(true);
    expect(diff.notFollowingBack).toEqual([]);
    expect(diff.youDontFollowBack).toEqual([]);
  });
});
