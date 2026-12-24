export type IgUser = {
  username: string;
  pk?: string;
  full_name?: string;
  is_verified?: boolean;
};

export type FollowDiffResult = {
  notFollowingBack: IgUser[];
  youDontFollowBack: IgUser[];
  mutuals: IgUser[];
};

export type RenamedUser = {
  oldUsername: string;
  newUsername: string;
  pk: string;
};

export type HistoryDiffResult = {
  newUnfollowers: string[];
  newFollowers: string[];
  renamedUsers: RenamedUser[];
};

export type SentRequestStatus = "pending" | "rejected" | "accepted";

export type SentRequestRecord = {
  username: string;
  pk?: string;
  full_name?: string;
  is_verified?: boolean;
  status: SentRequestStatus;
  firstSeenAt: string;
  lastSeenPendingAt: string;
  statusChangedAt: string;
  source?: "access_tool" | "observed";
};

export type AdvancedMetrics = {
  followBackRate: number; // % of people you follow who follow you back
  reciprocityScore: number; // % of total unique network that is mutual
  fanRatio: number; // followers / following
};

export const FREE_MONTHLY_SCAN_LIMIT = 5;
export const PRO_DEMO_KEY = "FM-PRO-2026";

export const PRO_PLANS = [
  { id: "1w", label: "1 Week", price: "₹9", tag: "" },
  { id: "1m", label: "1 Month", price: "₹29", tag: "Popular" },
  { id: "3m", label: "3 Months", price: "₹79", tag: "" },
  { id: "6m", label: "6 Months", price: "₹149", tag: "Best Value" },
] as const;

export function isValidProKey(key: string): boolean {
  const normalized = (key || "").trim().toUpperCase();
  return normalized === PRO_DEMO_KEY || /^FM-PRO-[A-Z0-9]{4,}$/.test(normalized);
}

/**
 * Computes the asymmetric follow differences between followers and following lists.
 * - notFollowingBack: accounts you follow who do not follow you back
 * - youDontFollowBack: accounts who follow you whom you do not follow back
 * - mutuals: accounts where both follow each other
 */
export function computeFollowDiff(
  followers: IgUser[],
  following: IgUser[]
): FollowDiffResult {
  const followerByPk = new Map<string, IgUser>();
  const followerByUser = new Map<string, IgUser>();
  const uniqueFollowers: IgUser[] = [];

  for (const user of followers) {
    if (!user?.username) continue;
    const pk = user.pk ? String(user.pk).trim() : "";
    const uname = user.username.toLowerCase();
    if ((pk && followerByPk.has(pk)) || followerByUser.has(uname)) continue;
    const clean: IgUser = {
      username: user.username,
      pk: pk || undefined,
      full_name: user.full_name || "",
      is_verified: Boolean(user.is_verified),
    };
    if (pk) followerByPk.set(pk, clean);
    followerByUser.set(uname, clean);
    uniqueFollowers.push(clean);
  }

  const followingByPk = new Map<string, IgUser>();
  const followingByUser = new Map<string, IgUser>();
  const uniqueFollowing: IgUser[] = [];

  for (const user of following) {
    if (!user?.username) continue;
    const pk = user.pk ? String(user.pk).trim() : "";
    const uname = user.username.toLowerCase();
    if ((pk && followingByPk.has(pk)) || followingByUser.has(uname)) continue;
    const clean: IgUser = {
      username: user.username,
      pk: pk || undefined,
      full_name: user.full_name || "",
      is_verified: Boolean(user.is_verified),
    };
    if (pk) followingByPk.set(pk, clean);
    followingByUser.set(uname, clean);
    uniqueFollowing.push(clean);
  }

  const notFollowingBack: IgUser[] = [];
  const mutuals: IgUser[] = [];

  for (const user of uniqueFollowing) {
    const matched =
      (user.pk && followerByPk.get(user.pk)) ||
      followerByUser.get(user.username.toLowerCase());
    if (matched) {
      mutuals.push({
        ...user,
        is_verified: Boolean(user.is_verified || matched.is_verified),
      });
    } else {
      notFollowingBack.push(user);
    }
  }

  const youDontFollowBack: IgUser[] = [];
  for (const user of uniqueFollowers) {
    const matched =
      (user.pk && followingByPk.get(user.pk)) ||
      followingByUser.get(user.username.toLowerCase());
    if (!matched) {
      youDontFollowBack.push(user);
    }
  }

  return { notFollowingBack, youDontFollowBack, mutuals };
}

/**
 * Compares two snapshots to find true unfollowers & new followers.
 * Matches by permanent Instagram numeric user ID (`pk`) first so accounts that
 * merely changed their username are NEVER falsely reported as unfollowers.
 */
export function computeHistoryDiff(
  currentFollowers: IgUser[],
  previousFollowers: IgUser[]
): HistoryDiffResult {
  const currByPk = new Map<string, IgUser>();
  const currByUser = new Map<string, IgUser>();
  for (const u of currentFollowers) {
    if (!u?.username) continue;
    const pk = u.pk ? String(u.pk).trim() : "";
    if (pk) currByPk.set(pk, u);
    currByUser.set(u.username.toLowerCase(), u);
  }

  const prevByPk = new Map<string, IgUser>();
  const prevByUser = new Map<string, IgUser>();
  for (const u of previousFollowers) {
    if (!u?.username) continue;
    const pk = u.pk ? String(u.pk).trim() : "";
    if (pk) prevByPk.set(pk, u);
    prevByUser.set(u.username.toLowerCase(), u);
  }

  const newUnfollowers: string[] = [];
  const renamedUsers: RenamedUser[] = [];

  for (const prev of previousFollowers) {
    if (!prev?.username) continue;
    const pk = prev.pk ? String(prev.pk).trim() : "";
    if (pk && currByPk.has(pk)) {
      const curr = currByPk.get(pk)!;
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

  const newFollowers: string[] = [];
  for (const curr of currentFollowers) {
    if (!curr?.username) continue;
    const pk = curr.pk ? String(curr.pk).trim() : "";
    if (pk && prevByPk.has(pk)) continue;
    if (prevByUser.has(curr.username.toLowerCase())) continue;
    newFollowers.push(curr.username);
  }

  return { newUnfollowers, newFollowers, renamedUsers };
}

export function computeAdvancedMetrics(
  followersCount: number,
  followingCount: number,
  mutualsCount: number
): AdvancedMetrics {
  const followBackRate =
    followingCount > 0 ? Math.round((mutualsCount / followingCount) * 100) : 0;
  const totalUnique = Math.max(followersCount + followingCount - mutualsCount, 1);
  const reciprocityScore = Math.round((mutualsCount / totalUnique) * 100);
  const fanRatio =
    followingCount > 0
      ? Number((followersCount / followingCount).toFixed(2))
      : followersCount;

  return { followBackRate, reciprocityScore, fanRatio };
}

/**
 * Reconciles outgoing private follow requests across syncs with zero false rejections:
 * - Only marks previously-pending requests as `rejected` when `authoritativeList` is true
 *   (or when verified individually) AND the user is neither in `currentPending` nor in `currentFollowing`.
 * - If a previously-pending user appears in `currentFollowing`, marks them as `accepted`.
 */
export function reconcileSentRequests(
  prevRecords: SentRequestRecord[],
  currentPending: IgUser[],
  currentFollowing: IgUser[],
  nowIso: string,
  authoritativeList: boolean
): SentRequestRecord[] {
  const followingByPk = new Set<string>();
  const followingByUser = new Set<string>();
  for (const u of currentFollowing) {
    if (!u?.username) continue;
    if (u.pk) followingByPk.add(String(u.pk).trim());
    followingByUser.add(u.username.toLowerCase());
  }

  const pendingByUser = new Map<string, IgUser>();
  for (const u of currentPending) {
    if (!u?.username) continue;
    pendingByUser.set(u.username.toLowerCase(), u);
  }

  const byUser = new Map<string, SentRequestRecord>();

  // 1. Reconcile existing tracked records
  for (const prev of prevRecords || []) {
    if (!prev?.username) continue;
    const key = prev.username.toLowerCase();
    const pk = prev.pk ? String(prev.pk).trim() : "";
    const livePending = pendingByUser.get(key);
    const isNowFollowing =
      (pk && followingByPk.has(pk)) || followingByUser.has(key);

    if (livePending) {
      byUser.set(key, {
        ...prev,
        username: livePending.username || prev.username,
        pk: livePending.pk || prev.pk,
        full_name: livePending.full_name || prev.full_name || "",
        is_verified: Boolean(livePending.is_verified || prev.is_verified),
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
    } else if (prev.status === "pending" && authoritativeList) {
      byUser.set(key, {
        ...prev,
        status: "rejected",
        statusChangedAt: nowIso,
      });
    } else {
      byUser.set(key, { ...prev });
    }
  }

  // 2. Add newly discovered pending outgoing requests
  for (const [key, u] of pendingByUser) {
    if (byUser.has(key)) continue;
    byUser.set(key, {
      username: u.username,
      pk: u.pk ? String(u.pk).trim() : undefined,
      full_name: u.full_name || "",
      is_verified: Boolean(u.is_verified),
      status: "pending",
      firstSeenAt: nowIso,
      lastSeenPendingAt: nowIso,
      statusChangedAt: nowIso,
      source: authoritativeList ? "access_tool" : "observed",
    });
  }

  // Sort: pending first, then rejected, then accepted (newest status change first within each group)
  const order: Record<SentRequestStatus, number> = {
    pending: 0,
    rejected: 1,
    accepted: 2,
  };
  return Array.from(byUser.values()).sort((a, b) => {
    if (order[a.status] !== order[b.status]) return order[a.status] - order[b.status];
    return (b.statusChangedAt || "").localeCompare(a.statusChangedAt || "");
  });
}
