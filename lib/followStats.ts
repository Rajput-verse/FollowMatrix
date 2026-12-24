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

export type HistoryDiffResult = {
  newUnfollowers: string[];
  newFollowers: string[];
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
  const followerMap = new Map<string, IgUser>();
  for (const user of followers) {
    if (!user?.username) continue;
    const key = user.username.toLowerCase();
    if (!followerMap.has(key)) {
      followerMap.set(key, {
        username: user.username,
        pk: user.pk ? String(user.pk) : undefined,
        full_name: user.full_name || "",
        is_verified: Boolean(user.is_verified),
      });
    }
  }

  const followingMap = new Map<string, IgUser>();
  for (const user of following) {
    if (!user?.username) continue;
    const key = user.username.toLowerCase();
    if (!followingMap.has(key)) {
      followingMap.set(key, {
        username: user.username,
        pk: user.pk ? String(user.pk) : undefined,
        full_name: user.full_name || "",
        is_verified: Boolean(user.is_verified),
      });
    }
  }

  const notFollowingBack: IgUser[] = [];
  const mutuals: IgUser[] = [];

  for (const [key, user] of followingMap) {
    if (followerMap.has(key)) {
      const f = followerMap.get(key);
      mutuals.push({
        ...user,
        is_verified: Boolean(user.is_verified || f?.is_verified),
      });
    } else {
      notFollowingBack.push(user);
    }
  }

  const youDontFollowBack: IgUser[] = [];
  for (const [key, user] of followerMap) {
    if (!followingMap.has(key)) {
      youDontFollowBack.push(user);
    }
  }

  return { notFollowingBack, youDontFollowBack, mutuals };
}

/**
 * Compares two snapshots to find who unfollowed you or newly followed you since the previous scan.
 */
export function computeHistoryDiff(
  currentFollowers: IgUser[],
  previousFollowers: IgUser[]
): HistoryDiffResult {
  const currentSet = new Set(
    currentFollowers.map((u) => u.username.toLowerCase())
  );
  const prevSet = new Set(
    previousFollowers.map((u) => u.username.toLowerCase())
  );

  const newUnfollowers: string[] = [];
  for (const prev of previousFollowers) {
    if (!currentSet.has(prev.username.toLowerCase())) {
      newUnfollowers.push(prev.username);
    }
  }

  const newFollowers: string[] = [];
  for (const curr of currentFollowers) {
    if (!prevSet.has(curr.username.toLowerCase())) {
      newFollowers.push(curr.username);
    }
  }

  return { newUnfollowers, newFollowers };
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
