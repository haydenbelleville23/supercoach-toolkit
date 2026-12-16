import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { parseQuiz, QuizDataError } from "@/lib/quiz/parseQuiz";
import { ruckQuiz } from "@/lib/quiz/ruckQuiz";
import { TEAMS } from "@/lib/teams";

const raw = JSON.parse(readFileSync("data/quiz/ruck-quiz.json", "utf8"));

describe("ruck quiz clubs", () => {
  it("stores a club code for every player outcome, and each is a club in lib/teams.ts", () => {
    for (const outcome of raw.outcomes) {
      if (outcome.id === "heathen") continue;
      expect(outcome.clubCode, outcome.id).toMatch(/^[A-Z]{3}$/);
      expect(TEAMS[outcome.clubCode], outcome.clubCode).toBeDefined();
      expect(outcome.club, `${outcome.id} keeps no free-text club`).toBeUndefined();
    }
  });

  it("shows each club by its lib/teams.ts name (one spelling site-wide)", () => {
    for (const outcome of ruckQuiz.outcomes) {
      if (outcome.clubCode) expect(outcome.club).toBe(TEAMS[outcome.clubCode].name);
    }
    const byId = new Map(ruckQuiz.outcomes.map((o) => [o.id, o]));
    expect(byId.get("grundy")?.club).toBe("Sydney");
    expect(byId.get("gawn")?.club).toBe("Melbourne");
    expect(ruckQuiz.outcomes.some((o) => o.club === "Sydney Swans" || o.club === "West Coast Eagles")).toBe(false);
    expect(ruckQuiz.outcomes.find((o) => o.clubCode === "WCE")?.club).toBe("West Coast");
  });

  it("keeps the Ruck Heathen's special value (no club)", () => {
    const heathen = ruckQuiz.outcomes.find((o) => o.id === "heathen")!;
    expect(heathen.clubCode).toBeNull();
    expect(heathen.club).toBe("Anywhere (Pinch-Hitting)");
  });

  it("refuses an unknown club code", () => {
    const bad = structuredClone(raw);
    bad.outcomes[0].clubCode = "XYZ";
    expect(() => parseQuiz(bad)).toThrow(QuizDataError);
    expect(() => parseQuiz(bad)).toThrow(/clubCode "XYZ" is not a club in lib\/teams\.ts/);
  });
});
