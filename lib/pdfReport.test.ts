import { describe, expect, it } from "vitest";
import { generatePdfBytes } from "./pdfReport";

describe("generatePdfBytes", () => {
  it("creates a valid multi-page PDF binary with header and EOF", () => {
    const manyUsers = Array.from({ length: 180 }, (_, i) => ({
      username: i === 0 ? "virat.kohli" : `user_${i}`,
      full_name: i === 0 ? "Virat Kohli" : `User ${i}`,
      is_verified: i === 0,
    }));

    const bytes = generatePdfBytes({
      accountName: "krish_test",
      syncedAt: "2026-12-10T04:00:00.000Z",
      followersCount: 300,
      followingCount: 250,
      notFollowingBack: manyUsers,
      youDontFollowBack: [{ username: "fan_1" }],
      mutuals: [{ username: "friend_1" }],
      newUnfollowers: ["old_friend"],
      newFollowers: ["new_fan"],
      followBackRate: 62,
      reciprocityScore: 54,
      fanRatio: 1.2,
    });

    const text = new TextDecoder().decode(bytes);
    expect(text.startsWith("%PDF-1.4")).toBe(true);
    expect(text.trimEnd().endsWith("%%EOF")).toBe(true);
    expect(text).toContain("FOLLOWMATRIX");
    expect(text).toContain("Executive Summary");
    expect(text).toContain("Follow Back Rate");
    expect(text).toContain("Who Doesn't Follow You Back");
    expect(text).toContain("Who You Don't Follow Back");
    expect(text).toContain("(Username) Tj");
    expect(text).toContain("(Name) Tj");
    expect(text).not.toContain("(Followed On) Tj");
    expect(text).not.toContain("(Notes) Tj");
    expect(text).toContain("Dream Big");
    expect(text).toContain("Page 2 of");
    expect(text).toContain("0.000 0.584 0.965 rg");
    expect(text).toContain("10 December 2026");
  });

  it("handles empty lists, invalid dates, and special characters safely", () => {
    const bytes = generatePdfBytes({
      accountName: "user_(test)\\name",
      syncedAt: "not-a-valid-date",
      followersCount: 0,
      followingCount: 0,
      notFollowingBack: [],
      youDontFollowBack: [],
      mutuals: [],
    });
    const text = new TextDecoder().decode(bytes);
    expect(text.startsWith("%PDF-1.4")).toBe(true);
    expect(text.trimEnd().endsWith("%%EOF")).toBe(true);
    expect(text).toContain("Everyone you follow follows you back.");
    expect(text).toContain("You follow back all your followers.");
    expect(text).toContain("Page 1 of 1");
  });
});
