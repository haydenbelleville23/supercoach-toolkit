import { describe, expect, it, vi } from "vitest";

// 2026 as of Round 10: in season, so k comes from the estimate, not last season's.
vi.hoisted(() => {
  vi.stubEnv("DEBUG_AS_OF_ROUND", "10");
});

import { IS_PRESEASON } from "@/data/season";
import { getScaledRoundContexts } from "@/lib/projector/getScaledRoundContexts";

describe("in-season k", () => {
  it("comes from the estimate (no last-season k)", () => {
    expect(IS_PRESEASON).toBe(false);
    const contexts = [...getScaledRoundContexts().values()];
    expect(contexts.length).toBeGreaterThan(5);
    for (const c of contexts) expect(c.kFromLastSeason).toBeUndefined();
  });
});
